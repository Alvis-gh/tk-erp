from uuid import uuid4

import httpx2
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


def test_private_drafts_and_gallery(
    client: TestClient,
    normal_user_token_headers: dict[str, str],
    superuser_token_headers: dict[str, str],
) -> None:
    member = normal_user_token_headers
    admin = superuser_token_headers
    root = f"{settings.API_V1_STR}/products/"
    drafts = root + "drafts"
    code = uuid4().hex
    payload = {
        "name": "风衣",
        "category": "服装",
        "description": "**棉质**",
        "variants": [
            {"code": code, "spec": "", "cost": "", "weight": "", "image_ref": "new-1"}
        ],
        "images": ["/9j/2Q==", "/9j/2Q=="],
    }
    first = client.post(drafts, headers=member, json=payload).json()
    url = f"{drafts}/{first['id']}"
    ref = {"id": first["id"], "revision": first["revision"]}
    params = {"revision": ref["revision"]}
    assert client.get(url, headers=admin, params=params).status_code == 404
    assert client.delete(url, headers=admin, params=params).status_code == 404
    assert client.get(url, headers=member, params=params).json() == {
        **payload,
        "brand": "",
        "tags": "",
        "attributes": "",
    }
    newer = client.post(drafts, headers=member, json=dict(payload, draft=ref)).json()
    assert (
        client.post(drafts, headers=member, json=dict(payload, draft=ref)).status_code
        == 409
    )
    ref["revision"] = newer["revision"]
    body = dict(
        payload,
        draft=ref,
        description="**棉质**\n![图片](photo:new-0)",
        variants=[
            {
                "image_ref": "new-1",
                "code": code,
                "spec": "M",
                "cost_cents": 5000,
                "weight_g": 150,
            }
        ],
    )
    assert (
        client.post(root, headers=member, json=dict(body, images=["bad"])).status_code
        == 422
    )
    product = client.post(root, headers=member, json=body).json()
    assert product["description"].startswith(payload["description"])
    assert client.post(root, headers=member, json=body).status_code == 404
    path = root + product["id"]
    images = client.get(
        f"{settings.API_V1_STR}/studio/gallery/{product['id']}", headers=member
    ).json()
    ids = [x["id"] for x in images]
    assert len(ids) == 2
    assert product["variants"][0]["image_ref"] == ids[1]
    assert ids[0] in product["description"]
    for image in ids:
        assert (
            client.delete(
                f"{settings.API_V1_STR}/studio/gallery/{image}", headers=member
            ).status_code
            == 409
        )
    assert client.post(
        root + "batch-specs",
        headers=member,
        json={"ids": [product["id"]], "weight_g": 200, "brand": "Test", "tags": "Demo"},
    ).is_success
    updated = client.get(root, headers=member, params={"q": code}).json()["data"][0]
    assert updated["brand"] == "Test" and updated["tags"] == "Demo"
    assert updated["variants"][0]["weight_g"] == 200
    assert (
        client.put(path + "/gallery", headers=member, json=ids[:1]).status_code == 409
    )
    assert (
        client.put(path + "/gallery", headers=member, json=ids[::-1]).status_code == 200
    )
    assert (
        client.get(root, headers=member, params={"q": code}).json()["data"][0][
            "cover_id"
        ]
        == ids[1]
    )
    assert client.delete(path, headers=member).status_code == 200


def test_catalog_workbook(
    client: TestClient, normal_user_token_headers: dict[str, str]
) -> None:
    from io import BytesIO

    from openpyxl import load_workbook

    root = f"{settings.API_V1_STR}/products/"
    headers = normal_user_token_headers
    book = load_workbook(
        BytesIO(client.get(root + "template", headers=headers).content)
    )
    book.active.append(["旅行杯", None, "0008", "白色", 12.5, 100])

    def upload() -> httpx2.Response:
        out = BytesIO()
        book.save(out)
        return client.post(
            root + "preview",
            headers=headers,
            files={"file": ("test.xlsx", out.getvalue())},
        )

    assert upload().json().endswith("旅行杯\t\t0008\t白色\t12.5\t100")
    book.active["E2"] = "=1+1"
    assert upload().status_code == 422


def test_catalog_metadata(
    client: TestClient, normal_user_token_headers: dict[str, str]
) -> None:
    path = f"{settings.API_V1_STR}/products/"
    headers = normal_user_token_headers
    code = uuid4().hex
    body = {
        "name": "杯子",
        "category": "家居 / 餐具",
        "variants": [{"code": code, "spec": "蓝", "weight_g": 240, "cost_cents": 1000}],
    }
    p = client.post(
        path,
        headers=headers,
        json={
            **body,
            "brand": "品牌" + code,
            "tags": "标签" + code,
            "attributes": "材质 陶瓷",
        },
    ).json()
    assert p["category"] == "家居/餐具"
    for key in ("brand", "tags"):
        assert client.get(
            path, headers=headers, params={"category": "家居", "q": p[key]}
        ).json()["data"] == [p]
    assert (
        client.put(path + p["id"], headers=headers, json=body).json()["attributes"]
        == "材质 陶瓷"
    )
    assert client.delete(path + p["id"], headers=headers).is_success
