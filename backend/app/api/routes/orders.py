import uuid
from collections import Counter
from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated, cast

from fastapi import APIRouter, HTTPException, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import QueryableAttribute, noload
from sqlmodel import Field, SQLModel, col, func, or_, select
from sqlmodel.sql.expression import SelectOfScalar

from app.api.deps import CurrentUser, SessionDep
from app.models import (
    Message,
    OrderAction,
    OrderBatch,
    OrderInput,
    Product,
    Sale,
    SaleEvent,
    SaleLine,
    SalePublic,
    SalesPage,
    SalesReport,
    Shop,
    StockEntry,
    Totals,
    Variant,
    Warehouse,
    get_datetime_utc,
)
from app.order_excel import read_orders, template
from app.stock import lock_variants, quantities

router = APIRouter(prefix="/orders", tags=["orders"])
LOCAL = timezone(timedelta(hours=8))


def gross(s: Sale) -> int:
    return sum(line.quantity * line.price_cents for line in s.lines)


def convert(s: Sale, cents: int) -> int:
    return (cents * s.rate_e8 + 50000000) // 100000000


def summary(s: Sale) -> SalePublic:
    amount = gross(s)
    revenue = convert(s, amount) - convert(s, s.refund_cents)
    cost = (
        0
        if s.status == "returned"
        else sum(line.quantity * line.cost_cents for line in s.lines)
    )
    if s.status == "cancelled":
        cost = revenue = 0
    expected = revenue - s.fee_cents - s.expenses.get("creator", 0)
    delta = s.payout - expected if s.payout is not None else 0
    return SalePublic.model_validate(
        s,
        update={
            "amount_cents": amount,
            "expected_payout": expected,
            "revenue_cny": revenue,
            "cost_cny": cost,
            "profit_cny": 0
            if s.status == "cancelled"
            else revenue
            - cost
            - s.fee_cents
            - s.shipping_cents
            - sum(s.expenses.values())
            + delta,
        },
    )


def event(
    session: SessionDep, sale: Sale, user: CurrentUser, action: str, note: str
) -> None:
    session.add(SaleEvent(sale_id=sale.id, actor_id=user.id, action=action, note=note))


@router.get("/template")
def download_template() -> Response:
    return Response(
        content=template(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=orders.xlsx"},
    )


@router.post("/preview")
def preview(file: UploadFile, _current_user: CurrentUser) -> list[OrderInput]:
    return read_orders(file.file.read(2_000_001))


@router.post("/")
def create_orders(
    session: SessionDep, current_user: CurrentUser, body: OrderBatch
) -> Message:
    shop = session.get(Shop, body.shop_id, with_for_update=True)
    if not shop or (not current_user.is_superuser and shop.owner_id != current_user.id):
        raise HTTPException(404, "店铺不存在")
    if not session.get(Warehouse, body.warehouse_id):
        raise HTTPException(404, "仓库不存在")
    numbers = [o.number for o in body.orders]
    if len(numbers) != len(set(numbers)):
        raise HTTPException(422, "批次内订单号重复")
    if sum(len(o.lines) for o in body.orders) > 500:
        raise HTTPException(422, "一次最多提交 500 行明细")
    codes = {line.code.strip().upper() for o in body.orders for line in o.lines}
    pairs = session.exec(
        select(Variant, Product.name)
        .join(Product, col(Product.id) == col(Variant.product_id))
        .where(Variant.owner_id == shop.owner_id, col(Variant.code).in_(codes))
        .order_by(col(Variant.id))
        .with_for_update(of=Variant)
    ).all()
    lookup = {v.code: (v, name) for v, name in pairs}
    if missing := codes - lookup.keys():
        raise HTTPException(422, f"店铺所属账号找不到 SKU：{sorted(missing)[0]}")
    required: Counter[uuid.UUID] = Counter()
    batch = []
    for o in body.orders:
        if o.currency == "CNY" and o.rate_e8 != 100000000:
            raise HTTPException(422, "人民币汇率必须为 1")
        s = Sale(
            shop_id=shop.id,
            warehouse_id=body.warehouse_id,
            mode=body.mode,
            created_at=o.ordered_at or get_datetime_utc(),
            **o.model_dump(exclude={"lines", "ordered_at"}),
        )
        used = set()
        for item in o.lines:
            v, name = lookup[item.code.strip().upper()]
            if v.id in used:
                raise HTTPException(422, f"{o.number} 有重复 SKU，请合并数量")
            used.add(v.id)
            required[v.id] += item.quantity
            s.lines.append(
                SaleLine(
                    sale_id=s.id,
                    variant_id=v.id,
                    code=v.code,
                    name=name,
                    spec=v.spec,
                    quantity=item.quantity,
                    price_cents=item.price_cents,
                    cost_cents=v.cost_cents,
                )
            )
        if convert(s, gross(s)) > 9_000_000_000_000_000:
            raise HTTPException(422, "订单折算金额过大")
        batch.append(s)
    if body.mode != "simulation":
        physical, reserved = quantities(session, body.warehouse_id, list(required))
        for v, _ in pairs:
            available = physical.get(v.id, 0) - reserved.get(v.id, 0)
            if required[v.id] > available:
                raise HTTPException(
                    409,
                    f"{v.code} 可用 {available} 件，订单需要 {required[v.id]} 件，整批未写入",
                )
    try:
        session.add_all(batch)
        session.flush()
        for sale in batch:
            event(
                session,
                sale,
                current_user,
                "create",
                {"manual": "手动录入", "simulation": "模拟订单", "excel": "Excel 导入"}[
                    body.mode
                ],
            )
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        if getattr(exc.orig, "sqlstate", None) == "23505":
            raise HTTPException(409, "店铺内订单号重复，整批未写入") from exc
        raise
    return Message(message=f"已创建 {len(batch)} 笔订单")


def scope(user: CurrentUser, shop_id: uuid.UUID | None) -> SelectOfScalar[Sale]:
    query = select(Sale).join(Shop, col(Shop.id) == col(Sale.shop_id))
    if not user.is_superuser:
        query = query.where(Shop.owner_id == user.id)
    if shop_id:
        query = query.where(Sale.shop_id == shop_id)
    return query


@router.get("/")
def list_orders(
    session: SessionDep,
    current_user: CurrentUser,
    shop_id: uuid.UUID | None = None,
    status: str = "",
    q: Annotated[str, Query(max_length=120)] = "",
    skip: Annotated[int, Query(ge=0)] = 0,
) -> SalesPage:
    query = scope(current_user, shop_id)
    if status == "simulation":
        query = query.where(Sale.mode == "simulation")
    elif status in {"unsettled", "unsettled7", "unsettled30"}:
        query = query.where(
            Sale.mode != "simulation",
            col(Sale.status).not_in(["pending", "cancelled"]),
            col(Sale.payout).is_(None),
        )
        if status != "unsettled":
            first = datetime.now(LOCAL).date() - timedelta(days=int(status[9:]) - 1)
            query = query.where(
                Sale.created_at >= datetime.combine(first, time.min, LOCAL)
            )
    elif status == "aftersales":
        query = query.where(col(Sale.status).in_(["returned", "refunded"]))
    elif status:
        query = query.where(Sale.status == status)
    if term := q.strip():
        matches = select(SaleLine.sale_id).where(
            or_(
                col(SaleLine.code).icontains(term, autoescape=True),
                col(SaleLine.name).icontains(term, autoescape=True),
            )
        )
        query = query.where(
            or_(
                col(Sale.number).icontains(term, autoescape=True),
                col(Sale.tracking).icontains(term, autoescape=True),
                col(Sale.id).in_(matches),
            )
        )
    count = session.exec(select(func.count()).select_from(query.subquery())).one()
    orders = session.exec(
        query.order_by(col(Sale.created_at).desc(), col(Sale.id)).offset(skip).limit(20)
    ).all()
    return SalesPage(count=count, data=[summary(s) for s in orders])


@router.post("/{id}/action")
def act(
    session: SessionDep, current_user: CurrentUser, id: uuid.UUID, body: OrderAction
) -> SalePublic:
    sale = apply_action(session, current_user, id, body)
    session.commit()
    session.refresh(sale)
    return summary(sale)


def apply_action(
    session: SessionDep, current_user: CurrentUser, id: uuid.UUID, body: OrderAction
) -> Sale:
    sale = session.exec(
        scope(current_user, None).where(Sale.id == id).with_for_update(of=Sale)
    ).first()
    if not sale:
        raise HTTPException(404, "订单不存在")
    action = body.action
    allowed = {
        "pending": {"cancel", "ship", "fees"},
        "shipped": {"deliver", "refund", "return", "fees"},
        "delivered": {"refund", "return", "fees"},
        "refunded": {"return", "fees"},
        "returned": {"fees"},
    }
    allowed["shipped"].add("correct")
    for state in ("shipped", "delivered", "refunded", "returned"):
        allowed[state].add("followup")
    if action not in allowed.get(sale.status, set()):
        raise HTTPException(409, "订单状态已变化或不允许该操作")
    note = body.reason.strip()
    if action in {"refund", "return", "cancel", "followup"} and not note:
        raise HTTPException(422, "请填写原因")
    if action in {"ship", "cancel", "return"} and sale.mode != "simulation":
        ids = [line.variant_id for line in sale.lines]
        lock_variants(session, ids)
        if action == "ship":
            physical, reserved = quantities(session, sale.warehouse_id, ids)
            if any(physical.get(i, 0) < reserved.get(i, 0) for i in ids):
                raise HTTPException(409, "实物库存不足，无法发货")
        if action != "cancel":
            ref = uuid.uuid4()
            for line in sale.lines:
                session.add(
                    StockEntry(
                        warehouse_id=sale.warehouse_id,
                        variant_id=line.variant_id,
                        reference=ref,
                        actor_id=current_user.id,
                        kind="sale" if action == "ship" else "return",
                        delta=(-1 if action == "ship" else 1) * line.quantity,
                        notes=sale.number,
                    )
                )
    if action in {"ship", "correct"}:
        if not body.carrier.strip() or not body.tracking.strip():
            raise HTTPException(422, "请填写物流商和运单号")
        sale.carrier = body.carrier.strip()
        sale.tracking = body.tracking.strip()
        sale.status = "shipped"
        if action == "ship":
            sale.shipped_at = get_datetime_utc()
        note = f"{sale.carrier} · {sale.tracking}"
    elif action == "followup":
        note = body.reason.strip()
    elif action == "deliver":
        sale.status = "delivered"
        sale.delivered_at = get_datetime_utc()
    elif action == "cancel":
        sale.status = "cancelled"
    elif action == "fees":
        if body.fee_cents is None or body.shipping_cents is None:
            raise HTTPException(422, "请填写运费和平台费")
        note = f"平台费 {sale.fee_cents} → {body.fee_cents} 分，运费 {sale.shipping_cents} → {body.shipping_cents} 分"
        if body.expenses is not None:
            if body.payout is not None and sale.status == "pending":
                raise HTTPException(422, "发货后才能核对回款")
            sale.expenses = body.expenses.model_dump()
            sale.payout = body.payout
            note += f" · 附加费 {sum(sale.expenses.values())} 分 · 回款 {sale.payout if sale.payout is not None else '待核'}"
        sale.fee_cents = body.fee_cents
        sale.shipping_cents = body.shipping_cents
    else:
        if sale.status == "refunded":
            if body.refund_cents:
                raise HTTPException(409, "已处理退款，请勿重复退款")
        elif not 0 < body.refund_cents <= gross(sale):
            raise HTTPException(422, "退款金额须大于零且不能超过订单金额")
        else:
            sale.refund_cents = body.refund_cents
            note = f"{sale.currency} {body.refund_cents // 100}.{body.refund_cents % 100:02d} · {note}"
        sale.payout = None
        sale.status = "returned" if action == "return" else "refunded"
    event(session, sale, current_user, action, note)
    session.flush()
    return sale


class Shipment(SQLModel):
    id: uuid.UUID
    carrier: str = Field(min_length=1, max_length=80)
    tracking: str = Field(min_length=1, max_length=100)


class Dispatch(SQLModel):
    items: list[Shipment] = Field(min_length=1, max_length=50)


@router.post("/dispatch")
def dispatch(session: SessionDep, current_user: CurrentUser, body: Dispatch) -> Message:
    ids = [x.id for x in body.items]
    if len(set(ids)) != len(ids) or len(
        {(x.carrier.strip(), x.tracking.strip()) for x in body.items}
    ) != len(ids):
        raise HTTPException(422, "批次内订单或物流单号重复")
    sales = session.exec(
        scope(current_user, None)
        .where(col(Sale.id).in_(ids))
        .order_by(col(Sale.id))
        .with_for_update(of=Sale)
    ).all()
    if len(sales) != len(ids) or any(
        s.mode == "simulation" or s.status != "pending" for s in sales
    ):
        raise HTTPException(409, "仅可选择有权限的正式待发货单")
    lock_variants(session, list({line.variant_id for s in sales for line in s.lines}))
    for item in body.items:
        apply_action(
            session,
            current_user,
            item.id,
            OrderAction(action="ship", carrier=item.carrier, tracking=item.tracking),
        )
    session.commit()
    return Message(message=f"已发货 {len(ids)} 单")


@router.get("/report")
def report(
    session: SessionDep,
    current_user: CurrentUser,
    start: date,
    end: date,
    shop_id: uuid.UUID | None = None,
) -> SalesReport:
    if end.year >= 9999 or start.year < 2000 or end < start or (end - start).days > 365:
        raise HTTPException(422, "请选择不超过 366 天的有效日期范围")
    query = scope(current_user, shop_id).where(
        Sale.mode != "simulation",
        Sale.status != "cancelled",
        Sale.created_at >= datetime.combine(start, time.min, LOCAL),
        Sale.created_at < datetime.combine(end, time.min, LOCAL) + timedelta(days=1),
    )
    shops = {
        s.id: s.name
        for s in session.exec(
            select(Shop).where(
                col(Shop.id).in_(query.with_only_columns(col(Sale.shop_id)))
            )
        )
    }
    totals = Totals(name="合计")
    days: dict[str, Totals] = {}
    stores: dict[uuid.UUID, Totals] = {}
    currencies: dict[str, Totals] = {}
    statuses: Counter[str] = Counter()
    skus: Counter[str] = Counter()
    for sale in session.exec(
        query.options(noload(cast(QueryableAttribute[list[SaleEvent]], Sale.events)))
    ).yield_per(250):
        statuses[sale.status] += 1
        if sale.status == "pending":
            continue
        day = sale.created_at.astimezone(LOCAL).date().isoformat()
        row = summary(sale)
        for bucket in (
            totals,
            days.setdefault(day, Totals(name=day)),
            stores.setdefault(sale.shop_id, Totals(name=shops[sale.shop_id])),
            currencies.setdefault(sale.currency, Totals(name=sale.currency)),
        ):
            bucket.orders += 1
            bucket.sales += convert(sale, row.amount_cents)
            bucket.refunds += convert(sale, sale.refund_cents)
            bucket.cost += row.cost_cny
            bucket.fees += sale.fee_cents
            bucket.shipping += sale.shipping_cents
            bucket.extra += sum(sale.expenses.values())
            for key, value in sale.expenses.items():
                bucket.breakdown[key] = bucket.breakdown.get(key, 0) + value
            if row.profit_cny < 0:
                bucket.losses += 1
                bucket.loss_amount -= row.profit_cny
            if sale.payout is not None:
                bucket.settled += 1
                bucket.difference += sale.payout - row.expected_payout
            bucket.profit += row.profit_cny
        if sale.status != "returned":
            for line in sale.lines:
                skus[f"{shops[sale.shop_id]} · {line.code}"] += line.quantity
    return SalesReport(
        totals=totals,
        by_shop=list(stores.values()),
        by_day=[days[d] for d in sorted(days)],
        by_currency=list(currencies.values()),
        pending=statuses["pending"],
        shipped=statuses["shipped"],
        delivered=statuses["delivered"],
        aftersales=statuses["refunded"] + statuses["returned"],
        units=sum(skus.values()),
        top_skus=skus.most_common(10),
    )
