import { expect, test, type Page } from "@playwright/test";

async function createPet(page: Page, name: string) {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill(name);
  await page.getByRole("radio", { name: "狗" }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);
}

function dayKeyDaysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

test("a toy with a cleaning interval shows up as due, ticking records today, and the cleaning list can be edited", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/more/toys");
  await expect(page.getByText("還沒有玩具")).toBeVisible();
  await page.getByRole("link", { name: "新增玩具" }).click();
  await expect(page).toHaveURL(/\/more\/toys\/new$/);
  await page.getByLabel("名稱").fill("繩結球");
  await page.getByRole("radio", { name: "繩結" }).click();
  await page.getByRole("radio", { name: "小黑" }).click();
  // a decimal interval is rejected, not truncated
  await page.getByLabel("清洗週期(天,可留空)").fill("1.5");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("alert")).toHaveText("請填 1–365 的整數天數");
  await page.getByLabel("清洗週期(天,可留空)").fill("7");
  await page.getByLabel("上次清洗日(可留空)").fill(dayKeyDaysAgo(10));
  expect(await noOverflow(page)).toBe(false);
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/toys$/);
  await expect(page.getByRole("link", { name: /繩結球/ })).toContainText("繩結 · 已過 3 天沒洗");
  expect(await noOverflow(page)).toBe(false);

  await page.goto("/");
  const box = page.getByRole("checkbox", { name: "該洗 繩結球 了" });
  await expect(box).toBeVisible();
  await box.click();
  await expect(box).toHaveCount(0);

  await page.goto("/more/toys");
  await expect(page.getByRole("link", { name: /繩結球/ })).toContainText("7 天後要洗");
  await page.getByRole("link", { name: /繩結球/ }).click();
  await expect(page).toHaveURL(/\/more\/toys\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("button", { name: "今天洗過了" })).toBeDisabled();
  const list = page.getByRole("list", { name: "清洗紀錄" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await list.getByRole("button", { name: /^刪除 .* 的清洗紀錄$/ }).first().click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "今天洗了" })).toBeEnabled();

  await page.goto("/");
  await expect(page.getByRole("checkbox", { name: "該洗 繩結球 了" })).toBeVisible();
});

test("a shared toy without an interval has no todo; archive then delete is two steps", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/more/toys/new");
  await page.getByLabel("名稱").fill("絨毛兔");
  await page.getByRole("radio", { name: "絨毛" }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/toys$/);
  await expect(page.getByRole("heading", { name: "共用" })).toBeVisible();
  await expect(page.getByRole("link", { name: /絨毛兔/ })).toContainText("絨毛 · 不提醒");

  await page.goto("/");
  await expect(page.getByRole("checkbox", { name: /該洗/ })).toHaveCount(0);

  await page.goto("/more/toys");
  await page.getByRole("link", { name: /絨毛兔/ }).click();
  await expect(page.getByRole("button", { name: "刪除", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "封存", exact: true }).click();
  await expect(page.getByRole("button", { name: "取消封存" })).toBeVisible();
  await page.getByRole("button", { name: "刪除", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "確定刪除" }).click();
  await expect(page).toHaveURL(/\/more\/toys$/);
  await expect(page.getByText("還沒有玩具")).toBeVisible();
});

test("an archived toy folds into the archived section and comes back on unarchive", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/more/toys/new");
  await page.getByLabel("名稱").fill("舊球");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/toys$/);
  await page.getByRole("link", { name: /舊球/ }).click();
  await page.getByRole("button", { name: "封存", exact: true }).click();
  await expect(page.getByRole("button", { name: "取消封存" })).toBeVisible();
  await page.goto("/more/toys");
  await expect(page.getByText("已封存(1)")).toBeVisible();
  await expect(page.getByRole("heading", { name: "共用" })).toHaveCount(0);
  await page.getByText("已封存(1)").click();
  await page.getByRole("link", { name: /舊球/ }).click();
  await page.getByRole("button", { name: "取消封存" }).click();
  await expect(page.getByRole("button", { name: "封存", exact: true })).toBeVisible();
  await page.goto("/more/toys");
  await expect(page.getByRole("heading", { name: "共用" })).toBeVisible();
  await expect(page.getByText(/已封存/)).toHaveCount(0);
});
