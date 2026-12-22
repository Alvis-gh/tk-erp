"""Per-run token lifecycle and raw order notification handling for offline tests."""

import hmac
import secrets
from collections.abc import Callable
from typing import Literal

from pydantic import BaseModel, Field, SecretStr, field_validator

from app.tiktok import PlatformError


class Tokens(BaseModel):
    access_token: SecretStr
    refresh_token: SecretStr
    access_token_expire_in: int
    refresh_token_expire_in: int

    @field_validator("access_token", "refresh_token")
    @classmethod
    def non_empty(cls, value: SecretStr) -> SecretStr:
        if not value.get_secret_value().strip():
            raise ValueError("令牌不能为空")
        return value


class Authorization:
    def __init__(self, exchange: Callable[[str, dict[str, str]], Tokens]):
        self.exchange = exchange
        self.state = secrets.token_urlsafe(32)
        self.tokens: Tokens | None = None

    def callback(self, state: str, code: str) -> None:
        if (
            not self.state
            or not code
            or not hmac.compare_digest(self.state.encode(), state.encode())
        ):
            raise PlatformError("授权回调校验失败")
        self.state = ""
        self.tokens = self.exchange(
            "/api/v2/token/get", {"grant_type": "authorized_code", "auth_code": code}
        )

    def access(self, now: int) -> str:
        tokens = self.tokens
        if tokens is None:
            raise PlatformError("尚未授权")
        if tokens.access_token_expire_in <= now:
            if tokens.refresh_token_expire_in <= now:
                raise PlatformError("刷新令牌已过期，需要重新授权")
            renewed = self.exchange(
                "/api/v2/token/refresh",
                {
                    "grant_type": "refresh_token",
                    "refresh_token": tokens.refresh_token.get_secret_value(),
                },
            )
            if (
                renewed.access_token_expire_in <= now
                or renewed.refresh_token_expire_in <= now
            ):
                raise PlatformError("续期未返回有效令牌")
            self.tokens = tokens = renewed
        return tokens.access_token.get_secret_value()


class OrderUpdate(BaseModel):
    order_id: str = Field(min_length=1)
    order_status: str = Field(min_length=1)
    update_time: int


class Notification(BaseModel):
    type: Literal[1]
    tts_notification_id: str = Field(min_length=1)
    shop_id: str
    timestamp: int
    data: OrderUpdate


class Inbox:
    """Scope delivery IDs and ordering checks to a single shop and test run."""

    def __init__(self, shop_id: str, key: str, secret: str):
        self.shop_id = shop_id
        self.key = key
        self.secret = secret
        self.seen: set[str] = set()
        self.orders: dict[str, OrderUpdate] = {}

    def receive(
        self, raw: bytes, authorization: str
    ) -> Literal["accepted", "duplicate", "stale"]:
        digest = hmac.digest(
            self.secret.encode(), self.key.encode() + raw, "sha256"
        ).hex()
        if not hmac.compare_digest(digest.encode(), authorization.encode()):
            raise PlatformError("订单通知签名无效")
        message = Notification.model_validate_json(raw)
        if message.shop_id != self.shop_id:
            raise PlatformError("订单通知店铺不匹配")
        if message.tts_notification_id in self.seen:
            return "duplicate"
        change = message.data
        previous = self.orders.get(change.order_id)
        if (
            previous
            and previous.update_time == change.update_time
            and previous.order_status != change.order_status
        ):
            raise PlatformError("同一秒内订单状态冲突，请重新查询订单")
        self.seen.add(message.tts_notification_id)
        if previous and previous.update_time >= change.update_time:
            return "stale"
        self.orders[change.order_id] = change
        return "accepted"
