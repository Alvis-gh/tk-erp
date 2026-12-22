from fastapi import APIRouter, Depends

from app.api.deps import check_write_access
from app.api.routes import (
    fx,
    inventory,
    login,
    order_lab,
    orders,
    private,
    products,
    purchases,
    shops,
    studio,
    users,
    utils,
)
from app.core.config import settings

api_router = APIRouter()
api_router.include_router(login.router)
api_router.include_router(users.router)
api_router.include_router(utils.router)
api_router.include_router(fx.router)
business = APIRouter(dependencies=[Depends(check_write_access)])
business.include_router(order_lab.router)
business.include_router(orders.router)
business.include_router(studio.router)
business.include_router(shops.router)
business.include_router(products.router)
business.include_router(purchases.router)
business.include_router(inventory.router)
api_router.include_router(business)


if settings.FASTAPI_ENV == "development":
    api_router.include_router(private.router)
