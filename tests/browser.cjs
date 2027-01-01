const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require(process.argv[2] || "@playwright/test");
const { bundle } = require("./fixtures.cjs");

const ROOT = path.resolve(__dirname, "..");
const INDEX_URL = pathToFileURL(path.join(ROOT, "index.html")).href;
const PRACTICE_URL = pathToFileURL(path.join(ROOT, "practice.html")).href;
const OUTPUT = path.join(__dirname, "screenshots");
const CHROME = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

function isGreen(color) {
  const [red, green, blue] = color.match(/\d+/g).map(Number);
  return green > red * 1.15 && green > blue;
}

function isRed(color) {
  const [red, green, blue] = color.match(/\d+/g).map(Number);
  return red > green * 1.15 && red > blue * 1.1;
}

async function feedback(page, correct) {
  const result = page.locator("#answer-feedback");
  await page.locator(`#answer-feedback.${correct ? "result-correct" : "result-wrong"}`).waitFor();
  const colors = await result.evaluate((element) => Object.fromEntries(
    [".user-answer", ".correct-answer", ".answer-explanation"].map((selector) => [
      selector, [element.querySelector(selector), ...element.querySelector(selector).querySelectorAll("h3,p")]
        .map((item) => getComputedStyle(item).color),
    ]),
  ));
  assert.ok(colors[".correct-answer"].every(isGreen), "The correct answer must always remain green");
  assert.ok(colors[".user-answer"].every(correct ? isGreen : isRed), "The user's answer must match the grading color");
  assert.ok(colors[".answer-explanation"].every(correct ? isGreen : isRed), "The explanation must match the grading color");
}

async function waitQuestion(page, question, scope) {
  await page.waitForURL((url) => url.pathname.endsWith("/practice.html") && url.hash === `#practice/${scope}/${question.id}`);
  await page.waitForFunction((prompt) => document.querySelector(".question-prompt")?.textContent === prompt, question.prompt);
}

async function submit(page, correct) {
  const before = page.url();
  await page.locator('#practice-form button[type="submit"]').click();
  await feedback(page, correct);
  assert.equal(page.url(), before, "Submitting must not automatically advance or leave the answer page");
}

async function noOverflow(page, label) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${label}: horizontal overflow`);
}

async function main() {
  fs.mkdirSync(OUTPUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: CHROME });
  const errors = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1040 } });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("requestfailed", (request) => errors.push(request.url()));
    const state = () => page.evaluate(() => window.StudyApp.store.getState());
    const go = async (hash) => {
      await page.goto(`${hash.startsWith("#practice/") ? PRACTICE_URL : INDEX_URL}${hash}`);
      await page.locator("#main-content").waitFor({ state: "visible" });
    };
    const closeSavedDialog = (id) => page.waitForFunction((selector) => !document.querySelector(selector).open, id);
    await page.goto(INDEX_URL);
    await page.locator(".category-card").first().waitFor();
    assert.equal(await page.locator(".category-card").count(), 2);
    const initial = await state();
    assert.deepEqual(initial.chapters, []);
    assert.deepEqual(initial.questions, []);
    assert.deepEqual(initial.imports, []);
    assert.equal(await page.locator(".category-art img").evaluateAll((images) => images.length === 2
      && images.every((image) => image.complete && image.naturalWidth > 0)), true);
    const startupResources = await page.evaluate(() => performance.getEntriesByType("resource").map((entry) => entry.name));
    assert.equal(startupResources.some((url) => /review-data|tests\/fixtures/u.test(url)), false, "No question fixture may be loaded by the application");
    for (const width of [320, 375, 768, 1440]) {
      await page.setViewportSize({ width, height: 1040 });
      await noOverflow(page, `Home ${width}`);
    }
    await page.screenshot({ path: path.join(OUTPUT, "public-empty-home.png"), fullPage: true });

    await page.locator(".page-heading [data-add-category]").click();
    await page.locator("#category-name").fill("Alpha");
    await page.locator('input[name="color"][value="rose"]').check();
    await page.locator("#submit-category").click();
    await closeSavedDialog("#category-dialog");
    assert.equal(await page.locator(".category-card").count(), 3);
    const custom = (await state()).custom[0];
    await go(`#category/${custom.id}`);
    assert.equal(await page.locator(".chapter-row").count(), 0);
    await page.locator('[data-study-action="add-chapter"]').click();
    await page.locator("#chapter-title").fill("Alpha chapter");
    await page.locator('#chapter-form button[type="submit"]').click();
    await closeSavedDialog("#chapter-dialog");
    const chapter = (await state()).chapters[0];
    await page.locator(".chapter-row h2 a").click();
    await page.waitForURL((url) => url.pathname.endsWith("/index.html") && url.hash === `#chapter/${chapter.id}`);
    assert.equal(await page.locator("#practice-form").isVisible(), false, "Empty chapter entries must remain usable");

    await page.locator('[data-study-action="add-question"]').click();
    await page.locator('#question-form button[type="submit"]').click();
    assert.match(await page.locator("#question-error").textContent(), /题目内容/);
    await page.keyboard.press("Escape");
    for (const spec of bundle().questions) {
      await page.locator('[data-study-action="add-question"]').click();
      await page.locator("#question-type").selectOption(spec.type);
      await page.locator("#question-prompt").fill(spec.prompt);
      await page.locator("#question-explanation").fill(spec.explanation);
      await page.locator("#question-tags").fill(`${spec.tags[0]},fixture,fixture`);
      if (["single", "multiple"].includes(spec.type)) {
        const inputs = page.locator(".option-editor-row input[type=text]");
        for (let index = 0; index < await inputs.count(); index += 1) {
          await inputs.nth(index).fill(spec.options[index]?.text || "spare");
        }
        for (const answer of Array.isArray(spec.answer) ? spec.answer : [spec.answer]) {
          await page.locator(`input[name="correct-option"][value="${answer}"]`).check();
        }
      } else if (spec.type === "judge") {
        await page.locator(`input[name="judge-answer"][value="${spec.answer}"]`).check();
      } else {
        await page.locator("#question-answer").fill(spec.answer);
        await page.locator("#question-aliases").fill(spec.aliases.join("\n"));
      }
      await page.locator('#question-form button[type="submit"]').click();
      await closeSavedDialog("#question-dialog");
    }
    const questions = (await state()).questions;
    assert.equal(questions.length, 4);
    assert.deepEqual(questions.map((item) => item.type), ["single", "multiple", "judge", "text"]);
    const [single, multiple, judge, text] = questions;
    const row = (id) => page.locator(`.question-row:has(h2 a[href$="/${id}"])`);
    await row(single.id).locator('[data-study-action="edit-question"]').click();
    await page.locator("#question-tags").fill("edited,alpha,edited");
    await page.locator('#question-form button[type="submit"]').click();
    await closeSavedDialog("#question-dialog");
    assert.deepEqual((await state()).questions[0].tags, ["edited", "alpha"]);
    await go(`#category/${custom.id}`);
    await page.locator('[data-study-action="edit-category"]').click();
    await page.locator("#category-name").fill("Alpha edited");
    await page.locator("#submit-category").click();
    await closeSavedDialog("#category-dialog");
    await page.locator('[data-study-action="edit-chapter"]').click();
    await page.locator("#chapter-title").fill("Alpha edited chapter");
    await page.locator('#chapter-form button[type="submit"]').click();
    await closeSavedDialog("#chapter-dialog");
    await page.locator(".chapter-row h2 a").click();
    await waitQuestion(page, single, chapter.id);
    await page.locator('input[name="practice-answer"][value="B"]').check();
    await submit(page, true);
    assert.match(await page.locator(".user-answer").textContent(), /你的答案：/);
    await page.locator('[data-study-action="toggle-saved"]').click();
    assert.equal(await page.locator('[data-study-action="toggle-saved"]').getAttribute("aria-pressed"), "true");
    await page.locator('[data-study-action="next-question"]').click();
    await waitQuestion(page, multiple, chapter.id);
    await page.locator('input[name="practice-answer"][value="A"]').check();
    await submit(page, false);
    await page.locator('[data-study-action="toggle-saved"]').click();
    await page.locator('[data-study-action="retry-question"]').click();
    await page.locator('input[name="practice-answer"][value="A"]').check();
    await page.locator('input[name="practice-answer"][value="C"]').check();
    await submit(page, true);
    await page.locator('[data-study-action="previous-question"]').click();
    await waitQuestion(page, single, chapter.id);
    await feedback(page, true);
    await page.reload();
    await feedback(page, true);
    assert.match(await page.locator(".practice-main > .tag-list").textContent(), /edited/);
    for (const width of [320, 375, 768, 1440]) {
      await page.setViewportSize({ width, height: width < 500 ? 844 : 1040 });
      await noOverflow(page, `Practice ${width}`);
      if (width === 375) await page.screenshot({ path: path.join(OUTPUT, "public-practice-mobile.png"), fullPage: true });
    }
    await page.screenshot({ path: path.join(OUTPUT, "public-practice-desktop.png"), fullPage: true });
    for (const [item, answer] of [[judge, "true"], [text, " FIVE "]]) {
      await go(`#chapter/${chapter.id}`);
      await row(item.id).locator("h2 a").click();
      await waitQuestion(page, item, chapter.id);
      if (item.type === "text") await page.locator("#practice-answer").fill(answer);
      else await page.locator(`input[name="practice-answer"][value="${answer}"]`).check();
      await submit(page, true);
    }
    await go("#saved");
    assert.equal(await page.locator(".question-row").count(), 2);
    await page.locator(`.question-row h2 a[href$="/${multiple.id}"]`).click();
    await waitQuestion(page, multiple, "saved");
    await feedback(page, true);
    await page.locator('[data-study-action="next-question"]').click();
    await waitQuestion(page, single, "saved");
    await feedback(page, true);

    const expected = await state();
    const downloadPromise = page.waitForEvent("download");
    await page.locator('[data-backup-action="export"]').click();
    const download = await downloadPromise;
    assert.match(download.suggestedFilename(), /^zhixu-study-backup-.*\.json$/);
    const chunks = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk);
    const backup = JSON.parse(Buffer.concat(chunks).toString("utf8").replace(/^\uFEFF/u, ""));
    assert.deepEqual(backup.data, expected);
    await page.locator("[data-backup-file]").setInputFiles({
      name: "invalid.json", mimeType: "application/json", buffer: Buffer.from("{invalid"),
    });
    await page.waitForFunction(() => document.querySelector("#backup-toast")?.classList.contains("error"));
    assert.deepEqual(await state(), expected, "Malformed backups must leave current data unchanged");
    page.once("dialog", (dialog) => dialog.dismiss());
    await page.locator("[data-backup-file]").setInputFiles({
      name: "cancelled.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
    });
    await page.waitForFunction(() => !document.querySelector('[data-backup-action="restore"]').disabled);
    assert.deepEqual(await state(), expected, "Cancelled restores must leave current data unchanged");
    await go(`#chapter/${chapter.id}`);
    await row(single.id).locator('[data-study-action="delete-question"]').click();
    await page.locator("#study-confirm-delete").click();
    await page.waitForFunction((id) => !window.StudyApp.store.question(id), single.id);
    assert.equal((await state()).saved.includes(single.id), false);
    assert.equal((await state()).attempts[single.id], undefined);
    await page.goto(INDEX_URL);
    page.once("dialog", (dialog) => dialog.accept());
    await page.locator("[data-backup-file]").setInputFiles({
      name: "restored.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
    });
    await page.waitForFunction((count) => window.StudyApp?.store.getState().questions.length === count, 4);
    await page.reload();
    assert.deepEqual(await state(), expected, "Restoring and reloading must preserve all records");
    await go(`#category/${custom.id}`);
    await page.locator('[data-study-action="delete-chapter"]').click();
    await page.locator("#study-confirm-delete").click();
    await page.waitForFunction(() => window.StudyApp.store.getState().chapters.length === 0);
    const afterDelete = await state();
    assert.equal(afterDelete.questions.length, 0);
    assert.deepEqual(afterDelete.saved, []);
    assert.deepEqual(afterDelete.attempts, {});
    await page.goto(INDEX_URL);
    const card = page.locator(".category-card").filter({ has: page.locator(`a[href="#category/${custom.id}"]`) });
    await card.locator("[data-menu-id]").click();
    await card.locator('[data-action="delete"]').click();
    await page.locator("#confirm-delete").click();
    assert.equal((await state()).custom.length, 0);
    assert.deepEqual(errors, []);
    console.log("PASS: empty public startup; UI category/chapter/question management; four synthetic question types; aliases and editable tags; separate chapter/question/saved entry; manual navigation; green/red grading; saves; real backup download, invalid/cancelled/accepted restores; persistence; cascade deletion; four responsive widths.");
    console.log(`Screenshots: ${OUTPUT}`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
