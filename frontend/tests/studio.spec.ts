import { expect, test } from "@playwright/test"

test("采集、六国定价与模板持久化", async ({ page }) => {
  const title = `定价${Date.now()}`
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true })
  await page.goto("/studio")
  await page.getByLabel("商品名称").fill(title)
  await page.getByLabel("采购价（元）").fill("15")
  await button("保存选品采集箱").click()
  await page.getByRole("button", { name: title }).click()
  await button("测算定价").click()
  await page.getByLabel("总物流").fill("10")
  await page.getByLabel("包材等").fill("1")
  await page.getByLabel("平台费").fill("6")
  await page.getByLabel("达人佣金").fill("10")
  await page.getByLabel("广告占比").fill("10")
  await page.getByLabel("马来西亚").fill("1.5")
  await expect(page.getByText("¥48.15", { exact: true })).toBeVisible()
  await expect(page.getByText("32.1", { exact: true })).toBeVisible()
  await button("保存定价模板").click()
  await expect(page.getByRole("button", { name: title })).toBeVisible()
  await page.reload()
  await button("定价模板").click()
  await page.getByRole("button", { name: title }).click()
  await expect(page.getByLabel("采购成本")).toHaveValue("15")
  await button("达人档案").click()
  await page.getByLabel("达人昵称").fill(title)
  await button("登记寄样").click()
  await expect(page.getByLabel("关联达人")).toHaveValue(title)
  await page.goto("/activity")
  await expect(page.getByText(/POST .*studio\/entries/).first()).toBeVisible()
})
test("批量建档与图库上传", async ({ page }) => {
  const code = `PIC${Date.now()}`
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true })
  await page.goto("/products")
  await button("批量导入").click()
  await page
    .getByLabel("商品批量数据")
    .fill(
      [1, 2]
        .map((i) => [code, "杯具", code + i, `规格${i}`, 10, 100].join("\t"))
        .join("\n"),
    )
  await expect(page.getByText("1 款 · 2 个 SKU")).toBeVisible()
  await button("确认批量导入").click()
  const row = page.getByRole("article").filter({ hasText: code })
  await row.getByText("图库").click()
  const image = await page.screenshot({
    clip: { x: 0, y: 0, width: 80, height: 80 },
  })
  await page
    .getByLabel("上传商品图片")
    .setInputFiles({ name: "sample.png", mimeType: "image/png", buffer: image })
  await expect(page.getByRole("dialog").getByRole("img")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(row.locator("img")).toHaveJSProperty("complete", true)
  await expect(row.locator("img")).not.toHaveJSProperty("naturalWidth", 0)
  await row.locator("img").click()
  page.once("dialog", (d) => d.accept())
  await button("移除").click()
  await expect(page.getByText("暂无图片")).toBeVisible()
})
