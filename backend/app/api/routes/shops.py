import uuid
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException, Query
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlmodel import col, func, select

from app.api.deps import CurrentUser, SessionDep
from app.models import (
    Message,
    Shop,
    ShopCreate,
    ShopPublic,
    ShopsPublic,
    ShopUpdate,
    Variant,
)
from app.tiktok import Market, PlatformError, Scenario
from app.tiktok_mock import Exercise, Outcome, Preview, exercise, simulate

router = APIRouter(prefix="/shops", tags=["shops"])


@router.post("/tiktok/exercise")
def tiktok_exercise(body: Exercise, _current_user: CurrentUser) -> Outcome:
    try:
        return exercise(body)
    except PlatformError as exc:
        raise HTTPException(502, str(exc)) from exc
    except (ValidationError, httpx.HTTPError, KeyError, IndexError) as exc:
        raise HTTPException(502, "模拟接口响应异常") from exc


@router.get("/tiktok/preview")
def tiktok_preview(
    session: SessionDep,
    current_user: CurrentUser,
    market: Market = "MY",
    scenario: Scenario = "normal",
) -> Preview:
    try:
        preview = simulate(market, scenario)
    except PlatformError as exc:
        raise HTTPException(502, str(exc)) from exc
    except (ValidationError, httpx.HTTPError) as exc:
        raise HTTPException(502, "模拟接口响应异常") from exc
    codes = {
        sku.seller_sku
        for product in preview.products
        for sku in product.skus
        if sku.seller_sku
    }
    preview.matched = sorted(
        session.exec(
            select(Variant.code).where(
                Variant.owner_id == current_user.id, col(Variant.code).in_(codes)
            )
        ).all()
    )
    return preview


@router.get("/", response_model=ShopsPublic)
def read_shops(
    session: SessionDep,
    current_user: CurrentUser,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=100),
) -> Any:
    """
    Retrieve shops.
    """

    if current_user.is_superuser:
        count_statement = select(func.count()).select_from(Shop)
        count = session.exec(count_statement).one()
        statement = (
            select(Shop).order_by(col(Shop.created_at).desc()).offset(skip).limit(limit)
        )
        shops = session.exec(statement).all()
    else:
        count_statement = (
            select(func.count())
            .select_from(Shop)
            .where(Shop.owner_id == current_user.id)
        )
        count = session.exec(count_statement).one()
        statement = (
            select(Shop)
            .where(Shop.owner_id == current_user.id)
            .order_by(col(Shop.created_at).desc())
            .offset(skip)
            .limit(limit)
        )
        shops = session.exec(statement).all()

    shops_public = [ShopPublic.model_validate(shop) for shop in shops]
    return ShopsPublic(data=shops_public, count=count)


@router.get("/{id}", response_model=ShopPublic)
def read_shop(session: SessionDep, current_user: CurrentUser, id: uuid.UUID) -> Any:
    """
    Get shop by ID.
    """
    shop = session.get(Shop, id)
    if not shop:
        raise HTTPException(status_code=404, detail="Shop not found")
    if not current_user.is_superuser and (shop.owner_id != current_user.id):
        raise HTTPException(status_code=403, detail="Not enough permissions")
    return shop


@router.post("/", response_model=ShopPublic)
def create_shop(
    *, session: SessionDep, current_user: CurrentUser, shop_in: ShopCreate
) -> Any:
    """
    Create new shop.
    """
    shop = Shop.model_validate(shop_in, update={"owner_id": current_user.id})
    return save_shop(session, shop)


@router.put("/{id}", response_model=ShopPublic)
def update_shop(
    *,
    session: SessionDep,
    current_user: CurrentUser,
    id: uuid.UUID,
    shop_in: ShopUpdate,
) -> Any:
    """
    Update an shop.
    """
    shop = session.get(Shop, id)
    if not shop:
        raise HTTPException(status_code=404, detail="Shop not found")
    if not current_user.is_superuser and (shop.owner_id != current_user.id):
        raise HTTPException(status_code=403, detail="Not enough permissions")
    update_dict = shop_in.model_dump(exclude_unset=True)
    shop.sqlmodel_update(update_dict)
    return save_shop(session, shop)


@router.delete("/{id}")
def delete_shop(
    session: SessionDep, current_user: CurrentUser, id: uuid.UUID
) -> Message:
    """
    Delete an shop.
    """
    shop = session.get(Shop, id)
    if not shop:
        raise HTTPException(status_code=404, detail="Shop not found")
    if not current_user.is_superuser and (shop.owner_id != current_user.id):
        raise HTTPException(status_code=403, detail="Not enough permissions")
    session.delete(shop)
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise HTTPException(409, detail="该店铺已有销售订单，不能删除") from exc
    return Message(message="Shop deleted successfully")


def save_shop(session: SessionDep, shop: Shop) -> Shop:
    session.add(shop)
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise HTTPException(status_code=409, detail="该市场已登记此店铺编号") from exc
    session.refresh(shop)
    return shop
