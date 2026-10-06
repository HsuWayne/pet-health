import { expect, test, type Page } from "@playwright/test";

const PNG_1X1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

async function createPet(page: Page, name: string, species: "狗" | "貓" = "狗") {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill(name);
  await page.getByRole("radio", { name: species }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);
}

test("add, edit and delete a water record from the home FAB", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "飲水" }).click();

  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("飲水");
  await sheet.getByLabel("飲水量(ml)").fill("150");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /飲水.*150 ml/ })).toBeVisible();

  await page.getByRole("button", { name: /飲水.*150 ml/ }).click();
  await sheet.getByLabel("飲水量(ml)").fill("250");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /飲水.*250 ml/ })).toBeVisible();
  await expect(page.getByText("150 ml")).toHaveCount(0);

  await page.getByRole("button", { name: /飲水.*250 ml/ }).click();
  await sheet.getByRole("button", { name: "刪除這筆紀錄" }).click();
  await page.getByRole("button", { name: "確定刪除" }).click();
  await expect(page.getByText("250 ml")).toHaveCount(0);
});

test("note type requires text and shows the validation message", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "備註" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(sheet.getByRole("alert")).toContainText("請填內容");
  await sheet.getByRole("textbox", { name: "備註" }).fill("今天很乖");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /備註.*今天很乖/ })).toBeVisible();
});

test("a photo can be attached to a record", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "體重" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("體重(kg)").fill("4.3");

  const chooser = page.waitForEvent("filechooser");
  await sheet.getByRole("button", { name: "相簿" }).click();
  await (await chooser).setFiles({ name: "a.png", mimeType: "image/png", buffer: PNG_1X1 });
  await expect(sheet.getByRole("button", { name: "查看照片" })).toBeVisible();

  await sheet.getByRole("button", { name: "儲存" }).click();
  const card = page.getByRole("button", { name: /體重.*4\.3 kg/ });
  await expect(card).toBeVisible();
  await expect(card.locator("img")).toHaveCount(1);
});

test("the sheet shows a pet selector in all-pets mode", async ({ page }) => {
  await createPet(page, "小黑");
  await createPet(page, "咪咪", "貓");
  await page.goto("/");
  await page.getByRole("button", { name: "全部" }).click();
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "清貓砂" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("radio", { name: "咪咪" }).click();
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /清貓砂.*已清理/ })).toContainText("咪咪");
});

test("a type outside the pet's default species can be enabled and recorded", async ({ page }) => {
  await createPet(page, "咪咪", "貓");

  await page.goto("/more/quick-record");
  await page.getByRole("radio", { name: "貓" }).click();
  const others = page.locator("section").filter({ hasText: "其他物種的型別" });
  const outing = others.getByRole("checkbox", { name: "出去玩" });
  await outing.click();
  await expect(outing).toBeChecked();

  await page.goto("/");
  await page.getByRole("group", { name: "快速記錄" }).getByRole("button", { name: "出去玩" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("出去玩");
  await sheet.getByRole("button", { name: "儲存" }).click();
  // Card name is "<label> <time> <summary>"; the summary is the default activity.
  await expect(page.getByRole("button", { name: /出去玩.*散步/ })).toBeVisible();
});

test("deworming records the product", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "驅蟲", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("產品(可留空)").fill("一錠除");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /驅蟲.*一錠除/ })).toBeVisible();
});

test("the shampoo field follows 洗澡 and is dropped when 洗澡 is unticked", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "美容", exact: true }).click();
  const sheet = page.getByRole("dialog");
  const items = sheet.getByRole("group", { name: "美容項目" });
  await expect(sheet.getByLabel("洗劑(可留空)")).toHaveCount(0);
  await items.getByRole("button", { name: "洗澡" }).click();
  await sheet.getByLabel("洗劑(可留空)").fill("低敏洗劑");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /美容.*洗澡.低敏洗劑/ })).toBeVisible();

  // Untick 洗澡 after typing a shampoo: the hidden value must not be saved.
  await page.getByRole("button", { name: /美容.*洗澡.低敏洗劑/ }).click();
  await items.getByRole("button", { name: "洗澡" }).click();
  await items.getByRole("button", { name: "剪指甲" }).click();
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /美容.*剪指甲/ })).toBeVisible();
  await page.getByRole("button", { name: /美容.*剪指甲/ }).click();
  await items.getByRole("button", { name: "洗澡" }).click();
  await expect(sheet.getByLabel("洗劑(可留空)")).toHaveValue("");
});

test("joint needs a limb when limping; condition shows vomiting in the summary", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "關節", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("radiogroup", { name: "跛行程度" }).getByRole("radio", { name: "2" }).click();
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(sheet.getByRole("alert")).toContainText("請選受影響的腳");
  await sheet.getByRole("group", { name: "受影響的腳" }).getByRole("button", { name: "左後" }).click();
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /關節.*跛行 明顯 · 左後/ })).toBeVisible();

  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "精神食慾", exact: true }).click();
  await sheet.getByRole("radiogroup", { name: "精神" }).getByRole("radio", { name: "1" }).click();
  await sheet.getByLabel("嘔吐次數").fill("2");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /精神食慾.*食慾 正常 · 精神 差 · 嘔吐 2 次/ })).toBeVisible();
});

test("a friend name typed but not added is still saved, and is offered next time", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "朋友", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByPlaceholder("朋友的名字").fill("麻糬");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /朋友.*和 麻糬 玩/ })).toBeVisible();

  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "朋友", exact: true }).click();
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(sheet.getByRole("alert")).toContainText("請至少加一個朋友");
  await sheet.getByRole("group", { name: "以前記過的名字" }).getByRole("button", { name: "麻糬" }).click();
  await sheet.getByPlaceholder("朋友的名字").fill("阿福");
  await sheet.getByRole("button", { name: "加入" }).click();
  await expect(sheet.getByRole("button", { name: "移除 阿福" })).toBeVisible();
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /朋友.*和 麻糬、阿福 玩/ })).toBeVisible();
});

test("saving a deworming record offers a monthly reminder, once", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "驅蟲", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await page.getByRole("button", { name: "建立提醒" }).click();

  await expect(page).toHaveURL(/\/more\/schedules\/new\?/);
  await expect(page.getByLabel("標題")).toHaveValue("驅蟲");
  await expect(page.getByRole("radio", { name: "驅蟲" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "每月" })).toBeChecked();
  const day = new Date().getDate();
  await expect(page.getByLabel("每月幾日")).toHaveValue(String(day));
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/schedules$/);
  await expect(page.getByText(`驅蟲 · 每月 ${day} 日 09:00`)).toBeVisible();

  // The pet now has a deworming reminder: the next record is saved without the offer.
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "驅蟲", exact: true }).click();
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByText("已記錄", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "建立提醒" })).toHaveCount(0);
});

test("a vaccine record offers a yearly reminder starting one year later", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "狂犬病疫苗", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "儲存" }).click();
  await page.getByRole("button", { name: "建立提醒" }).click();

  await expect(page.getByRole("radio", { name: "每年" })).toBeChecked();
  const now = new Date();
  const next = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate());
  if (next.getMonth() !== now.getMonth()) next.setDate(0); // Feb 29 -> Feb 28
  const expected = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`;
  await expect(page.getByLabel("起始日")).toHaveValue(expected);
});

test("a record type without a suggested reminder saves with the plain toast", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "洗寢具", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "儲存" }).click();
  await expect(page.getByText("已記錄", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "建立提醒" })).toHaveCount(0);
});

test("switching the offered deworming reminder to every 3 months moves the first reminder three months out", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "驅蟲", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "儲存" }).click();
  await page.getByRole("button", { name: "建立提醒" }).click();

  await page.getByRole("radio", { name: "每 N 天/週/月" }).click();
  await page.getByLabel("每幾").fill("3");
  await page.getByRole("radio", { name: "個月" }).click();
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() + 3, now.getDate());
  if (first.getMonth() !== (now.getMonth() + 3) % 12) first.setDate(0); // clamp to the month end
  const expected = `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, "0")}-${String(first.getDate()).padStart(2, "0")}`;
  await expect(page.getByLabel("起始日")).toHaveValue(expected);
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByText(`驅蟲 · 每 3 個月 ${first.getDate()} 日 09:00`)).toBeVisible();
});

test("tapping a suggested friend does not also add the half-typed text; the input closes at 10 names", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "朋友", exact: true }).click();
  const sheet = page.getByRole("dialog");
  const input = sheet.getByPlaceholder("朋友的名字");
  await input.fill("麻糬");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /朋友.*和 麻糬 玩/ })).toBeVisible();

  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "朋友", exact: true }).click();
  await input.fill("麻");
  await sheet.getByRole("group", { name: "以前記過的名字" }).getByRole("button", { name: "麻糬" }).click();
  await expect(sheet.getByRole("button", { name: "移除 麻糬" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "移除 麻", exact: true })).toHaveCount(0);
  await expect(input).toHaveValue("");

  for (let i = 1; i <= 9; i++) {
    await input.fill(`朋友${i}`);
    await input.press("Enter");
  }
  await expect(sheet.getByRole("button", { name: /^移除 / })).toHaveCount(10);
  await expect(sheet.getByPlaceholder("最多 10 個")).toBeDisabled();
  await expect(sheet.getByRole("button", { name: "加入" })).toBeDisabled();
});

test("a reminder that already ended does not hide the offer", async ({ page }) => {
  await createPet(page, "小黑");
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const day = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, "0")}-${String(yesterday.getDate()).padStart(2, "0")}`;
  await page.goto("/more/schedules/new");
  await page.getByRole("radio", { name: "驅蟲" }).click();
  await page.getByRole("radio", { name: "單次" }).click();
  await page.getByLabel("日期").fill(day);
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/schedules$/);

  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "驅蟲", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: "建立提醒" })).toBeVisible();
});

test("the offer still prefills when the new-reminder page is already open", async ({ page }) => {
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "狂犬病疫苗", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: "建立提醒" })).toBeVisible();

  // Move to the blank new-reminder form through the router (no reload), so the toast stays on screen.
  await page.evaluate(() => {
    window.history.pushState({}, "", "/more/schedules/new");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page.getByRole("heading", { name: "新增提醒" })).toBeVisible();
  await expect(page.getByLabel("標題")).toHaveValue("");
  await page.getByRole("button", { name: "建立提醒" }).click();
  await expect(page.getByLabel("標題")).toHaveValue("狂犬病疫苗");
  await expect(page.getByRole("radio", { name: "每年" })).toBeChecked();
});

test("a clinic recorded before is offered as a chip on the next vet visit and fills the field", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await createPet(page, "小黑");
  await page.goto("/");
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "就醫", exact: true }).click();
  const sheet = page.getByRole("dialog");
  // Nothing recorded yet: no chips at all.
  await expect(sheet.getByRole("group", { name: "以前記過的醫院" })).toHaveCount(0);
  await sheet.getByRole("textbox", { name: "醫院" }).fill("幸福動物醫院");
  await sheet.getByLabel("原因").fill("複診");
  await sheet.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: /就醫.*幸福動物醫院/ })).toBeVisible();

  await page.getByRole("button", { name: "新增紀錄" }).click();
  await page.getByRole("button", { name: "就醫", exact: true }).click();
  const chips = sheet.getByRole("group", { name: "以前記過的醫院" });
  await chips.getByRole("button", { name: "幸福動物醫院" }).click();
  await expect(sheet.getByRole("textbox", { name: "醫院" })).toHaveValue("幸福動物醫院");
  // The value already in the field is not offered again.
  await expect(chips).toHaveCount(0);
  await sheet.getByRole("textbox", { name: "醫院" }).fill("大安");
  await expect(chips.getByRole("button", { name: "幸福動物醫院" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
});
