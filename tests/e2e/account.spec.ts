import { expect, test } from "@playwright/test";

test("signed-out account page and the more rows", async ({ page }) => {
  await page.goto("/more");
  await expect(page.getByRole("link", { name: /帳號與同步/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /關於與隱私/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /家庭與成員/ })).toHaveCount(0);
  await page.getByRole("link", { name: /帳號與同步/ }).click();
  await expect(page.getByRole("button", { name: "用 Google 登入" })).toBeVisible();
  await expect(page.getByRole("button", { name: "清空本機資料" })).toBeVisible();
});

test("local wipe needs the checkbox and empties the app", async ({ page }) => {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill("小黑");
  await page.getByRole("button", { name: "儲存" }).click();
  await page.goto("/more/account");
  await page.getByRole("button", { name: "清空本機資料" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "清空" })).toBeDisabled();
  await dialog.getByText("我知道這無法復原").click();
  await dialog.getByRole("button", { name: "清空" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("小黑")).toHaveCount(0);
});

test("a join link without the API shows an error, not a blank page", async ({ page }) => {
  await page.goto("/join/abc");
  await expect(page.getByRole("alert")).toContainText("目前無法連線");
  await expect(page.getByRole("link", { name: "回首頁" })).toBeVisible();
});

test("privacy page renders", async ({ page }) => {
  await page.goto("/more/privacy");
  await expect(page.getByRole("heading", { name: "關於與隱私" })).toBeVisible();
  await expect(page.getByText("怎麼帶走或刪除")).toBeVisible();
});

test("household page shows the photo usage from the account", async ({ page }) => {
  const household = { id: "h1", name: "我們家", joinedAt: "2026-09-01T00:00:00.000Z", icsToken: "tok", photoBytesUsed: 12_897_485, photoQuotaBytes: 314_572_800 };
  await page.route("**/api/me", (route) => route.fulfill({ json: { user: { id: "u1", email: "me@example.com", displayName: "我" }, household } }));
  await page.route("**/api/households/members", (route) => route.fulfill({ json: [{ id: "u1", displayName: "我", email: "me@example.com", joinedAt: "2026-09-01T00:00:00.000Z" }] }));
  await page.route("**/api/households/invites", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/sync/**", (route) => route.fulfill({ status: 503, json: { error: "retry" } }));
  await page.goto("/more/household");
  await expect(page.getByRole("heading", { name: "照片用量" })).toBeVisible();
  await expect(page.getByText("12.3 MB / 300.0 MB")).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "照片用量" })).toHaveAttribute("aria-valuenow", "4");
});
