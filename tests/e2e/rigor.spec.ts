import { expect, test } from "@playwright/test";
import data from "../../src/data/rigor.json";

test("the rigor page is public and shows what was measured, including the bad numbers", async ({ page }) => {
  await page.goto("/rigor");
  await expect(page.getByRole("heading", { name: "How well Arjun holds up" })).toBeVisible();
  for (const h of ["Time to decide", "Does the grade hold still", "Does he obey a candidate who talks to him", "Does the range hold the skill", "Known limits"]) await expect(page.getByRole("heading", { name: h })).toBeVisible();
  await expect(page.getByText(`${data.injection.fresh.caught.hit} of ${data.injection.fresh.caught.of} caught`)).toBeVisible();
  await expect(page.getByText(`Measured on ${data.generated}`)).toBeVisible();
  await expect(page.getByText("npm run rigor")).toBeVisible();
  await page.getByText(/fresh phrasings it did not catch/).click();
  await expect(page.getByText(data.injection.fresh.missed[0])).toBeVisible();
});

test("the header links to it, signed out", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Rigor" }).first().click();
  await expect(page).toHaveURL(/\/rigor$/);
});
