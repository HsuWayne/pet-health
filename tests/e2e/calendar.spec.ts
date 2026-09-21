import { expect, test } from "@playwright/test";

test("calendar shows a dot and the day list, timeline filters by type", async ({ page }) => {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill("小黑");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);

  await page.goto("/");
  await page.getByRole("group", { name: "快速記錄" }).getByRole("button", { name: "飲水" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /飲水.*100 ml/ })).toBeVisible();

  const now = new Date();
  const todayLabel = `${now.getMonth() + 1}月${now.getDate()}日`;

  await page.goto("/calendar");
  const todayCell = page.getByRole("button", { name: todayLabel, exact: true });
  await expect(todayCell.locator("[data-category]")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: /今天/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /飲水.*100 ml/ })).toBeVisible();

  await page.getByRole("radio", { name: "時間軸" }).click();
  await expect(page.getByRole("heading", { name: /今天/ })).toBeVisible();
  await page.getByRole("radio", { name: "體重" }).click();
  await expect(page.getByRole("button", { name: /飲水.*100 ml/ })).toHaveCount(0);
  await page.getByRole("radio", { name: "全部" }).click();
  await expect(page.getByRole("button", { name: /飲水.*100 ml/ })).toBeVisible();
});
