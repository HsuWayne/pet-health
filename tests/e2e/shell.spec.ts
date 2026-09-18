import { expect, test } from "@playwright/test";

const tabs = [
  { label: "日曆", path: "/calendar" },
  { label: "報告", path: "/report" },
  { label: "記帳", path: "/expense" },
  { label: "更多", path: "/more" },
  { label: "首頁", path: "/" },
];

test("bottom nav switches between the five tabs", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "首頁" })).toBeVisible();
  for (const tab of tabs) {
    await page.getByRole("link", { name: tab.label }).click();
    await expect(page).toHaveURL(new RegExp(`${tab.path.replace("/", "\\/")}$`));
    await expect(page.getByRole("heading", { level: 1, name: tab.label })).toBeVisible();
  }
});

test("deep link opens the right tab", async ({ page }) => {
  await page.goto("/expense");
  await expect(page.getByRole("heading", { level: 1, name: "記帳" })).toBeVisible();
});

test("no horizontal overflow at 390px", async ({ page }) => {
  await page.goto("/");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});
