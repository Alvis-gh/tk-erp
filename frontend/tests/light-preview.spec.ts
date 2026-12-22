import { expect, test } from "@playwright/test"

test("手机布局、账号请求去重与订单搜索", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const account: string[] = []
  const searches: string[] = []
  page.on("request", (request) => {
    const { pathname, searchParams } = new URL(request.url())
    if (pathname.endsWith("/users/me")) account.push(pathname)
    if (pathname.endsWith("/orders/") && searchParams.get("q"))
      searches.push(searchParams.get("q") ?? "")
  })
  for (const path of ["/products", "/inventory", "/reports", "/", "/orders"]) {
    account.length = 0
    await page.goto(path)
    await expect(page.locator("main h1").first()).toBeVisible()
    await page.waitForLoadState("networkidle")
    expect(account).toHaveLength(1)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390)
  }
  const field = page.getByLabel("搜索订单", { exact: true })
  await field.pressSequentially("DEMO-123456", { delay: 25 })
  await expect.poll(() => searches).toEqual(["DEMO-123456"])
  await field.clear()
  await expect(field).toHaveValue("")
})
