from typing import Any
from uuid import uuid4

import httpx
import httpx2
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings

root = settings.API_V1_STR
base = root + "/studio"


def test_workspace(
    client: TestClient,
    superuser_token_headers: dict[str, str],
    normal_user_token_headers: dict[str, str],
) -> None:
    a = superuser_token_headers
    b = normal_user_token_headers
    url = base + "/entries"
    entry: dict[str, Any] = {
        "kind": "source",
        "title": uuid4().hex,
        "details": {"url": "https://example.org/item"},
    }
    assert (
        client.post(
            url, headers=a, json={**entry, "details": {"url": "javascript:void(0)"}}
        ).status_code
        == 422
    )
    k = client.post(url, headers=a, json=entry).json()["id"]
    assert client.post(url, headers=b, json={**entry, "id": k}).status_code == 404
    assert client.delete(url + "/" + k, headers=b).status_code == 404
    assert (
        client.get(
            url, headers=b, params={"kind": "source", "q": entry["title"]}
        ).json()
        == []
    )
    assert (
        client.post(url, headers=a, json={**entry, "id": k, "title": "更新"}).json()[
            "title"
        ]
        == "更新"
    )
    assert client.delete(url + "/" + k, headers=a).is_success
    events = client.get(base + "/activity", headers=a).json()
    assert any(
        x["method"] == "DELETE" and "/studio/entries/" in x["route"] for x in events
    )
    assert entry["title"] not in str(events)


def test_product_batch(
    client: TestClient,
    superuser_token_headers: dict[str, str],
    normal_user_token_headers: dict[str, str],
) -> None:
    a = superuser_token_headers
    b = normal_user_token_headers
    code = uuid4().hex
    item = {
        "name": code,
        "variants": [{"code": code, "spec": "蓝", "cost_cents": 500, "weight_g": 30}],
    }

    def add(items: list[dict[str, Any]]) -> httpx2.Response:
        return client.post(base + "/import", headers=a, json={"products": items})

    assert add([item, item]).status_code == 409
    assert add([item]).is_success
    product = client.get(root + "/products/", params={"q": code}, headers=a).json()[
        "data"
    ][0]
    change = {"ids": [product["id"]], "category": "杯子"}
    assert client.post(base + "/category", headers=b, json=change).status_code == 404
    assert client.post(base + "/category", headers=a, json=change).is_success
    url = base + "/gallery/" + product["id"]
    assert client.post(url, headers=a, json={"data": "abcd"}).status_code == 422
    assert client.get(url, headers=b).status_code == 404


def test_module_restriction(
    client: TestClient, superuser_token_headers: dict[str, str]
) -> None:
    email = uuid4().hex + "@example.org"
    password = uuid4().hex
    user = client.post(
        root + "/users/",
        headers=superuser_token_headers,
        json={
            "email": email,
            "password": password,
            "locked_modules": ["products", "orders"],
        },
    ).json()
    token = client.post(
        root + "/login/access-token", data={"username": email, "password": password}
    ).json()["access_token"]
    h = {"Authorization": "Bearer " + token}
    assert client.get(root + "/products/", headers=h).is_success
    for path in (
        "/products/",
        "/studio/import",
        "/studio/category",
        "/studio/gallery/" + str(uuid4()),
        "/orders/dispatch",
        "/orders/lab/MY",
        "/products/batch-specs",
    ):
        assert client.post(root + path, headers=h, json={}).status_code == 403
    assert client.post(
        base + "/entries",
        headers=h,
        json={"kind": "sample", "title": "寄样", "details": {}},
    ).is_success
    assert client.patch(
        root + "/users/" + user["id"],
        headers=superuser_token_headers,
        json={"full_name": "更新"},
    ).json()["locked_modules"] == ["products", "orders"]


def test_composer(
    normal_user_token_headers: dict[str, str],
    client: TestClient,
    superuser_token_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    body = {"mode": "翻译原文", "text": "茶杯", "language": "英语"}

    def send() -> httpx2.Response:
        return client.post(
            base + "/compose", headers=superuser_token_headers, json=body
        )

    monkeypatch.delenv("TK_AI_KEY", raising=False)
    assert send().status_code == 503
    monkeypatch.setenv("TK_AI_KEY", uuid4().hex)
    monkeypatch.setenv("TK_AI_ENDPOINT", "https://example.org/compose")
    monkeypatch.setenv("TK_AI_MODEL", "unit-test")

    def respond(url: str, **kwargs: Any) -> httpx.Response:
        assert kwargs["json"]["messages"][1]["content"] == "茶杯"
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"choices": [{"message": {"content": "Tea cup"}}]},
        )

    monkeypatch.setattr(httpx, "post", respond)
    for mode in ("翻译原文", "提炼三条卖点", "润色标题"):
        body["mode"] = mode
        assert send().json() == {"message": "Tea cup"}

    path = base + "/ai-settings"
    assert (
        client.put(
            path,
            headers=normal_user_token_headers,
            json={"enabled": False, "model": "unit-test"},
        ).status_code
        == 403
    )
    assert (
        client.put(
            path,
            headers=superuser_token_headers,
            json={"enabled": True, "model": "unknown"},
        ).status_code
        == 422
    )
    assert client.put(
        path,
        headers=superuser_token_headers,
        json={"enabled": False, "model": "unit-test"},
    ).is_success
    assert send().status_code == 503
    assert client.put(
        path,
        headers=superuser_token_headers,
        json={"enabled": True, "model": "unit-test"},
    ).is_success


def test_assets(
    client: TestClient,
    superuser_token_headers: dict[str, str],
    normal_user_token_headers: dict[str, str],
) -> None:
    url = base + "/entries"
    a, b = superuser_token_headers, normal_user_token_headers
    payload = {
        "kind": "asset",
        "title": uuid4().hex,
        "details": {"image": "broken", "folder": "cups"},
    }
    assert client.post(url, headers=a, json=payload).status_code == 422
    entry = client.post(
        url,
        headers=a,
        json={**payload, "details": {"folder": "cups", "image": "/9j//9k="}},
    ).json()
    assert entry["details"]["image"] == "/9j//9k="
    params = {"kind": "asset", "q": entry["title"]}
    assert client.get(url, headers=b, params=params).json() == []
    assert client.delete(url + "/" + entry["id"], headers=b).status_code == 404
    assert client.delete(url + "/" + entry["id"], headers=a).is_success


def test_batch_rollback(
    client: TestClient, normal_user_token_headers: dict[str, str]
) -> None:
    url = base + "/entries"
    a = normal_user_token_headers
    row: dict[str, Any] = {
        "title": uuid4().hex,
        "kind": "market_draft",
        "details": {"market": "THB"},
    }
    assert (
        client.post(
            url + "/batch", headers=a, json=[row, {**row, "title": " "}]
        ).status_code
        == 422
    )
    assert (
        client.get(
            url, headers=a, params={"kind": "market_draft", "q": row["title"]}
        ).json()
        == []
    )
