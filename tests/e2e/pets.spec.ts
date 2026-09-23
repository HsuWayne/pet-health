import { expect, test } from "@playwright/test";

test("create, view and archive a pet", async ({ page }) => {
  await page.goto("/more");
  await page.getByRole("link", { name: "寵物" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "寵物" })).toBeVisible();

  await page.getByRole("link", { name: "新增寵物" }).first().click();
  await page.getByLabel("名字").fill("咪咪");
  await page.getByRole("radio", { name: "貓" }).click();
  await page.getByLabel("生日").fill("2024-05-01");
  await page.getByRole("button", { name: "儲存" }).click();

  await expect(page).toHaveURL(/\/more\/pets$/);
  const row = page.getByRole("link", { name: /咪咪/ });
  await expect(row).toBeVisible();
  await expect(row).toContainText("貓");

  await row.click();
  await expect(page.getByRole("heading", { level: 1, name: "咪咪" })).toBeVisible();
  await page.getByRole("button", { name: "封存這隻寵物" }).click();
  await page.getByRole("button", { name: "確定封存" }).click();

  await expect(page).toHaveURL(/\/more\/pets$/);
  await expect(page.getByRole("heading", { name: "已封存" })).toBeVisible();
  await expect(page.getByText("咪咪")).toBeVisible();
});

test("validation blocks an empty name", async ({ page }) => {
  await page.goto("/more/pets/new");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("alert")).toContainText("請填名字");
  await expect(page).toHaveURL(/\/more\/pets\/new$/);
});

test("breed field suggests common breeds and accepts free text", async ({ page }) => {
  await page.goto("/more/pets/new");
  await page.getByLabel("名字").fill("阿柴");
  const breed = page.getByRole("combobox", { name: "品種" });
  await breed.fill("shi");
  await page.getByRole("option", { name: /柴犬/ }).click();
  await expect(breed).toHaveValue("柴犬");

  await breed.fill("自家混種");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page).toHaveURL(/\/more\/pets$/);
  await page.getByRole("link", { name: /阿柴/ }).click();
  await expect(page.getByRole("combobox", { name: "品種" })).toHaveValue("自家混種");
});
