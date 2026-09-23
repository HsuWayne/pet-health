import { expect, test } from "@playwright/test";

test("quick record bar records with defaults and follows the settings page", async ({ page }) => {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill("小黑");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);

  await page.goto("/");
  const bar = page.getByRole("group", { name: "快速記錄" });
  await expect(bar.getByRole("button", { name: "飲水" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "體重" })).toHaveCount(0);

  await bar.getByRole("button", { name: "飲水" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("飲水");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /飲水.*100 ml/ })).toBeVisible();

  await page.goto("/more/quick-record");
  const water = page.getByRole("checkbox", { name: "飲水" });
  const weight = page.getByRole("checkbox", { name: "體重" });
  await water.click();
  await expect(water).not.toBeChecked();
  await weight.click();
  await expect(weight).toBeChecked();

  await page.goto("/");
  await expect(bar.getByRole("button", { name: "飲水" })).toHaveCount(0);
  await expect(bar.getByRole("button", { name: "體重" })).toBeVisible();
});
