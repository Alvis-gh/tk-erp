import { expect, test } from "@playwright/test"

test("复用素材、按父类检索并检查分段运费和站点利润", async ({ page }) => {
  const code = `KIT${Date.now()}`
  await page.goto("/products")
  await page.getByRole("button", { name: "新增商品" }).click()
  const d = page.getByRole("dialog")
  await d.getByLabel("商品名称").fill(code)
  await d.getByLabel("分类（选填）").fill(`${code}/杯具`)
  await d.getByText("品牌、标签与属性模板").click()
  await d.getByLabel("品牌", { exact: true }).fill(`测试${code}`)
  await d.getByText(/素材中心/).click()
  await d.getByLabel("保存到文件夹").fill(code)
  await d.getByLabel("文字水印").fill("Demo")
  await d.getByLabel("水印位置").selectOption("居中")
  await d.getByLabel("合并为拼图").check()
  const buffer = await page.screenshot({
    clip: { x: 0, y: 0, width: 80, height: 50 },
  })
  await d.getByLabel(/处理并入库/).setInputFiles(
    ["a", "b"].map((n) => ({
      name: `${n}.png`,
      mimeType: "image/png",
      buffer,
    })),
  )
  await d.getByText("加入图库").click()
  await expect(d.getByRole("img", { name: "主图预览" })).toBeVisible()
  await d.getByLabel("SKU 编码").fill(code)
  await d.getByLabel("规格", { exact: true }).fill("白")
  await d.getByLabel("成本（元）").fill("10")
  await d.getByLabel("重量（克）").fill("500")
  await d.getByText("保存商品").click()
  const article = page.getByRole("article").filter({ hasText: code })
  await expect(article).toContainText(`测试${code}`)
  await page.getByLabel("商品分类").selectOption(`c${code}`)
  await expect(page.getByText("1 款商品 · 1 个 SKU")).toBeVisible()
  await article.getByRole("checkbox").check()
  await page.getByText(/商品工作台 ·/).click()
  await page.getByLabel("运费档").fill("500:6,1000:10")
  await page.getByLabel("1 MYR 折人民币").fill("2")
  await expect(page.getByText(/运费 ¥6 · MYR 10/)).toBeVisible()
  await page.getByLabel("长 cm").fill("20")
  await page.getByLabel("宽 cm").fill("20")
  await page.getByLabel("高 cm").fill("15")
  await expect(page.getByText(/1000 g · 运费 ¥10 · MYR 12.5/)).toBeVisible()
  await page.getByLabel("最低利润率").fill("30")
  const save = page.getByRole("button", { name: /生成站点草稿/ })
  await expect(save).toBeDisabled()
  await page.getByLabel("最低利润率").fill("15")
  await save.click()
  await expect(save).toBeEnabled()
  await page.getByRole("button", { name: "站点草稿", exact: true }).click()
  await expect(page.locator("summary").filter({ hasText: code })).toContainText(
    "待补 描述",
  )
})
