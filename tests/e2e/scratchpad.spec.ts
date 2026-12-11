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
  // The resume and job description are read once to pick topics and are never kept.
  await page.getByText("Tailor to your resume and the job").click();
  await page.getByLabel("Resume").fill("Built Postgres indexes and Redis caching for a payments API. resume-marker-q7");
  await page.getByLabel("Job description").fill("Backend engineer: databases, caching, query performance.");
  const created = page.waitForRequest((r) => r.url().endsWith("/api/interviews") && r.method() === "POST");
  await page.getByRole("button", { name: "Start interview" }).click();
  expect((await created).postData()).toContain("resume-marker-q7");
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

const PY_LINEAR = "def first_duplicate(nums):\n    seen = set()\n    for x in nums:\n        if x in seen:\n            return x\n        seen.add(x)\n    return -1\n";
const PY_NESTED = "def first_duplicate(nums):\n    for i in range(len(nums)):\n        for j in range(i):\n            if nums[j] == nums[i]:\n                return nums[i]\n    return -1\n";

test("Python is fetched only when chosen, from this site, and runs the same hidden tests", async () => {
  const asked: string[] = [];
  const blocked: string[] = [];
  page.on("request", (r) => /\/pyodide\/|scratch-py-worker/.test(r.url()) && asked.push(r.url()));
  page.on("console", (m) => /Content Security Policy|violates/i.test(m.text()) && blocked.push(m.text()));
  await openPad();
  // Everything so far was JavaScript, so none of Python's weight has been downloaded.
  expect(asked).toEqual([]);

  await page.getByRole("button", { name: "Python", exact: true }).click();
  await expect(page.getByRole("button", { name: "Python", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Your code")).toHaveValue(/def first_duplicate\(nums\):/);
  await expect(page.getByRole("button", { name: "Run tests" })).toBeEnabled({ timeout: 90_000 });
  expect(asked.some((u) => u.endsWith("/pyodide/pyodide.asm.wasm"))).toBe(true);
  expect(asked.every((u) => u.startsWith(new URL(page.url()).origin))).toBe(true);

  const editor = page.getByLabel("Your code");
  await editor.fill("x = 1\n");
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(page.getByText("Define a function named first_duplicate.")).toBeVisible({ timeout: 30_000 });
  await editor.fill("def first_duplicate(nums):\n    return -1\n");
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(page.getByText(/\d of 7 hidden tests pass/)).toBeVisible();
  await expect(page.getByText(/Fails: .*repeat at the end/)).toBeVisible();
  await editor.fill("def first_duplicate(nums:\n    return -1\n");
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(page.getByText(/SyntaxError/)).toBeVisible();
  await editor.fill("import js\ndef first_duplicate(nums):\n    return -1\n");
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(page.getByText(/ImportError|ModuleNotFoundError/)).toBeVisible();
  await editor.fill(PY_LINEAR);
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(page.getByText("7 of 7 hidden tests pass")).toBeVisible();
  expect(blocked).toEqual([]);
});

test("Python growth tells a set from a nested loop, and what is saved names the language but not the code", async () => {
  await openPad();
  const editor = page.getByLabel("Your code");
  await editor.fill(PY_LINEAR);
  await page.getByRole("button", { name: "Measure growth" }).click();
  await expect(page.getByRole("button", { name: "Measure growth" })).toBeEnabled({ timeout: 90_000 });
  const linear = (await page.getByRole("status").allTextContents()).join(" | ");
  expect(linear).toMatch(/Grows like|Too fast to measure/);
  expect(linear).not.toMatch(/Grows like O\(n[²³]\)/);

  await editor.fill(PY_NESTED + "# py-secret-comment");
  await page.getByRole("button", { name: "Measure growth" }).click();
  await expect(page.getByRole("button", { name: "Measure growth" })).toBeEnabled({ timeout: 90_000 });
  const nested = (await page.getByRole("status").allTextContents()).join(" | ");
  expect(nested).toMatch(/Grows like O\(n[²³]\)/);
  expect(nested).toMatch(/A good answer here is O\(n\)/);

  // Look at what would be sent, without saving it to the report.
  let body = "";
  await page.route("**/scratchpad", async (r) => {
    body = r.request().postData() ?? "";
    await r.fulfill({ status: 201, contentType: "application/json", body: "{}" });
  });
  await page.getByRole("button", { name: "Save to my report" }).click();
  await expect.poll(() => body).not.toBe("");
  await page.unroute("**/scratchpad");
  expect(JSON.parse(body).code.language).toBe("python");
  expect(body).not.toContain("py-secret-comment");
  expect(body).not.toContain("first_duplicate");
});

test("an endless Python loop is cut off, and Python is back afterwards", async () => {
  await openPad();
  const editor = page.getByLabel("Your code");
  await editor.fill("def first_duplicate(nums):\n    while True:\n        pass\n");
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(page.getByText(/Stopped after 5 seconds/)).toBeVisible({ timeout: 45_000 });
  await editor.fill(PY_LINEAR);
  await expect(page.getByRole("button", { name: "Run tests" })).toBeEnabled({ timeout: 90_000 });
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(page.getByText("7 of 7 hidden tests pass")).toBeVisible({ timeout: 60_000 });
});

test("switching back to JavaScript keeps each language's own code", async () => {
  await openPad();
  await page.getByRole("button", { name: "JavaScript", exact: true }).click();
  await expect(page.getByLabel("Your code")).toHaveValue(/function firstDuplicate/);
  await page.getByRole("button", { name: "Python", exact: true }).click();
  await expect(page.getByLabel("Your code")).toHaveValue(/def first_duplicate/);
  await page.getByRole("button", { name: "JavaScript", exact: true }).click();
  await expect(page.getByRole("button", { name: "Run tests" })).toBeEnabled();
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
  await expect(section.getByText("Your code is not kept")).toBeVisible();
  expect(await page.content()).not.toContain("my-secret-comment");
  expect(await page.content()).not.toContain("resume-marker-q7");
});
