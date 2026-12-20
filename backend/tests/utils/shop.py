from sqlmodel import Session

from app import crud
from app.models import Shop, ShopCreate
from tests.utils.user import create_random_user
from tests.utils.utils import random_lower_string


def create_random_shop(db: Session) -> Shop:
    user = create_random_user(db)
    owner_id = user.id
    assert owner_id is not None
    name = random_lower_string()
    notes = random_lower_string()
    shop_in = ShopCreate(
        market="US", shop_code=random_lower_string(), name=name, notes=notes
    )
    return crud.create_shop(session=db, shop_in=shop_in, owner_id=owner_id)
