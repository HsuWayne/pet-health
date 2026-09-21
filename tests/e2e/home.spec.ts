import { expect, test } from "@playwright/test";

test("home shows the summary card, today's count and the backup reminder", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "首頁" })).toBeVisible();
  await expect(page.getByText("還沒有寵物")).toBeVisible();

  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill("小黑");
  await page.getByLabel("生日").fill("2024-01-01");
  await page.getByLabel("到家日").fill("2024-03-01");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);

  await page.goto("/");
  const summary = page.getByRole("region", { name: "寵物摘要" });
  await expect(summary).toContainText("小黑");
  await expect(summary).toContainText("歲");
  await expect(summary).toContainText("到家");

  const todayTile = page.getByRole("group", { name: "今日紀錄" });
  await expect(todayTile).toContainText("0");
  await page.getByRole("group", { name: "快速記錄" }).getByRole("button", { name: "飲水" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "儲存" }).click();
  await expect(todayTile).toContainText("1");
  await expect(page.getByRole("heading", { name: "最近紀錄" })).toBeVisible();
  await expect(page.getByRole("button", { name: /飲水.*100 ml/ })).toBeVisible();

  const backup = page.getByRole("status", { name: "備份提醒" });
  await expect(backup).toContainText("還沒有備份過");
  await backup.getByRole("link", { name: "立即備份" }).click();
  await expect(page).toHaveURL(/\/more\/backup$/);
});
