import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { fakeVoice } from "./fake-voice";

const LINEAR = "function firstDuplicate(nums){ const seen = new Set(); for (const x of nums) { if (seen.has(x)) return x; seen.add(x); } return -1; }";
const NESTED = "function firstDuplicate(nums){ for (let i = 0; i < nums.length; i++) { for (let j = 0; j < i; j++) { if (nums[j] === nums[i]) return nums[i]; } } return -1; }";

/** One guest and one room for the whole file: guest sign-ups are limited, and the room is slow to reach. */
let ctx: BrowserContext;
let page: Page;
let id: string;
test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext();
  page = await ctx.newPage();
  await fakeVoice(page, []);
  // The room is held open for the whole file, so the stand-in candidate says nothing at all.
  await page.addInitScript(() => {
    class Silent {
      continuous = false;
      interimResults = false;
      lang = "en-US";
      onresult = null;
      onerror = null;
      onend = null;
      start() {}
      stop() {
        setTimeout(() => (this.onend as (() => void) | null)?.(), 0);
      }
      abort() {
        this.stop();
      }
    }
    (window as unknown as Record<string, unknown>).webkitSpeechRecognition = Silent;
    (window as unknown as Record<string, unknown>).SpeechRecognition = Silent;
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Start an interview" }).click();
  await page.getByRole("button", { name: /Backend Developer/ }).click();
  await page.getByRole("button", { name: "Junior" }).click();
  await page.getByLabel("Number of questions").fill("3");
  await page.getByRole("button", { name: "Start interview" }).click();
  await page.getByRole("button", { name: "Join interview" }).click();
  id = page.url().split("/interview/")[1].split(/[?#]/)[0];
});
test.afterAll(async () => ctx.close());

async function openPad() {
  if (!(await page.getByRole("dialog", { name: "Scratchpad" }).count())) await page.getByRole("button", { name: "Open the scratchpad" }).click();
  await expect(page.getByRole("dialog", { name: "Scratchpad" })).toBeVisible();
}

test("code runs in the sandbox, and growth tells a set from a nested loop", async () => {
  const blocked: string[] = [];
  page.on("console", (m) => /Content Security Policy|unsafe-eval/i.test(m.text()) && blocked.push(m.text()));
  await openPad();
  const editor = page.getByLabel("Your code");

  await editor.fill("const nothing = 1;");
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(page.getByText("Define a function named firstDuplicate.")).toBeVisible();

  await editor.fill("function firstDuplicate(nums){ return -1; }");
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(page.getByText(/\d of 7 hidden tests pass/)).toBeVisible();
  await expect(page.getByText(/Fails: .*repeat at the end/)).toBeVisible();

  await editor.fill(LINEAR);
  await page.getByRole("button", { name: "Measure growth" }).click();
  await expect(page.getByRole("button", { name: "Measure growth" })).toBeEnabled({ timeout: 60_000 });
  const linear = (await page.getByRole("status").allTextContents()).join(" | ");
  expect(linear).toMatch(/Grows like|Too fast to measure/);
  expect(linear).not.toMatch(/Grows like O\(n[²³]\)/);

  await editor.fill(NESTED);
  await page.getByRole("button", { name: "Measure growth" }).click();
  await expect(page.getByRole("button", { name: "Measure growth" })).toBeEnabled({ timeout: 60_000 });
  const nested = (await page.getByRole("status").allTextContents()).join(" | ");
  expect(nested).toMatch(/Grows like O\(n[²³]\)/);
  expect(nested).toMatch(/A good answer here is O\(n\)/);
  expect(blocked).toEqual([]);
});

test("an endless loop is cut off and the runner is back afterwards", async () => {
  await openPad();
  const editor = page.getByLabel("Your code");
  await editor.fill("function firstDuplicate(nums){ while (true) {} }");
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(page.getByText(/Stopped after 5 seconds/)).toBeVisible({ timeout: 45_000 });
  await editor.fill(LINEAR);
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(page.getByText("7 of 7 hidden tests pass")).toBeVisible();
});

test("a pasted block is noted, typed code is not", async () => {
  await openPad();
  const editor = page.getByLabel("Your code");
  await editor.click();
  await page.keyboard.insertText("function firstDuplicate(nums){");
  await expect(page.getByText(/How it got in:.*Typed by hand, no pastes/)).toBeVisible();
  await editor.evaluate((el) => {
    const dt = new DataTransfer();
    dt.setData("text", "x".repeat(120));
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.getByText(/1 block of 80\+ characters pasted \(largest 120\)/)).toBeVisible();
  await expect(page.getByText(/not a verdict/)).toBeVisible();
});

test("the diagram finds the single database, and a replica answers it", async () => {
  await openPad();
  await page.getByRole("tab", { name: "Diagram" }).click();
  for (const k of ["Client", "App server", "Database"]) await page.getByRole("button", { name: `+ ${k}`, exact: true }).click();
  await page.getByRole("button", { name: "Draw arrows" }).click();
  const box = (t: string) => page.locator("svg text", { hasText: new RegExp(`^${t}$`) });
  await box("Client").click();
  await box("App server").click();
  await box("Database").click();
  await expect(page.getByText("You have one database and no replica or failover. What happens when it goes down?")).toBeVisible();
  await page.getByRole("button", { name: "Drawing arrows" }).click();
  await page.getByRole("button", { name: "+ Replica", exact: true }).click();
  await page.getByRole("button", { name: "Draw arrows" }).click();
  await box("Database").click();
  await box("Replica").click();
  await expect(page.getByText("You have one database and no replica or failover.")).toHaveCount(0);
  await expect(page.getByText(/only one/)).toBeVisible();
});

test("Escape closes the scratchpad and the call is still there", async () => {
  await openPad();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Scratchpad" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open the scratchpad" })).toBeVisible();
});

test("saved measurements reach the report, and the code does not", async () => {
  await openPad();
  await page.getByLabel("Your code").fill(LINEAR + " // my-secret-comment");
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(page.getByText("7 of 7 hidden tests pass")).toBeVisible();
  await page.getByRole("tab", { name: "Diagram" }).click();
  for (const k of ["Client", "App server", "Database"]) await page.getByRole("button", { name: `+ ${k}`, exact: true }).click();
  await page.getByRole("button", { name: "Draw arrows" }).click();
  const box = (t: string) => page.locator("svg text", { hasText: new RegExp(`^${t}$`) });
  await box("Client").click();
  await box("App server").click();
  await box("Database").click();
  const saved = page.waitForResponse((r) => r.url().includes("/scratchpad") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Save to my report" }).click();
  expect((await saved).status()).toBe(201);
  await expect(page.getByText("Saved. It will appear on your report.")).toBeVisible();

  // Finish the interview the way the room would, then read the report.
  expect((await page.request.post(`/api/interviews/${id}/answer`, { data: { answer: "I would measure it first, then change one thing.", durationSec: 20 } })).ok()).toBe(true);
  expect((await page.request.post(`/api/interviews/${id}/finish`)).ok()).toBe(true);
  await page.goto(`/report/${id}`);
  const section = page.getByRole("region", { name: "Scratchpad" });
  await expect(section.getByText("7 of 7 tests")).toBeVisible();
  await expect(section.getByText("You have one database and no replica or failover.")).toBeVisible();
  await expect(section.getByText("Your code is not kept")).toBeVisible();
  expect(await page.content()).not.toContain("my-secret-comment");
});
