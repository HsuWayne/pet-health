import { expect, test } from "@playwright/test";

test("app renders title", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "寵物健康記錄" })).toBeVisible();
});
