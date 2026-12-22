import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import FRONTEND_DIR


def test_static_policy(client: TestClient) -> None:
    private = client.get(
        settings.API_V1_STR + "/openapi.json", headers={"Accept-Encoding": "gzip"}
    )
    assert private.headers["cache-control"] == "no-store"
    assert "content-encoding" not in private.headers
    if not (FRONTEND_DIR / "index.html").exists():
        pytest.skip("Requires the production frontend build")
    bundle = max((FRONTEND_DIR / "assets").glob("*.js"), key=lambda p: p.stat().st_size)
    path = "/assets/" + bundle.name
    zipped = client.get(path, headers={"Accept-Encoding": "gzip"})
    assert zipped.headers["content-encoding"] == "gzip"
    assert "immutable" in zipped.headers["cache-control"]
    assert zipped.content == bundle.read_bytes()
    identity = client.get(path, headers={"Accept-Encoding": "identity"})
    assert "content-encoding" not in identity.headers
    assert identity.content == zipped.content
    part = client.get(path, headers={"Range": "bytes=0-31", "Accept-Encoding": "gzip"})
    assert part.status_code == 206 and part.content == identity.content[:32]
    assert "content-encoding" not in part.headers
    shell = client.get("/orders", headers={"Accept": "text/html"})
    assert shell.headers["cache-control"] == "no-cache"
