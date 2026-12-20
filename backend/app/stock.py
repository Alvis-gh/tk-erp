from uuid import UUID

from sqlmodel import Session, col, func, select

from app.models import Sale, SaleLine, StockEntry, Variant


def quantities(
    session: Session, warehouse_id: UUID, ids: list[UUID]
) -> tuple[dict[UUID, int], dict[UUID, int]]:
    if not ids:
        return {}, {}
    physical = session.exec(
        select(StockEntry.variant_id, func.sum(StockEntry.delta))
        .where(
            StockEntry.warehouse_id == warehouse_id, col(StockEntry.variant_id).in_(ids)
        )
        .group_by(col(StockEntry.variant_id))
    ).all()
    reserved = session.exec(
        select(SaleLine.variant_id, func.sum(SaleLine.quantity))
        .join(Sale, col(Sale.id) == col(SaleLine.sale_id))
        .where(
            Sale.warehouse_id == warehouse_id,
            Sale.status == "pending",
            Sale.mode != "simulation",
            col(SaleLine.variant_id).in_(ids),
        )
        .group_by(col(SaleLine.variant_id))
    ).all()
    return dict(physical), dict(reserved)


def lock_variants(session: Session, ids: list[UUID]) -> None:
    session.exec(
        select(Variant.id)
        .where(col(Variant.id).in_(ids))
        .order_by(col(Variant.id))
        .with_for_update()
    ).all()
