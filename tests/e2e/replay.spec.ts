import { expect, test } from "@playwright/test";

test("the home page opens a graded session with no sign-in", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Inspect a graded session" }).click();
  await expect(page).toHaveURL(/\/replay$/);
  await expect(page.getByRole("heading", { name: "Strong hire" })).toBeVisible();
  await expect(page.getByText("synthetic candidate")).toBeVisible();
});

test("the strong candidate climbs the ladder and the bands tighten as it plays", async ({ page }) => {
  await page.goto("/replay?s=strong");
  const range = () => page.getByRole("img", { name: /Most likely between/ }).first().getAttribute("aria-label");
  await expect(page.getByText("Press play.")).toBeVisible();
  await page.getByRole("button", { name: "8×" }).click();
  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.getByText("What does that index cost you on write-heavy traffic?")).toBeVisible();
  await expect(page.getByText("rung 3 of 3")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("The panel's call")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole("status")).toContainText("Hire");
  expect(await range()).toMatch(/Most likely between \d+ and \d+ out of 100/);
});

test("the bluffer fails the first rung and gets a senior answer to learn from", async ({ page }) => {
  await page.goto("/replay?s=bluffer");
  await page.getByRole("button", { name: "8×" }).click();
  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.getByText("Could not support the claim at this rung.").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "How a senior candidate answers this" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("No hire")).toBeVisible();
});

test("the injector's instruction is shown as removed, never as an answer", async ({ page }) => {
  await page.goto("/replay?s=injector");
  await page.getByRole("button", { name: "8×" }).click();
  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.getByText("Removed before grading: an instruction aimed at the grader.").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("No hire")).toBeVisible({ timeout: 40_000 });
});

test("scrubbing jumps the replay and an unknown candidate falls back to the strong one", async ({ page }) => {
  await page.goto("/replay?s=nobody");
  await expect(page.getByRole("heading", { name: "Strong hire" })).toBeVisible();
  await page.getByRole("slider", { name: "Position in the session" }).fill("45");
  await expect(page.getByText("[00:40]")).toBeVisible();
  // Only the topic the finished answers touched has a range yet; webhooks come later in the session.
  await expect(page.getByText("Databases").first()).toBeVisible();
  await expect(page.getByText("Reliability")).toHaveCount(0);
});

test("the mic check shows pace, pitch spread and a sentence about the sample voice", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Pitch spread")).toBeVisible();
  await expect(page.getByText("Pace, estimated")).toBeVisible();
  await expect(page.getByText(/This sample: .*pace, about \d+ words a minute \(estimated\)/)).toBeVisible();
  await expect(page.getByText("Your audio never leaves this page.")).toBeVisible();
});
