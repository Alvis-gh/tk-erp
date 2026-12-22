"""Synthetic data only. No network fallback or user-supplied credentials."""

import hmac
import secrets
from typing import Any, Literal

import httpx
from pydantic import BaseModel

from app.tiktok import (
    ORDERS,
    PRODUCTS,
    SHOPS,
    Credentials,
    Market,
    Order,
    Product,
    Reader,
    Scenario,
    signature,
)

MARKETS = {
    "MY": ("MYR", "39.90"),
    "TH": ("THB", "299"),
    "VN": ("VND", "189000"),
    "PH": ("PHP", "499"),
    "SG": ("SGD", "12.90"),
    "ID": ("IDR", "135000"),
}


class Preview(BaseModel):
    mode: Literal["mock"] = "mock"
    shop_name: str
    market: Market
    pages: int
    retries: int
    products: list[Product]
    orders: list[Order]
    matched: list[str]


def mock_transport(
    creds: Credentials, market: Market, scenario: Scenario
) -> httpx.MockTransport:
    currency, amount = MARKETS[market]
    cipher = "demo-" + market
    products: list[dict[str, Any]] = [
        {
            "id": str(70001 + i),
            "title": title,
            "status": "ACTIVATE",
            "skus": [
                {
                    "id": str(80001 + i),
                    "seller_sku": sku,
                    "inventory": [{"warehouse_id": "101", "quantity": qty}],
                }
            ],
        }
        for i, (title, sku, qty) in enumerate(
            [("随行杯 · 海蓝", "DEMO-CUP-BLUE", 18), ("帆布包 · 米白", "DEMO-BAG", 0)]
        )
    ]
    orders = [
        {
            "id": str(90001 + i),
            "status": status,
            "payment": {"currency": currency, "total_amount": amount},
            "line_items": [
                {
                    "id": str(60001 + i),
                    "sku_id": str(80001 + i),
                    "product_id": product["id"],
                    "seller_sku": product["skus"][0]["seller_sku"],
                }
            ],
        }
        for i, (product, status) in enumerate(
            zip(products, ["AWAITING_SHIPMENT", "UNPAID"], strict=True)
        )
    ]
    throttled = False

    def handle(request: httpx.Request) -> httpx.Response:
        nonlocal throttled
        path = request.url.path
        params = dict(request.url.params)
        if (
            scenario == "expired"
            or request.headers.get("x-tts-access-token") != creds.token
        ):
            return httpx.Response(401)
        if params.get("app_key") != creds.key or not hmac.compare_digest(
            params.get("sign", ""),
            signature(creds.secret, path, params, request.content),
        ):
            return httpx.Response(403)
        if scenario == "throttled" and not throttled:
            throttled = True
            return httpx.Response(429, headers={"Retry-After": "0"})

        def ok(data: object) -> httpx.Response:
            return httpx.Response(
                200,
                json={
                    "code": 0,
                    "message": "Success",
                    "request_id": "demo",
                    "data": data,
                },
            )

        if path == SHOPS and request.method == "GET":
            return ok(
                {
                    "shops": [
                        {
                            "id": "10001",
                            "name": market + " 模拟店",
                            "region": market,
                            "cipher": cipher,
                        }
                    ]
                }
            )
        if params.get("shop_cipher") != cipher:
            return httpx.Response(403)
        if path in {PRODUCTS, ORDERS} and request.method == "POST":
            key, rows = (
                ("products", products) if path == PRODUCTS else ("orders", orders)
            )
            token = params.get("page_token", "")
            if token not in ("", "next+/="):
                return httpx.Response(400)
            start = 1 if token else 0
            end = start + int(params["page_size"])
            return ok(
                {
                    key: rows[start:end],
                    "total_count": len(rows),
                    "next_page_token": "next+/="
                    if end < len(rows) or scenario == "repeat_cursor"
                    else "",
                }
            )
        for product in products:
            if (
                path == f"/product/202309/products/{product['id']}"
                and request.method == "GET"
            ):
                return ok(product)
        return httpx.Response(404)

    return httpx.MockTransport(handle)


def simulate(market: Market, scenario: Scenario) -> Preview:
    creds = Credentials("demo", secrets.token_hex(24), secrets.token_hex(24))
    with httpx.Client(
        base_url="https://tiktok.invalid",
        transport=mock_transport(creds, market, scenario),
        trust_env=False,
    ) as client:
        reader = Reader(client, creds, page_size=1)
        shop = reader.shops()[0]
        products = reader.products(shop.cipher)
        orders = reader.orders(shop.cipher)
        return Preview(
            shop_name=shop.name,
            market=market,
            pages=reader.pages,
            retries=reader.retries,
            products=products,
            orders=orders,
            matched=[],
        )
