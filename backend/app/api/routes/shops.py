import uuid
from typing import Any

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy.exc import IntegrityError
from sqlmodel import col, func, select

from app.api.deps import CurrentUser, SessionDep
from app.models import Message, Shop, ShopCreate, ShopPublic, ShopsPublic, ShopUpdate

router = APIRouter(prefix="/shops", tags=["shops"])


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
