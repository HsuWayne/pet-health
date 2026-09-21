import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

async function seed(page: Page) {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill("小黑");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);
  await page.goto("/");
  await page.getByRole("group", { name: "快速記錄" }).getByRole("button", { name: "飲水" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /飲水.*100 ml/ })).toBeVisible();
}

test("export, then restore in a fresh browser context", async ({ page, browser }) => {
  await seed(page);
  await page.goto("/more/backup");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "匯出備份" }).click()]);
  const zip = readFileSync((await download.path())!);
  expect(download.suggestedFilename()).toMatch(/^pet-health-backup-\d{4}-\d{2}-\d{2}\.zip$/);
  await expect(page.getByText(/上次備份:\d{4}-\d{2}-\d{2}/)).toBeVisible();

  const { baseURL, viewport, isMobile, hasTouch, deviceScaleFactor } = test.info().project.use;
  const fresh = await browser.newContext({ baseURL, viewport, isMobile, hasTouch, deviceScaleFactor });
  const page2 = await fresh.newPage();
  await page2.goto("/more/backup");
  await page2.setInputFiles("#restore-file", { name: "backup.zip", mimeType: "application/zip", buffer: zip });
  await expect(page2.getByText("1 隻寵物")).toBeVisible();
  await page2.getByRole("button", { name: "還原", exact: true }).click();
  await page2.getByRole("button", { name: "確定還原" }).click();
  await expect(page2).toHaveURL(/\/$/);
  await expect(page2.getByRole("button", { name: /飲水.*100 ml/ })).toBeVisible();
  await expect(page2.getByText("小黑").first()).toBeVisible();
  await fresh.close();
});

test("a corrupt file is rejected", async ({ page }) => {
  await page.goto("/more/backup");
  await page.setInputFiles("#restore-file", { name: "bad.zip", mimeType: "application/zip", buffer: Buffer.from("not a zip") });
  await expect(page.getByRole("alert")).toContainText("不是有效的備份檔");
  await expect(page.getByRole("button", { name: "還原", exact: true })).toHaveCount(0);
});
