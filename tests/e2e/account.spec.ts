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

test("signed-out account page offers passkey sign-in only where WebAuthn exists, without horizontal scroll at 375px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/more/account");
  await expect(page.getByRole("button", { name: "用 Google 登入" })).toBeVisible();
  await expect(page.getByRole("button", { name: "用 Face ID / Passkey 登入" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  await page.addInitScript(() => {
    Object.defineProperty(window, "PublicKeyCredential", { value: undefined, configurable: true });
  });
  await page.reload();
  await expect(page.getByRole("button", { name: "用 Google 登入" })).toBeVisible();
  await expect(page.getByRole("button", { name: "用 Face ID / Passkey 登入" })).toHaveCount(0);
});

test("a rate-limited sign-in shows the wait message", async ({ page }) => {
  await page.goto("/more/account?login=rate");
  await expect(page.getByRole("alert")).toContainText("嘗試次數太多");
});

test("signed-in account page lists passkeys with their last use", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const household = { id: "h1", name: "我們家", joinedAt: "2026-09-01T00:00:00.000Z", icsToken: "tok", photoBytesUsed: 0, photoQuotaBytes: 314_572_800 };
  await page.route("**/api/me", (route) => route.fulfill({ json: { user: { id: "u1", email: "me@example.com", displayName: "我", canCreateHousehold: true }, household } }));
  await page.route("**/api/sync/**", (route) => route.fulfill({ status: 503, json: { error: "retry" } }));
  await page.route("**/api/passkeys", (route) =>
    route.fulfill({
      json: [
        { id: "a", label: "iPhone", createdAt: "2026-10-05T04:00:00.000Z", lastUsedAt: "2026-10-12T04:00:00.000Z" },
        { id: "b", label: "Windows", createdAt: "2026-10-06T04:00:00.000Z" },
      ],
    }),
  );
  await page.goto("/more/account");
  const card = page.getByRole("region", { name: "Face ID 與 Passkey" });
  await expect(card.getByText("iPhone")).toBeVisible();
  await expect(card.getByText(/註冊 · 上次使用/)).toBeVisible();
  await expect(card.getByText(/註冊 · 尚未使用/)).toBeVisible();
  await expect(card.getByRole("button", { name: "刪除 Windows 的 Passkey" })).toBeVisible();
  await expect(card.getByRole("button", { name: "用 Face ID 登入這台裝置" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
});

const USER = { id: "u1", email: "me@example.com", displayName: "我" };
const HOUSEHOLD = { id: "h1", name: "我們家", joinedAt: "2026-09-01T00:00:00.000Z", icsToken: "tok", photoBytesUsed: 0, photoQuotaBytes: 314_572_800 };

test("a user who may not create a household sees only the invite route", async ({ page }) => {
  await page.route("**/api/me", (route) => route.fulfill({ json: { user: { ...USER, canCreateHousehold: false }, household: null } }));
  await page.route("**/api/passkeys", (route) => route.fulfill({ json: [] }));
  await page.goto("/more/account");
  await expect(page.getByText("需要家人或朋友的邀請連結才能建立家庭。")).toBeVisible();
  await expect(page.getByRole("button", { name: "建立家庭" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "前往加入" })).toBeVisible();
});

test("an account answer without the permission field keeps the create form", async ({ page }) => {
  await page.route("**/api/me", (route) => route.fulfill({ json: { user: USER, household: null } }));
  await page.route("**/api/passkeys", (route) => route.fulfill({ json: [] }));
  await page.goto("/more/account");
  await expect(page.getByRole("button", { name: "建立家庭" })).toBeVisible();
});

test("deleting the account as the last member needs the word typed and signs out", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  let deleted = false;
  await page.route("**/api/me", (route) => {
    if (route.request().method() === "DELETE") {
      deleted = true;
      return route.fulfill({ status: 204 });
    }
    return deleted ? route.fulfill({ status: 401, json: { error: "unauthorized" } }) : route.fulfill({ json: { user: { ...USER, canCreateHousehold: true }, household: HOUSEHOLD } });
  });
  await page.route("**/api/households/members", (route) => route.fulfill({ json: [{ id: "u1", displayName: "我", email: "me@example.com", joinedAt: "2026-09-01T00:00:00.000Z" }] }));
  await page.route("**/api/passkeys", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/sync/**", (route) => route.fulfill({ status: 503, json: { error: "retry" } }));
  await page.goto("/more/account");
  await expect(page.getByRole("button", { name: "登出所有裝置" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  await page.getByRole("button", { name: "刪除帳號" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("你是最後一名成員");
  await expect(dialog).toContainText("這台手機上的資料會保留");
  await expect(dialog.getByRole("button", { name: "刪除帳號" })).toBeDisabled();
  await dialog.getByLabel("輸入「刪除」以確認").fill("刪除");
  await dialog.getByRole("button", { name: "刪除帳號" }).click();
  await expect(page.getByRole("button", { name: "用 Google 登入" })).toBeVisible();
  expect(deleted).toBe(true);
});

test("deleting the account with other members says the household stays", async ({ page }) => {
  await page.route("**/api/me", (route) => route.fulfill({ json: { user: { ...USER, canCreateHousehold: true }, household: HOUSEHOLD } }));
  await page.route("**/api/households/members", (route) =>
    route.fulfill({ json: [{ id: "u1", displayName: "我", email: "me@example.com", joinedAt: "2026-09-01T00:00:00.000Z" }, { id: "u2", displayName: "家人", email: "kin@example.com", joinedAt: "2026-09-02T00:00:00.000Z" }] }),
  );
  await page.route("**/api/passkeys", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/sync/**", (route) => route.fulfill({ status: 503, json: { error: "retry" } }));
  await page.goto("/more/account");
  await page.getByRole("button", { name: "刪除帳號" }).click();
  await expect(page.getByRole("dialog")).toContainText("你會離開「我們家」,家庭的資料留給其他成員。");
});

test("the delete dialog cannot be confirmed while the member list is unreachable", async ({ page }) => {
  await page.route("**/api/me", (route) => route.fulfill({ json: { user: { ...USER, canCreateHousehold: true }, household: HOUSEHOLD } }));
  await page.route("**/api/households/members", (route) => route.abort());
  await page.route("**/api/passkeys", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/sync/**", (route) => route.fulfill({ status: 503, json: { error: "retry" } }));
  await page.goto("/more/account");
  await page.getByRole("button", { name: "刪除帳號" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("需要連線才能刪除帳號");
  await dialog.getByLabel("輸入「刪除」以確認").fill("刪除");
  await expect(dialog.getByRole("button", { name: "刪除帳號" })).toBeDisabled();
});

test("passkey sign-in while offline says the connection is down, not that Face ID failed", async ({ page }) => {
  await page.route("**/api/auth/passkey/options", (route) => route.abort("failed"));
  await page.goto("/more/account");
  await page.getByRole("button", { name: "用 Face ID / Passkey 登入" }).click();
  await expect(page.getByText("無法連線,請檢查連線後再試")).toBeVisible();
});
