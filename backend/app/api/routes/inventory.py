import uuid
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.exc import IntegrityError
from sqlmodel import col, func, or_, select

from app.api.deps import CurrentUser, SessionDep, get_current_active_superuser
from app.models import (
    Message,
    PickLocation,
    Product,
    Purchase,
    PurchaseLine,
    SafetyLevel,
    Sale,
    SaleLine,
    StockAction,
    StockEntry,
    StockHistory,
    StockHistoryPage,
    StockRow,
    User,
    Variant,
    Warehouse,
    WarehouseInput,
    get_datetime_utc,
)
from app.stock import quantities

router = APIRouter(prefix="/inventory", tags=["inventory"])


def warehouse(session: SessionDep, id: uuid.UUID) -> Warehouse:
    result = session.get(Warehouse, id)
    if not result:
        raise HTTPException(404, "找不到仓库")
    return result


def lock_sku(session: SessionDep, user: CurrentUser, id: uuid.UUID) -> None:
    query = select(Variant).where(Variant.id == id)
    if not user.is_superuser:
        query = query.where(Variant.owner_id == user.id)
    if not session.exec(query.with_for_update()).first():
        raise HTTPException(404, "找不到 SKU")


@router.get("/warehouses")
def warehouses(session: SessionDep, _current_user: CurrentUser) -> list[Warehouse]:
    return list(session.exec(select(Warehouse).order_by(col(Warehouse.id))).all())


@router.post("/warehouses", dependencies=[Depends(get_current_active_superuser)])
def save_warehouse(
    session: SessionDep, body: WarehouseInput, id: uuid.UUID | None = None
) -> Warehouse:
    row = warehouse(session, id) if id else Warehouse(name=body.name)
    row.name = body.name
    session.add(row)
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise HTTPException(409, "仓库名已存在") from exc
    session.refresh(row)
    return row


@router.get("/{warehouse_id}/stock")
def balances(
    session: SessionDep, current_user: CurrentUser, warehouse_id: uuid.UUID
) -> list[StockRow]:
    warehouse(session, warehouse_id)
    query = (
        select(
            Variant,
            col(Product.name),
            func.coalesce(func.nullif(User.full_name, ""), User.email),
        )
        .join(Product, col(Product.id) == col(Variant.product_id))
        .join(User, col(User.id) == col(Variant.owner_id))
        .order_by(col(Variant.code), col(Variant.id))
    )
    if not current_user.is_superuser:
        query = query.where(Variant.owner_id == current_user.id)
    levels = select(SafetyLevel).where(SafetyLevel.warehouse_id == warehouse_id)
    if not current_user.is_superuser:
        levels = levels.join(
            Variant, col(Variant.id) == col(SafetyLevel.variant_id)
        ).where(Variant.owner_id == current_user.id)
    locations = {r.variant_id: r for r in session.exec(levels)}
    rows = session.exec(query).all()
    ids = [v.id for v, _, _ in rows]
    cutoff = get_datetime_utc() - timedelta(days=30)
    sold = dict(
        session.exec(
            select(SaleLine.variant_id, func.sum(SaleLine.quantity))
            .join(Sale, col(Sale.id) == col(SaleLine.sale_id))
            .where(
                Sale.warehouse_id == warehouse_id,
                col(SaleLine.variant_id).in_(ids),
                Sale.mode != "simulation",
                Sale.status != "returned",
                col(Sale.shipped_at) >= cutoff,
            )
            .group_by(col(SaleLine.variant_id))
        ).all()
    )
    physical, held = quantities(session, warehouse_id, ids)
    outstanding = col(PurchaseLine.quantity) - col(PurchaseLine.received)
    transit = session.exec(
        select(
            PurchaseLine.variant_id,
            func.sum(outstanding).filter(col(Purchase.warehouse_id) == warehouse_id),
            func.sum(outstanding).filter(col(Purchase.warehouse_id).is_(None)),
        )
        .join(Purchase, col(Purchase.id) == col(PurchaseLine.purchase_id))
        .where(
            col(PurchaseLine.variant_id).in_(ids),
            col(Purchase.received_at).is_(None),
            col(Purchase.cancelled_at).is_(None),
        )
        .group_by(col(PurchaseLine.variant_id))
    )
    pending = {
        key: (int(assigned or 0), int(other or 0)) for key, assigned, other in transit
    }
    return [
        StockRow(
            incoming=pending.get(v.id, (0, 0))[0],
            unassigned=pending.get(v.id, (0, 0))[1],
            id=v.id,
            name=name,
            code=v.code,
            spec=v.spec,
            owner_name=owner,
            quantity=physical.get(v.id, 0),
            reserved=held.get(v.id, 0),
            available=physical.get(v.id, 0) - held.get(v.id, 0),
            minimum=locations[v.id].minimum if v.id in locations else 0,
            zone=locations[v.id].zone if v.id in locations else "",
            rack=locations[v.id].rack if v.id in locations else "",
            bin_code=locations[v.id].bin_code if v.id in locations else "",
            sold_30d=int(sold.get(v.id, 0)),
            cost_cents=v.cost_cents,
        )
        for v, name, owner in rows
    ]


@router.put("/{warehouse_id}/location/{variant_id}")
def set_location(
    session: SessionDep,
    current_user: CurrentUser,
    warehouse_id: uuid.UUID,
    variant_id: uuid.UUID,
    body: PickLocation,
) -> Message:
    warehouse(session, warehouse_id)
    lock_sku(session, current_user, variant_id)
    level = session.get(SafetyLevel, (warehouse_id, variant_id)) or SafetyLevel(
        warehouse_id=warehouse_id, variant_id=variant_id, minimum=0
    )
    level.zone = body.zone.strip()
    level.rack = body.rack.strip()
    level.bin_code = body.bin_code.strip()
    if (level.rack and not level.zone) or (level.bin_code and not level.rack):
        raise HTTPException(422, "请按分区、货架、库位顺序填写")
    session.add(level)
    session.commit()
    return Message(message="已保存拣货位")


@router.put("/{warehouse_id}/minimum/{variant_id}")
def set_minimum(
    session: SessionDep,
    current_user: CurrentUser,
    warehouse_id: uuid.UUID,
    variant_id: uuid.UUID,
    minimum: Annotated[int, Query(ge=0, le=1000000000)],
) -> Message:
    warehouse(session, warehouse_id)
    lock_sku(session, current_user, variant_id)
    level = session.get(SafetyLevel, (warehouse_id, variant_id)) or SafetyLevel(
        warehouse_id=warehouse_id, variant_id=variant_id, minimum=minimum
    )
    level.minimum = minimum
    session.add(level)
    session.commit()
    return Message(message="安全库存已保存")


@router.post("/movements")
def move(session: SessionDep, current_user: CurrentUser, body: StockAction) -> Message:
    source = warehouse(session, body.warehouse_id)
    lock_sku(session, current_user, body.variant_id)
    if session.exec(
        select(StockEntry.id).where(
            StockEntry.reference == body.reference,
            StockEntry.variant_id == body.variant_id,
        )
    ).first():
        raise HTTPException(409, "这次操作已提交，请刷新库存")
    total = (
        session.exec(
            select(func.sum(StockEntry.delta)).where(
                StockEntry.variant_id == body.variant_id,
                StockEntry.warehouse_id == source.id,
            )
        ).one()
        or 0
    )
    if total != body.expected:
        raise HTTPException(409, "账面库存已变化，请重新核对后操作")
    if body.kind != "count" and body.quantity == 0:
        raise HTTPException(422, "数量必须大于零")
    delta = body.quantity
    if body.kind == "count":
        delta -= total
    elif body.kind != "in":
        delta = -delta
    if total + delta < 0:
        raise HTTPException(409, "库存不足")
    _, held = quantities(session, source.id, [body.variant_id])
    if total + delta < held.get(body.variant_id, 0):
        raise HTTPException(409, "不能动用待发货订单预占的库存")
    now = get_datetime_utc()

    def record(location: Warehouse, amount: int, kind: str, link: str = "") -> None:
        session.add(
            StockEntry(
                warehouse_id=location.id,
                variant_id=body.variant_id,
                reference=body.reference,
                actor_id=current_user.id,
                kind=kind,
                delta=amount,
                notes=(link + body.notes.strip())[:300],
                created_at=now,
            )
        )

    if body.kind == "transfer":
        if not body.destination_id or body.destination_id == source.id:
            raise HTTPException(422, "请选择不同的目标仓库")
        target = warehouse(session, body.destination_id)
        record(target, body.quantity, "transfer_in", f"来自 {source.name} · ")
        record(source, delta, "transfer_out", f"至 {target.name} · ")
    else:
        record(source, delta, body.kind)
    session.commit()
    return Message(message="库存已更新")


@router.get("/{warehouse_id}/history")
def history(
    session: SessionDep,
    current_user: CurrentUser,
    warehouse_id: uuid.UUID,
    skip: Annotated[int, Query(ge=0)] = 0,
    q: Annotated[str, Query(max_length=150)] = "",
) -> StockHistoryPage:
    warehouse(session, warehouse_id)
    query = (
        select(
            StockEntry,
            Variant,
            col(Product.name),
            func.coalesce(
                func.nullif(User.full_name, ""),
                User.email if current_user.is_superuser else "成员",
            ),
        )
        .join(Variant, col(Variant.id) == col(StockEntry.variant_id))
        .join(Product, col(Product.id) == col(Variant.product_id))
        .outerjoin(User, col(User.id) == col(StockEntry.actor_id))
        .where(StockEntry.warehouse_id == warehouse_id)
    )
    if not current_user.is_superuser:
        query = query.where(Variant.owner_id == current_user.id)
    if term := q.strip():
        query = query.where(
            or_(
                col(Product.name).icontains(term, autoescape=True),
                col(Variant.code).icontains(term, autoescape=True),
                col(Variant.spec).icontains(term, autoescape=True),
            )
        )
    rows = session.exec(
        query.order_by(col(StockEntry.created_at).desc(), col(StockEntry.id))
        .offset(skip)
        .limit(31)
    ).all()
    return StockHistoryPage(
        data=[
            StockHistory.model_validate(
                row,
                update={
                    "name": name,
                    "code": v.code,
                    "spec": v.spec,
                    "actor": owner or ("成员" if row.actor_id else "历史记录"),
                },
            )
            for row, v, name, owner in rows[:30]
        ],
        more=len(rows) > 30,
    )
