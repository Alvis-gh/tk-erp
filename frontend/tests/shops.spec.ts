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
