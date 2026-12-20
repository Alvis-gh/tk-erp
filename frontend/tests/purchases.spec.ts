import { expect, test } from "@playwright/test"

test("供应商建档、采购收货和库存同步", async ({ page }) => {
  const code = `CUP${Date.now()}`
  const vendor = `供货商${code}`
  await page.goto("/products")
  await page.getByRole("button", { name: "新增商品" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("商品名称").fill("保温杯")
  await dialog.getByLabel("SKU 编码").fill(code)
  await dialog.getByLabel("规格", { exact: true }).fill("白色")
  await dialog.getByLabel("成本（元）").fill("9.99")
  await dialog.getByLabel("重量（克）").fill("180")
  await dialog.getByText("保存商品").click()
  const article = page.getByRole("article").filter({ hasText: code })
  await expect(article).toContainText("库存 0")
  await page
    .getByRole("link", { name: "采购管理", exact: true })
    .first()
    .click()
  await page.getByRole("button", { name: "供应商", exact: true }).click()
  await page.getByRole("button", { name: "新增供应商" }).click()
  await dialog.getByLabel("供应商名称").fill(vendor)
  await dialog.getByText("保存供应商").click()
  await expect(article).toContainText(vendor)
  await page.getByRole("button", { name: "采购单", exact: true }).click()
  await page.getByRole("button", { name: "新建采购单" }).click()
  await dialog
    .getByLabel("供应商", { exact: true })
    .selectOption(
      await dialog
        .locator("option")
        .filter({ hasText: vendor })
        .elementHandle(),
    )
  const option = dialog
    .locator('select[id="sku0"] option')
    .filter({ hasText: code })
  await expect(option).toHaveCount(1)
  await dialog
    .getByLabel("商品 / SKU")
    .selectOption(await option.elementHandle())
  await expect(dialog.getByLabel("单价（元）")).toHaveValue("9.99")
  await dialog.getByLabel("采购数量").fill("8")
  await dialog.getByLabel("单价（元）").fill("8.25")
  await expect(dialog).toContainText("¥66.00")
  await dialog.getByText("创建采购单").click()
  await expect(article).toContainText("待收货")
  await page.goto("/products")
  await expect(article).toContainText("库存 0")
  await page.goto("/inventory")
  const target = `收货仓${code}`
  await page.getByRole("button", { name: "新增仓库" }).click()
  await dialog.getByLabel("仓库名称").fill(target)
  await dialog.getByText("保存仓库").click()
  await expect(
    page.getByLabel("当前仓库").locator("option:checked"),
  ).toHaveText(target)
  await page.goto("/purchases")
  await page.getByLabel("搜索采购单").fill(code)
  await article.getByLabel("入库仓").selectOption({ label: target })
  page.once("dialog", (d) => d.accept())
  await article.getByText("确认入库").click()
  await expect(article).toContainText("已入库")
  await expect(article.getByText("确认入库")).toHaveCount(0)
  await page.goto("/products")
  await expect(article).toContainText("库存 8")
  await expect(article).toContainText("¥9.99")
  await page.goto("/inventory")
  await page.getByLabel("搜索库存").fill(code)
  await expect(article).toContainText("0 件")
  await page.getByLabel("当前仓库").selectOption({ label: target })
  await expect(article).toContainText("8 件")
  await page.getByRole("button", { name: "出入库流水" }).click()
  await expect(article).toContainText("采购入库")
  await expect(article).toContainText("+8 件")
})
