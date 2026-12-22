import base64
import re
import uuid
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, Response, UploadFile
from sqlalchemy import select as sa_select
from sqlalchemy.exc import IntegrityError
from sqlmodel import Field, SQLModel, col, func, or_, select

from app.api.deps import CurrentUser, SessionDep
from app.models import (
    GalleryImage,
    Message,
    Product,
    ProductDraft,
    ProductInput,
    ProductPublic,
    ProductsPublic,
    StockEntry,
    Variant,
    get_datetime_utc,
)
from app.product_excel import product_template, read_sheet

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
        ids = ids.where(
            or_(
                Product.category == category,
                col(Product.category).startswith(category + "/", autoescape=True),
            )
            if category
            else Product.category == ""
        )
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
                col(Product.brand).icontains(term, autoescape=True),
                col(Product.tags).icontains(term, autoescape=True),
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
    # The default page only needs IDs, not a second warehouse-wide aggregation.
    if view == "all" and sort == "recent":
        page = select(Product).where(
            col(Product.id).in_(ids),
            select(Variant.id).where(Variant.product_id == Product.id).exists(),
        )
    else:
        page = (
            select(Product).join(stats, col(Product.id) == c.pid).where(filters[view])
        )
    rows = (
        session.exec(
            page.order_by(sort_key, col(Product.id)).offset(skip).limit(limit)
        ).all()
        if skip < counts[view]
        else []
    )
    products = with_stock(session, list(rows))
    if products:
        covers = dict(
            session.exec(
                select(GalleryImage.product_id, GalleryImage.id)
                .where(col(GalleryImage.product_id).in_([p.id for p in products]))
                .distinct(col(GalleryImage.product_id))
                .order_by(
                    col(GalleryImage.product_id),
                    col(GalleryImage.position),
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
    for field in ("brand", "tags", "attributes"):
        if field in body.model_fields_set:
            setattr(product, field, getattr(body, field).strip())
    if "description" in body.model_fields_set:
        product.description = body.description
    refs = {v.image_ref for v in body.variants if v.image_ref}
    refs.update(re.findall(r"!\[图片\]\(photo:([a-z0-9-]+)\)", product.description))
    if refs:
        allowed = {
            str(i)
            for i in session.exec(
                select(GalleryImage.id).where(GalleryImage.product_id == product.id)
            )
        }
        if refs - allowed:
            raise HTTPException(422, "请重新选择本商品图库中的图片")
    previous = {v.code: v for v in product.variants}
    variants = []
    for item in body.variants:
        variant = previous.get(item.code)
        if variant is None:
            variant = Variant.model_validate(
                item, update={"owner_id": product.owner_id, "product_id": product.id}
            )
        else:
            variant.sqlmodel_update(item.model_dump(exclude_unset=True))
        variants.append(variant)
    product.variants = variants
    session.add(product)
    commit_product(session)
    session.refresh(product)
    return with_stock(session, [product])[0]


class DraftVariant(SQLModel):
    image_ref: str = Field(default="", max_length=36)
    code: str = Field(max_length=64)
    spec: str = Field(max_length=100)
    cost: str = Field(max_length=24)
    weight: str = Field(max_length=24)


class DraftRef(SQLModel):
    id: uuid.UUID
    revision: uuid.UUID


class DraftSummary(DraftRef):
    title: str
    updated_at: datetime


class DraftContent(SQLModel):
    brand: str = Field(default="", max_length=80)
    tags: str = Field(default="", max_length=240)
    attributes: str = Field(default="", max_length=2000)
    name: str = Field(max_length=150)
    category: str = Field(max_length=80)
    description: str = Field(max_length=12000)
    variants: list[DraftVariant] = Field(min_length=1, max_length=100)
    images: list[str] = Field(max_length=8)


class DraftWrite(DraftContent):
    draft: DraftRef | None = None


class ProductCreate(ProductInput):
    draft: DraftRef | None = None
    images: list[str] = Field(default_factory=list, max_length=8)


def validate_images(images: list[str]) -> None:
    for image in images:
        try:
            if len(image) > 700000:
                raise ValueError
            raw = base64.b64decode(image, validate=True)
            if not raw.startswith(b"\xff\xd8\xff") or not raw.endswith(b"\xff\xd9"):
                raise ValueError
        except ValueError as exc:
            raise HTTPException(422, "图片格式无效") from exc


def checked_draft(
    session: SessionDep, current_user: CurrentUser, ref: DraftRef
) -> ProductDraft:
    row = session.get(ProductDraft, ref.id, with_for_update=True)
    if not row or row.owner_id != current_user.id:
        raise HTTPException(404, "草稿不存在")
    if row.revision != ref.revision:
        raise HTTPException(409, "草稿已更新，请重新打开")
    return row


class BatchSpecs(SQLModel):
    brand: str = Field(default="", max_length=80)
    tags: str = Field(default="", max_length=240)
    ids: list[uuid.UUID] = Field(min_length=1, max_length=20)
    cost_cents: int | None = Field(default=None, ge=0, le=999999999)
    weight_g: int | None = Field(default=None, ge=0, le=10000000)


@router.post("/batch-specs")
def batch_specs(
    session: SessionDep, current_user: CurrentUser, body: BatchSpecs
) -> Message:
    if (
        body.cost_cents is None
        and body.weight_g is None
        and not (body.brand.strip() or body.tags.strip())
    ):
        raise HTTPException(422, "至少填写一项")
    ids = set(body.ids)
    stmt = select(Product).where(col(Product.id).in_(ids))
    if not current_user.is_superuser:
        stmt = stmt.where(Product.owner_id == current_user.id)
    products = session.exec(stmt.order_by(col(Product.id)).with_for_update()).all()
    if len(products) != len(ids):
        raise HTTPException(404, "商品不存在")
    for product in products:
        if body.brand.strip():
            product.brand = body.brand.strip()
        if body.tags.strip():
            product.tags = body.tags.strip()
        for v in product.variants:
            if body.cost_cents is not None:
                v.cost_cents = body.cost_cents
            if body.weight_g is not None:
                v.weight_g = body.weight_g
    commit_product(session)
    return Message(message="所选商品的规格已更新")


@router.get("/template")
def download_products_template(_current_user: CurrentUser) -> Response:
    return Response(
        content=product_template(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=products.xlsx"},
    )


@router.post("/preview")
def preview_products(file: UploadFile, _current_user: CurrentUser) -> str:
    return read_sheet(file.file.read(2_000_001))


@router.get("/drafts")
def drafts(
    session: SessionDep,
    current_user: CurrentUser,
    skip: Annotated[int, Query(ge=0)] = 0,
) -> list[DraftSummary]:
    rows = session.exec(
        select(
            ProductDraft.id,
            ProductDraft.revision,
            ProductDraft.title,
            ProductDraft.updated_at,
        )
        .where(ProductDraft.owner_id == current_user.id)
        .order_by(col(ProductDraft.updated_at).desc(), col(ProductDraft.id))
        .offset(skip)
        .limit(21)
    )
    return [
        DraftSummary(id=i, revision=r, title=t, updated_at=d) for i, r, t, d in rows
    ]


@router.get("/drafts/{id}")
def read_draft(
    session: SessionDep, current_user: CurrentUser, id: uuid.UUID, revision: uuid.UUID
) -> DraftContent:
    return DraftContent.model_validate(
        checked_draft(session, current_user, DraftRef(id=id, revision=revision)).content
    )


@router.post("/drafts", max_body_size=6_000_000)
def save_draft(
    session: SessionDep, current_user: CurrentUser, body: DraftWrite
) -> DraftSummary:
    validate_images(body.images)
    row = (
        checked_draft(session, current_user, body.draft)
        if body.draft
        else ProductDraft(owner_id=current_user.id, title=body.name, content={})
    )
    row.title = body.name.strip() or "未命名商品"
    row.content = body.model_dump(exclude={"draft"})
    row.updated_at = get_datetime_utc()
    row.revision = uuid.uuid4()
    session.add(row)
    session.commit()
    return DraftSummary.model_validate(row, from_attributes=True)


@router.delete("/drafts/{id}")
def delete_draft(
    session: SessionDep, current_user: CurrentUser, id: uuid.UUID, revision: uuid.UUID
) -> Message:
    session.delete(
        checked_draft(session, current_user, DraftRef(id=id, revision=revision))
    )
    session.commit()
    return Message(message="草稿已删除")


@router.put("/{id}/gallery")
def order_gallery(
    session: SessionDep, current_user: CurrentUser, id: uuid.UUID, ids: list[uuid.UUID]
) -> Message:
    owned(session, current_user, id)
    images = {
        image.id: image
        for image in session.exec(
            select(GalleryImage).where(GalleryImage.product_id == id)
        )
    }
    if len(ids) != len(images) or set(ids) != set(images):
        raise HTTPException(409, "图库已变化，请刷新后重试")
    for index, image_id in enumerate(ids):
        images[image_id].position = index
    session.commit()
    return Message(message="图片顺序已更新")


@router.post("/", max_body_size=6_000_000)
def create_product(
    session: SessionDep, current_user: CurrentUser, body: ProductCreate
) -> ProductPublic:
    validate_images(body.images)
    if body.draft:
        session.delete(checked_draft(session, current_user, body.draft))
    product = Product(name=body.name, owner_id=current_user.id)
    session.add(product)
    session.flush()
    for index, data in enumerate(body.images):
        image = GalleryImage(product_id=product.id, data=data, position=index)
        session.add(image)
        ref = f"new-{index}"
        for variant in body.variants:
            if variant.image_ref == ref:
                variant.image_ref = str(image.id)
        if body.description:
            body.description = body.description.replace(
                f"![图片](photo:{ref})", f"![图片](photo:{image.id})"
            )
    if len(body.description) > 12000:
        raise HTTPException(422, "详情含图片引用，超过 12000 字")
    return save(session, product, body)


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
