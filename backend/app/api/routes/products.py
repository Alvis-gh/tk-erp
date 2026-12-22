import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import select as sa_select
from sqlalchemy.exc import IntegrityError
from sqlmodel import col, func, or_, select

from app.api.deps import CurrentUser, SessionDep
from app.models import (
    GalleryImage,
    Message,
    Product,
    ProductInput,
    ProductPublic,
    ProductsPublic,
    StockEntry,
    Variant,
)

router = APIRouter(prefix="/products", tags=["products"])


@router.get("/")
def read_products(
    session: SessionDep,
    current_user: CurrentUser,
    q: Annotated[str, Query(max_length=150)] = "",
    category: Annotated[str | None, Query(max_length=80)] = None,
    view: Literal["all", "stocked", "empty", "missing", "multiple"] = "all",
    sort: Literal[
        "recent", "stock_desc", "stock_asc", "cost_asc", "cost_desc"
    ] = "recent",
    skip: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> ProductsPublic:
    ids = select(Product.id)
    if not current_user.is_superuser:
        ids = ids.where(Product.owner_id == current_user.id)
    categories = session.exec(
        select(Product.category)
        .where(col(Product.id).in_(ids))
        .distinct()
        .order_by(Product.category)
    ).all()
    if category is not None:
        ids = ids.where(Product.category == category)
    term = q.strip()
    if term:
        matched = select(Variant.product_id).where(
            or_(
                col(Variant.code).icontains(term, autoescape=True),
                col(Variant.spec).icontains(term, autoescape=True),
            )
        )
        ids = ids.where(
            or_(
                col(Product.name).icontains(term, autoescape=True),
                col(Product.category).icontains(term, autoescape=True),
                col(Product.id).in_(matched),
            )
        )
    # Group stock before joining variants so movements cannot inflate SKU counts.
    balances = (
        select(StockEntry.variant_id, func.sum(StockEntry.delta).label("qty"))
        .group_by(col(StockEntry.variant_id))
        .subquery()
    )
    stats = (
        select(
            col(Variant.product_id).label("pid"),
            func.count().label("skus"),
            func.coalesce(func.sum(balances.c.qty), 0).label("qty"),
            func.min(Variant.cost_cents).label("cost"),
        )
        .outerjoin(balances, col(Variant.id) == balances.c.variant_id)
        .where(col(Variant.product_id).in_(ids))
        .group_by(col(Variant.product_id))
        .subquery()
    )
    c = stats.c
    filters = {
        "all": c.skus > 0,
        "stocked": c.qty > 0,
        "empty": c.qty <= 0,
        "missing": ~select(GalleryImage.id)
        .where(GalleryImage.product_id == c.pid)
        .exists(),
        "multiple": c.skus > 1,
    }
    metrics = (
        session.connection()
        .execute(
            sa_select(
                *(func.count().filter(expr) for expr in filters.values()),
                func.coalesce(func.sum(c.skus).filter(filters[view]), 0),
            ).select_from(stats)
        )
        .one()
    )
    counts = dict(zip(filters, metrics[:-1], strict=True))
    sort_key = {
        "stock_desc": c.qty.desc(),
        "stock_asc": c.qty,
        "cost_asc": c.cost,
        "cost_desc": c.cost.desc(),
        "recent": col(Product.created_at).desc(),
    }[sort]
    rows = session.exec(
        select(Product)
        .join(stats, col(Product.id) == c.pid)
        .where(filters[view])
        .order_by(sort_key, col(Product.id))
        .offset(skip)
        .limit(limit)
    ).all()
    products = with_stock(session, list(rows))
    if products:
        covers = dict(
            session.exec(
                select(GalleryImage.product_id, GalleryImage.id)
                .where(col(GalleryImage.product_id).in_([p.id for p in products]))
                .distinct(col(GalleryImage.product_id))
                .order_by(
                    col(GalleryImage.product_id),
                    col(GalleryImage.created_at),
                    col(GalleryImage.id),
                )
            ).all()
        )
        for p in products:
            p.cover_id = covers.get(p.id)
    return ProductsPublic(
        data=products,
        count=counts[view],
        sku_count=metrics[-1],
        categories=list(categories),
        counts=counts,
    )


@router.get("/cover/{id}")
def cover(session: SessionDep, current_user: CurrentUser, id: uuid.UUID) -> str:
    stmt = (
        select(GalleryImage.data)
        .join(Product, col(GalleryImage.product_id) == col(Product.id))
        .where(GalleryImage.id == id)
    )
    if not current_user.is_superuser:
        stmt = stmt.where(Product.owner_id == current_user.id)
    data = session.exec(stmt).first()
    if data is None:
        raise HTTPException(404, "图片不存在")
    return data


def with_stock(session: SessionDep, rows: list[Product]) -> list[ProductPublic]:
    products = [ProductPublic.model_validate(row) for row in rows]
    variants = {v.id: v for p in products for v in p.variants}
    if variants:
        totals = session.exec(
            select(StockEntry.variant_id, func.sum(StockEntry.delta))
            .where(
                col(StockEntry.variant_id).in_(variants),
            )
            .group_by(col(StockEntry.variant_id))
        )
        for variant_id, total in totals:
            if variant_id is not None:
                variants[variant_id].stock = int(total)
    return products


def commit_product(session: SessionDep) -> None:
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        if getattr(exc.orig, "sqlstate", None) == "23503":
            raise HTTPException(
                409, "有订单、采购或库存流水的 SKU 不能删除或更换编码"
            ) from exc
        if getattr(exc.orig, "sqlstate", None) == "23505":
            raise HTTPException(409, "该账号已有相同 SKU 编码，请更换后重试") from exc
        raise


def owned(session: SessionDep, current_user: CurrentUser, id: uuid.UUID) -> Product:
    product = session.get(Product, id, with_for_update=True)
    if not product or (
        not current_user.is_superuser and product.owner_id != current_user.id
    ):
        raise HTTPException(404, "商品不存在")
    return product


def save(session: SessionDep, product: Product, body: ProductInput) -> ProductPublic:
    product.name = body.name
    product.category = body.category
    previous = {v.code: v for v in product.variants}
    variants = []
    for item in body.variants:
        variant = previous.get(item.code)
        if variant is None:
            variant = Variant.model_validate(
                item, update={"owner_id": product.owner_id, "product_id": product.id}
            )
        else:
            variant.sqlmodel_update(item.model_dump())
        variants.append(variant)
    product.variants = variants
    session.add(product)
    commit_product(session)
    session.refresh(product)
    return with_stock(session, [product])[0]


@router.post("/")
def create_product(
    session: SessionDep, current_user: CurrentUser, body: ProductInput
) -> ProductPublic:
    return save(session, Product(name=body.name, owner_id=current_user.id), body)


@router.put("/{id}")
def update_product(
    session: SessionDep, current_user: CurrentUser, id: uuid.UUID, body: ProductInput
) -> ProductPublic:
    return save(session, owned(session, current_user, id), body)


@router.delete("/{id}")
def delete_product(
    session: SessionDep, current_user: CurrentUser, id: uuid.UUID
) -> Message:
    session.delete(owned(session, current_user, id))
    commit_product(session)
    return Message(message="商品已删除")
