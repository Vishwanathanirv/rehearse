import { expect, test } from "@playwright/test";

test("a visitor answers once, is asked one follow-up, and gets a staff answer and a card, with nothing sent", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") sent.push(`${r.method()} ${r.url()}`);
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  const roast = page.getByRole("region", { name: "Sixty-second answer" });
  await expect(roast.getByRole("heading", { level: 2 })).toContainText("50 million rows");
  await roast.getByRole("button", { name: "Answer it" }).click();
  await expect(roast.getByRole("timer", { name: "Time left" })).toContainText(/\d+ s/);
  await roast.getByRole("textbox", { name: "Your answer" }).fill("I would add an index on user id.");
  await roast.getByRole("button", { name: "Done" }).click();
  await expect(roast.getByRole("status", { name: "Follow-up" })).toContainText("What does that index cost you on write-heavy traffic?");
  await roast.getByRole("textbox", { name: "Your reply to the follow-up" }).fill("It slows writes and takes extra disk space, so I only index what the hot queries filter on.");
  await roast.getByRole("button", { name: "Reply" }).click();
  const result = roast.getByLabel("Result");
  await expect(result).toContainText("You proposed: I would add an index on user id.");
  await expect(result).toContainText("Rungs cleared: 1 of 3");
  await expect(result.getByRole("heading", { name: "How a staff engineer answers this" })).toBeVisible();
  await expect(result).toContainText("You covered it.");
  await expect(result).toContainText("You missed it.");
  const [dl] = await Promise.all([page.waitForEvent("download"), result.getByRole("button", { name: "Save the card (PNG)" }).click()]);
  expect(dl.suggestedFilename()).toBe("staff-engineer-answer.png");
  expect(sent).toEqual([]);
  expect(errors).toEqual([]);
});

test("an answer with no concrete change is told so instead of being graded", async ({ page }) => {
  await page.goto("/");
  const roast = page.getByRole("region", { name: "Sixty-second answer" });
  await roast.getByRole("button", { name: "Answer it" }).click();
  await roast.getByRole("textbox", { name: "Your answer" }).fill("I would look into it and see what is going on.");
  await roast.getByRole("button", { name: "Done" }).click();
  await expect(roast.getByLabel("Result")).toContainText("You did not name a concrete change");
  await expect(roast.getByLabel("Result")).toContainText("Rungs cleared: 0 of 3");
});

test("another question changes the prompt", async ({ page }) => {
  await page.goto("/");
  const roast = page.getByRole("region", { name: "Sixty-second answer" });
  await roast.getByRole("button", { name: "Another question" }).click();
  await expect(roast.getByRole("heading", { level: 2 })).toContainText("feed is read thousands of times a second");
});
