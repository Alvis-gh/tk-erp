from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from fastapi.testclient import TestClient

from app.core.config import settings

base = f"{settings.API_V1_STR}/purchases/"
products = f"{settings.API_V1_STR}/products/"


def test_receipt(
    client: TestClient,
    normal_user_token_headers: dict[str, str],
    superuser_token_headers: dict[str, str],
) -> None:
    member = normal_user_token_headers
    admin = superuser_token_headers
    name = uuid4().hex
    sku = {"code": name, "spec": "500ml", "weight_g": 120, "cost_cents": 170}
    product = {"name": "水杯", "variants": [sku, {**sku, "code": name + "-B"}]}
    p = client.post(products, headers=admin, json=product).json()
    supplier = client.post(
        base + "suppliers", headers=admin, json={"name": name}
    ).json()
    assert (
        client.post(base + "suppliers", headers=admin, json={"name": name}).status_code
        == 409
    )
    assert supplier["id"] not in client.get(base + "suppliers", headers=member).text
    assert p["variants"][0]["id"] not in client.get(base + "skus", headers=member).text
    lines = [
        {"variant_id": v["id"], "quantity": i + 3, "price_cents": 190}
        for i, v in enumerate(p["variants"])
    ]
    body = {"supplier_id": supplier["id"], "lines": lines}
    assert client.post(base, headers=member, json=body).status_code == 404
    for invalid in (
        [],
        [lines[0], lines[0]],
        [{**lines[0], "quantity": 0}],
        [{**lines[0], "variant_id": str(uuid4())}],
    ):
        assert (
            client.post(
                base, headers=admin, json={**body, "lines": invalid}
            ).status_code
            == 422
        )
    order = client.post(base, headers=admin, json=body).json()
    target = base + order["id"]
    assert client.get(base, headers=member, params={"q": name}).json()["count"] == 0
    assert client.post(target + "/receive", headers=member).status_code == 404

    def stock() -> list[int]:
        row = client.get(products, headers=admin, params={"q": name}).json()["data"][0]
        return [v["stock"] for v in row["variants"]]

    assert stock() == [0, 0]
    assert client.delete(products + p["id"], headers=admin).status_code == 409
    assert (
        client.delete(base + "suppliers/" + supplier["id"], headers=admin).status_code
        == 409
    )
    assert client.put(
        products + p["id"], headers=admin, json={**product, "name": "新名称"}
    ).is_success
    with ThreadPoolExecutor(2) as pool:
        codes = list(
            pool.map(
                lambda _: client.post(target + "/receive", headers=admin).status_code,
                range(2),
            )
        )
    assert sorted(codes) == [200, 409]
    assert stock() == [3, 4]
    assert client.post(target + "/cancel", headers=admin).status_code == 409
    history = client.get(
        base, headers=admin, params={"q": order["id"][:8], "status": "received"}
    ).json()
    assert history["data"][0]["lines"][0]["product_name"] == "水杯"
    assert history["data"][0]["lines"][0]["price_cents"] == 190
    other = client.post(base, headers=admin, json=body).json()
    assert client.post(base + other["id"] + "/cancel", headers=admin).is_success
    assert (
        client.post(base + other["id"] + "/receive", headers=admin).status_code == 409
    )
    assert stock() == [3, 4]
