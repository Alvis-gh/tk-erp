from io import BytesIO

from fastapi import HTTPException
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill

from app.order_excel import open_sheet

HEADERS = ("商品名称", "分类", "SKU", "规格", "成本（元）", "重量（克）")


def product_template() -> bytes:
    book = Workbook()
    sheet = book.active
    sheet.title = "商品"
    sheet.append(HEADERS)
    sheet.freeze_panes = "A2"
    for cell in sheet[1]:
        cell.fill = PatternFill("solid", fgColor="0F766E")
        cell.font = Font(color="FFFFFF", bold=True)
        sheet.column_dimensions[cell.column_letter].width = 24
    for column in "ABCD":
        sheet.column_dimensions[column].number_format = "@"
    guide = book.create_sheet("填写说明")
    guide.column_dimensions["A"].width = 88
    for note in (
        "第一张表每行填写一个 SKU。编码用文本，分类可留空，禁止公式。",
        "同名同分类合并为一款，每款最多 100 个 SKU，每批最多 100 款、500 行。",
        "例　旅行杯 | 户外 | CUP-W | 白色 / 500ml | 12.50 | 260",
    ):
        guide.append([note])
    out = BytesIO()
    book.save(out)
    return out.getvalue()


def read_sheet(data: bytes) -> str:
    book = open_sheet(data)
    try:
        sheet = book.worksheets[0]
        sheet.reset_dimensions()
        rows = sheet.iter_rows(max_col=7)
        if tuple(c.value for c in next(rows)) != (*HEADERS, None):
            raise HTTPException(422, "表头不匹配，请使用商品模板")
        lines = ["\t".join(HEADERS)]
        for i, cells in enumerate(rows, 2):
            if i > 501:
                raise HTTPException(422, "超过 500 行，请拆分文件")
            if all(c.value is None for c in cells):
                lines.append("")
                continue
            values = ["" if c.value is None else str(c.value) for c in cells]
            if (
                any(c.data_type in {"f", "e"} for c in cells)
                or values[6]
                or not isinstance(cells[2].value, str)
                or any(any(v in x for v in "\t\r\n") for x in values)
            ):
                raise HTTPException(
                    422, f"第 {i} 行请使用文本 SKU、六列数据，不允许公式、制表符或换行"
                )
            lines.append("\t".join(values[:6]))
        return "\n".join(lines)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(422, "商品工作簿格式有误") from exc
    finally:
        book.close()
