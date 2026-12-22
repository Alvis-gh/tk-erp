import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import String, cast
from sqlalchemy.exc import IntegrityError
from sqlmodel import Field, SQLModel, col, func, or_, select

from app.api.deps import CurrentUser, SessionDep
from app.models import (
    DEFAULT_WAREHOUSE,
    Message,
    Product,
    Purchase,
    PurchaseInput,
    PurchaseLine,
    PurchasePage,
    PurchasePublic,
    SkuChoice,
    StockEntry,
    Supplier,
    SupplierInput,
    SupplierPublic,
    User,
    Variant,
    Warehouse,
    get_datetime_utc,
)

router = APIRouter(prefix="/purchases", tags=["purchases"])


def supplier_for(session: SessionDep, user: CurrentUser, id: uuid.UUID) -> Supplier:
    supplier = session.get(Supplier, id, with_for_update=True)
    if not supplier or (not user.is_superuser and supplier.owner_id != user.id):
        raise HTTPException(404, "供应商不存在")
    return supplier


def commit(session: SessionDep) -> None:
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        if getattr(exc.orig, "sqlstate", None) == "23505":
            raise HTTPException(409, "供应商名称已存在") from exc
        if getattr(exc.orig, "sqlstate", None) == "23503":
            raise HTTPException(409, "该供应商已有采购记录，不能删除") from exc
        raise


@router.get("/suppliers")
def list_suppliers(
    session: SessionDep, current_user: CurrentUser
) -> list[SupplierPublic]:
    query = (
        select(Supplier, User)
        .join(User, col(User.id) == col(Supplier.owner_id))
        .order_by(col(Supplier.name))
    )
    if not current_user.is_superuser:
        query = query.where(Supplier.owner_id == current_user.id)
    return [
        SupplierPublic.model_validate(s, update={"owner_name": u.full_name or u.email})
        for s, u in session.exec(query)
    ]


@router.post("/suppliers")
def add_supplier(
    session: SessionDep, current_user: CurrentUser, body: SupplierInput
) -> Supplier:
    supplier = Supplier.model_validate(body, update={"owner_id": current_user.id})
    session.add(supplier)
    commit(session)
    session.refresh(supplier)
    return supplier


@router.put("/suppliers/{id}")
def edit_supplier(
    session: SessionDep, current_user: CurrentUser, id: uuid.UUID, body: SupplierInput
) -> Supplier:
    supplier = supplier_for(session, current_user, id)
    supplier.sqlmodel_update(body.model_dump())
    commit(session)
    session.refresh(supplier)
    return supplier


@router.delete("/suppliers/{id}")
def remove_supplier(
    session: SessionDep, current_user: CurrentUser, id: uuid.UUID
) -> Message:
    session.delete(supplier_for(session, current_user, id))
    commit(session)
    return Message(message="供应商已删除")


@router.get("/skus")
def list_skus(session: SessionDep, current_user: CurrentUser) -> list[SkuChoice]:
    query = (
        select(Variant, Product.name)
        .join(Product, col(Product.id) == col(Variant.product_id))
        .order_by(col(Variant.code))
    )
    if not current_user.is_superuser:
        query = query.where(Variant.owner_id == current_user.id)
    return [
        SkuChoice.model_validate(v, update={"name": name})
        for v, name in session.exec(query)
    ]


@router.post("/")
def create_purchase(
    session: SessionDep, current_user: CurrentUser, body: PurchaseInput
) -> PurchasePublic:
    supplier = supplier_for(session, current_user, body.supplier_id)
    if body.warehouse_id and not session.get(Warehouse, body.warehouse_id):
        raise HTTPException(404, "仓库不存在")
    items = {line.variant_id: line for line in body.lines}
    if len(items) != len(body.lines):
        raise HTTPException(422, "同一 SKU 请合并数量")
    rows = session.exec(
        select(Variant, Product.name)
        .join(Product, col(Product.id) == col(Variant.product_id))
        .where(Variant.owner_id == supplier.owner_id, col(Variant.id).in_(items))
        .order_by(col(Variant.id))
        .with_for_update(of=Variant)
    ).all()
    if len(rows) != len(items):
        raise HTTPException(422, "请使用供应商所属账号的有效 SKU")
    order = Purchase(
        warehouse_id=body.warehouse_id,
        supplier_id=supplier.id,
        supplier_name=supplier.name,
        notes=body.notes.strip(),
    )
    order.lines = [
        PurchaseLine(
            purchase_id=order.id,
            code=v.code,
            product_name=name,
            spec=v.spec,
            **items[v.id].model_dump(),
        )
        for v, name in rows
    ]
    session.add(order)
    session.commit()
    session.refresh(order)
    return PurchasePublic.model_validate(order)


@router.get("/")
def list_purchases(
    session: SessionDep,
    current_user: CurrentUser,
    status: Literal["all", "pending", "received", "cancelled"] = "all",
    skip: Annotated[int, Query(ge=0)] = 0,
    q: Annotated[str, Query(max_length=120)] = "",
) -> PurchasePage:
    ids = select(Purchase.id).join(
        Supplier, col(Purchase.supplier_id) == col(Supplier.id)
    )
    if not current_user.is_superuser:
        ids = ids.where(Supplier.owner_id == current_user.id)
    if term := q.strip():
        lines = select(PurchaseLine.purchase_id).where(
            or_(
                col(PurchaseLine.code).icontains(term, autoescape=True),
                col(PurchaseLine.product_name).icontains(term, autoescape=True),
            )
        )
        ids = ids.where(
            or_(
                col(Purchase.supplier_name).icontains(term, autoescape=True),
                cast(col(Purchase.id), String).icontains(term, autoescape=True),
                col(Purchase.id).in_(lines),
            )
        )
    filters = {
        "pending": col(Purchase.received_at).is_(None)
        & col(Purchase.cancelled_at).is_(None),
        "received": col(Purchase.received_at).is_not(None),
        "cancelled": col(Purchase.cancelled_at).is_not(None),
    }
    pending, received = session.exec(
        select(
            func.count().filter(filters["pending"]),
            func.count().filter(filters["received"]),
        )
        .select_from(Purchase)
        .where(col(Purchase.id).in_(ids))
    ).one()
    if status != "all":
        ids = ids.where(filters[status])
    count = session.exec(select(func.count()).select_from(ids.subquery())).one()
    orders = session.exec(
        select(Purchase)
        .where(col(Purchase.id).in_(ids))
        .order_by(col(Purchase.created_at).desc(), col(Purchase.id))
        .offset(skip)
        .limit(20)
    ).all()
    return PurchasePage(
        data=[PurchasePublic.model_validate(p) for p in orders],
        count=count,
        pending=pending,
        received=received,
    )


class Receipt(SQLModel):
    quantities: dict[uuid.UUID, int] = Field(min_length=1, max_length=100)
    expected: dict[uuid.UUID, int] = Field(min_length=1, max_length=100)


@router.post("/{id}/{action}")
def resolve_purchase(
    session: SessionDep,
    current_user: CurrentUser,
    id: uuid.UUID,
    action: Literal["receive", "cancel"],
    warehouse_id: uuid.UUID = DEFAULT_WAREHOUSE,
    body: Receipt | None = None,
) -> PurchasePublic:
    query = (
        select(Purchase)
        .join(Supplier, col(Purchase.supplier_id) == col(Supplier.id))
        .where(Purchase.id == id)
    )
    if not current_user.is_superuser:
        query = query.where(Supplier.owner_id == current_user.id)
    order = session.exec(query.with_for_update(of=Purchase)).one_or_none()
    if not order:
        raise HTTPException(404, "采购单不存在")
    if order.received_at or order.cancelled_at:
        raise HTTPException(409, "该采购单已处理，请刷新列表")
    if action == "receive":
        if not session.get(Warehouse, warehouse_id):
            raise HTTPException(404, "仓库不存在")
        # Stock mutations serialize on the SKU; lock multi-line receipts in ID order.
        ids = [line.variant_id for line in order.lines if line.variant_id is not None]
        locked = session.exec(
            select(Variant.id)
            .where(col(Variant.id).in_(ids))
            .order_by(col(Variant.id))
            .with_for_update()
        ).all()
        if not ids or len(locked) != len(order.lines):
            raise HTTPException(409, "采购明细缺少有效 SKU")
        if order.warehouse_id and order.warehouse_id != warehouse_id:
            raise HTTPException(409, "请使用采购单指定的仓库")
        remaining = {
            line.variant_id: line.quantity - line.received
            for line in order.lines
            if line.variant_id
        }
        if body and body.expected != remaining:
            raise HTTPException(409, "待收数量已变化，请刷新并核对")
        amounts = body.quantities if body else remaining
        if not any(amounts.values()) or any(
            k not in remaining or n < 0 or n > remaining[k] for k, n in amounts.items()
        ):
            raise HTTPException(422, "本次入库数量必须大于零且不能超过待收数量")
        now = get_datetime_utc()
        batch = uuid.uuid4()
        order.warehouse_id = warehouse_id
        for line in order.lines:
            if line.variant_id is None:
                raise HTTPException(409, "采购明细缺少有效 SKU")
            qty = amounts.get(line.variant_id, 0)
            if not qty:
                continue
            line.received += qty
            session.add(
                StockEntry(
                    warehouse_id=warehouse_id,
                    variant_id=line.variant_id,
                    reference=batch,
                    kind="purchase",
                    delta=qty,
                    notes=f"{order.supplier_name} · 采购单 {str(order.id)[:8].upper()}",
                    actor_id=current_user.id,
                    created_at=now,
                )
            )
        if all(line.quantity == line.received for line in order.lines):
            order.received_at = now
    else:
        if any(line.received for line in order.lines):
            raise HTTPException(409, "已部分入库，不能整单作废")
        order.cancelled_at = get_datetime_utc()
        for line in order.lines:
            line.variant_id = None
    session.commit()
    session.refresh(order)
    return PurchasePublic.model_validate(order)
