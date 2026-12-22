from uuid import uuid4

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import ValidationError

from app.api.deps import CurrentUser, SessionDep
from app.models import OrderLab, User
from app.order_lab import LabCommand, LabResult, LabState, execute
from app.tiktok import Market, PlatformError

router = APIRouter(prefix="/orders/lab", tags=["orders"])


def result(state: LabState, message: str) -> LabResult:
    return LabResult(
        state=state,
        message=message,
        available={sku: state.available(sku) for sku in state.stock},
    )


@router.get("/{market}")
def read_lab(
    session: SessionDep, current_user: CurrentUser, market: Market
) -> LabResult:
    record = session.get(OrderLab, (current_user.id, market))
    return result(
        LabState.model_validate(record.snapshot) if record else LabState(), ""
    )


@router.post("/{market}")
def run_lab(
    session: SessionDep, current_user: CurrentUser, market: Market, body: LabCommand
) -> LabResult:
    # Serialize the first snapshot insert as well as subsequent mutations per account.
    account = session.get(
        User, current_user.id, with_for_update=True, populate_existing=True
    )
    # The account may have been disabled or made read-only while waiting.
    if (
        not account
        or not account.is_active
        or (
            not account.is_superuser
            and (account.read_only or "orders" in account.locked_modules)
        )
    ):
        raise HTTPException(403, "当前账号无订单操作权限")
    record = session.get(OrderLab, (current_user.id, market), with_for_update=True)
    state = LabState.model_validate(record.snapshot) if record else LabState()
    if body.revision != state.revision:
        raise HTTPException(409, "演练进度已变化，请刷新后核对")
    if body.action == "reset":
        state = LabState()
        message = "已重置当前站点演练"
    else:
        try:
            message = execute(state, market, body)
        except PlatformError as exc:
            raise HTTPException(422, str(exc)) from exc
        except (httpx.HTTPError, ValidationError) as exc:
            raise HTTPException(502, "模拟平台响应异常，未保存操作") from exc
    state.revision = uuid4()
    response = result(state, message)
    if record is None:
        record = OrderLab(owner_id=current_user.id, market=market, snapshot={})
    record.snapshot = state.model_dump(mode="json")
    session.add(record)
    session.commit()
    return response
