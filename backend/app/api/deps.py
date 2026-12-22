from collections.abc import Generator
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer
from jwt.exceptions import InvalidTokenError
from pydantic import ValidationError
from sqlmodel import Session

from app.core import security
from app.core.config import settings
from app.core.db import engine
from app.models import TokenPayload, User

reusable_oauth2 = OAuth2PasswordBearer(
    tokenUrl=f"{settings.API_V1_STR}/login/access-token"
)


def get_db() -> Generator[Session]:
    with Session(engine) as session:
        yield session


SessionDep = Annotated[Session, Depends(get_db)]
TokenDep = Annotated[str, Depends(reusable_oauth2)]


def get_current_user(session: SessionDep, token: TokenDep) -> User:
    try:
        payload = jwt.decode(
            token, settings.SECRET_KEY, algorithms=[security.ALGORITHM]
        )
        token_data = TokenPayload(**payload)
    except InvalidTokenError, ValidationError:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Could not validate credentials",
        )
    user = session.get(User, token_data.sub)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if not user.is_active:
        raise HTTPException(status_code=400, detail="Inactive user")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def get_current_active_superuser(current_user: CurrentUser) -> User:
    if not current_user.is_superuser:
        raise HTTPException(
            status_code=403, detail="The user doesn't have enough privileges"
        )
    return current_user


def check_write_access(
    request: Request, current_user: CurrentUser, session: SessionDep
) -> None:
    if (
        current_user.read_only
        and not current_user.is_superuser
        and request.method not in {"GET", "HEAD", "OPTIONS"}
    ):
        raise HTTPException(403, "当前账号为只读，不能修改业务数据")
    if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
        route = request.scope["route"]
        module = route.tags[0]
        if module == "studio" and route.endpoint.__name__ in {
            "add_image",
            "remove_image",
            "import_products",
            "change_category",
        }:
            module = "products"
        if not current_user.is_superuser and module in current_user.locked_modules:
            raise HTTPException(403, "当前模块为只读")
        # Commit the audit row together with the business transaction.
        from app.models import Activity

        session.add(
            Activity(
                actor=current_user.id,
                method=request.method,
                route=route.path,
            )
        )
