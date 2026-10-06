import { expect, test, type Page } from "@playwright/test";

async function createPet(page: Page, name: string, species: "狗" | "貓" = "狗") {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill(name);
  await page.getByRole("radio", { name: species }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);
}

async function addExpense(page: Page, amount: string, item?: string, petName?: string) {
  await page.getByRole("button", { name: "新增支出" }).click();
  const sheet = page.getByRole("dialog");
  if (petName) await sheet.getByRole("radio", { name: petName }).click();
  await sheet.getByLabel("金額").fill(amount);
  if (item) await sheet.getByRole("textbox", { name: "品項" }).fill(item);
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(sheet).toBeHidden();
}

const total = (page: Page) => page.getByRole("region", { name: "支出總額" });
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

test("adding and editing an expense updates the month total, category and list", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/expense");
  await expect(page.getByText("這個月沒有支出")).toBeVisible();

  await page.getByRole("button", { name: "新增支出" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(sheet.getByRole("alert")).toContainText("請填整數金額");
  await sheet.getByLabel("金額").fill("1200");
  await sheet.getByRole("textbox", { name: "品項" }).fill("飼料");
  await sheet.getByRole("button", { name: "儲存" }).click();

  await expect(total(page)).toContainText("$1,200");
  await expect(page.getByRole("list", { name: "分類小計" })).toContainText("食物");
  const row = page.getByRole("list", { name: "支出明細" }).getByRole("button", { name: /飼料.*\$1,200/ });
  await expect(row).toBeVisible();

  await row.click();
  await sheet.getByLabel("金額").fill("1500");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(total(page)).toContainText("$1,500");

  await page.getByRole("button", { name: "上一月" }).click();
  await expect(page.getByText("這個月沒有支出")).toBeVisible();
  await expect(total(page)).toContainText("$0");
});

test("a vet visit with a cost shows up as a medical expense and follows the visit", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "就醫", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("textbox", { name: "醫院" }).fill("毛毛動物醫院");
  await sheet.getByLabel("原因").fill("複診");
  await sheet.getByLabel("費用").fill("1500");
  await sheet.getByRole("button", { name: "儲存" }).click();

  await page.goto("/expense");
  await expect(total(page)).toContainText("$1,500");
  await expect(page.getByRole("list", { name: "分類小計" })).toContainText("醫療");
  await page.getByRole("list", { name: "支出明細" }).getByRole("button", { name: /毛毛動物醫院.*\$1,500/ }).click();
  await expect(sheet).toContainText("就醫");
  await sheet.getByLabel("費用").fill("800");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(total(page)).toContainText("$800");
});

test("the year view totals the months and a month bar opens that month", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/expense");
  await addExpense(page, "1200", "飼料");
  await addExpense(page, "300");
  const now = new Date();

  await page.getByRole("radio", { name: "年", exact: true }).click();
  await expect(page.getByRole("heading", { name: `${now.getFullYear()} 年`, exact: true })).toBeVisible();
  await expect(total(page)).toContainText("$1,500");
  await expect(page.getByRole("list", { name: "支出明細" })).toHaveCount(0);

  await page.getByRole("button", { name: "上一年" }).click();
  await expect(page.getByText("這一年沒有支出")).toBeVisible();
  await page.getByRole("button", { name: "下一年" }).click();

  await page.getByRole("button", { name: `${now.getMonth() + 1} 月 $1,500`, exact: true }).click();
  await expect(page.getByRole("heading", { name: `${now.getFullYear()} 年 ${now.getMonth() + 1} 月`, exact: true })).toBeVisible();
  await expect(page.getByRole("list", { name: "支出明細" }).getByRole("button")).toHaveCount(2);
});

test("all-pets mode sums every pet and tags the rows; one pet shows only its own", async ({ page }) => {
  await createPet(page, "小黑");
  await createPet(page, "咪咪", "貓");
  await page.goto("/expense");
  await page.getByRole("button", { name: "全部" }).click();
  await addExpense(page, "1200", "飼料", "小黑");
  await addExpense(page, "300", "貓砂", "咪咪");

  await expect(total(page)).toContainText("$1,500");
  const list = page.getByRole("list", { name: "支出明細" });
  await expect(list.getByRole("button", { name: /貓砂.*咪咪.*\$300/ })).toBeVisible();
  await expect(list.getByRole("button", { name: /飼料.*小黑.*\$1,200/ })).toBeVisible();

  await page.getByRole("group", { name: "切換寵物" }).getByRole("button", { name: /咪咪/ }).click();
  await expect(total(page)).toContainText("$300");
  await expect(list.getByRole("button")).toHaveCount(1);
});

test("the expense page does not scroll sideways at 375px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await createPet(page, "小黑");
  await page.goto("/expense");
  await addExpense(page, "9999999", "很長很長很長很長很長很長很長很長很長很長的品項名稱一二三四五六七八九十");
  await expect(total(page)).toContainText("$9,999,999");
  expect(await noOverflow(page)).toBe(false);
  await page.getByRole("radio", { name: "年", exact: true }).click();
  await expect(page.getByRole("group", { name: "各月支出" })).toBeVisible();
  expect(await noOverflow(page)).toBe(false);
});
