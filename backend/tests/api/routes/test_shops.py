import uuid

from fastapi.testclient import TestClient
from sqlmodel import Session

from app.core.config import settings
from tests.utils.shop import create_random_shop


def test_create_shop(
    client: TestClient, superuser_token_headers: dict[str, str]
) -> None:
    data = {
        "market": "US",
        "shop_code": str(uuid.uuid4()),
        "name": "Foo",
        "notes": "Fighters",
    }
    response = client.post(
        f"{settings.API_V1_STR}/shops/",
        headers=superuser_token_headers,
        json=data,
    )
    assert response.status_code == 200
    content = response.json()
    assert content["name"] == data["name"]
    assert content["notes"] == data["notes"]
    assert "id" in content
    assert "owner_id" in content


def test_read_shop(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    shop = create_random_shop(db)
    response = client.get(
        f"{settings.API_V1_STR}/shops/{shop.id}",
        headers=superuser_token_headers,
    )
    assert response.status_code == 200
    content = response.json()
    assert content["name"] == shop.name
    assert content["notes"] == shop.notes
    assert content["id"] == str(shop.id)
    assert content["owner_id"] == str(shop.owner_id)


def test_read_shop_not_found(
    client: TestClient, superuser_token_headers: dict[str, str]
) -> None:
    response = client.get(
        f"{settings.API_V1_STR}/shops/{uuid.uuid4()}",
        headers=superuser_token_headers,
    )
    assert response.status_code == 404
    content = response.json()
    assert content["detail"] == "Shop not found"


def test_read_shop_not_enough_permissions(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    shop = create_random_shop(db)
    response = client.get(
        f"{settings.API_V1_STR}/shops/{shop.id}",
        headers=normal_user_token_headers,
    )
    assert response.status_code == 403
    content = response.json()
    assert content["detail"] == "Not enough permissions"


def test_read_shops(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    create_random_shop(db)
    create_random_shop(db)
    response = client.get(
        f"{settings.API_V1_STR}/shops/",
        headers=superuser_token_headers,
    )
    assert response.status_code == 200
    content = response.json()
    assert len(content["data"]) >= 2


def test_update_shop(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    shop = create_random_shop(db)
    data = {
        "market": "US",
        "shop_code": str(uuid.uuid4()),
        "name": "Updated name",
        "notes": "Updated notes",
    }
    response = client.put(
        f"{settings.API_V1_STR}/shops/{shop.id}",
        headers=superuser_token_headers,
        json=data,
    )
    assert response.status_code == 200
    content = response.json()
    assert content["name"] == data["name"]
    assert content["notes"] == data["notes"]
    assert content["id"] == str(shop.id)
    assert content["owner_id"] == str(shop.owner_id)


def test_update_shop_not_found(
    client: TestClient, superuser_token_headers: dict[str, str]
) -> None:
    data = {
        "market": "US",
        "shop_code": str(uuid.uuid4()),
        "name": "Updated name",
        "notes": "Updated notes",
    }
    response = client.put(
        f"{settings.API_V1_STR}/shops/{uuid.uuid4()}",
        headers=superuser_token_headers,
        json=data,
    )
    assert response.status_code == 404
    content = response.json()
    assert content["detail"] == "Shop not found"


def test_update_shop_not_enough_permissions(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    shop = create_random_shop(db)
    data = {
        "market": "US",
        "shop_code": str(uuid.uuid4()),
        "name": "Updated name",
        "notes": "Updated notes",
    }
    response = client.put(
        f"{settings.API_V1_STR}/shops/{shop.id}",
        headers=normal_user_token_headers,
        json=data,
    )
    assert response.status_code == 403
    content = response.json()
    assert content["detail"] == "Not enough permissions"


def test_delete_shop(
    client: TestClient, superuser_token_headers: dict[str, str], db: Session
) -> None:
    shop = create_random_shop(db)
    response = client.delete(
        f"{settings.API_V1_STR}/shops/{shop.id}",
        headers=superuser_token_headers,
    )
    assert response.status_code == 200
    content = response.json()
    assert content["message"] == "Shop deleted successfully"


def test_delete_shop_not_found(
    client: TestClient, superuser_token_headers: dict[str, str]
) -> None:
    response = client.delete(
        f"{settings.API_V1_STR}/shops/{uuid.uuid4()}",
        headers=superuser_token_headers,
    )
    assert response.status_code == 404
    content = response.json()
    assert content["detail"] == "Shop not found"


def test_delete_shop_not_enough_permissions(
    client: TestClient, normal_user_token_headers: dict[str, str], db: Session
) -> None:
    shop = create_random_shop(db)
    response = client.delete(
        f"{settings.API_V1_STR}/shops/{shop.id}",
        headers=normal_user_token_headers,
    )
    assert response.status_code == 403
    content = response.json()
    assert content["detail"] == "Not enough permissions"


def test_shop_scope_and_normalization(
    client: TestClient,
    normal_user_token_headers: dict[str, str],
    superuser_token_headers: dict[str, str],
) -> None:
    url = f"{settings.API_V1_STR}/shops/"
    body = {
        "market": "us",
        "shop_code": "  " + str(uuid.uuid4()) + " ",
        "name": "  示例店  ",
    }
    response = client.post(url, headers=normal_user_token_headers, json=body)
    assert response.status_code == 200
    shop = response.json()
    assert shop["market"] == "US" and shop["name"] == "示例店"
    assert shop["shop_code"] == body["shop_code"].strip()
    assert (
        client.post(url, headers=normal_user_token_headers, json=body).status_code
        == 409
    )
    assert (
        client.post(
            url, headers=normal_user_token_headers, json={**body, "name": "  "}
        ).status_code
        == 422
    )
    assert (
        client.post(
            url, headers=normal_user_token_headers, json={**body, "market": "11"}
        ).status_code
        == 422
    )
    assert (
        client.get(
            url, headers=normal_user_token_headers, params={"limit": 101}
        ).status_code
        == 422
    )
    assert (
        client.get(url + shop["id"], headers=superuser_token_headers).status_code == 200
    )
    assert (
        client.delete(url + shop["id"], headers=normal_user_token_headers).status_code
        == 200
    )


def test_production_signup_disabled(client: TestClient) -> None:
    from unittest.mock import patch

    with patch.object(settings, "FASTAPI_ENV", None):
        assert (
            client.post(
                f"{settings.API_V1_STR}/users/signup",
                json={"email": "test@example.org", "password": "12345678"},
            ).status_code
            == 403
        )
