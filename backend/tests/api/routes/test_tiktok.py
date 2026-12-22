import hmac
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, func, select

from app.core.config import settings
from app.models import Product, Sale, Shop, StockEntry
from app.tiktok import Credentials, PlatformError, Reader, signature

api = settings.API_V1_STR
url = api + "/shops/tiktok/preview"


def test_signed_json(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.tiktok.time.time", lambda: 1720000000)

    def check(req: httpx.Request) -> httpx.Response:
        assert req.method == "POST"
        assert req.headers["x-tts-access-token"] == "test-access"
        assert req.url.path == "/order/202309/orders/search"
        assert req.content == b'{"order_status":"UNPAID"}'
        expected = hmac.digest(
            b"fixture",
            b'fixture/order/202309/orders/searchapp_keytest-keypage_size1page_token+/=shop_ciphertest-shoptimestamp1720000000{"order_status":"UNPAID"}fixture',
            "sha256",
        ).hex()
        assert req.url.params["sign"] == expected
        assert (
            signature(
                "fixture",
                req.url.path,
                {**dict(req.url.params), "access_token": "skip"},
                req.content,
            )
            == expected
        )
        return httpx.Response(200, json={"code": 0, "data": {"orders": []}})

    with httpx.Client(
        transport=httpx.MockTransport(check), base_url="https://test.invalid"
    ) as client:
        reader = Reader(client, Credentials("test-key", "fixture", "test-access"))
        assert reader.request(
            "/order/202309/orders/search",
            {"shop_cipher": "test-shop", "page_size": "1", "page_token": "+/="},
            {"order_status": "UNPAID"},
        ) == {"orders": []}


def test_platform_error() -> None:
    def fail(_: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"code": 123, "message": "private", "data": {}})

    with httpx.Client(
        transport=httpx.MockTransport(fail), base_url="https://test.invalid"
    ) as client:
        with pytest.raises(PlatformError, match="123") as err:
            Reader(client, Credentials("a", "b", "c")).shops()
        assert "private" not in str(err.value)


def test_preview(
    client: TestClient,
    normal_user_token_headers: dict[str, str],
    superuser_token_headers: dict[str, str],
    db: Session,
) -> None:
    a, b = normal_user_token_headers, superuser_token_headers
    assert client.get(url).status_code == 401
    assert client.get(url, params={"market": "XX"}, headers=a).status_code == 422
    product = client.post(
        api + "/products/",
        headers=a,
        json={
            "name": "测试杯",
            "variants": [
                {
                    "spec": "海蓝",
                    "code": "DEMO-CUP-BLUE",
                    "cost_cents": 300,
                    "weight_g": 180,
                }
            ],
        },
    ).json()

    def counts() -> list[Any]:
        return [
            db.exec(select(func.count()).select_from(model)).one()
            for model in (Sale, StockEntry, Product, Shop)
        ]

    before = counts()
    try:
        for market, currency in zip(
            ["MY", "TH", "PH", "VN", "ID", "SG"],
            ["MYR", "THB", "PHP", "VND", "IDR", "SGD"],
            strict=True,
        ):
            response = client.get(url, headers=a, params={"market": market})
            data = response.json()
            assert data["mode"] == "mock" and data["pages"] == 4
            assert len(data["products"]) == len(data["orders"]) == 2
            assert data["orders"][0]["payment"]["currency"] == currency
            assert data["matched"] == ["DEMO-CUP-BLUE"]
            assert "cipher" not in response.text and "token" not in response.text
        assert client.get(url, headers=b).json()["matched"] == []
        assert (
            client.get(url, headers=a, params={"scenario": "throttled"}).json()[
                "retries"
            ]
            == 1
        )
        for scenario in ("expired", "repeat_cursor"):
            assert (
                client.get(url, headers=a, params={"scenario": scenario}).status_code
                == 502
            )
        assert counts() == before
    finally:
        client.delete(api + "/products/" + product["id"], headers=a)
