"""Synthetic data only. No network fallback or user-supplied credentials."""

import hmac
import json
import secrets
import time
from typing import Any, Literal

import httpx
from pydantic import BaseModel, ConfigDict, Field

from app.tiktok import (
    ORDERS,
    PRODUCTS,
    SHOPS,
    Credentials,
    Market,
    Order,
    PlatformError,
    Product,
    Reader,
    Scenario,
    signature,
)
from app.tiktok_flow import Authorization, Inbox, Tokens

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
    creds: Credentials,
    market: Market,
    scenario: Scenario,
    *,
    wrong_warehouse: bool = False,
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
    created: dict[str, Any] = {}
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
        if path == "/product/202309/products" and request.method == "POST":
            payload = json.loads(request.content)
            if (
                created
                or payload.get("save_mode") != "LISTING"
                or not payload.get("main_images")
                or not payload.get("category_id")
            ):
                return httpx.Response(400)
            sku = payload["skus"][0]
            if sku["price"]["currency"] != currency:
                return httpx.Response(400)
            created.update(
                id="70003",
                title=payload["title"],
                status="PENDING",
                skus=[{**sku, "id": "80003"}],
            )
            products.append(created)
            return ok(
                {
                    "product_id": created["id"],
                    "skus": [{"id": "80003", "seller_sku": sku["seller_sku"]}],
                }
            )
        if (
            created
            and path == "/product/202309/products/70003/inventory/update"
            and request.method == "POST"
        ):
            update = json.loads(request.content)["skus"][0]
            stock = update["inventory"][0]
            if (
                update["id"] != "80003"
                or stock["warehouse_id"] != "101"
                or stock["quantity"] < 0
            ):
                return httpx.Response(400)
            if wrong_warehouse:
                stock["warehouse_id"] = "102"
            created["skus"][0]["inventory"] = [stock]
            return ok({})
        if path in {PRODUCTS, ORDERS} and request.method == "POST":
            key, rows = (
                ("products", products) if path == PRODUCTS else ("orders", orders)
            )
            token = params.get("page_token", "")
            offsets = {"": 0, **{f"next{i}+/=": i for i in range(1, len(rows))}}
            if token not in offsets:
                return httpx.Response(400)
            start = offsets[token]
            end = start + int(params["page_size"])
            cursor = f"next{end}+/=" if end < len(rows) else ""
            if scenario == "repeat_cursor":
                cursor = "next1+/="
            return ok(
                {
                    key: rows[start:end],
                    "total_count": len(rows),
                    "next_page_token": cursor,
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


class Exercise(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    market: Market
    title: str = Field(min_length=1, max_length=150)
    sku: str = Field(pattern=r"^[A-Za-z0-9_-]{1,64}$")
    initial: int = Field(ge=0, le=999999, strict=True)
    target: int = Field(ge=0, le=999999, strict=True)
    fault: Literal[
        "none", "state", "expired_refresh", "bad_signature", "wrong_warehouse"
    ] = "none"


class Outcome(BaseModel):
    mode: Literal["mock"] = "mock"
    shop: str
    refreshed: bool
    product: Product
    initial: int
    deliveries: list[str]
    order_id: str
    order_status: str


def authorize(fault: str) -> Credentials:
    key = "demo"
    secret = secrets.token_hex(24)
    code = secrets.token_urlsafe(24)
    refresh = secrets.token_urlsafe(24)
    now = int(time.time())

    def exchange(path: str, params: dict[str, str]) -> Tokens:
        # Local stand-in for the token server. Never put grant values into access logs.
        if path == "/api/v2/token/get" and params == {
            "grant_type": "authorized_code",
            "auth_code": code,
        }:
            expiry = now + 60
        elif path == "/api/v2/token/refresh" and params == {
            "grant_type": "refresh_token",
            "refresh_token": refresh,
        }:
            expiry = now + 7200
        else:
            raise PlatformError("授权请求参数错误")
        return Tokens.model_validate(
            {
                "access_token": secrets.token_urlsafe(24),
                "refresh_token": refresh
                if expiry == now + 60
                else secrets.token_urlsafe(24),
                "access_token_expire_in": expiry,
                "refresh_token_expire_in": now
                + (60 if fault == "expired_refresh" else 86400),
            }
        )

    flow = Authorization(exchange)
    flow.callback("mismatch" if fault == "state" else flow.state, code)
    first = flow.access(now)
    renewed = flow.access(now + 61)
    if first == renewed:
        raise PlatformError("模拟续期未生效")
    return Credentials(key, secret, renewed)


def verify_listing(
    product: Product,
    product_id: str,
    sku_id: str,
    body: Exercise,
    expected: int,
    stage: str,
) -> None:
    # This exercise creates exactly one SKU with a single warehouse allocation.
    if (
        product.id != product_id
        or product.title != body.title
        or len(product.skus) != 1
    ):
        raise PlatformError(stage + "回读不一致：商品或规格不匹配")
    sku = product.skus[0]
    if sku.id != sku_id or sku.seller_sku != body.sku:
        raise PlatformError(stage + "回读不一致：SKU 不匹配")
    if len(sku.inventory) != 1 or sku.inventory[0].warehouse_id != "101":
        raise PlatformError(stage + "回读不一致：仓库不匹配")
    if sku.inventory[0].quantity != expected:
        raise PlatformError(stage + "回读不一致：数量不匹配")


def exercise(body: Exercise) -> Outcome:
    creds = authorize(body.fault)
    currency, amount = MARKETS[body.market]
    with httpx.Client(
        base_url="https://tiktok.invalid",
        transport=mock_transport(
            creds,
            body.market,
            "normal",
            wrong_warehouse=body.fault == "wrong_warehouse",
        ),
        trust_env=False,
    ) as client:
        reader = Reader(client, creds)
        shop = reader.shops()[0]
        params = {"shop_cipher": shop.cipher}
        base = "/product/202309/products"
        created = reader.request(
            base,
            params,
            {
                "save_mode": "LISTING",
                "title": body.title,
                "description": "<p>Offline demo</p>",
                "category_id": "100001",
                "main_images": [{"uri": "mock-image"}],
                "skus": [
                    {
                        "seller_sku": body.sku,
                        "price": {"currency": currency, "amount": amount},
                        "inventory": [
                            {"warehouse_id": "101", "quantity": body.initial}
                        ],
                    }
                ],
            },
        )
        product_id = created.get("product_id")
        refs = created.get("skus")
        if (
            not isinstance(product_id, str)
            or not product_id.isdecimal()
            or not isinstance(refs, list)
            or len(refs) != 1
            or not isinstance(refs[0], dict)
            or refs[0].get("seller_sku") != body.sku
        ):
            raise PlatformError("刊登响应缺少匹配的商品或 SKU")
        sku_id = refs[0].get("id")
        if not isinstance(sku_id, str) or not sku_id.isdecimal():
            raise PlatformError("刊登响应缺少 SKU 编号")
        path = base + "/" + product_id
        before = Product.model_validate(reader.request(path, params))
        verify_listing(before, product_id, sku_id, body, body.initial, "刊登")
        sku = before.skus[0]
        reader.request(
            path + "/inventory/update",
            params,
            {
                "skus": [
                    {
                        "id": sku.id,
                        "inventory": [{"warehouse_id": "101", "quantity": body.target}],
                    }
                ]
            },
        )
        after = Product.model_validate(reader.request(path, params))
        verify_listing(after, product_id, sku_id, body, body.target, "库存")

        inbox = Inbox(shop.id, creds.key, creds.secret)
        now = int(time.time())
        deliveries: list[str] = []
        for notification, offset, status in [
            ("301", 0, "AWAITING_SHIPMENT"),
            ("301", 0, "AWAITING_SHIPMENT"),
            ("300", -1, "UNPAID"),
        ]:
            raw = json.dumps(
                {
                    "type": 1,
                    "shop_id": shop.id,
                    "tts_notification_id": notification,
                    "timestamp": now + offset,
                    "data": {
                        "order_id": "90001",
                        "order_status": status,
                        "update_time": now + offset,
                    },
                },
                separators=(",", ":"),
            ).encode()
            signed = hmac.digest(
                creds.secret.encode(), creds.key.encode() + raw, "sha256"
            ).hex()
            deliveries.append(
                inbox.receive(
                    raw + b" " if body.fault == "bad_signature" else raw, signed
                )
            )
        order = inbox.orders["90001"]
        return Outcome(
            shop=shop.name,
            refreshed=True,
            product=after,
            initial=sku.inventory[0].quantity,
            deliveries=deliveries,
            order_id=order.order_id,
            order_status=order.order_status,
        )
