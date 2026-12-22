import { expect, test } from "@playwright/test"

test("登记、修改并删除店铺档案", async ({ page }) => {
  const code = `TK${Date.now()}`
  await page.goto("/")
  await page.getByRole("link", { name: "管理店铺" }).click()
  await page.getByRole("button", { name: "新增店铺" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("店铺名称").fill("跨境测试店")
  await dialog.getByLabel("市场代码").fill("us")
  await dialog.getByLabel("店铺编号").fill(code)
  await dialog.getByText("保存档案").click()
  const row = page.getByRole("row").filter({ hasText: code })
  await expect(row).toContainText("未授权")
  await row.getByText("编辑").click()
  await dialog.getByLabel("备注").fill("已修改")
  await dialog.getByText("保存档案").click()
  await expect(row).toContainText("已修改")
  page.once("dialog", (dialog) => dialog.accept())
  await row.getByText("删除").click()
  await expect(row).toHaveCount(0)
})

test("店铺切换、市场筛选、列偏好与安全导出", async ({ page }) => {
  const code = `SEA-${Date.now()}`
  await page.goto("/shops")
  await page.getByRole("button", { name: "新增店铺" }).click()
  const form = page.getByRole("dialog")
  await form.getByLabel("店铺名称").fill(code)
  await form.getByLabel("市场代码").fill("my")
  await form.getByLabel("店铺编号").fill(code)
  await form.getByLabel("备注").fill("=1+1")
  await form.getByText("保存档案").click()
  const row = page.getByRole("row").filter({ hasText: code })
  await expect(row).toBeVisible()
  await page.getByLabel("市场筛选").selectOption("MY")
  await page.getByLabel("筛选店铺").fill(code)
  await row.getByRole("checkbox").check()
  const downloaded = page.waitForEvent("download")
  await page.getByRole("button", { name: /导出已选/ }).click()
  const file = await downloaded
  const stream = await file.createReadStream()
  let data = ""
  for await (const chunk of stream) data += chunk.toString()
  expect(data).toContain(code)
  expect(data).toContain("'=1+1")
  expect(data.trim().split("\n")).toHaveLength(2)
  await page.getByRole("button", { name: "显示列" }).click()
  await page.getByRole("menuitemcheckbox", { name: "备注" }).click()
  await page.reload()
  await expect(row).toBeVisible()
  await expect(page.getByRole("columnheader", { name: "备注" })).toHaveCount(0)
  await page.getByRole("button", { name: "全局搜索" }).click()
  await page.getByLabel("搜索内容").fill(code)
  await form.getByRole("button", { name: new RegExp(code) }).click()
  await expect(page.getByLabel("切换店铺")).toContainText(code)
  await page.getByRole("button", { name: "清除筛选和选择" }).click()
  await expect(page.getByLabel("切换店铺")).toContainText("全部店铺")
  page.once("dialog", (d) => d.accept())
  await row.getByText("删除").click()
  await expect(row).toHaveCount(0)
})

test("筛选覆盖后端分页并可跨页勾选", async ({ page }) => {
  const shops = Array.from({ length: 101 }, (_, i) => ({
    id: String(i),
    shop_code: `shop-${i}`,
    name: `测试店${i}`,
    market: i === 100 ? "MY" : "SG",
    notes: "",
  }))
  await page.route("**/api/v1/shops/**", (route) => {
    const query = new URL(route.request().url()).searchParams
    const offset = Number(query.get("skip"))
    return route.fulfill({
      json: {
        count: shops.length,
        data: shops.slice(offset, offset + Number(query.get("limit"))),
      },
    })
  })
  await page.goto("/shops")
  await page.getByLabel("选择本页").check()
  await page.getByRole("button", { name: "下一页" }).click()
  await page.getByLabel("选择本页").check()
  await expect(
    page.getByRole("button", { name: "导出已选 (30)" }),
  ).toBeVisible()
  await page.getByLabel("市场筛选").selectOption("MY")
  await expect(page.getByText("测试店100", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "导出筛选结果" })).toBeVisible()
})

test("模拟同步切换站点、限流恢复和失败清屏", async ({ page }) => {
  await page.goto("/shops")
  const start = page.getByRole("button", { name: "运行模拟同步" })
  await start.click()
  await expect(page.getByText(/MY 模拟店 · 已读取 4 页/)).toBeVisible()
  await expect(page.getByText(/MYR 39.90/).first()).toBeVisible()
  await page.getByLabel("模拟站点").selectOption("TH")
  const mode = page.getByLabel("模拟场景")
  await mode.selectOption("throttled")
  await start.click()
  await expect(
    page.getByText(/TH 模拟店 · 已读取 4 页 · 重试 1 次/),
  ).toBeVisible()
  await expect(page.getByText(/THB 299/).first()).toBeVisible()
  await mode.selectOption("expired")
  await start.click()
  await expect(page.getByText(/模拟中止 · 授权失效/)).toBeVisible()
  await expect(page.getByText(/THB 299/)).toHaveCount(0)
  await mode.selectOption("repeat_cursor")
  await start.click()
  await expect(page.getByText(/模拟中止 · 分页游标异常/)).toBeVisible()
})

test("离线授权、刊登和库存清零，异常回调不显示旧结果", async ({ page }) => {
  await page.goto("/shops")
  await page.getByText("授权、刊登与库存演练").click()
  await page.getByLabel("目标库存").fill("0")
  const start = page.getByRole("button", { name: "运行离线演练" })
  await start.click()
  await expect(page.getByText("12 → 0 件")).toBeVisible()
  await expect(page.getByText(/重复通知已忽略 · 旧状态已忽略/)).toBeVisible()
  await page.getByLabel("演练场景").selectOption("wrong_warehouse")
  await start.click()
  await expect(page.getByText(/库存回读不一致：仓库不匹配/)).toBeVisible()
  await expect(page.getByText("平台回读与目标一致")).toHaveCount(0)
  await page.getByLabel("演练场景").selectOption("bad_signature")
  await expect(page.getByText("12 → 0 件")).toHaveCount(0)
  await start.click()
  await expect(page.getByText(/演练中止 · 订单通知签名无效/)).toBeVisible()
  await page.getByLabel("模拟站点").selectOption("VN")
  await expect(page.getByText(/演练中止/)).toHaveCount(0)
})

test("多规格只更新变化行，按商家编码核对乱序回读", async ({ page }) => {
  await page.goto("/shops")
  await page.getByText("授权、刊登与库存演练").click()
  await page.getByRole("button", { name: /添加模拟规格/ }).click()
  await page.getByLabel("目标库存").first().fill("0")
  const run = page.getByRole("button", { name: "运行离线演练" })
  await run.click()
  await expect(page.getByText("1 项变更 · 2 项核对")).toBeVisible()
  await expect(
    page.getByText("海蓝 · DEMO-FLASK", { exact: true }).locator(".."),
  ).toContainText("已清零")
  await expect(
    page.getByText("米白 · DEMO-FLASK-2").locator(".."),
  ).toContainText("未修改")
  await page.getByLabel("模拟 SKU", { exact: true }).last().fill("demo-flask")
  await run.click()
  await expect(page.getByText("模拟 SKU 编码不能重复")).toBeVisible()
  await page.getByRole("button", { name: "移除规格 1" }).click()
  await run.click()
  await expect(page.getByText("8 → 8 件")).toBeVisible()
})
