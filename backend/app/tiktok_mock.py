"""Synthetic data only. No network fallback or user-supplied credentials."""

import hmac
import json
import secrets
import time
from collections.abc import Callable
from typing import Any, Literal

import httpx
from pydantic import BaseModel, ConfigDict, Field, model_validator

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
    Sku,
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
    order_feed: list[dict[str, Any]] | None = None,
    operation: Callable[[str, dict[str, Any]], dict[str, Any]] | None = None,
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
    if order_feed is not None:
        orders = order_feed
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
        if (
            operation
            and request.method == "POST"
            and path.startswith(("/fulfillment/", "/return_refund/"))
        ):
            return ok(operation(path, json.loads(request.content)))
        if path == "/product/202309/products" and request.method == "POST":
            payload = json.loads(request.content)
            if (
                created
                or payload.get("save_mode") != "LISTING"
                or not payload.get("main_images")
                or not payload.get("category_id")
            ):
                return httpx.Response(400)
            rows = payload["skus"]
            if not rows or any(row["price"]["currency"] != currency for row in rows):
                return httpx.Response(400)
            skus = [{**row, "id": str(80003 + i)} for i, row in enumerate(rows)]
            # Deliberately return references in a different order than the submitted rows.
            created.update(
                id="70003", title=payload["title"], status="PENDING", skus=skus
            )
            products.append(created)
            return ok(
                {
                    "product_id": created["id"],
                    "skus": [
                        {"id": r["id"], "seller_sku": r["seller_sku"]}
                        for r in reversed(skus)
                    ],
                }
            )
        if (
            created
            and path == "/product/202309/products/70003/inventory/update"
            and request.method == "POST"
        ):
            updates = json.loads(request.content)["skus"]
            lookup = {sku["id"]: sku for sku in created["skus"]}
            if not updates or len({row["id"] for row in updates}) != len(updates):
                return httpx.Response(400)
            for update in updates:
                if update["id"] not in lookup or len(update["inventory"]) != 1:
                    return httpx.Response(400)
                stock = update["inventory"][0]
                if (
                    stock["warehouse_id"] != "101"
                    or type(stock["quantity"]) is not int
                    or stock["quantity"] < 0
                ):
                    return httpx.Response(400)
            for update in updates:
                lookup[update["id"]]["inventory"] = update["inventory"]
            if wrong_warehouse:
                lookup[updates[-1]["id"]]["inventory"][0]["warehouse_id"] = "102"
            created["skus"].reverse()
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


class ExerciseRow(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    spec: str = Field(default="默认款", min_length=1, max_length=60)
    sku: str = Field(pattern=r"^[A-Za-z0-9_-]{1,64}$")
    initial: int = Field(ge=0, le=999999, strict=True)
    target: int = Field(ge=0, le=999999, strict=True)


class Exercise(ExerciseRow):
    market: Market
    title: str = Field(min_length=1, max_length=150)
    additional: list[ExerciseRow] = Field(default_factory=list, max_length=19)

    @model_validator(mode="after")
    def check_rows(self) -> Exercise:
        rows = [self, *self.additional]
        if len({r.sku.casefold() for r in rows}) != len(rows) or len(
            {r.spec.casefold() for r in rows}
        ) != len(rows):
            raise ValueError("规格和 SKU 编码不能重复")
        return self

    fault: Literal[
        "none", "state", "expired_refresh", "bad_signature", "wrong_warehouse"
    ] = "none"


class VerifiedRow(BaseModel):
    sku: str
    spec: str
    platform_id: str
    initial: int
    actual: int


class Outcome(BaseModel):
    rows: list[VerifiedRow]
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


def listing_ids(
    created: dict[str, Any], rows: list[ExerciseRow]
) -> tuple[str, dict[str, str]]:
    product_id = created.get("product_id")
    refs = created.get("skus")
    if (
        not isinstance(product_id, str)
        or not product_id.isdecimal()
        or not isinstance(refs, list)
        or len(refs) != len(rows)
    ):
        raise PlatformError("刊登响应缺少匹配的商品或 SKU")
    ids: dict[str, str] = {}
    for ref in refs:
        if not isinstance(ref, dict):
            raise PlatformError("刊登响应规格无效")
        code, platform_id = ref.get("seller_sku"), ref.get("id")
        if (
            not isinstance(code, str)
            or not isinstance(platform_id, str)
            or not platform_id.isdecimal()
            or code in ids
            or platform_id in ids.values()
        ):
            raise PlatformError("平台 SKU 编号缺失或重复")
        ids[code] = platform_id
    if set(ids) != {row.sku for row in rows}:
        raise PlatformError("商家 SKU 与刊登请求不匹配")
    return product_id, ids


def verify_listing(
    product: Product,
    product_id: str,
    ids: dict[str, str],
    title: str,
    rows: list[ExerciseRow],
    *,
    updated: bool,
) -> list[VerifiedRow]:
    stage = "库存" if updated else "刊登"
    by_code: dict[str, Sku] = {sku.seller_sku: sku for sku in product.skus}
    if (
        product.id != product_id
        or product.title != title
        or len(product.skus) != len(rows)
        or set(by_code) != set(ids)
    ):
        raise PlatformError(stage + "回读不一致：商品或规格不匹配")
    verified = []
    for row in rows:
        sku = by_code[row.sku]
        if (
            sku.id != ids[row.sku]
            or len(sku.sales_attributes) != 1
            or sku.sales_attributes[0].value_name != row.spec
        ):
            raise PlatformError(stage + "回读不一致：SKU 或规格不匹配 · " + row.sku)
        if len(sku.inventory) != 1 or sku.inventory[0].warehouse_id != "101":
            raise PlatformError(stage + "回读不一致：仓库不匹配 · " + row.sku)
        actual = sku.inventory[0].quantity
        if actual != (row.target if updated else row.initial):
            raise PlatformError(stage + "回读不一致：数量不匹配 · " + row.sku)
        verified.append(
            VerifiedRow(
                sku=row.sku,
                spec=row.spec,
                platform_id=sku.id,
                initial=row.initial,
                actual=actual,
            )
        )
    product.skus = [by_code[row.sku] for row in rows]
    return verified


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
        rows: list[ExerciseRow] = [body, *body.additional]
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
                        "seller_sku": row.sku,
                        "sales_attributes": [{"name": "Style", "value_name": row.spec}],
                        "price": {"currency": currency, "amount": amount},
                        "inventory": [{"warehouse_id": "101", "quantity": row.initial}],
                    }
                    for row in rows
                ],
            },
        )
        product_id, ids = listing_ids(created, rows)
        path = base + "/" + product_id
        before = Product.model_validate(reader.request(path, params))
        verify_listing(before, product_id, ids, body.title, rows, updated=False)
        changes = [
            {
                "id": ids[row.sku],
                "inventory": [{"warehouse_id": "101", "quantity": row.target}],
            }
            for row in rows
            if row.target != row.initial
        ]
        if changes:
            reader.request(path + "/inventory/update", params, {"skus": changes})
        elif body.fault == "wrong_warehouse":
            raise PlatformError("请至少修改一项库存以模拟仓库不匹配")
        after = Product.model_validate(reader.request(path, params))
        verified = verify_listing(
            after, product_id, ids, body.title, rows, updated=True
        )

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
            initial=body.initial,
            rows=verified,
            deliveries=deliveries,
            order_id=order.order_id,
            order_status=order.order_status,
        )
