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


def test_offline_exercise(
    client: TestClient,
    normal_user_token_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def block_network(*_args: Any, **_kwargs: Any) -> None:
        pytest.fail("unexpected external transport")

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", block_network)
    endpoint = api + "/shops/tiktok/exercise"
    body = {
        "market": "MY",
        "title": "模拟测试杯",
        "sku": "CUP-1",
        "initial": 8,
        "target": 0,
    }
    headers = normal_user_token_headers
    assert client.post(endpoint, json=body).status_code == 401
    for market in ("MY", "TH", "SG", "PH", "VN", "ID"):
        result = client.post(endpoint, headers=headers, json={**body, "market": market})
        assert result.status_code == 200
        data = result.json()
        assert data["shop"] == market + " 模拟店"
        assert data["deliveries"] == ["accepted", "duplicate", "stale"]
        assert data["order_status"] == "AWAITING_SHIPMENT"
        assert data["initial"] == 8 and data["refreshed"]
        assert data["product"]["skus"][0]["inventory"] == [
            {"warehouse_id": "101", "quantity": 0}
        ]
        assert not any(
            key in result.text for key in ("token", "secret", "cipher", "auth_code")
        )
    for fault, msg in [
        ("state", "回调"),
        ("expired_refresh", "过期"),
        ("bad_signature", "签名"),
    ]:
        result = client.post(endpoint, headers=headers, json={**body, "fault": fault})
        assert result.status_code == 502 and msg in result.json()["detail"]
    invalid_inputs: list[dict[str, object]] = [
        {"target": -1},
        {"initial": 1.5},
        {"sku": " "},
        {"title": "  "},
        {"host": "https://test.invalid"},
    ]
    for bad in invalid_inputs:
        assert (
            client.post(endpoint, headers=headers, json={**body, **bad}).status_code
            == 422
        )


def test_callback_consumed_and_refresh_rotated() -> None:
    from app.tiktok_flow import Authorization, Tokens

    calls = []

    def grant(path: str, params: dict[str, str]) -> Tokens:
        calls.append((path, params))
        n = len(calls)
        return Tokens.model_validate(
            {
                "access_token": f"a{n}",
                "refresh_token": f"r{n}",
                "access_token_expire_in": 10 * n,
                "refresh_token_expire_in": 50,
            }
        )

    flow = Authorization(grant)
    state = flow.state
    flow.callback(state, "one-use")
    with pytest.raises(PlatformError):
        flow.callback(state, "one-use")
    assert flow.access(9) == "a1"
    assert flow.access(10) == "a2"
    assert flow.access(20) == "a3"
    assert calls[-1] == (
        "/api/v2/token/refresh",
        {"grant_type": "refresh_token", "refresh_token": "r2"},
    )
    with pytest.raises(PlatformError):
        flow.access(50)
    assert len(calls) == 3


def test_raw_notification_binding() -> None:
    from app.tiktok_flow import Inbox

    raw = b'{"type":1,"shop_id":"1","tts_notification_id":"10","timestamp":100,"data":{"order_id":"2","order_status":"UNPAID","update_time":100}}'
    signed = hmac.digest(b"local", b"key" + raw, "sha256").hex()
    inbox = Inbox("1", "key", "local")
    with pytest.raises(PlatformError):
        inbox.receive(b" " + raw, signed)
    with pytest.raises(PlatformError):
        Inbox("2", "key", "local").receive(raw, signed)
    assert inbox.receive(raw, signed) == "accepted"
    assert inbox.receive(raw, signed) == "duplicate"


def test_no_automatic_listing_replay() -> None:
    attempts = 0

    def throttle(_request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        return httpx.Response(429, headers={"Retry-After": "0"})

    with httpx.Client(
        transport=httpx.MockTransport(throttle), base_url="https://test.invalid"
    ) as client:
        with pytest.raises(PlatformError):
            Reader(client, Credentials("a", "b", "c")).request(
                "/product/202309/products", {}, {"save_mode": "LISTING"}
            )
    assert attempts == 1


@pytest.mark.parametrize(
    "field", ["product", "sku", "seller", "warehouse", "quantity", "duplicate"]
)
def test_readback_identity(monkeypatch: pytest.MonkeyPatch, field: str) -> None:
    from app.tiktok_mock import Exercise, exercise

    request = Reader.request

    def altered(
        self: Reader,
        path: str,
        query: dict[str, str],
        payload: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        data = request(self, path, query, payload)
        if path.endswith("/70003") and data["skus"][0]["inventory"][0]["quantity"] == 9:
            sku = data["skus"][0]
            if field == "product":
                data["id"] = "70004"
            elif field == "sku":
                sku["id"] = "80004"
            elif field == "seller":
                sku["seller_sku"] = "OTHER"
            elif field == "warehouse":
                sku["inventory"][0]["warehouse_id"] = "102"
            elif field == "quantity":
                sku["inventory"][0]["quantity"] = 10
            else:
                sku["inventory"] *= 2
        return data

    monkeypatch.setattr(Reader, "request", altered)
    with pytest.raises(PlatformError, match="库存回读"):
        exercise(Exercise(market="SG", title="Mug", sku="CUP", initial=3, target=9))


def test_bad_refresh_does_not_replace_grant() -> None:
    from app.tiktok_flow import Authorization, Tokens

    def grant(_path: str, params: dict[str, str]) -> Tokens:
        initial = "auth_code" in params
        return Tokens.model_validate(
            {
                "access_token": "a",
                "refresh_token": "valid" if initial else "invalid",
                "access_token_expire_in": 10,
                "refresh_token_expire_in": 50,
            }
        )

    auth = Authorization(grant)
    auth.callback(auth.state, "code")
    original = auth.tokens
    with pytest.raises(PlatformError):
        auth.access(10)
    assert auth.tokens is original


def test_same_second_conflict() -> None:
    from app.tiktok_flow import Inbox

    inbox = Inbox("1", "key", "local")

    def send(raw: bytes) -> str:
        return inbox.receive(raw, hmac.digest(b"local", b"key" + raw, "sha256").hex())

    raw = b'{"type":1,"shop_id":"1","tts_notification_id":"10","timestamp":100,"data":{"order_id":"2","order_status":"UNPAID","update_time":100}}'
    assert send(raw) == "accepted"
    with pytest.raises(PlatformError, match="状态冲突"):
        send(raw.replace(b'"10"', b'"11"').replace(b"UNPAID", b"AWAITING_SHIPMENT"))
    assert inbox.orders["2"].order_status == "UNPAID"


def test_created_listing_visible_across_pages() -> None:
    from app.tiktok_mock import mock_transport

    creds = Credentials("demo", "test", "local")
    with httpx.Client(
        transport=mock_transport(creds, "MY", "normal"), base_url="https://test.invalid"
    ) as client:
        reader = Reader(client, creds, page_size=1)
        cipher = reader.shops()[0].cipher
        created = reader.request(
            "/product/202309/products",
            {"shop_cipher": cipher},
            {
                "save_mode": "LISTING",
                "title": "Demo",
                "main_images": [{"uri": "demo"}],
                "category_id": "1",
                "skus": [
                    {
                        "seller_sku": "CUP",
                        "price": {"currency": "MYR", "amount": "2"},
                        "inventory": [{"warehouse_id": "101", "quantity": 3}],
                    }
                ],
            },
        )
        assert [p.id for p in reader.products(cipher)] == [
            "70001",
            "70002",
            created["product_id"],
        ]
