import uuid
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy.exc import IntegrityError
from sqlmodel import col, func, or_, select

from app.api.deps import CurrentUser, SessionDep
from app.models import (
    Message,
    Product,
    ProductInput,
    ProductPublic,
    ProductsPublic,
    Purchase,
    PurchaseLine,
    Variant,
)

router = APIRouter(prefix="/products", tags=["products"])


@router.get("/")
def read_products(
    session: SessionDep,
    current_user: CurrentUser,
    q: Annotated[str, Query(max_length=150)] = "",
    skip: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> ProductsPublic:
    ids = select(Product.id)
    if not current_user.is_superuser:
        ids = ids.where(Product.owner_id == current_user.id)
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
    count = session.exec(select(func.count()).select_from(ids.subquery())).one()
    sku_count = session.exec(
        select(func.count())
        .select_from(Variant)
        .where(col(Variant.product_id).in_(ids))
    ).one()
    rows = session.exec(
        select(Product)
        .where(col(Product.id).in_(ids))
        .order_by(col(Product.created_at).desc(), col(Product.id))
        .offset(skip)
        .limit(limit)
    ).all()
    return ProductsPublic(
        data=with_stock(session, list(rows)),
        count=count,
        sku_count=sku_count,
    )


def with_stock(session: SessionDep, rows: list[Product]) -> list[ProductPublic]:
    products = [ProductPublic.model_validate(row) for row in rows]
    variants = {v.id: v for p in products for v in p.variants}
    if variants:
        totals = session.exec(
            select(PurchaseLine.variant_id, func.sum(PurchaseLine.quantity))
            .join(Purchase, col(Purchase.id) == col(PurchaseLine.purchase_id))
            .where(
                col(Purchase.received_at).is_not(None),
                col(PurchaseLine.variant_id).in_(variants),
            )
            .group_by(col(PurchaseLine.variant_id))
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
            raise HTTPException(409, "有采购记录的 SKU 不能删除或更换编码") from exc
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
