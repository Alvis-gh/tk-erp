from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from io import BytesIO
from zipfile import ZipFile

from fastapi import HTTPException
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter

from app.models import OrderInput

HEADERS = (
    "订单号",
    "SKU",
    "数量",
    "单价（原币）",
    "币种",
    "汇率（人民币/原币）",
    "平台费（元）",
    "运费（元）",
    "下单时间（北京时间，可空）",
)


def template() -> bytes:
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "订单"
    sheet.append(HEADERS)
    for i, cell in enumerate(sheet[1], 1):
        cell.fill = PatternFill("solid", fgColor="0F766E")
        cell.font = Font(color="FFFFFF", bold=True)
        sheet.column_dimensions[get_column_letter(i)].width = 26
    sheet.freeze_panes = "A2"
    sheet.column_dimensions["A"].number_format = "@"
    sheet.column_dimensions["B"].number_format = "@"
    guide = workbook.create_sheet("填写说明")
    guide.column_dimensions["A"].width = 100
    for note in (
        "请在第一张表录入，每行一个 SKU，最多 200 单、500 行。",
        "订单号和 SKU 使用文本格式，同单多行请重复相同币种、汇率及整单费用，只计算一次。",
        "单价按原币填写，汇率为 1 单位原币兑换人民币金额，最多 8 位小数。",
        "费用为人民币元，不填按零计算。请勿使用公式、宏或合并单元格。",
        "下单时间格式 2026-01-01 10:30:00，留空使用导入时间。导入后均为待发货，不要导入已扣库存的订单。",
        "例：PO-001 | CUP-BL | 2 | 19.90 | CNY | 1 | 2.50 | 5.00",
    ):
        guide.append([note])
    out = BytesIO()
    workbook.save(out)
    return out.getvalue()


def fixed(value: object, scale: int) -> int:
    n = Decimal(str(value))
    if not n.is_finite() or n < 0 or n > 1000000000:
        raise ValueError
    result = n * scale
    if result != result.to_integral_value():
        raise ValueError
    return int(result)


def open_sheet(data: bytes) -> Workbook:
    if len(data) > 2000000:
        raise HTTPException(413, "工作簿不能超过 2 MB")
    try:
        with ZipFile(BytesIO(data)) as archive:
            entries = archive.infolist()
            if (
                len(entries) > 100
                or sum(f.file_size for f in entries) > 10000000
                or any(f.filename.endswith(".bin") for f in entries)
            ):
                raise ValueError
        return load_workbook(
            BytesIO(data), read_only=True, keep_links=False, data_only=False
        )
    except Exception as exc:
        raise HTTPException(
            422, "无法读取工作簿，请使用未加密的标准 xlsx 模板"
        ) from exc


def read_orders(data: bytes) -> list[OrderInput]:
    try:
        book = open_sheet(data)
        try:
            sheet = book.worksheets[0]
            sheet.reset_dimensions()
            rows = sheet.iter_rows(max_col=10)
            if tuple(c.value for c in next(rows)) not in (
                (*HEADERS, None),
                (*HEADERS[:-1], None, None),
            ):
                raise HTTPException(422, "表头不匹配，请使用订单模板")
            orders: dict[str, OrderInput] = {}
            for index, cells in enumerate(rows, 2):
                if index > 501:
                    raise HTTPException(422, "超过 500 行，请拆分文件")
                if all(c.value is None for c in cells):
                    continue
                try:
                    if (
                        any(c.data_type in {"f", "e"} for c in cells)
                        or cells[9].value is not None
                    ):
                        raise ValueError
                    (
                        number,
                        code,
                        qty,
                        price,
                        currency,
                        rate,
                        fee,
                        shipping,
                        placed,
                        _,
                    ) = [c.value for c in cells]
                    if not isinstance(number, str) or not isinstance(code, str):
                        raise ValueError
                    if placed is not None:
                        placed = datetime.fromisoformat(str(placed))
                        if placed.tzinfo is None:
                            placed = placed.replace(tzinfo=timezone(timedelta(hours=8)))
                    item = OrderInput.model_validate(
                        {
                            "number": number,
                            "ordered_at": placed,
                            "currency": str(currency).strip().upper(),
                            "rate_e8": fixed(rate, 100000000),
                            "fee_cents": fixed(0 if fee is None else fee, 100),
                            "shipping_cents": fixed(
                                0 if shipping is None else shipping, 100
                            ),
                            "lines": [
                                {
                                    "code": code.strip().upper(),
                                    "quantity": fixed(qty, 1),
                                    "price_cents": fixed(price, 100),
                                }
                            ],
                        }
                    )
                except (ValueError, InvalidOperation, TypeError) as exc:
                    raise HTTPException(
                        422,
                        f"第 {index} 行格式错误，请检查下单时间、文本订单号、SKU、数量、币种和金额，不能使用公式",
                    ) from exc
                if item.number in orders:
                    prev = orders[item.number]
                    if (
                        prev.model_dump(exclude={"lines"})
                        != item.model_dump(exclude={"lines"})
                        or len(prev.lines) >= 50
                        or any(line.code == item.lines[0].code for line in prev.lines)
                    ):
                        raise HTTPException(
                            422,
                            f"第 {index} 行同单费用或币种不一致、SKU 重复或超过 50 项",
                        )
                    prev.lines.extend(item.lines)
                else:
                    orders[item.number] = item
            if not 1 <= len(orders) <= 200:
                raise HTTPException(422, "请填写 1 至 200 笔订单")
            return list(orders.values())
        finally:
            book.close()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            422, "无法读取工作簿，请使用未加密的标准 xlsx 模板"
        ) from exc
