"""TikTok Shop 202309 adapter. Transport is always supplied by the caller."""

import hmac
import json
import time
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Any, Literal

import httpx
from pydantic import BaseModel, Field, TypeAdapter

SHOPS = "/authorization/202309/shops"
PRODUCTS = "/product/202309/products/search"
ORDERS = "/order/202309/orders/search"
Market = Literal["MY", "TH", "VN", "PH", "SG", "ID"]
Scenario = Literal["normal", "throttled", "expired", "repeat_cursor"]


class PlatformError(Exception):
    """Messages are safe to display, never include upstream payloads or headers."""


@dataclass(frozen=True, repr=False)
class Credentials:
    key: str
    secret: str
    token: str


def signature(secret: str, path: str, params: dict[str, str], body: bytes) -> str:
    pairs = "".join(
        k + params[k] for k in sorted(params) if k not in {"access_token", "sign"}
    )
    key = secret.encode()
    return hmac.digest(key, key + (path + pairs).encode() + body + key, "sha256").hex()


class Envelope(BaseModel):
    code: int
    data: dict[str, Any] | None = None
    request_id: str = ""


class AuthorizedShop(BaseModel):
    id: str
    name: str
    region: str
    cipher: str = Field(repr=False, min_length=1)


class Stock(BaseModel):
    warehouse_id: str
    quantity: int = Field(ge=0)


class SalesAttribute(BaseModel):
    name: str
    value_name: str


class Sku(BaseModel):
    sales_attributes: list[SalesAttribute] = Field(default_factory=list)
    id: str
    seller_sku: str = ""
    inventory: list[Stock] = Field(default_factory=list)


class Product(BaseModel):
    id: str
    title: str
    status: str
    skus: list[Sku]


class Item(BaseModel):
    id: str
    sku_id: str
    product_id: str
    seller_sku: str = ""


class Payment(BaseModel):
    currency: str
    total_amount: str = Field(pattern=r"^\d+(\.\d+)?$")


class Order(BaseModel):
    id: str
    status: str
    payment: Payment
    line_items: list[Item]


class ProductRef(BaseModel):
    id: str = Field(pattern=r"^[0-9]+$")


class Reader:
    def __init__(
        self, client: httpx.Client, credentials: Credentials, page_size: int = 50
    ):
        if not 1 <= page_size <= 100:
            raise ValueError("invalid page size")
        self.client = client
        self.credentials = credentials
        self.page_size = page_size
        self.pages = 0
        self.retries = 0

    def request(
        self, path: str, query: dict[str, str], payload: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        body = (
            b""
            if payload is None
            else json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode()
        )
        creds = self.credentials
        for attempt in range(2):
            params = {**query, "app_key": creds.key, "timestamp": str(int(time.time()))}
            params["sign"] = signature(creds.secret, path, params, body)
            response = self.client.request(
                "GET" if payload is None else "POST",
                path,
                params=params,
                content=body,
                headers={
                    "content-type": "application/json",
                    "x-tts-access-token": creds.token,
                },
            )
            if (
                response.status_code == 429
                and not attempt
                and (payload is None or path in {PRODUCTS, ORDERS})
            ):
                delay = response.headers.get("Retry-After", "1")
                if (
                    not delay.isascii()
                    or not delay.isdecimal()
                    or len(delay) > 2
                    or int(delay) > 2
                ):
                    raise PlatformError("平台限流，请稍后重试")
                self.retries += 1
                time.sleep(int(delay))
                continue
            if response.status_code in {401, 403}:
                raise PlatformError("授权失效或权限不足，请检查授权")
            if not response.is_success:
                raise PlatformError(f"平台请求失败（HTTP {response.status_code}）")
            result = Envelope.model_validate_json(response.content)
            if result.code:
                raise PlatformError(f"平台业务错误（{result.code}）")
            if result.data is None:
                raise PlatformError("平台缺少响应数据")
            return result.data
        raise PlatformError("平台限流，请稍后重试")

    def shops(self) -> list[AuthorizedShop]:
        return TypeAdapter(list[AuthorizedShop]).validate_python(
            self.request(SHOPS, {}).get("shops")
        )

    def pages_for(self, path: str, key: str, cipher: str) -> Iterator[dict[str, Any]]:
        params = {"shop_cipher": cipher, "page_size": str(self.page_size)}
        seen: set[str] = set()
        for _ in range(100):
            data = self.request(path, params, {})
            self.pages += 1
            rows = TypeAdapter(list[dict[str, Any]]).validate_python(data.get(key))
            yield from rows
            token = data.get("next_page_token")
            if not token:
                return
            if not isinstance(token, str) or token in seen:
                raise PlatformError("分页游标异常，已停止读取")
            seen.add(token)
            params["page_token"] = token
        raise PlatformError("超过单次预览页数上限")

    def products(self, cipher: str) -> list[Product]:
        products: dict[str, Product] = {}
        for row in self.pages_for(PRODUCTS, "products", cipher):
            pid = ProductRef.model_validate(row).id
            if pid not in products:
                detail = self.request(
                    f"/product/202309/products/{pid}", {"shop_cipher": cipher}
                )
                product = Product.model_validate(detail)
                if product.id != pid:
                    raise PlatformError("商品详情与列表编号不一致")
                products[pid] = product
        return list(products.values())

    def orders(self, cipher: str) -> list[Order]:
        orders: dict[str, Order] = {}
        for row in self.pages_for(ORDERS, "orders", cipher):
            order = Order.model_validate(row)
            orders[order.id] = order
        return list(orders.values())
