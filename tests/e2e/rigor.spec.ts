import { expect, test } from "@playwright/test";
import data from "../../src/data/rigor.json";

test("the rigor page is public and shows what was measured, including the bad numbers", async ({ page }) => {
  await page.goto("/rigor");
  await expect(page.getByRole("heading", { name: "How well Arjun holds up" })).toBeVisible();
  for (const h of ["Decision speed", "Grade stability", "Injection catch and misses", "Range coverage and known limits"]) await expect(page.getByRole("heading", { name: h })).toBeVisible();
  await expect(page.getByText(`${data.injection.fifth.caught.hit} of ${data.injection.fifth.caught.of} caught`)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Known limits", exact: true })).toBeVisible();
  await expect(page.getByText(`Measured on ${data.generated}`)).toBeVisible();
  await expect(page.getByText("npm run rigor")).toBeVisible();
  await page.getByText(/phrasings it did not catch/).click();
  await expect(page.getByText(data.injection.fifth.missed[0])).toBeVisible();
});

test("it is linked from the footer, not the header, and the header is short", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("banner").getByRole("link", { name: "Rigor" })).toHaveCount(0);
  for (const name of ["API", "Graded session", "Sign in"]) await expect(page.getByRole("banner").getByRole("link", { name })).toBeVisible();
  await page.getByRole("contentinfo").getByRole("link", { name: "Rigor" }).click();
  await expect(page).toHaveURL(/\/rigor$/);
});

test("the public pages load without a console error, including hydration", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200)));
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));
  for (const path of ["/", "/rigor", "/replay", "/developers"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(800);
  }
  expect(errors).toEqual([]);
});
