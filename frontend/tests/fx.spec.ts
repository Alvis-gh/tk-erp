import { expect, test } from "@playwright/test"

test("定价自动汇率、缓冲与手填优先级", async ({ page }) => {
  await page.route("**/api/v1/fx/**", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        stale: false,
        sync: { id: 1 },
        history: [
          {
            day: "2025-01-01",
            published: 1735689600,
            next_update: 1735776000,
            rates: { MYR: 200000000 },
          },
        ],
      },
    }),
  )
  await page.goto("/studio")
  await page.getByRole("button", { name: "定价模板", exact: true }).click()
  await page.getByLabel("采购成本").fill("80")
  const rate = page.getByLabel("马来西亚")
  await expect(rate).toHaveAttribute("placeholder", "2")
  await expect(page.getByText("50", { exact: true })).toBeVisible()
  await page.getByLabel("汇率缓冲").fill("5")
  await expect(page.getByText("52.64", { exact: true })).toBeVisible()
  await rate.fill("1")
  await expect(page.getByText("105.27", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "恢复自动" }).click()
  await expect(page.getByText("52.64", { exact: true })).toBeVisible()
})
