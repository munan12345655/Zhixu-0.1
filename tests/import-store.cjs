const assert = require("node:assert/strict");
const { memoryStorage, makeStore, question, bundle } = require("./fixtures.cjs");

const fixture = bundle();
const storage = memoryStorage();
const store = makeStore(storage);
assert.equal(store.getState().chapters.length, 0);
assert.equal(store.getState().questions.length, 0);
assert.deepEqual(store.importBundle(fixture), { addedChapters: 2, addedQuestions: 4, skipped: false });
assert.equal(storage.writes(), 1);
assert.deepEqual(store.getState().imports, [fixture.id]);
const rawAfterImport = storage.raw();
assert.deepEqual(store.importBundle(fixture), { addedChapters: 0, addedQuestions: 0, skipped: true });
assert.equal(storage.raw(), rawAfterImport);
assert.equal(storage.writes(), 1);

store.saveQuestion({ ...store.question("fixture-single"), prompt: "Edited alpha prompt.", tags: ["edited"] });
store.removeChapter("fixture-chapter-beta");
store.removeQuestion("fixture-multiple");
const reopened = makeStore(storage);
assert.equal(reopened.importBundle(fixture).skipped, true);
assert.equal(reopened.chapter("fixture-chapter-beta"), null);
assert.equal(reopened.question("fixture-multiple"), null);
assert.equal(reopened.question("fixture-single").prompt, "Edited alpha prompt.");
assert.deepEqual(reopened.question("fixture-single").tags, ["edited"]);

const occupied = makeStore();
occupied.saveCategory({ id: "network", name: "Renamed alpha", color: "violet" });
const userCategory = occupied.saveCategory({ name: "Custom beta" });
const sameName = occupied.saveChapter({ categoryId: "network", title: "Alpha" });
const collision = occupied.saveChapter({ categoryId: userCategory.id, title: "Existing beta" });
const original = occupied.saveQuestion(question(sameName.id, { prompt: "Existing alpha question." }));
occupied.toggleSaved(original.id);
occupied.saveAttempt(original.id, { answer: "A", correct: false });
occupied.visit(userCategory.id);
const before = occupied.getState();
const collisions = bundle({
  chapters: [
    { id: "fixture-chapter-alpha", categoryId: "network", title: " Alpha " },
    { id: collision.id, categoryId: "network", title: "Imported beta" },
  ],
  questions: [
    question("fixture-chapter-alpha", { id: original.id, prompt: "New colliding alpha question." }),
    question(collision.id, { id: "fixture-new-beta", prompt: "New colliding beta chapter." }),
    question(sameName.id, { id: "fixture-existing-parent", prompt: "Existing chapter reference." }),
  ],
});
assert.deepEqual(occupied.importBundle(collisions), { addedChapters: 1, addedQuestions: 3, skipped: false });
assert.equal(occupied.category("network").name, "Renamed alpha");
assert.equal(occupied.category("network").color, "violet");
assert.deepEqual(occupied.question(original.id), before.questions[0]);
assert.deepEqual(occupied.chapter(collision.id), collision);
for (const field of ["custom", "saved", "attempts", "recent"]) assert.deepEqual(occupied.getState()[field], before[field]);
assert.equal(occupied.chapters("network").filter((item) => item.title === "Alpha").length, 1);
const remapped = occupied.getState().questions.find((item) => item.prompt === "New colliding alpha question.");
assert.notEqual(remapped.id, original.id);
assert.equal(remapped.chapterId, sameName.id);
const importedChapter = occupied.chapters("network").find((item) => item.title === "Imported beta");
assert.notEqual(importedChapter.id, collision.id);
assert.equal(occupied.question("fixture-new-beta").chapterId, importedChapter.id);
assert.equal(occupied.question("fixture-existing-parent").chapterId, sameName.id);

const shared = memoryStorage();
const tabA = makeStore(shared);
const tabB = makeStore(shared);
tabA.saveChapter({ categoryId: "iot", title: "Other tab" });
assert.equal(tabB.importBundle(fixture).addedQuestions, 4);
assert.equal(makeStore(shared).chapters("iot").length, 2);
assert.equal(tabA.importBundle(fixture).skipped, true);
tabB.removeChapter("fixture-chapter-alpha");
assert.equal(tabA.importBundle(fixture).skipped, true);
assert.equal(tabA.chapter("fixture-chapter-alpha"), null);

const invalidStorage = memoryStorage();
const invalid = makeStore(invalidStorage);
const untouched = invalid.getState();
for (const candidate of [
  null,
  bundle({ id: "__proto__" }),
  bundle({ chapters: null }),
  bundle({ chapters: [...fixture.chapters, fixture.chapters[0]] }),
  bundle({ chapters: [{ id: "bad-category", categoryId: "missing", title: "Alpha" }] }),
  bundle({ questions: [...fixture.questions, fixture.questions[0]] }),
  bundle({ questions: [question("missing", { id: "orphan" })] }),
  bundle({ questions: [question("fixture-chapter-alpha", { id: "valid-first" }), question("fixture-chapter-alpha", { id: "invalid-second", answer: "Z" })] }),
  bundle({ questions: [question("fixture-chapter-alpha", { id: "no-explanation", explanation: "" })] }),
]) {
  assert.throws(() => invalid.importBundle(candidate));
  assert.deepEqual(invalid.getState(), untouched);
  assert.equal(invalidStorage.raw(), null);
  assert.equal(invalidStorage.writes(), 0);
}

const failedStorage = memoryStorage();
const failed = makeStore(failedStorage);
failed.saveChapter({ categoryId: "iot", title: "Preserved alpha" });
const beforeFailure = failed.getState();
const rawBeforeFailure = failedStorage.raw();
failedStorage.blockWrites(true);
assert.throws(() => failed.importBundle(fixture), /本次未导入任何内容/);
assert.equal(failed.lastSaveOk, false);
assert.deepEqual(failed.getState(), beforeFailure);
assert.equal(failedStorage.raw(), rawBeforeFailure);
failedStorage.blockWrites(false);
assert.equal(failed.importBundle(fixture).addedQuestions, 4);
assert.equal(failed.lastSaveOk, true);
assert.equal(failed.warning, "");

for (const raw of ["{invalid JSON", JSON.stringify({ unknown: "preserve this record" })]) {
  const damagedStorage = memoryStorage(raw);
  const damaged = makeStore(damagedStorage);
  assert.throws(() => damaged.importBundle(fixture), /无法安全读取/);
  assert.equal(damagedStorage.raw(), raw);
  assert.equal(damagedStorage.writes(), 0);
  assert.deepEqual(damaged.getState().imports, []);
}
const unreadableStorage = memoryStorage(rawAfterImport);
unreadableStorage.blockReads(true);
assert.throws(() => makeStore(unreadableStorage).importBundle(fixture), /无法安全读取/);
assert.equal(unreadableStorage.raw(), rawAfterImport);
assert.equal(unreadableStorage.writes(), 0);

const markers = makeStore(memoryStorage(JSON.stringify({
  custom: [],
  imports: ["fixture-valid-v1", "fixture-valid-v1", null, 1, "__proto__", "bad marker", "fixture-another"],
})));
assert.deepEqual(markers.getState().imports, ["fixture-valid-v1", "fixture-another"]);

let concurrentRaw = null;
let reads = 0;
let writes = 0;
const concurrent = makeStore({
  getItem: () => {
    reads += 1;
    if (reads === 3) concurrentRaw = JSON.stringify({ custom: [{ id: "external-alpha", name: "Concurrent alpha", color: "green" }] });
    return concurrentRaw;
  },
  setItem: (key, value) => { concurrentRaw = value; writes += 1; },
});
assert.throws(() => concurrent.importBundle(fixture), /其他页面更新/);
assert.equal(writes, 0);
assert.equal(JSON.parse(concurrentRaw).custom[0].name, "Concurrent alpha");
assert.equal(concurrent.getState().questions.length, 0);
assert.equal(concurrent.importBundle(fixture).addedQuestions, 4);
assert.equal(concurrent.category("external-alpha").name, "Concurrent alpha");

console.log("PASS: synthetic-only imports, one-time markers, deletion preservation, collision remapping, chapter reuse, atomic validation, concurrent changes and storage failure recovery.");
