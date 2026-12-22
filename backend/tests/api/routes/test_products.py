from uuid import uuid4

from fastapi.testclient import TestClient

from app.core.config import settings


def test_catalog(
    client: TestClient,
    normal_user_token_headers: dict[str, str],
    superuser_token_headers: dict[str, str],
) -> None:
    path = f"{settings.API_V1_STR}/products/"
    member = normal_user_token_headers
    admin = superuser_token_headers
    code = uuid4().hex
    sku = {"code": code, "spec": "海蓝 / M", "cost_cents": 1299, "weight_g": 350}
    body = {"name": " 运动外套 ", "category": "服装", "variants": [sku]}
    assert client.get(path).status_code == 401
    for variants in (
        [],
        [sku, dict(sku, code=" " + code.upper())],
        [dict(sku, cost_cents=-1)],
        [dict(sku, code=" ")],
        [dict(sku, weight_g=2.5)],
    ):
        assert (
            client.post(
                path, headers=member, json=dict(body, variants=variants)
            ).status_code
            == 422
        )
    product = client.post(path, headers=member, json=body).json()
    assert product["name"] == "运动外套"
    target = path + product["id"]
    assert client.post(path, headers=member, json=body).status_code == 409
    other = client.post(path, headers=admin, json=body).json()
    hidden = path + other["id"]
    assert client.put(hidden, headers=member, json=body).status_code == 404
    assert client.delete(hidden, headers=member).status_code == 404
    result = client.get(path, headers=member, params={"q": code}).json()
    assert result["data"] == [product] and result["sku_count"] == 1
    assert result["counts"] == {
        "all": 1,
        "stocked": 0,
        "empty": 1,
        "multiple": 0,
        "missing": 1,
    }
    assert (
        client.get(path, headers=member, params={"q": code, "category": "其他"}).json()[
            "count"
        ]
        == 0
    )
    assert (
        client.get(path, headers=admin, params={"q": code, "limit": 1}).json()["count"]
        == 2
    )
    changed = client.put(
        target,
        headers=admin,
        json=dict(
            body, variants=[dict(sku, cost_cents=100), dict(sku, code=code + "-L")]
        ),
    ).json()
    assert changed["variants"][0]["id"] == product["variants"][0]["id"]
    assert changed["variants"][0]["cost_cents"] == 100
    assert len(changed["variants"]) == 2
    assert client.delete(target, headers=member).is_success
    assert client.delete(hidden, headers=admin).is_success
