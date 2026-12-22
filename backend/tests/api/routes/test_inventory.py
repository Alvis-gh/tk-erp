from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from fastapi.testclient import TestClient

from app.core.config import settings
from app.models import DEFAULT_WAREHOUSE

base = f"{settings.API_V1_STR}/inventory"
products = f"{settings.API_V1_STR}/products/"


def test_warehouse_ledger(
    client: TestClient,
    normal_user_token_headers: dict[str, str],
    superuser_token_headers: dict[str, str],
) -> None:
    admin = superuser_token_headers
    member = normal_user_token_headers
    name = uuid4().hex
    source = str(DEFAULT_WAREHOUSE)
    assert (
        client.post(
            base + "/warehouses", headers=member, json={"name": name}
        ).status_code
        == 403
    )
    dest = client.post(base + "/warehouses", headers=admin, json={"name": name}).json()[
        "id"
    ]
    assert (
        client.post(
            base + "/warehouses", headers=admin, json={"name": name}
        ).status_code
        == 409
    )
    assert client.post(
        base + "/warehouses",
        headers=admin,
        json={"name": "新" + name},
        params={"id": dest},
    ).is_success
    product = client.post(
        products,
        headers=admin,
        json={
            "name": name,
            "variants": [
                {"code": name, "spec": "白色", "cost_cents": 450, "weight_g": 150}
            ],
        },
    ).json()
    sku = product["variants"][0]["id"]

    def stock(w: str) -> dict:
        rows = client.get(f"{base}/{w}/stock", headers=admin).json()
        return next(v for v in rows if v["id"] == sku)

    location = f"{base}/{source}/location/{sku}"
    slot = {"zone": "A", "rack": "02", "bin_code": "16"}
    assert client.put(location, headers=member, json=slot).status_code == 404
    assert client.put(location, headers=admin, json={"rack": "02"}).status_code == 422
    assert client.put(location, headers=admin, json=slot).is_success
    assert stock(source)["bin_code"] == "16"
    assert stock(dest)["bin_code"] == ""

    def move(kind: str, quantity: int, expected: int, **extra: object) -> int:
        data = {
            "kind": kind,
            "quantity": quantity,
            "expected": expected,
            "warehouse_id": source,
            "variant_id": sku,
            "reference": str(uuid4()),
            **extra,
        }
        return client.post(base + "/movements", headers=admin, json=data).status_code

    assert sku not in client.get(f"{base}/{source}/stock", headers=member).text
    assert (
        client.put(
            f"{base}/{source}/minimum/{sku}?minimum=6", headers=member
        ).status_code
        == 404
    )
    assert client.put(
        f"{base}/{source}/minimum/{sku}?minimum=6", headers=admin
    ).is_success
    assert stock(source)["minimum"] == 6 and stock(dest)["minimum"] == 0
    ref = str(uuid4())
    assert move("in", 10, 0, reference=ref) == 200
    assert move("in", 10, 0, reference=ref) == 409
    assert move("out", 11, 10) == 409
    assert move("count", 1, 0) == 409
    assert move("transfer", 4, 10, destination_id=source) == 422
    assert move("transfer", 4, 10, destination_id=dest) == 200
    assert stock(source)["quantity"] == 6 and stock(dest)["quantity"] == 4
    with ThreadPoolExecutor(2) as pool:
        codes = list(pool.map(lambda _: move("out", 4, 6), range(2)))
    assert sorted(codes) == [200, 409]
    assert stock(source)["quantity"] == 2
    assert move("count", 0, 2) == 200
    assert stock(source)["quantity"] == 0
    assert (
        client.get(products, headers=admin, params={"q": name}).json()["data"][0][
            "variants"
        ][0]["stock"]
        == 4
    )

    def history(w: str, headers: dict[str, str]) -> list:
        return client.get(
            f"{base}/{w}/history", params={"q": name}, headers=headers
        ).json()["data"]

    assert not history(source, member)
    rows = history(source, admin)
    assert [row["delta"] for row in rows] == [-2, -4, -4, 10]
    assert history(dest, admin)[0]["reference"] == rows[2]["reference"]
    assert client.delete(products + product["id"], headers=admin).status_code == 409
