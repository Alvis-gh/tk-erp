"""Offline seller-shipping and aftersales exercises. No production model writes."""

from collections import Counter
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

import httpx
from pydantic import BaseModel, ConfigDict, Field

from app.models import get_datetime_utc
from app.tiktok import Market, PlatformError, Reader
from app.tiktok_mock import MARKETS, authorize, mock_transport

Action = Literal[
    "sync",
    "reset",
    "generate",
    "pay",
    "map",
    "restock",
    "ship",
    "deliver",
    "cancel",
    "refund",
    "return",
    "approve",
    "reject",
    "send_back",
    "receive",
]
State = Literal[
    "unpaid",
    "unmatched",
    "short",
    "ready",
    "shipped",
    "delivered",
    "cancelled",
    "review",
    "returning",
    "in_transit",
    "refunded",
    "returned",
]
Provider = Literal["1001", "1002"]
CUP = "DEMO-CUP-BLUE"
BAG = "DEMO-BAG"
ALIAS = "CUP-ALT"


class LabCommand(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    action: Action
    revision: UUID | None = None
    order_id: str = Field(default="", max_length=24)
    provider: Provider = "1001"
    tracking: str = Field(default="", max_length=48, pattern=r"^[a-zA-Z0-9-]*$")
    reason: str = Field(default="", max_length=120)
    mapped_sku: str = Field(default="", max_length=64)


class LabEvent(BaseModel):
    at: datetime = Field(default_factory=get_datetime_utc)
    message: str


class LabOrder(BaseModel):
    id: str
    package_id: str
    state: State
    seller_sku: str
    sku: str
    quantity: int
    currency: str
    amount: str
    tracking: str = ""
    return_tracking: str = ""
    provider: str = ""
    request: Literal["refund", "return"] | None = None
    reason: str = ""
    refund: str = "0"
    return_id: str = ""
    events: list[LabEvent] = Field(default_factory=list)

    def log(self, message: str) -> None:
        self.events = [*self.events[-29:], LabEvent(message=message)]


class LabState(BaseModel):
    revision: UUID | None = None
    generated: int = 0
    stock: dict[str, int] = Field(default_factory=lambda: {CUP: 12, BAG: 0})
    orders: dict[str, LabOrder] = Field(default_factory=dict)
    last_sync: datetime | None = None
    alias: str = ""

    def available(self, sku: str) -> int:
        return self.stock[sku] - sum(
            o.quantity
            for o in self.orders.values()
            if o.sku == sku and o.state == "ready"
        )


class LabResult(BaseModel):
    state: LabState
    message: str
    available: dict[str, int]


def feed(market: Market, extra: int, paid: bool) -> list[dict[str, Any]]:
    currency, amount = MARKETS[market]
    rows = []
    for index, sku in enumerate([CUP, BAG, ALIAS, CUP, CUP] + [CUP] * extra):
        number = str(90001 + index)
        rows.append(
            {
                "id": number,
                "status": "UNPAID" if index == 3 and not paid else "AWAITING_SHIPMENT",
                "payment": {"currency": currency, "total_amount": amount},
                "line_items": [
                    {
                        "id": str(60000 + index * 10 + i),
                        "sku_id": str(80001 + [CUP, BAG, ALIAS].index(sku)),
                        "product_id": str(70001 + [CUP, BAG, ALIAS].index(sku)),
                        "seller_sku": sku,
                    }
                    for i in range(2 if index == 0 else 1)
                ],
            }
        )
    return rows


def allocate(state: LabState, row: LabOrder) -> None:
    # Only call on unreserved orders.
    if not row.sku:
        row.state = "unmatched"
    elif state.available(row.sku) < row.quantity:
        row.state = "short"
    else:
        row.state = "ready"
        row.log(f"已预占 {row.quantity} 件")


def reconcile(state: LabState) -> None:
    for row in state.orders.values():
        if row.state == "short":
            allocate(state, row)


def sync(state: LabState, reader: Reader, cipher: str) -> str:
    remote = reader.orders(cipher)
    added = 0
    paid = 0
    for order in remote:
        if existing := state.orders.get(order.id):
            if existing.state == "unpaid" and order.status == "AWAITING_SHIPMENT":
                existing.log("同步付款成功")
                allocate(state, existing)
                paid += 1
            continue
        codes = Counter(item.seller_sku for item in order.line_items)
        if len(codes) != 1 or len({item.id for item in order.line_items}) != len(
            order.line_items
        ):
            raise PlatformError("演练仅支持单一 SKU 且明细编号不重复的订单")
        sku, quantity = next(iter(codes.items()))
        row = LabOrder(
            id=order.id,
            package_id="7" + order.id,
            state="unpaid",
            seller_sku=sku,
            sku=sku if sku in state.stock else state.alias if sku == ALIAS else "",
            quantity=quantity,
            currency=order.payment.currency,
            amount=order.payment.total_amount,
        )
        row.log("同步订单 · " + order.status)
        if order.status == "AWAITING_SHIPMENT":
            allocate(state, row)
        elif order.status != "UNPAID":
            raise PlatformError("未知的模拟订单状态")
        state.orders[row.id] = row
        added += 1
    state.last_sync = get_datetime_utc()
    return f"已读取 {reader.pages} 页 · 新增 {added} 单 · 跳过 {len(remote) - added - paid} 单 · 付款更新 {paid} 单"


def require(condition: bool, message: str) -> None:
    if not condition:
        raise PlatformError(message)


def platform(state: LabState, path: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Validate outgoing signed writes against the virtual seller's package/case."""
    for row in state.orders.values():
        if path == f"/fulfillment/202309/packages/{row.package_id}/ship":
            shipment = payload.get("self_shipment", {})
            require(
                row.state == "ready"
                and shipment.get("shipping_provider_id") in {"1001", "1002"}
                and bool(shipment.get("tracking_number")),
                "模拟平台拒绝发货",
            )
            return {}
        if (
            row.return_id
            and path == f"/return_refund/202309/returns/{row.return_id}/approve"
        ):
            expected = {
                ("review", "refund"): "APPROVE_REFUND",
                ("review", "return"): "APPROVE_RETURN",
                ("in_transit", "return"): "APPROVE_RECEIVED_PACKAGE",
            }.get((row.state, row.request or ""))
            require(
                bool(expected) and payload.get("decision") == expected,
                "售后单状态不匹配",
            )
            return {}
    raise PlatformError("模拟包裹或售后单不存在")


ALLOWED: dict[State, set[str]] = {
    "unpaid": {"pay", "cancel"},
    "unmatched": {"map", "cancel"},
    "short": {"restock", "cancel"},
    "ready": {"ship", "cancel"},
    "shipped": {"deliver"},
    "delivered": {"refund", "return"},
    "review": {"approve", "reject"},
    "returning": {"send_back"},
    "in_transit": {"receive"},
}


def transition(state: LabState, cmd: LabCommand, reader: Reader, cipher: str) -> str:
    if cmd.action == "sync":
        return sync(state, reader, cipher)
    if cmd.action == "generate":
        require(state.generated < 20, "已达到模拟新单上限，请重置演练")
        state.generated += 1
        return "已生成一笔平台新单，等待同步"
    row = state.orders.get(cmd.order_id)
    if row is None or cmd.action not in ALLOWED.get(row.state, set()):
        raise PlatformError("当前订单状态不能执行此操作")
    action = cmd.action
    params = {"shop_cipher": cipher}
    if action == "pay":
        return sync(state, reader, cipher)
    elif action == "cancel":
        row.state = "cancelled"
        row.log("订单已取消")
    elif action == "map":
        require(cmd.mapped_sku in state.stock, "请选择有效的本地模拟 SKU")
        state.alias = cmd.mapped_sku
        for item in state.orders.values():
            if item.seller_sku == row.seller_sku and item.state == "unmatched":
                item.sku = state.alias
                item.log("手工配对 " + item.sku)
                allocate(state, item)
    elif action == "restock":
        qty = row.quantity - state.available(row.sku)
        require(qty > 0, "无需补货")
        state.stock[row.sku] += qty
        row.log(f"模拟补货 {qty} 件")
    elif action == "ship":
        tracking = cmd.tracking.upper()
        require(bool(tracking.strip("-")), "请填写模拟运单号")
        require(
            not any(o.tracking == tracking for o in state.orders.values()),
            "运单号已使用",
        )
        require(state.available(row.sku) >= 0, "预占库存不足")
        reader.request(
            f"/fulfillment/202309/packages/{row.package_id}/ship",
            params,
            {
                "self_shipment": {
                    "shipping_provider_id": cmd.provider,
                    "tracking_number": tracking,
                }
            },
        )
        row.tracking = tracking
        row.provider = cmd.provider
        state.stock[row.sku] -= row.quantity
        row.state = "shipped"
        row.log(f"已发货 · {tracking} · 扣减 {row.quantity} 件")
    elif action == "deliver":
        row.state = "delivered"
        row.log("买家已签收")
    elif action in {"refund", "return"}:
        require(bool(cmd.reason), "请填写售后原因")
        row.reason = cmd.reason
        row.request = action
        row.return_id = (
            "8" + row.id + str(int(get_datetime_utc().timestamp() * 1000000))
        )
        row.state = "review"
        row.log(
            ("申请仅退款" if action == "refund" else "申请退货退款")
            + " · "
            + cmd.reason
        )
    elif action == "reject":
        require(bool(cmd.reason), "请填写拒绝原因")
        row.log("拒绝售后 · " + cmd.reason)
        row.state = "delivered"
        row.request = None
    elif action == "send_back":
        require(bool(cmd.tracking.strip("-")), "请填写退货运单号")
        row.state = "in_transit"
        row.return_tracking = cmd.tracking.upper()
        row.log("买家寄回 · " + row.return_tracking)
    elif action in {"approve", "receive"}:
        decision = (
            "APPROVE_RECEIVED_PACKAGE"
            if action == "receive"
            else "APPROVE_RETURN"
            if row.request == "return"
            else "APPROVE_REFUND"
        )
        reader.request(
            f"/return_refund/202309/returns/{row.return_id}/approve",
            params,
            {"decision": decision},
        )
        if action == "receive":
            state.stock[row.sku] += row.quantity
            row.state = "returned"
            row.refund = row.amount
            row.log(f"验收入库 {row.quantity} 件 · 已全额退款")
        elif row.request == "return":
            row.state = "returning"
            row.log("已同意退货，等待寄回")
        else:
            row.state = "refunded"
            row.refund = row.amount
            row.log("已全额退款，不回补库存")
    reconcile(state)
    return "订单 " + row.id + " 已更新"


def execute(state: LabState, market: Market, cmd: LabCommand) -> str:
    creds = authorize("none")
    unpaid = state.orders.get("90004")
    paid = cmd.action == "pay" or (unpaid is not None and unpaid.state != "unpaid")
    transport = mock_transport(
        creds,
        market,
        "normal",
        order_feed=feed(market, state.generated, paid),
        operation=lambda path, data: platform(state, path, data),
    )
    with httpx.Client(
        base_url="https://tiktok.invalid", transport=transport, trust_env=False
    ) as client:
        reader = Reader(client, creds, page_size=2)
        return transition(state, cmd, reader, reader.shops()[0].cipher)
