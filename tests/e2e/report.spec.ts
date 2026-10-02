import { expect, test, type Locator, type Page } from "@playwright/test";

async function createPet(page: Page, name: string, species: "狗" | "貓" = "狗") {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill(name);
  await page.getByRole("radio", { name: species }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);
}

async function addRecord(page: Page, type: string, fill: (sheet: Locator) => Promise<void>) {
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: type, exact: true }).click();
  const sheet = page.getByRole("dialog");
  await fill(sheet);
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(sheet).toBeHidden();
}

const section = (page: Page, title: string) => page.getByRole("region", { name: title, exact: true });
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

async function seed(page: Page) {
  await createPet(page, "小黑");
  await page.goto("/");
  await addRecord(page, "體重", (sheet) => sheet.getByLabel("體重(kg)").fill("4.3"));
  await addRecord(page, "食物", (sheet) => sheet.getByLabel("食物", { exact: true }).fill("雞肉飼料"));
}

test("sections with records open with a summary; the others stay closed", async ({ page }) => {
  await seed(page);
  await page.goto("/report");

  const weight = section(page, "體重");
  const weightToggle = weight.getByRole("button", { name: /體重.*4\.3 kg/ });
  await expect(weightToggle).toHaveAttribute("aria-expanded", "true");
  await expect(weight).toContainText("4.3 kg");
  await expect(section(page, "食物")).toContainText("雞肉飼料 · 1 次");

  const skinToggle = section(page, "皮膚").getByRole("button", { name: /皮膚.*期間內沒有紀錄/ });
  await expect(skinToggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("main").getByRole("region")).toHaveCount(9);

  await weightToggle.click();
  await expect(weightToggle).toHaveAttribute("aria-expanded", "false");
  await skinToggle.click();
  await expect(skinToggle).toHaveAttribute("aria-expanded", "true");

  await expect(page.getByText(/不構成醫療建議/)).toBeVisible();
  expect(await noOverflow(page)).toBe(false);
});

test("the chosen period is remembered; a custom period validates its dates", async ({ page }) => {
  await seed(page);
  await page.goto("/report");
  await expect(page.getByRole("radio", { name: "近 30 天" })).toBeChecked();

  await page.getByRole("radio", { name: "近 90 天" }).click();
  await page.reload();
  await expect(page.getByRole("radio", { name: "近 90 天" })).toBeChecked();

  await page.getByRole("radio", { name: "自訂" }).click();
  await expect(section(page, "體重")).toContainText("4.3 kg");
  await page.getByLabel("開始").fill("2020-01-01");
  await expect(page.getByRole("alert")).toContainText("最長一年");
  await expect(page.getByRole("main").getByRole("region")).toHaveCount(0);

  await page.getByLabel("結束").fill("2020-01-31");
  await expect(section(page, "體重").getByRole("button", { name: /期間內沒有紀錄/ })).toBeVisible();

  await page.getByLabel("結束").fill("2019-12-31");
  await expect(page.getByRole("alert")).toContainText("開始日不能晚於結束日");
});

test("the report is for one pet: no 全部 choice, and the first pet shows when the current pet is 全部", async ({ page }) => {
  await seed(page);
  await createPet(page, "小白", "貓");
  await page.goto("/");
  await page.getByRole("group", { name: "切換寵物" }).getByRole("button", { name: "全部" }).click();

  await page.goto("/report");
  const switcher = page.getByRole("group", { name: "切換寵物" });
  await expect(switcher.getByRole("button", { name: "全部" })).toHaveCount(0);
  await expect(switcher.getByRole("button", { name: "小黑" })).toHaveAttribute("aria-pressed", "true");
  await expect(section(page, "體重")).toContainText("4.3 kg");

  await switcher.getByRole("button", { name: "小白" }).click();
  await expect(section(page, "體重").getByRole("button", { name: /期間內沒有紀錄/ })).toBeVisible();
});
