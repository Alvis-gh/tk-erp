from fastapi import APIRouter

from app.api.routes import (
    inventory,
    login,
    private,
    products,
    purchases,
    shops,
    users,
    utils,
)
from app.core.config import settings

api_router = APIRouter()
api_router.include_router(login.router)
api_router.include_router(users.router)
api_router.include_router(utils.router)
api_router.include_router(shops.router)
api_router.include_router(products.router)
api_router.include_router(purchases.router)
api_router.include_router(inventory.router)


if settings.FASTAPI_ENV == "development":
    api_router.include_router(private.router)
