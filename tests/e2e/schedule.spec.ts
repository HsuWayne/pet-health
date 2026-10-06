import { expect, test, type Page } from "@playwright/test";

async function createPet(page: Page, name: string, species: "狗" | "貓" = "狗") {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill(name);
  await page.getByRole("radio", { name: species }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);
}

function localDay(offsetDays: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d;
}

function dayInput(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Daily 08:00 medication schedule (the form's defaults) with the given title. */
async function createSchedule(page: Page, title: string, startDate?: Date) {
  await page.goto("/more/schedules/new");
  await page.getByRole("radio", { name: "用藥" }).click();
  await page.getByLabel("標題").fill(title);
  if (startDate) await page.getByLabel("起始日").fill(dayInput(startDate));
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/schedules$/);
}

test("ticking a todo creates a record, unticking removes it", async ({ page }) => {
  await createPet(page, "小黑");
  await createSchedule(page, "心絲蟲藥");
  await expect(page.getByText("用藥 · 每天 08:00")).toBeVisible();

  await page.goto("/");
  const box = page.getByRole("checkbox", { name: "心絲蟲藥 08:00" });
  await expect(box).toBeVisible();
  await expect(page.getByRole("heading", { name: "今天" })).toBeVisible();
  await box.click();
  await expect(box).toBeChecked();

  // Month view lists the whole day, including a scheduled time still in the future.
  await page.goto("/calendar");
  await expect(page.getByRole("button", { name: /用藥.*藥物/ })).toBeVisible();

  await page.goto("/");
  await box.click();
  await expect(box).not.toBeChecked();
  await page.goto("/calendar");
  await expect(page.getByRole("button", { name: /用藥.*藥物/ })).toHaveCount(0);
});

test("missed days show as overdue and can be ticked from the calendar", async ({ page }) => {
  await createPet(page, "小黑");
  await createSchedule(page, "心絲蟲藥", localDay(-3));

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "逾期" })).toBeVisible();
  const boxes = page.getByRole("checkbox", { name: /^心絲蟲藥 08:00/ });
  await expect(boxes).toHaveCount(4);
  await boxes.first().click();
  await expect(boxes.first()).toBeChecked();

  await page.goto("/calendar");
  const yesterday = localDay(-1);
  if (yesterday.getMonth() !== new Date().getMonth()) {
    await page.getByRole("button", { name: "上個月" }).click();
  }
  await page.getByRole("button", { name: `${yesterday.getMonth() + 1}月${yesterday.getDate()}日`, exact: true }).click();
  const box = page.getByRole("checkbox", { name: "心絲蟲藥 08:00" });
  await box.click();
  await expect(box).toBeChecked();
  await expect(page.getByRole("button", { name: /用藥.*藥物/ })).toBeVisible();
});

test("a ticked past day does not reappear as overdue after reload", async ({ page }) => {
  await createPet(page, "小黑");
  await createSchedule(page, "心絲蟲藥", localDay(-3));

  await page.goto("/");
  const boxes = page.getByRole("checkbox", { name: /^心絲蟲藥 08:00/ });
  await boxes.first().click();
  await expect(boxes.first()).toBeChecked();

  await page.reload();
  await expect(page.getByRole("checkbox", { name: /^心絲蟲藥 08:00/ })).toHaveCount(3);
  await expect(page.getByRole("checkbox", { name: /^心絲蟲藥 08:00/, checked: true })).toHaveCount(0);
});

test("weekly needs a weekday; the schedule can be edited and deleted", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/more/schedules/new");
  await page.getByRole("radio", { name: "體重" }).click();
  await page.getByRole("radio", { name: "每週" }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("alert")).toContainText("至少選一天");
  await page.getByRole("group", { name: "星期" }).getByRole("button", { name: "週一" }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/schedules$/);
  await expect(page.getByText("體重 · 每週一 09:00")).toBeVisible();

  await page.getByRole("link", { name: /體重/ }).click();
  await page.getByLabel("標題").fill("量體重");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByText("量體重")).toBeVisible();

  await page.getByRole("link", { name: /量體重/ }).click();
  await page.getByRole("button", { name: "刪除提醒" }).click();
  await page.getByRole("button", { name: "確定刪除" }).click();
  await expect(page.getByText("還沒有提醒")).toBeVisible();
});

test("builds a calendar subscription URL for the schedule", async ({ page }) => {
  await createPet(page, "小黑");
  await createSchedule(page, "心絲蟲藥");
  await expect(page.getByRole("button", { name: "加入行事曆" })).toBeEnabled();
  await page.getByText("Google 日曆或電腦上使用").click();
  const url = await page.getByRole("textbox", { name: "訂閱網址" }).inputValue();
  expect(url).toMatch(/^https:\/\/[^/]+\/ics\?d=[A-Za-z0-9_-]+$/);
  const encoded = url.split("d=")[1].replace(/-/g, "+").replace(/_/g, "/");
  const text = Buffer.from(encoded, "base64").toString("utf8");
  expect(text).toContain("BEGIN:VCALENDAR");
  expect(text).toContain("X-WR-CALNAME:小黑 提醒");
  expect(text).toContain("RRULE:FREQ=DAILY");
  expect(text).toContain("SUMMARY:小黑:心絲蟲藥");
  expect(text).toContain("@pet-health");
});

test("all-pets mode groups todos by pet", async ({ page }) => {
  await createPet(page, "小黑");
  await createPet(page, "咪咪", "貓");
  await page.goto("/more/schedules/new");
  await page.getByRole("radio", { name: "咪咪" }).click();
  await page.getByRole("radio", { name: "清貓砂" }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/schedules$/);

  await page.goto("/");
  await page.getByRole("button", { name: "全部" }).click();
  const todos = page.getByRole("region", { name: "待辦" });
  await expect(todos.getByRole("heading", { level: 3, name: "咪咪" })).toBeVisible();
  await expect(todos.getByRole("checkbox", { name: "清貓砂 08:00" })).toBeVisible();
});

test("every 3 months: due on the start day, skipped the month after", async ({ page }) => {
  await createPet(page, "小黑");
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 15);
  await page.goto("/more/schedules/new");
  await page.getByRole("radio", { name: "用藥" }).click();
  await page.getByRole("radio", { name: "每 N 天/週/月" }).click();
  await page.getByLabel("每幾").fill("3");
  await page.getByRole("radio", { name: "個月" }).click();
  await page.getByLabel("起始日").fill(dayInput(start));
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/schedules$/);
  await expect(page.getByText("用藥 · 每 3 個月 15 日 09:00")).toBeVisible();

  await page.goto("/calendar");
  const box = page.getByRole("checkbox", { name: "用藥 09:00" });
  const pick = (d: Date) => page.getByRole("button", { name: `${d.getMonth() + 1}月15日`, exact: true }).click();
  await pick(start);
  await expect(box).toBeVisible();
  await page.getByRole("button", { name: "下個月" }).click();
  await pick(new Date(start.getFullYear(), start.getMonth() + 1, 15));
  await expect(box).toHaveCount(0);
  await page.getByRole("button", { name: "下個月" }).click();
  await page.getByRole("button", { name: "下個月" }).click();
  await pick(new Date(start.getFullYear(), start.getMonth() + 3, 15));
  await expect(box).toBeVisible();
});

test("a yearly schedule names its month and day and reopens as yearly", async ({ page }) => {
  await createPet(page, "小黑");
  const start = new Date();
  await page.goto("/more/schedules/new");
  await page.getByRole("radio", { name: "體重" }).click();
  await page.getByRole("radio", { name: "每年" }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/schedules$/);
  await expect(page.getByText(`體重 · 每年 ${start.getMonth() + 1} 月 ${start.getDate()} 日 09:00`)).toBeVisible();

  await page.getByRole("link", { name: /體重/ }).click();
  await expect(page.getByRole("radio", { name: "每年" })).toBeChecked();
});

test("every 2 weeks is stored as 14 days and reopens as weeks", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/more/schedules/new");
  await page.getByRole("radio", { name: "體重" }).click();
  await page.getByRole("radio", { name: "每 N 天/週/月" }).click();
  await page.getByLabel("每幾").fill("2");
  await page.getByRole("radio", { name: "週", exact: true }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByText("體重 · 每 14 天 09:00")).toBeVisible();

  await page.getByRole("link", { name: /體重/ }).click();
  await expect(page.getByLabel("每幾")).toHaveValue("2");
  await expect(page.getByRole("radio", { name: "週", exact: true })).toBeChecked();
});

test("a schedule's default content shows on the todo row and in the schedule list", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/more/schedules/new");
  await page.getByRole("radio", { name: "食物" }).click();
  await page.getByLabel("標題").fill("早餐");
  // The default-content section is open on a new schedule, so its fields are visible straight away.
  const amount = page.getByLabel("份量(可留空)");
  await expect(amount).toBeVisible();
  await amount.fill("50");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/schedules$/);
  await expect(page.getByText("食物 · 每天 08:00 · 飼料 50g")).toBeVisible();

  await page.goto("/");
  const row = page.getByRole("listitem").filter({ has: page.getByRole("checkbox", { name: "早餐 08:00" }) });
  await expect(row).toContainText("飼料 50g");
});
