import { expect, test, type Page } from "@playwright/test";

async function createPet(page: Page, name: string) {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill(name);
  await page.getByRole("radio", { name: "狗" }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);
}

/** Daily 08:00 + 18:00 feeding schedule; picks the pet when there is more than one. */
async function createFeedingSchedule(page: Page, title: string, petName?: string) {
  await page.goto("/more/schedules/new");
  if (petName) await page.getByRole("radio", { name: petName }).click();
  await page.getByRole("radio", { name: "食物" }).click();
  await page.getByLabel("標題").fill(title);
  await page.getByRole("button", { name: "新增時段" }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/schedules$/);
}

const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

test("an item linked to a schedule counts down, asks to buy, and a restock records an expense", async ({ page }) => {
  await createPet(page, "小黑");
  await createFeedingSchedule(page, "早餐");

  await page.goto("/more/inventory");
  await expect(page.getByText("還沒有庫存項目")).toBeVisible();
  await page.getByRole("button", { name: "新增庫存" }).first().click();
  await expect(page).toHaveURL(/\/more\/inventory\/new$/);
  await page.getByLabel("名稱").fill("皇家處方");
  await page.getByLabel("一包多少").fill("2000");
  await page.getByRole("combobox", { name: "排程 1", exact: true }).selectOption({ label: "小黑 · 早餐" });
  await page.getByLabel("每次用量 1").fill("50");
  await page.getByLabel("目前剩餘量").fill("100");
  expect(await noOverflow(page)).toBe(false);
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/inventory$/);
  await expect(page.getByRole("link", { name: /皇家處方/ })).toContainText("早餐 · 約剩 1 天");
  expect(await noOverflow(page)).toBe(false);

  await page.goto("/");
  const box = page.getByRole("checkbox", { name: "該買 皇家處方 了" });
  await expect(box).toBeVisible();
  await box.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("包數")).toHaveValue("1");
  await dialog.getByLabel("金額(元,可留空)").fill("500");
  await dialog.getByRole("button", { name: "確定入庫" }).click();
  await expect(dialog).toBeHidden();
  await expect(box).toHaveCount(0);

  await page.goto("/expense");
  await expect(page.getByRole("list", { name: "支出明細" }).getByRole("button", { name: /皇家處方.*\$500/ })).toBeVisible();

  await page.goto("/more/inventory");
  await expect(page.getByRole("link", { name: /皇家處方/ })).toContainText("約剩 21 天");

  // The edit page's own "buy a pack": cancelling stays on the form, confirming goes back to the list.
  await page.getByRole("link", { name: /皇家處方/ }).click();
  await expect(page).toHaveURL(/\/more\/inventory\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "買了一包" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "取消" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page).toHaveURL(/\/more\/inventory\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "買了一包" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "確定入庫" }).click();
  await expect(page).toHaveURL(/\/more\/inventory$/);
  await expect(page.getByRole("link", { name: /皇家處方/ })).toContainText("約剩 41 天");
});

test("two pets share one package; the row is unassigned and shows in every scope", async ({ page }) => {
  await createPet(page, "小黑");
  await createPet(page, "小白");
  await createFeedingSchedule(page, "早餐", "小黑");
  await createFeedingSchedule(page, "早餐", "小白");

  await page.goto("/more/inventory/new");
  await page.getByLabel("名稱").fill("大包飼料");
  await page.getByLabel("一包多少").fill("10000");
  await page.getByRole("combobox", { name: "排程 1", exact: true }).selectOption({ label: "小黑 · 早餐" });
  await page.getByLabel("每次用量 1").fill("100");
  await page.getByRole("button", { name: "加一個排程" }).click();
  await page.getByRole("combobox", { name: "排程 2", exact: true }).selectOption({ label: "小白 · 早餐" });
  await page.getByLabel("每次用量 2").fill("50");
  await page.getByLabel("目前剩餘量").fill("600");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/inventory$/);
  await expect(page.getByRole("heading", { name: "共用" })).toBeVisible();
  await expect(page.getByRole("link", { name: /大包飼料/ })).toContainText("約剩 2 天");

  await page.goto("/");
  await page.getByRole("button", { name: "全部" }).click();
  const row = page.getByRole("checkbox", { name: "該買 大包飼料 了(小黑、小白共用)" });
  await expect(row).toBeVisible();
  await page.getByRole("group", { name: "切換寵物" }).getByRole("button", { name: "小白" }).click();
  await expect(row).toBeVisible();
});

test("deactivating the only linked schedule removes the estimate and the todo", async ({ page }) => {
  await createPet(page, "小黑");
  await createFeedingSchedule(page, "早餐");
  await page.goto("/more/inventory/new");
  await page.getByLabel("名稱").fill("皇家處方");
  await page.getByLabel("一包多少").fill("2000");
  await page.getByRole("combobox", { name: "排程 1", exact: true }).selectOption({ label: "小黑 · 早餐" });
  await page.getByLabel("每次用量 1").fill("50");
  await page.getByLabel("目前剩餘量").fill("0");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/inventory$/);
  await page.goto("/");
  await expect(page.getByRole("checkbox", { name: "該買 皇家處方 了" })).toBeVisible();

  await page.goto("/more/schedules");
  await page.getByRole("link", { name: /早餐/ }).click();
  await page.getByRole("switch", { name: "啟用" }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/schedules$/);

  await page.goto("/more/inventory");
  await expect(page.getByRole("link", { name: /皇家處方/ })).toContainText("早餐(已停用) · 排程已停用,無法推估");
  // The edit form still shows the link, marked inactive, instead of an empty "請選排程".
  await page.getByRole("link", { name: /皇家處方/ }).click();
  await expect(page.getByRole("combobox", { name: "排程 1", exact: true }).locator("option:checked")).toHaveText("小黑 · 早餐(已停用)");
  await page.goto("/");
  await expect(page.getByRole("checkbox", { name: "該買 皇家處方 了" })).toHaveCount(0);
});
