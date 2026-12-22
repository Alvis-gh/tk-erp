import uuid
from datetime import UTC, datetime
from typing import Literal

from pydantic import EmailStr, ValidationInfo, field_validator
from sqlalchemy import JSON, BigInteger, UniqueConstraint
from sqlmodel import Field, Relationship, SQLModel


def get_datetime_utc() -> datetime:
    return datetime.now(UTC)


# Shared properties
class UserBase(SQLModel):
    email: EmailStr = Field(unique=True, index=True, max_length=255)
    is_active: bool = True
    is_superuser: bool = False
    locked_modules: list[str] = Field(default_factory=list, sa_type=JSON)
    read_only: bool = False
    full_name: str | None = Field(default=None, max_length=255)


# Properties to receive via API on creation
class UserCreate(UserBase):
    password: str = Field(min_length=8, max_length=128)


class UserRegister(SQLModel):
    email: EmailStr = Field(max_length=255)
    password: str = Field(min_length=8, max_length=128)
    full_name: str | None = Field(default=None, max_length=255)


# Properties to receive via API on update, all are optional
class UserUpdate(SQLModel):
    email: EmailStr | None = Field(default=None, max_length=255)
    is_active: bool | None = None
    is_superuser: bool | None = None
    locked_modules: list[str] = Field(default_factory=list)
    read_only: bool | None = None
    full_name: str | None = Field(default=None, max_length=255)
    password: str | None = Field(default=None, min_length=8, max_length=128)


class UserUpdateMe(SQLModel):
    full_name: str | None = Field(default=None, max_length=255)
    email: EmailStr | None = Field(default=None, max_length=255)


class UpdatePassword(SQLModel):
    current_password: str = Field(min_length=8, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


# Database model, database table inferred from class name
class User(UserBase, table=True):
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    hashed_password: str
    created_at: datetime | None = Field(default_factory=get_datetime_utc)
    shops: list[Shop] = Relationship(back_populates="owner", cascade_delete=True)
    products: list[Product] = Relationship(
        back_populates="owner", passive_deletes="all"
    )


# Properties to return via API, id is always required
class UserPublic(UserBase):
    id: uuid.UUID
    created_at: datetime | None = None


class UsersPublic(SQLModel):
    data: list[UserPublic]
    count: int


# Shared properties
class ShopBase(SQLModel):
    market: str = Field(min_length=2, max_length=2)
    shop_code: str = Field(min_length=1, max_length=80)

    @field_validator("market")
    @classmethod
    def validate_market(cls, value: str) -> str:
        if not value.isascii() or not value.isalpha():
            raise ValueError("请输入两位市场代码")
        return value.upper()

    @field_validator("name", "shop_code", mode="before")
    @classmethod
    def normalize_text(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value

    name: str = Field(min_length=1, max_length=255)
    notes: str | None = Field(default=None, max_length=255)


# Properties to receive on shop creation
class ShopCreate(ShopBase):
    pass


# Properties to receive on shop update
class ShopUpdate(ShopBase):
    pass


# Database model, database table inferred from class name
class Shop(ShopBase, table=True):
    __table_args__ = (
        UniqueConstraint("market", "shop_code", name="uq_shop_market_code"),
    )
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    created_at: datetime | None = Field(default_factory=get_datetime_utc)
    owner_id: uuid.UUID = Field(
        foreign_key="user.id", nullable=False, ondelete="CASCADE"
    )
    owner: User | None = Relationship(back_populates="shops")


# Properties to return via API, id is always required
class ShopPublic(ShopBase):
    id: uuid.UUID
    owner_id: uuid.UUID
    created_at: datetime | None = None


class ShopsPublic(SQLModel):
    data: list[ShopPublic]
    count: int


# Generic message
class Message(SQLModel):
    message: str


# JSON payload containing access token
class Token(SQLModel):
    access_token: str
    token_type: str = "bearer"


# Contents of JWT token
class TokenPayload(SQLModel):
    sub: str | None = None


class NewPassword(SQLModel):
    token: str
    new_password: str = Field(min_length=8, max_length=128)


class AiPreference(SQLModel, table=True):
    id: int = Field(default=1, primary_key=True)
    enabled: bool = True
    model: str = Field(default="", max_length=160)


class VariantBase(SQLModel):
    image_ref: str = Field(default="", max_length=36)
    code: str = Field(min_length=1, max_length=64)
    spec: str = Field(min_length=1, max_length=100)
    cost_cents: int = Field(ge=0, le=999999999)
    weight_g: int = Field(ge=0, le=10000000)

    @field_validator("code", "spec", mode="before")
    @classmethod
    def normalize(cls, value: object, info: ValidationInfo) -> object:
        if isinstance(value, str):
            return value.strip().upper() if info.field_name == "code" else value.strip()
        return value


class ProductBase(SQLModel):
    brand: str = Field(default="", max_length=80)
    tags: str = Field(default="", max_length=240)
    attributes: str = Field(default="", max_length=2000)
    description: str = Field(default="", max_length=12000)
    name: str = Field(min_length=1, max_length=150)
    category: str = Field(default="", max_length=80)

    @field_validator("category")
    @classmethod
    def normalize_path(cls, value: str) -> str:
        return "/".join(part.strip() for part in value.split("/") if part.strip())

    @field_validator("name", "category", mode="before")
    @classmethod
    def trim(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class ProductInput(ProductBase):
    variants: list[VariantBase] = Field(min_length=1, max_length=100)

    @field_validator("variants")
    @classmethod
    def distinct_codes(cls, variants: list[VariantBase]) -> list[VariantBase]:
        if len({v.code for v in variants}) != len(variants):
            raise ValueError("SKU 编码不能重复")
        return variants


class Product(ProductBase, table=True):
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: uuid.UUID = Field(foreign_key="user.id", index=True)
    owner: User = Relationship(
        back_populates="products", sa_relationship_kwargs={"lazy": "selectin"}
    )

    @property
    def owner_name(self) -> str:
        return self.owner.full_name or self.owner.email

    created_at: datetime = Field(default_factory=get_datetime_utc)
    variants: list[Variant] = Relationship(
        back_populates="product",
        cascade_delete=True,
        sa_relationship_kwargs={"lazy": "selectin", "order_by": "Variant.code"},
    )


class Variant(VariantBase, table=True):
    __table_args__ = (
        UniqueConstraint("owner_id", "code", name="uq_variant_owner_code"),
    )
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: uuid.UUID = Field(foreign_key="user.id")
    product_id: uuid.UUID = Field(
        foreign_key="product.id", ondelete="CASCADE", index=True
    )
    product: Product = Relationship(back_populates="variants")


class VariantPublic(VariantBase):
    stock: int = 0
    id: uuid.UUID


class ProductPublic(ProductBase):
    created_at: datetime
    cover_id: uuid.UUID | None = None
    owner_name: str
    id: uuid.UUID
    variants: list[VariantPublic]


class ProductsPublic(SQLModel):
    categories: list[str]
    counts: dict[str, int]
    data: list[ProductPublic]
    count: int
    sku_count: int


class SupplierInput(SQLModel):
    name: str = Field(min_length=1, max_length=120)
    contact: str = Field(default="", max_length=100)
    phone: str = Field(default="", max_length=50)
    notes: str = Field(default="", max_length=300)

    @field_validator("name", "contact", "phone", "notes", mode="before")
    @classmethod
    def trim(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class Supplier(SupplierInput, table=True):
    __table_args__ = (
        UniqueConstraint("owner_id", "name", name="uq_supplier_owner_name"),
    )
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: uuid.UUID = Field(foreign_key="user.id", index=True)


class SupplierPublic(SupplierInput):
    id: uuid.UUID
    owner_id: uuid.UUID
    owner_name: str


class PurchaseItem(SQLModel):
    variant_id: uuid.UUID
    quantity: int = Field(ge=1, le=50000)
    price_cents: int = Field(ge=0, le=999999999)


class PurchaseInput(SQLModel):
    warehouse_id: uuid.UUID | None = None
    supplier_id: uuid.UUID
    lines: list[PurchaseItem] = Field(min_length=1, max_length=100)
    notes: str = Field(default="", max_length=300)


class Purchase(SQLModel, table=True):
    warehouse_id: uuid.UUID | None = Field(default=None, foreign_key="warehouse.id")
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    supplier_id: uuid.UUID = Field(foreign_key="supplier.id", index=True)
    supplier_name: str = Field(max_length=120)
    notes: str = Field(max_length=300)
    created_at: datetime = Field(default_factory=get_datetime_utc)
    received_at: datetime | None = None
    cancelled_at: datetime | None = None
    lines: list[PurchaseLine] = Relationship(
        sa_relationship_kwargs={"lazy": "selectin", "order_by": "PurchaseLine.code"}
    )


class PurchaseLine(SQLModel, table=True):
    received: int = 0
    purchase_id: uuid.UUID = Field(
        foreign_key="purchase.id", ondelete="CASCADE", primary_key=True
    )
    code: str = Field(max_length=64, primary_key=True)
    variant_id: uuid.UUID | None = Field(foreign_key="variant.id", index=True)
    product_name: str = Field(max_length=150)
    spec: str = Field(max_length=100)
    quantity: int
    price_cents: int


class PurchasePublic(SQLModel):
    warehouse_id: uuid.UUID | None
    id: uuid.UUID
    supplier_name: str
    supplier_id: uuid.UUID
    notes: str
    created_at: datetime
    received_at: datetime | None
    cancelled_at: datetime | None
    lines: list[PurchaseLine]


class PurchasePage(SQLModel):
    data: list[PurchasePublic]
    count: int
    pending: int
    received: int


class SkuChoice(SQLModel):
    id: uuid.UUID
    owner_id: uuid.UUID
    code: str
    spec: str
    name: str
    cost_cents: int


DEFAULT_WAREHOUSE = uuid.UUID("00000000-0000-4000-8000-000000000001")


class WarehouseInput(SQLModel):
    name: str = Field(min_length=1, max_length=80)

    @field_validator("name", mode="before")
    @classmethod
    def trim(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class Warehouse(WarehouseInput, table=True):
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    name: str = Field(unique=True, max_length=80)


class StockEntry(SQLModel, table=True):
    __table_args__ = (
        UniqueConstraint(
            "reference", "variant_id", "warehouse_id", name="uq_stock_event"
        ),
    )
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    warehouse_id: uuid.UUID = Field(foreign_key="warehouse.id", index=True)
    variant_id: uuid.UUID = Field(foreign_key="variant.id", index=True)
    reference: uuid.UUID
    kind: str = Field(max_length=20)
    delta: int
    notes: str = Field(max_length=300, default="")
    actor_id: uuid.UUID | None = Field(
        default=None, foreign_key="user.id", ondelete="SET NULL"
    )
    created_at: datetime = Field(default_factory=get_datetime_utc)


class PickLocation(SQLModel):
    zone: str = Field(default="", max_length=32)
    rack: str = Field(default="", max_length=32)
    bin_code: str = Field(default="", max_length=32)


class SafetyLevel(PickLocation, table=True):
    warehouse_id: uuid.UUID = Field(foreign_key="warehouse.id", primary_key=True)
    variant_id: uuid.UUID = Field(
        foreign_key="variant.id", ondelete="CASCADE", primary_key=True
    )
    minimum: int


class StockAction(SQLModel):
    reference: uuid.UUID
    variant_id: uuid.UUID
    warehouse_id: uuid.UUID
    destination_id: uuid.UUID | None = None
    kind: Literal["in", "out", "transfer", "count"]
    quantity: int = Field(ge=0, le=1000000000)
    expected: int = Field(ge=0)
    notes: str = Field(default="", max_length=300)


class StockRow(PickLocation):
    sold_30d: int = 0
    incoming: int = 0
    unassigned: int = 0
    reserved: int
    available: int
    id: uuid.UUID
    name: str
    code: str
    spec: str
    owner_name: str
    quantity: int
    cost_cents: int
    minimum: int


class StockHistory(SQLModel):
    id: uuid.UUID
    reference: uuid.UUID
    name: str
    spec: str
    code: str
    kind: str
    delta: int
    notes: str
    actor: str
    created_at: datetime


class StockHistoryPage(SQLModel):
    data: list[StockHistory]
    more: bool


Currency = Literal["CNY", "USD", "MYR", "SGD", "THB", "PHP", "VND", "IDR", "GBP", "EUR"]


class SalesItem(SQLModel):
    code: str = Field(min_length=1, max_length=64)
    quantity: int = Field(ge=1, le=50000)
    price_cents: int = Field(ge=1, le=999999999)


class OrderInput(SQLModel):
    ordered_at: datetime | None = None

    @field_validator("ordered_at")
    @classmethod
    def valid_time(cls, value: datetime | None) -> datetime | None:
        if value is not None and (
            value.tzinfo is None or value > get_datetime_utc() or value.year < 2000
        ):
            raise ValueError("下单时间应包含时区，且不能晚于当前时间")
        return value

    number: str = Field(min_length=1, max_length=80)
    currency: Currency
    rate_e8: int = Field(ge=1, le=100000000000)
    fee_cents: int = Field(default=0, ge=0, le=999999999)
    shipping_cents: int = Field(default=0, ge=0, le=999999999)
    lines: list[SalesItem] = Field(min_length=1, max_length=50)

    @field_validator("number", mode="before")
    @classmethod
    def strip_number(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class OrderBatch(SQLModel):
    shop_id: uuid.UUID
    warehouse_id: uuid.UUID
    mode: Literal["manual", "excel", "simulation"]
    orders: list[OrderInput] = Field(min_length=1, max_length=200)


class Sale(SQLModel, table=True):
    expenses: dict[str, int] = Field(default_factory=dict, sa_type=JSON)
    payout: int | None = Field(default=None, sa_type=BigInteger)

    __table_args__ = (
        UniqueConstraint("shop_id", "number", name="uq_sale_shop_number"),
    )
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    shop_id: uuid.UUID = Field(foreign_key="shop.id", index=True)
    warehouse_id: uuid.UUID = Field(foreign_key="warehouse.id", index=True)
    number: str = Field(max_length=80)
    currency: str = Field(max_length=3)
    rate_e8: int = Field(sa_type=BigInteger)
    fee_cents: int
    shipping_cents: int
    refund_cents: int = Field(default=0, sa_type=BigInteger)
    mode: str = Field(max_length=16)
    status: str = Field(default="pending", max_length=20, index=True)
    carrier: str = Field(default="", max_length=80)
    tracking: str = Field(default="", max_length=100)
    created_at: datetime = Field(default_factory=get_datetime_utc, index=True)
    shipped_at: datetime | None = None
    delivered_at: datetime | None = None
    lines: list[SaleLine] = Relationship(
        sa_relationship_kwargs={"lazy": "selectin", "order_by": "SaleLine.code"}
    )
    events: list[SaleEvent] = Relationship(
        sa_relationship_kwargs={"lazy": "selectin", "order_by": "SaleEvent.created_at"}
    )


class SaleLine(SQLModel, table=True):
    sale_id: uuid.UUID = Field(
        foreign_key="sale.id", ondelete="CASCADE", primary_key=True
    )
    variant_id: uuid.UUID = Field(
        foreign_key="variant.id", primary_key=True, index=True
    )
    name: str = Field(max_length=150)
    code: str = Field(max_length=64)
    spec: str = Field(max_length=100)
    quantity: int
    cost_cents: int
    price_cents: int


class SaleEvent(SQLModel, table=True):
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    sale_id: uuid.UUID = Field(foreign_key="sale.id", ondelete="CASCADE", index=True)
    actor_id: uuid.UUID | None = Field(foreign_key="user.id", ondelete="SET NULL")
    action: str = Field(max_length=20)
    note: str = Field(max_length=300)
    created_at: datetime = Field(default_factory=get_datetime_utc)


class Expenses(SQLModel):
    creator: int = Field(default=0, ge=0, le=999999999)
    ads: int = Field(default=0, ge=0, le=999999999)
    packaging: int = Field(default=0, ge=0, le=999999999)
    inbound: int = Field(default=0, ge=0, le=999999999)
    other: int = Field(default=0, ge=0, le=999999999)


class OrderAction(SQLModel):
    expenses: Expenses | None = None
    payout: int | None = Field(default=None, ge=-9000000000000000, le=9000000000000000)

    action: Literal[
        "cancel", "ship", "deliver", "refund", "return", "fees", "correct", "followup"
    ]
    carrier: str = Field(default="", max_length=80)
    tracking: str = Field(default="", max_length=100)
    reason: str = Field(default="", max_length=200)
    refund_cents: int = Field(default=0, ge=0, le=9000000000000000)
    fee_cents: int | None = Field(default=None, ge=0, le=999999999)
    shipping_cents: int | None = Field(default=None, ge=0, le=999999999)


class SalePublic(SQLModel):
    expenses: dict[str, int]
    payout: int | None
    expected_payout: int
    shipped_at: datetime | None
    delivered_at: datetime | None

    id: uuid.UUID
    number: str
    shop_id: uuid.UUID
    warehouse_id: uuid.UUID
    currency: str
    rate_e8: int
    mode: str
    status: str
    carrier: str
    tracking: str
    created_at: datetime
    lines: list[SaleLine]
    events: list[SaleEvent]
    amount_cents: int
    refund_cents: int
    revenue_cny: int
    cost_cny: int
    fee_cents: int
    shipping_cents: int
    profit_cny: int


class SalesPage(SQLModel):
    data: list[SalePublic]
    count: int


class Totals(SQLModel):
    breakdown: dict[str, int] = Field(default_factory=dict)
    losses: int = 0
    loss_amount: int = 0
    extra: int = 0
    difference: int = 0
    settled: int = 0

    name: str
    orders: int = 0
    sales: int = 0
    refunds: int = 0
    cost: int = 0
    fees: int = 0
    shipping: int = 0
    profit: int = 0


class SalesReport(SQLModel):
    totals: Totals
    by_shop: list[Totals]
    by_day: list[Totals]
    by_currency: list[Totals]
    pending: int
    shipped: int
    delivered: int
    aftersales: int
    units: int
    top_skus: list[tuple[str, int]]


class DeskEntry(SQLModel, table=True):
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: uuid.UUID = Field(foreign_key="user.id", ondelete="CASCADE", index=True)
    kind: str = Field(max_length=24, index=True)
    title: str = Field(max_length=160)
    details: dict[str, str] = Field(sa_type=JSON)
    updated_at: datetime = Field(default_factory=get_datetime_utc, index=True)


class ProductDraft(SQLModel, table=True):
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    owner_id: uuid.UUID = Field(foreign_key="user.id", ondelete="CASCADE", index=True)
    title: str = Field(max_length=150)
    content: dict[str, object] = Field(sa_type=JSON)
    updated_at: datetime = Field(default_factory=get_datetime_utc)
    revision: uuid.UUID = Field(default_factory=uuid.uuid4)


class GalleryImage(SQLModel, table=True):
    position: int = 8
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    product_id: uuid.UUID = Field(
        foreign_key="product.id", ondelete="CASCADE", index=True
    )
    data: str
    created_at: datetime = Field(default_factory=get_datetime_utc)


class Activity(SQLModel, table=True):
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    actor: uuid.UUID = Field(index=True)
    method: str
    route: str
    created_at: datetime = Field(default_factory=get_datetime_utc, index=True)


class FxDay(SQLModel, table=True):
    day: str = Field(primary_key=True, max_length=10)
    published: int = Field(sa_type=BigInteger)
    next_update: int = Field(sa_type=BigInteger)
    rates: dict[str, int] = Field(sa_type=JSON)


class FxSync(SQLModel, table=True):
    id: int = Field(primary_key=True)
    attempted: int = Field(default=0, sa_type=BigInteger)
    success: int = Field(default=0, sa_type=BigInteger)
    retry_at: int = Field(default=0, sa_type=BigInteger)
    failed: bool = False


class OrderLab(SQLModel, table=True):
    """Private simulation snapshot, deliberately separate from accounting and stock."""

    owner_id: uuid.UUID = Field(
        primary_key=True, foreign_key="user.id", ondelete="CASCADE"
    )
    market: str = Field(primary_key=True, max_length=2)
    snapshot: dict[str, object] = Field(sa_type=JSON)
