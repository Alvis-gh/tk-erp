from concurrent.futures import ThreadPoolExecutor
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, func, select

from app.core.config import settings
from app.models import Sale, Shop, StockEntry
from app.order_lab import BAG, CUP

base = settings.API_V1_STR + "/orders/lab/"


def test_cycle(
    client: TestClient,
    db: Session,
    normal_user_token_headers: dict[str, str],
    superuser_token_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def block(*_args: Any, **_kwargs: Any) -> None:
        pytest.fail("offline lab must not make external requests")

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", block)
    a = normal_user_token_headers
    url = base + "MY"

    def counts() -> list[int]:
        return [
            db.exec(select(func.count()).select_from(model)).one()
            for model in (Sale, StockEntry, Shop)
        ]

    before = counts()
    assert client.get(url).status_code == 401
    assert client.post(url, json={"action": "sync"}).status_code == 401
    assert client.get(base + "XX", headers=a).status_code == 422

    def read() -> dict[str, Any]:
        return dict(client.get(url, headers=a).json()["state"])

    def run(
        action: str, number: str = "90001", expected: int = 200, **extra: str
    ) -> dict[str, Any]:
        old = read()
        r = client.post(
            url,
            headers=a,
            json={
                "revision": old["revision"],
                "action": action,
                "order_id": number,
                **extra,
            },
        )
        assert r.status_code == expected, r.text
        if expected != 200:
            assert read() == old
            return {}
        return dict(r.json())

    admin_before = client.get(url, headers=superuser_token_headers).json()["state"]
    other_before = client.get(base + "TH", headers=a).json()["state"]
    run("reset")
    first = run("sync")
    assert len(first["state"]["orders"]) == 5 and first["available"][CUP] == 9
    assert run("sync")["state"]["orders"] == first["state"]["orders"]
    assert (
        client.get(url, headers=superuser_token_headers).json()["state"] == admin_before
    )
    assert client.get(base + "TH", headers=a).json()["state"] == other_before
    run("ship", "90004", 422, tracking="UNPAID")
    assert run("pay", "90004")["available"][CUP] == 8
    assert run("cancel", "90004")["available"][CUP] == 9
    run("ship", "90002", 422, tracking="SHORT")
    assert run("restock", "90002")["state"]["orders"]["90002"]["state"] == "ready"
    run("map", "90003", 422, mapped_sku="OTHER")
    assert run("map", "90003", mapped_sku=CUP)["available"][CUP] == 8
    run("ship", expected=422)
    run("refund", expected=422, reason="X")
    shipped = run("ship", tracking="T-1")
    assert shipped["available"][CUP] == 8 and shipped["state"]["stock"][CUP] == 10
    run("ship", expected=422, tracking="T-2")
    run("ship", "90005", 422, tracking="t-1")
    run("deliver")
    run("return", expected=422)
    run("return", reason="不合适")
    run("receive", expected=422)
    run("reject", reason="资料待补")
    run("return", reason="已补充")
    run("approve")
    assert run("send_back", tracking="BACK-1")["state"]["stock"][CUP] == 10
    returned = run("receive")
    assert returned["state"]["stock"][CUP] == 12
    assert returned["state"]["orders"]["90001"]["refund"] == "39.90"
    run("receive", expected=422)
    run("ship", "90002", tracking="T-2")
    run("deliver", "90002")
    run("refund", "90002", reason="破损")
    refunded = run("approve", "90002")
    assert refunded["state"]["stock"][BAG] == 0
    assert refunded["state"]["orders"]["90002"]["state"] == "refunded"
    run("approve", "90002", 422)
    run("generate")
    synced = run("sync")
    assert len(synced["state"]["orders"]) == 6
    assert synced["state"]["orders"]["90001"]["state"] == "returned"
    assert synced["state"]["orders"]["90002"]["state"] == "refunded"
    assert counts() == before
    assert run("reset")["state"]["orders"] == {}


def test_race(client: TestClient, normal_user_token_headers: dict[str, str]) -> None:
    url = base + "SG"
    headers = normal_user_token_headers
    state = client.get(url, headers=headers).json()["state"]
    for action in ("reset", "sync"):
        state = client.post(
            url, headers=headers, json={"revision": state["revision"], "action": action}
        ).json()["state"]

    def send(_: int) -> int:
        return client.post(
            url,
            headers=headers,
            json={
                "revision": state["revision"],
                "order_id": "90001",
                "action": "ship",
                "tracking": "T1",
            },
        ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(send, range(2))) == [200, 409]
    assert client.get(url, headers=headers).json()["state"]["stock"][CUP] == 10
