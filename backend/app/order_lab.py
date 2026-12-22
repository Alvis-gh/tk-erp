"""Offline seller-shipping and aftersales exercises. No production model writes."""

import copy
from collections import Counter
from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal
from uuid import UUID, uuid4

import httpx
from pydantic import BaseModel, ConfigDict, Field

from app.models import get_datetime_utc
from app.tiktok import Market, PlatformError, Reader
from app.tiktok_mock import MARKETS, authorize, mock_transport

Action = Literal[
    "multi",
    "split",
    "merge",
    "batch",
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


class Shipment(BaseModel):
    package_id: str = Field(max_length=32)
    tracking: str = Field(max_length=48, pattern=r"^[a-zA-Z0-9-]+$")


class LabCommand(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    action: Action
    packages: list[Shipment] = Field(default_factory=list, max_length=50)
    merge_with: str = Field(default="", max_length=24)
    units: int | None = Field(default=None, ge=1, le=100, strict=True)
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
    buyer: str = "A"
    pending: int = 0
    pending_amount: str = ""
    refunded_units: int = 0
    returned_units: int = 0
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
    multi: bool = False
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


def feed(
    market: Market, extra: int, paid: bool, multi: bool = False
) -> list[dict[str, Any]]:
    currency, amount = MARKETS[market]
    rows: list[dict[str, Any]] = []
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
    if multi:
        combined = copy.deepcopy(rows[0])
        combined["id"] = "91001"
        combined["line_items"].append(copy.deepcopy(rows[1]["line_items"][0]))
        for i, line in enumerate(combined["line_items"]):
            line["id"] = str(61000 + i)
        rows.append(combined)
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


def portion(amount: str, units: int, total: int, currency: str) -> Decimal:
    if units == total:
        return Decimal(amount)
    precision = Decimal("1" if currency in {"IDR", "VND"} else "0.01")
    return (Decimal(amount) * units / total).quantize(precision, rounding=ROUND_HALF_UP)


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
        require(
            bool(codes)
            and len({item.id for item in order.line_items}) == len(order.line_items),
            "明细为空或编号重复",
        )
        require(order.status in {"AWAITING_SHIPMENT", "UNPAID"}, "未知的模拟订单状态")
        balance = Decimal(order.payment.total_amount)
        for i, (sku, quantity) in enumerate(codes.items()):
            part = (
                portion(
                    order.payment.total_amount,
                    quantity,
                    len(order.line_items),
                    order.payment.currency,
                )
                if i + 1 < len(codes)
                else balance
            )
            balance -= part
            row = LabOrder(
                id=order.id if not i else f"{order.id}-{i}",
                package_id="7" + order.id,
                buyer="B" if order.id == "90002" else "A",
                state="unpaid",
                seller_sku=sku,
                sku=sku if sku in state.stock else state.alias if sku == ALIAS else "",
                quantity=quantity,
                currency=order.payment.currency,
                amount=str(part),
            )
            row.log("同步订单 · " + order.status)
            if order.status == "AWAITING_SHIPMENT":
                allocate(state, row)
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
        if (
            row.state != "cancelled"
            and path == f"/fulfillment/202309/packages/{row.package_id}/ship"
        ):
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
    "ready": {"split", "merge", "ship", "cancel"},
    "shipped": {"deliver"},
    "delivered": {"refund", "return"},
    "review": {"approve", "reject"},
    "returning": {"send_back"},
    "in_transit": {"receive"},
}


def parcel(state: LabState, package_id: str) -> list[LabOrder]:
    return [
        o
        for o in state.orders.values()
        if o.package_id == package_id and o.state != "cancelled"
    ]


def dispatch(
    state: LabState,
    package_id: str,
    number: str,
    provider: Provider,
    reader: Reader,
    cipher: str,
) -> None:
    tracking = number.upper()
    members = parcel(state, package_id)
    require(
        bool(members)
        and all(o.state == "ready" and state.available(o.sku) >= 0 for o in members),
        "包裹未全部就绪，请先补货或拆包",
    )
    require(
        bool(tracking.strip("-"))
        and not any(o.tracking == tracking for o in state.orders.values()),
        "运单号为空或已使用",
    )
    reader.request(
        f"/fulfillment/202309/packages/{package_id}/ship",
        {"shop_cipher": cipher},
        {
            "self_shipment": {
                "shipping_provider_id": provider,
                "tracking_number": tracking,
            }
        },
    )
    for item in members:
        item.tracking = tracking
        item.provider = provider
        state.stock[item.sku] -= item.quantity
        item.state = "shipped"
        item.log(f"已发货 · {tracking} · 扣减 {item.quantity} 件")


def transition(state: LabState, cmd: LabCommand, reader: Reader, cipher: str) -> str:
    if cmd.action == "multi":
        state.multi = True
        return sync(state, reader, cipher)
    if cmd.action == "batch":
        require(bool(cmd.packages), "请选择包裹")
        for package in cmd.packages:
            dispatch(
                state,
                package.package_id,
                package.tracking,
                cmd.provider,
                reader,
                cipher,
            )
        return f"已发货 {len(cmd.packages)} 个包裹"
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
        allocate(state, row)
        row.log(f"模拟补货 {qty} 件")
    elif action == "ship":
        dispatch(state, row.package_id, cmd.tracking, cmd.provider, reader, cipher)
    elif action == "split":
        if len(parcel(state, row.package_id)) == 1:
            require(row.quantity > 1, "单件无法再拆分")
            part = portion(row.amount, 1, row.quantity, row.currency)
            child = row.model_copy(deep=True)
            child.id = row.id + "-S"
            child.quantity = 1
            child.amount = str(part)
            child.log("已拆出一件")
            state.orders[child.id] = child
            row.quantity -= 1
            row.amount = str(Decimal(row.amount) - part)
        row.package_id = "7" + str(uuid4().int)[:18]
        row.log("已单独拆包 " + row.package_id)
    elif action == "merge":
        target = state.orders.get(cmd.merge_with)
        if not target or target.package_id == row.package_id:
            raise PlatformError("请选择其他包裹")
        members = parcel(state, target.package_id) + parcel(state, row.package_id)
        require(
            all(m.state == "ready" and m.buyer == row.buyer for m in members),
            "仅可合并同收件人的待发货包裹",
        )
        for m in members:
            m.package_id = target.package_id
            m.log("合包 " + target.package_id)
    elif action == "deliver":
        for member in parcel(state, row.package_id):
            if member.state == "shipped":
                member.state = "delivered"
                member.log("买家已签收")
    elif action in {"refund", "return"}:
        require(bool(cmd.reason), "请填写售后原因")
        remaining = row.quantity - row.refunded_units
        row.pending = cmd.units or remaining
        require(0 < row.pending <= remaining, "超过剩余可退数量")
        row.pending_amount = str(
            portion(
                row.amount, row.refunded_units + row.pending, row.quantity, row.currency
            )
            - Decimal(row.refund)
        )
        row.reason = cmd.reason
        row.request = action
        row.return_tracking = ""
        row.return_id = (
            "8" + row.id + str(int(get_datetime_utc().timestamp() * 1000000))
        )
        row.state = "review"
        row.log(
            ("申请仅退款" if action == "refund" else "申请退货退款")
            + " · "
            + f"{row.pending} 件 · {cmd.reason}"
        )
    elif action == "reject":
        require(bool(cmd.reason), "请填写拒绝原因")
        row.log("拒绝售后 · " + cmd.reason)
        row.state = "delivered"
        row.request = None
        row.pending = 0
        row.pending_amount = ""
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
        if action == "approve" and row.request == "return":
            row.state = "returning"
            row.log("已同意退货，等待寄回")
        else:
            units = row.pending or row.quantity
            if action == "receive":
                state.stock[row.sku] += units
                row.returned_units += units
            previous = Decimal(row.refund)
            row.refunded_units += units
            refunded = portion(
                row.amount, row.refunded_units, row.quantity, row.currency
            )
            row.refund = str(refunded)
            row.log(
                ("验收入库" if action == "receive" else "仅退款")
                + f" {units} 件 · 退款 {refunded - previous} {row.currency}"
            )
            row.pending = 0
            row.pending_amount = ""
            if row.refunded_units < row.quantity:
                row.state = "delivered"
                row.request = None
            else:
                row.state = "returned" if row.returned_units else "refunded"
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
        order_feed=feed(
            market, state.generated, paid, state.multi or cmd.action == "multi"
        ),
        operation=lambda path, data: platform(state, path, data),
    )
    with httpx.Client(
        base_url="https://tiktok.invalid", transport=transport, trust_env=False
    ) as client:
        reader = Reader(client, creds, page_size=2)
        return transition(state, cmd, reader, reader.shops()[0].cipher)
