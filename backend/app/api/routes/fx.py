import asyncio
import logging
import time
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends, FastAPI, HTTPException
from pydantic import BaseModel, Field, ValidationError
from sqlmodel import Session, col, select

from app.api.deps import SessionDep, get_current_active_superuser, get_current_user
from app.core.config import settings
from app.core.db import engine
from app.models import FxDay, FxSync

router = APIRouter(prefix="/fx", tags=["fx"], dependencies=[Depends(get_current_user)])
CODES = ("MYR", "THB", "VND", "PHP", "SGD", "IDR", "USD", "GBP", "EUR")
LOCAL = timezone(timedelta(hours=8))
HOUR = 3600
logger = logging.getLogger(__name__)


class Feed(BaseModel):
    result: str
    base_code: str
    time_last_update_unix: int
    time_next_update_unix: int
    rates: dict[str, Annotated[Decimal, Field(gt=0, le=10000000, allow_inf_nan=False)]]


def download(now: int) -> FxDay:
    response = httpx.get("https://open.er-api.com/v6/latest/CNY", timeout=8)
    response.raise_for_status()
    feed = Feed.model_validate_json(response.content)
    stamp = feed.time_last_update_unix
    expires = feed.time_next_update_unix
    if (
        feed.result != "success"
        or feed.base_code != "CNY"
        or feed.rates.get("CNY") != 1
        or not now - 2 * 86400 < stamp <= now + 300
        or not stamp < expires <= stamp + 2 * 86400
    ):
        raise ValueError("Unexpected FX feed")
    # Provider returns foreign units per yuan. Orders use yuan per foreign unit.
    rates = {}
    for code in CODES:
        value = feed.rates[code]
        if value < Decimal("0.001"):
            raise ValueError("Invalid rate")
        rates[code] = int(
            (Decimal(100000000) / value).to_integral_value(rounding=ROUND_HALF_UP)
        )
    return FxDay(
        day=datetime.fromtimestamp(stamp, LOCAL).date().isoformat(),
        published=stamp,
        next_update=expires,
        rates=rates,
    )


def sync(session: Session, *, manual: bool = False) -> bool:
    if not settings.TK_FX_ENABLED:
        return False
    # Skip a concurrent fetch instead of queueing other workers behind HTTP.
    state = session.exec(
        select(FxSync).where(FxSync.id == 1).with_for_update(skip_locked=True)
    ).first()
    now = int(time.time())
    if (
        state is None
        or now < state.attempted + HOUR
        or (not manual and now < state.retry_at)
    ):
        session.rollback()
        return False
    state.attempted = now
    state.retry_at = now + HOUR
    latest = session.exec(
        select(FxDay).order_by(col(FxDay.day).desc()).limit(1)
    ).first()
    try:
        snapshot = download(now)
        if latest and snapshot.published < latest.published:
            raise ValueError("Outdated response")
    except (
        httpx.HTTPError,
        ValidationError,
        ValueError,
        KeyError,
        ArithmeticError,
    ) as error:
        logger.warning("ExchangeRate-API refresh failed (%s)", type(error).__name__)
        state.failed = True
    else:
        session.merge(snapshot)
        state.failed = False
        state.success = now
        state.retry_at = max(now + HOUR, snapshot.next_update + 300)
    session.commit()
    return True


def poll() -> None:
    with Session(engine) as session:
        sync(session)


async def worker() -> None:
    while True:
        try:
            await asyncio.to_thread(poll)
        except Exception:
            logger.exception("FX scheduler unavailable")
        await asyncio.sleep(900)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    task = asyncio.create_task(worker()) if settings.TK_FX_ENABLED else None
    try:
        yield
    finally:
        if task:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)


class Rates(BaseModel):
    history: list[FxDay]
    sync: FxSync
    enabled: bool
    stale: bool


@router.get("/")
def rates(session: SessionDep, day: date | None = None) -> Rates:
    query = select(FxDay)
    if day:
        query = query.where(FxDay.day == day.isoformat())
    history = list(session.exec(query.order_by(col(FxDay.day).desc()).limit(90)))
    state = session.get(FxSync, 1)
    if state is None:
        raise HTTPException(503, "汇率服务尚未初始化")
    return Rates(
        history=history,
        sync=state,
        enabled=settings.TK_FX_ENABLED,
        stale=not history or history[0].next_update <= time.time(),
    )


@router.post("/refresh", dependencies=[Depends(get_current_active_superuser)])
def refresh(session: SessionDep) -> Rates:
    if not settings.TK_FX_ENABLED:
        raise HTTPException(409, "已关闭自动汇率")
    if not sync(session, manual=True):
        raise HTTPException(429, "正在更新或一小时内已尝试更新，请稍后再试")
    return rates(session)
