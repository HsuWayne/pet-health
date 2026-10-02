import { readFileSync } from "node:fs";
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

/** A datetime-local value n days before now. */
function daysAgo(n: number, hour = 9): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hour)}:00`;
}

test("sections with records open with a summary; a section without records stays closed", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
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
  // Leaving and coming back remounts the page, so the checked chip now comes from the stored setting.
  await page.getByRole("link", { name: "記帳" }).click();
  await page.getByRole("link", { name: "報告" }).click();
  await expect(page.getByRole("radio", { name: "近 90 天" })).toBeChecked();
  await page.reload();
  await expect(page.getByRole("radio", { name: "近 90 天" })).toBeChecked();

  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("radio", { name: "自訂" }).click();
  await expect(page.getByLabel("開始")).toBeVisible();
  expect(await noOverflow(page)).toBe(false);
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

test("the long image holds only the open sections", async ({ page }) => {
  await seed(page);
  await page.goto("/report");
  const exportButton = page.getByRole("button", { name: "輸出長圖" });
  // PNG header: bytes 16-19 are the width, 20-23 the height.
  const size = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

  const [first] = await Promise.all([page.waitForEvent("download"), exportButton.click()]);
  expect(first.suggestedFilename()).toMatch(/^小黑-報告-\d{8}_\d{8}\.png$/);
  const full = readFileSync((await first.path())!);
  expect(full.subarray(1, 4).toString()).toBe("PNG");
  expect(size(full).width).toBe(780);
  await expect(exportButton).toBeEnabled();
  await expect(page.getByText("小黑 健康報告")).toHaveCount(0);

  await section(page, "食物").getByRole("button").click();
  const [second] = await Promise.all([page.waitForEvent("download"), exportButton.click()]);
  expect(size(readFileSync((await second.path())!)).height).toBeLessThan(size(full).height);

  await expect(exportButton).toBeEnabled();
  await section(page, "體重").getByRole("button").click();
  await expect(exportButton).toBeDisabled();
});

test("trend charts, new-food markers and the remaining sections", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await createPet(page, "小黑");
  await page.goto("/");
  const at = (sheet: Locator, days: number) => sheet.getByLabel("時間", { exact: true }).fill(daysAgo(days));
  await addRecord(page, "體重", async (sheet) => {
    await sheet.getByLabel("體重(kg)").fill("12.1");
    await at(sheet, 10);
  });
  await addRecord(page, "體重", async (sheet) => {
    await sheet.getByLabel("體重(kg)").fill("12.6");
    await at(sheet, 2);
  });
  for (const [level, days] of [
    ["4", 8],
    ["7", 3],
  ] as const) {
    await addRecord(page, "皮膚", async (sheet) => {
      await sheet.getByRole("radiogroup", { name: "搔癢程度" }).getByRole("radio", { name: level, exact: true }).click();
      await at(sheet, days);
    });
  }
  // Fed before the 30-day period: the baseline that lets a later first-time food count as new.
  await addRecord(page, "食物", async (sheet) => {
    await sheet.getByLabel("食物", { exact: true }).fill("雞肉飼料");
    await at(sheet, 40);
  });
  await addRecord(page, "食物", async (sheet) => {
    await sheet.getByLabel("食物", { exact: true }).fill("鴨肉凍乾");
    await at(sheet, 5);
  });
  await addRecord(page, "用藥", (sheet) => sheet.getByLabel("藥名").fill("Apoquel"));

  await page.goto("/report");
  const weight = section(page, "體重");
  await expect(weight.getByRole("img", { name: "體重趨勢,12.1 到 12.6 公斤" })).toBeVisible();
  await expect(weight).toContainText("+0.5 kg");

  const skin = section(page, "皮膚");
  await expect(skin.getByRole("button", { name: /皮膚.*平均搔癢 5\.5/ })).toBeVisible();
  await expect(skin.getByRole("img", { name: "搔癢趨勢,最高 7" })).toBeVisible();
  await expect(skin.getByRole("list", { name: "新食物" })).toContainText(/1\. .*第一次吃:鴨肉凍乾/);
  await expect(skin).toContainText("僅為時間點比對,非因果判定");

  const foods = section(page, "食物").getByRole("list", { name: "食物清單" });
  await expect(foods.getByRole("listitem")).toHaveCount(1);
  await expect(foods).toContainText("鴨肉凍乾新 · 1 次");
  await expect(section(page, "用藥").getByRole("button", { name: /用藥.*1 種藥/ })).toHaveAttribute("aria-expanded", "true");

  for (const title of ["精神食慾", "排便排尿", "關節", "驅蟲與疫苗", "看診"]) {
    await expect(section(page, title).getByRole("button")).toHaveAttribute("aria-expanded", "false");
  }
  expect(await noOverflow(page)).toBe(false);
});
