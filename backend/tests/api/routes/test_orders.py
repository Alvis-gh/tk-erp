from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from io import BytesIO
from typing import Any
from uuid import uuid4

import httpx2
from fastapi.testclient import TestClient
from openpyxl import load_workbook

from app.core.config import settings
from app.models import DEFAULT_WAREHOUSE

root = settings.API_V1_STR
orders = f"{root}/orders/"
inventory = f"{root}/inventory"
warehouse = str(DEFAULT_WAREHOUSE)


def test_excel(client: TestClient, superuser_token_headers: dict[str, str]) -> None:
    h = superuser_token_headers
    template = client.get(orders + "template", headers=h)
    book = load_workbook(BytesIO(template.content))
    sheet = book.worksheets[0]
    sheet.append(["001", "BLUE", 2, 3.12, "USD", 7.12, 2, 1])
    sheet.append(["001", "RED", 1, 4, "USD", 7.12, 2, 1])

    def preview() -> httpx2.Response:
        buffer = BytesIO()
        book.save(buffer)
        return client.post(
            orders + "preview",
            headers=h,
            files={"file": ("test.xlsx", buffer.getvalue())},
        )

    result = preview().json()
    assert len(result) == 1 and len(result[0]["lines"]) == 2
    assert (
        result[0]["rate_e8"] == 712000000
        and result[0]["lines"][0]["price_cents"] == 312
    )
    sheet["I2"] = sheet["I3"] = "2024-02-03 04:05:06"
    assert preview().json()[0]["ordered_at"].startswith("2024-02-03T04:05:06")
    sheet["D2"] = "=1+1"
    assert preview().status_code == 422
    assert (
        client.post(
            orders + "preview", headers=h, files={"file": ("a.xlsx", b"bad")}
        ).status_code
        == 422
    )


def test_sales(
    client: TestClient,
    superuser_token_headers: dict[str, str],
    normal_user_token_headers: dict[str, str],
) -> None:
    a = superuser_token_headers
    member = normal_user_token_headers
    code = uuid4().hex.upper()

    def create(path: str, body: dict[str, Any]) -> dict[str, Any]:
        res = client.post(root + path, headers=a, json=body)
        assert res.status_code == 200, res.text
        return dict(res.json())

    shop = create("/shops/", {"name": "测试", "shop_code": code, "market": "MY"})
    product = create(
        "/products/",
        {
            "name": code,
            "variants": [
                {"code": code, "spec": "蓝", "cost_cents": 1010, "weight_g": 50}
            ],
        },
    )
    sku = product["variants"][0]["id"]
    movement = {
        "warehouse_id": warehouse,
        "variant_id": sku,
        "quantity": 3,
        "expected": 0,
        "reference": str(uuid4()),
        "kind": "in",
    }
    create("/inventory/movements", movement)

    def sold() -> int:
        return next(
            int(r["sold_30d"])
            for r in client.get(f"{inventory}/{warehouse}/stock", headers=a).json()
            if r["id"] == sku
        )

    def stock() -> tuple[int, int, int]:
        r = next(
            r
            for r in client.get(f"{inventory}/{warehouse}/stock", headers=a).json()
            if r["id"] == sku
        )
        return r["quantity"], r["reserved"], r["available"]

    order = {
        "number": code,
        "currency": "USD",
        "rate_e8": 710000000,
        "fee_cents": 100,
        "shipping_cents": 250,
        "lines": [{"code": code, "quantity": 2, "price_cents": 500}],
    }
    body = {
        "mode": "manual",
        "shop_id": shop["id"],
        "warehouse_id": warehouse,
        "orders": [order],
    }

    def submit(n: str) -> httpx2.Response:
        return client.post(
            orders, headers=a, json={**body, "orders": [{**order, "number": n}]}
        )

    assert client.post(orders, headers=member, json=body).status_code == 404
    assert (
        client.post(
            orders,
            headers=a,
            json={**body, "orders": [order, {**order, "number": "extra"}]},
        ).status_code
        == 409
    )
    assert stock() == (3, 0, 3)

    def listing() -> list[dict[str, Any]]:
        return list(
            client.get(orders, headers=a, params={"shop_id": shop["id"]}).json()["data"]
        )

    with ThreadPoolExecutor(2) as pool:
        responses = list(pool.map(submit, ["first", "second"]))
    assert sorted(r.status_code for r in responses) == [200, 409]
    sale = listing()[0]

    def act(s: dict[str, Any], action: str, **kw: object) -> httpx2.Response:
        return client.post(
            orders + s["id"] + "/action", headers=a, json={"action": action, **kw}
        )

    assert stock() == (3, 2, 1)
    assert (
        client.post(
            inventory + "/movements",
            headers=a,
            json={**movement, "reference": str(uuid4()), "expected": 3, "kind": "out"},
        ).status_code
        == 409
    )
    assert (
        client.post(
            orders + sale["id"] + "/action",
            headers=member,
            json={"action": "cancel", "reason": "x"},
        ).status_code
        == 404
    )
    assert act(sale, "cancel", reason="取消").is_success
    assert stock() == (3, 0, 3)
    assert submit(code).is_success
    sale = listing()[0]
    assert sale["profit_cny"] == 4730
    assert act(sale, "ship").status_code == 422
    assert stock() == (3, 2, 1)

    def ship(s: dict[str, Any]) -> httpx2.Response:
        return act(s, "ship", carrier="物流", tracking="A001")

    shipment = {"id": sale["id"], "tracking": "A001", "carrier": "物流"}

    def dispatch(items: list[dict[str, Any]]) -> httpx2.Response:
        return client.post(orders + "dispatch", headers=a, json={"items": items})

    assert dispatch([shipment, shipment]).status_code == 422
    assert (
        dispatch(
            [shipment, {**shipment, "id": str(uuid4()), "tracking": "X"}]
        ).status_code
        == 409
    )
    assert stock() == (3, 2, 1)
    assert dispatch([shipment]).is_success
    assert sold() == 2
    fees = {"fee_cents": 100, "shipping_cents": 250}
    row = act(
        sale, "fees", **fees, expenses={"creator": 200, "ads": 300}, payout=6500
    ).json()
    period = {
        "start": str(date.today() - timedelta(days=2)),
        "end": str(date.today() + timedelta(days=2)),
        "shop_id": shop["id"],
    }
    costs = client.get(orders + "report", headers=a, params=period).json()["totals"][
        "breakdown"
    ]
    assert costs["creator"] == 200 and costs["ads"] == 300
    assert row["expected_payout"] == 6800 and row["profit_cny"] == 3930
    assert act(sale, "fees", **fees, expenses={}).json()["profit_cny"] == 4730
    assert ship(sale).status_code == 409
    assert stock() == (1, 0, 1)
    shipped = listing()[0]["shipped_at"]
    corrected = act(sale, "correct", carrier="物流", tracking="B002").json()
    assert (
        client.get(
            orders, headers=a, params={"status": "unsettled7", "shop_id": shop["id"]}
        ).json()["count"]
        == 1
    )
    assert corrected["tracking"] == "B002" and corrected["shipped_at"] == shipped
    assert act(sale, "followup", reason="售后咨询").json()["status"] == "shipped"
    assert stock() == (1, 0, 1)
    assert act(sale, "deliver").is_success
    assert act(sale, "refund", reason="退款", refund_cents=1001).status_code == 422
    assert (
        act(sale, "refund", reason="退款", refund_cents=1000).json()["profit_cny"]
        == -2370
    )
    assert act(sale, "return", reason="退货").json()["profit_cny"] == -350
    assert act(sale, "return", reason="重复").status_code == 409
    assert stock() == (3, 0, 3)
    assert client.post(
        orders,
        headers=a,
        json={**body, "mode": "simulation", "orders": [{**order, "number": "sim"}]},
    ).is_success
    simulation = listing()[0]
    assert sold() == 0
    assert ship(simulation).is_success
    assert sold() == 0
    assert stock() == (3, 0, 3)
    assert act(simulation, "deliver").is_success
    assert act(simulation, "refund", reason="模拟退款", refund_cents=1000).is_success
    assert act(simulation, "return", reason="模拟退货").is_success
    assert stock() == (3, 0, 3)
    report = client.get(orders + "report", headers=a, params=period).json()
    assert report["totals"]["losses"] == 1 and report["totals"]["loss_amount"] == 350
    assert report["totals"]["orders"] == 1 and report["totals"]["profit"] == -350
    assert (
        client.get(orders + "report", headers=member, params=period).json()["totals"][
            "orders"
        ]
        == 0
    )
    assert client.delete(root + "/shops/" + shop["id"], headers=a).status_code == 409


def test_reader(client: TestClient, superuser_token_headers: dict[str, str]) -> None:
    email = uuid4().hex + "@example.org"
    password = uuid4().hex
    user = client.post(
        root + "/users/",
        headers=superuser_token_headers,
        json={"email": email, "password": password, "read_only": True},
    ).json()
    assert user["read_only"]
    token = client.post(
        root + "/login/access-token", data={"username": email, "password": password}
    ).json()["access_token"]
    h = {"Authorization": "Bearer " + token}
    assert client.get(orders, headers=h).status_code == 200
    assert (
        client.post(
            root + "/shops/",
            headers=h,
            json={"market": "PH", "name": "不允许", "shop_code": "EXAMPLE"},
        ).status_code
        == 403
    )
    assert (
        client.get(root + "/users/me", headers=h).headers["cache-control"] == "no-store"
    )
