import time
from datetime import datetime

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, delete

from app.api.routes import fx
from app.core.config import settings
from app.models import FxDay, FxSync


def test_fx(
    client: TestClient,
    db: Session,
    superuser_token_headers: dict[str, str],
    normal_user_token_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    endpoint = settings.API_V1_STR + "/fx/"
    admin = superuser_token_headers
    member = normal_user_token_headers
    assert client.get(endpoint).status_code == 401
    assert client.post(endpoint + "refresh", headers=member).status_code == 403
    assert client.post(endpoint + "refresh", headers=admin).status_code == 409
    monkeypatch.setattr(settings, "TK_FX_ENABLED", True)
    now = int(time.time())
    feed = {
        "result": "success",
        "base_code": "CNY",
        "time_last_update_unix": now - 60,
        "time_next_update_unix": now + 86340,
        "rates": {**dict.fromkeys(fx.CODES, 2), "CNY": 1, "VND": 3500},
    }
    calls = []

    def fetch(url: str, *, timeout: int):
        assert timeout == 8
        calls.append(url)
        return httpx.Response(200, request=httpx.Request("GET", url), json=feed)

    monkeypatch.setattr(fx.httpx, "get", fetch)

    def run():
        return client.post(endpoint + "refresh", headers=admin)

    first = run().json()
    snapshot = first["history"][0]
    assert snapshot["rates"]["VND"] == 28571 and snapshot["rates"]["USD"] == 50000000
    assert (
        snapshot["day"] == datetime.fromtimestamp(now - 60, fx.LOCAL).date().isoformat()
    )
    assert not first["stale"]
    assert run().status_code == 429
    assert not fx.sync(db) and len(calls) == 1
    assert (
        client.get(endpoint, headers=member, params={"day": "2001-01-01"}).json()[
            "history"
        ]
        == []
    )

    def reset():
        db.merge(FxSync(id=1))
        db.commit()

    reset()
    del feed["rates"]["USD"]
    assert run().json()["sync"]["failed"]
    reset()

    def offline(*_args, **_kwargs):
        raise httpx.ConnectTimeout("offline")

    monkeypatch.setattr(fx.httpx, "get", offline)
    cached = run().json()
    assert cached["history"] == [snapshot] and cached["sync"]["failed"]
    db.exec(delete(FxDay))
    reset()
    assert run().json()["history"] == []
    reset()
