import { expect, test } from "@playwright/test"

test("无需店铺即可维护多个 SKU，搜索并删除商品", async ({ page }) => {
  const code = `MUG${Date.now()}`
  await page.goto("/")
  await page.getByRole("link", { name: "商品库", exact: true }).first().click()
  await page.getByRole("button", { name: "新增商品" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("商品名称").fill(`旅行杯${code}`)
  await dialog.getByLabel("分类（选填）").fill("户外")
  await dialog.getByText("添加规格").click()
  for (const i of [0, 1]) {
    await dialog.getByLabel("SKU 编码").nth(i).fill(code.toLowerCase())
    await dialog
      .getByLabel("规格", { exact: true })
      .nth(i)
      .fill(i ? "白色" : "蓝色")
    await dialog.getByLabel("成本（元）").nth(i).fill("13.27")
    await dialog.getByLabel("重量（克）").nth(i).fill("260")
  }
  await dialog.getByText("保存商品").click()
  await expect(page.getByText("SKU 编码不能重复")).toBeVisible()
  await dialog.getByLabel("SKU 编码").last().fill(`${code}-W`)
  await dialog.getByText("保存商品").click()
  const item = page.getByRole("article").filter({ hasText: code })
  await expect(item).toContainText("2 个 SKU")
  await page.reload()
  await page.getByLabel("搜索商品").fill(`${code}-w`)
  await expect(page.getByText("1 款商品 · 2 个 SKU")).toBeVisible()
  await expect(item).toContainText("¥13.27")
  await page.getByRole("button", { name: /多规格/ }).click()
  await item.locator("summary").click()
  await expect(item.getByText("白色")).toBeVisible()
  await item.getByRole("checkbox").check()
  await page.getByText("批量改分类", { exact: true }).click()
  await expect(dialog.getByRole("checkbox")).toBeChecked()
  await page.keyboard.press("Escape")
  const file = page.waitForEvent("download")
  await page.getByText("导出所选").click()
  expect((await file).suggestedFilename()).toBe("商品库存.csv")
  await page.getByRole("button", { name: /缺主图/ }).click()
  await expect(item.getByRole("checkbox")).not.toBeChecked()
  await item.getByText("编辑").click()
  await dialog.getByLabel("移除规格").first().click()
  await dialog.getByLabel("成本（元）").fill("19.99")
  await dialog.getByText("保存商品").click()
  await expect(item).toContainText("¥19.99")
  await expect(item).not.toContainText("蓝色")
  page.once("dialog", (d) => d.accept())
  await item.getByText("删除").click()
  await expect(page.getByText("没有匹配的商品")).toBeVisible()
})

test("保存图文草稿、生成组合、试算和建档", async ({ page }) => {
  const code = `MAT${Date.now()}`
  await page.goto("/products")
  await page.getByRole("button", { name: "新增商品" }).click()
  const d = page.getByRole("dialog")
  await d.getByLabel("商品名称").fill(code)
  await d.getByText("Markdown", { exact: true }).click()
  await d.getByLabel("商品详情", { exact: true }).fill("## 旅行杯\n- **轻巧**")
  const image = await page.screenshot({
    clip: { x: 0, y: 0, width: 60, height: 60 },
  })
  await d.getByLabel("选择商品图片").setInputFiles(
    ["a", "b"].map((name) => ({
      name: `${name}.png`,
      mimeType: "image/png",
      buffer: image,
    })),
  )
  await d.getByText("可视化", { exact: true }).click()
  await d.getByRole("button", { name: "插入配图 2" }).click()
  await d.getByText("设为主图").click()
  await d.getByText("保存草稿").click()
  await expect(d).toHaveCount(0)
  await page.reload()
  await page.getByRole("button", { name: "草稿箱" }).click()
  await d
    .getByText(code, { exact: true })
    .locator("../..")
    .getByText("继续编辑")
    .click()
  await expect(
    d.locator("aside strong").filter({ hasText: "轻巧" }),
  ).toBeVisible()
  await expect(d.getByRole("img", { name: "详情配图预览" })).toBeVisible()
  await expect(d.getByRole("img", { name: "主图预览" })).toBeVisible()
  await d.getByText(/批量生成 SKU/).click()
  await d.getByLabel("编码前缀").fill(code)
  await d.getByLabel("颜色 / 款式").fill("红，蓝，红")
  await d.getByLabel("尺寸 / 容量").fill("S,M")
  await d.getByLabel("统一成本").fill("12")
  await d.getByLabel("统一重量").fill("100")
  await d.getByText("生成组合（4）").click()
  await expect(d.getByLabel("SKU 编码")).toHaveCount(4)
  await d.getByLabel("规格图 1", { exact: true }).selectOption({ index: 2 })
  await d.getByText(/六国定价与利润试算/).click()
  await expect(d.getByText("¥15.00", { exact: true })).toBeVisible()
  await d.getByLabel("马来西亚 · MYR").fill("1.5")
  await d.getByLabel("拟售标价 · MYR").fill("10")
  await expect(d.getByText(/折后利润 ¥3.00/)).toBeVisible()
  await d.getByText("保存商品").click()
  const row = page.getByRole("article").filter({ hasText: code })
  await expect(row).toContainText("4 个 SKU")
  await row.getByText("复制", { exact: true }).click()
  await expect(d.getByLabel("商品名称")).toHaveValue(`${code} 副本`)
  await expect(d.getByLabel("SKU 编码").first()).toHaveValue("")
  await expect(d.getByRole("img", { name: "详情配图预览" })).toBeVisible()
  await d.getByText("取消", { exact: true }).click()
  await row.getByRole("checkbox").check()
  await page.getByText("批量改成本和重量").click()
  await d.getByLabel("统一品牌").fill("Demo")
  await d.getByLabel("替换全部标签").fill("夏季")
  await d.getByLabel("成本（元）").fill("17")
  page.once("dialog", (e) => e.accept())
  await d.getByText("提交修改").click()
  await expect(row).toContainText("¥17.00")
  await row.locator("img").click()
  await d.getByText("设为主图").click()
  await expect(page.getByText("图片顺序已更新")).toBeVisible()
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "草稿箱" }).click()
  await expect(d.getByText("暂无草稿")).toBeVisible()
  await page.keyboard.press("Escape")
  page.once("dialog", (e) => e.accept())
  await row.getByText("删除").click()
})

test("可视化编辑与 AI 文案审核后回填", async ({ page }) => {
  await page.route("**/studio/ai-settings", (r) =>
    r.fulfill({
      json: {
        configured: true,
        enabled: true,
        model: "demo",
        models: ["demo"],
      },
    }),
  )
  await page.route("**/studio/compose", async (r) => {
    expect(r.request().postDataJSON()).toEqual({
      mode: "生成标题",
      text: "随行杯",
      language: "泰语",
    })
    await r.fulfill({ json: { message: "แก้วน้ำ" } })
  })
  await page.goto("/products")
  await page.getByRole("button", { name: "新增商品" }).click()
  const d = page.getByRole("dialog")
  const editor = d.getByRole("textbox", { name: "商品详情", exact: true })
  await editor.fill("旅行杯")
  await editor.press("ControlOrMeta+a")
  await d.getByRole("button", { name: "加粗", exact: true }).click()
  await expect(d.locator("aside strong")).toHaveText("旅行杯")
  await d.getByText(/AI 商品助手/).click()
  await d.getByLabel("AI 商品资料").fill("随行杯")
  await d.getByLabel("生成语言").selectOption("泰语")
  await d.getByText("生成标题", { exact: true }).click()
  await expect(d.getByLabel("审核 AI 结果")).toHaveValue("แก้วน้ำ")
  await expect(d.getByLabel("商品名称")).toHaveValue("")
  await d.getByText("应用到商品标题").click()
  await expect(d.getByLabel("商品名称")).toHaveValue("แก้วน้ำ")
  await d.getByText(/对照最近 1 版/).click()
  await d.getByText("载入审核").click()
  await expect(d.getByLabel("审核 AI 结果")).toHaveValue("แก้วน้ำ")
})
