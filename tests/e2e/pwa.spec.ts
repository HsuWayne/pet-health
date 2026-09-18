import { expect, test } from "@playwright/test";

test("manifest is served and service worker controls the page", async ({ page }) => {
  await page.goto("/");
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(manifestHref).toBeTruthy();
  const res = await page.request.get(manifestHref!);
  expect(res.ok()).toBe(true);
  expect((await res.json()).display).toBe("standalone");
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
});

test("app opens offline after first visit", async ({ page, context }) => {
  await page.goto("/");
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/calendar");
  await expect(page.getByRole("heading", { level: 1, name: "日曆" })).toBeVisible();
  await context.setOffline(false);
});
