const assert = require("node:assert/strict");
const StudyStore = require("../study-store.js");
const { copy, memoryStorage, makeStore, bundle } = require("./fixtures.cjs");

const fixture = bundle();

const sourceStorage = memoryStorage();
const source = makeStore(sourceStorage);
source.importBundle(fixture);
source.saveCategory({ id: "network", name: "Alpha category", color: "rose" });
source.saveCategory({ id: "iot", name: "Beta category", color: "green" });
const category = source.saveCategory({ name: "个人复习资料", color: "violet" });
const chapter = source.saveChapter({ categoryId: category.id, title: "用户自定义章节" });
const userQuestion = source.saveQuestion({
  chapterId: chapter.id, type: "text", prompt: "用户原有题干\n第二行",
  answer: "保留", aliases: ["保留答案"], explanation: "用户原有解析\n第二行", tags: ["个人标签", "重点"],
});
source.toggleSaved(userQuestion.id);
source.saveAttempt(userQuestion.id, { answer: "保留答案", correct: true });
const choice = source.question("fixture-single");
source.saveQuestion({ ...choice, prompt: `${choice.prompt}\n用户修订`, tags: ["已修订"] });
source.toggleSaved(choice.id);
source.saveAttempt(choice.id, { answer: choice.answer, correct: false });
source.saveAttempt("fixture-multiple", { answer: ["C", "A"], correct: true });
source.saveAttempt("fixture-judge", { answer: "true", correct: false });
source.removeQuestion("fixture-multiple");
source.removeChapter("fixture-chapter-beta");
source.visit(category.id);
const sourceState = source.getState();
const rawBeforeExport = sourceStorage.raw();
const writesBeforeExport = sourceStorage.writes();
const snapshot = source.exportBackup();
assert.equal(snapshot.format, "zhixu.study-backup");
assert.equal(snapshot.version, 1);
assert.equal(snapshot.exportedAt, new Date(1800000000000).toISOString());
assert.deepEqual(snapshot.data, sourceState);
assert.equal(sourceStorage.raw(), rawBeforeExport, "Export must not modify stored data");
assert.equal(sourceStorage.writes(), writesBeforeExport);
assert.deepEqual(StudyStore.validateBackup(snapshot), sourceState);
const detached = source.exportBackup();
detached.data.questions[0].prompt = "Do not mutate live data";
detached.data.saved.length = 0;
assert.deepEqual(source.getState(), sourceState, "Exported snapshots must be detached");

const targetStorage = memoryStorage();
const target = makeStore(targetStorage);
target.saveCategory({ name: "即将被备份替换的分类" });
const beforeRestoreWrites = targetStorage.writes();
assert.deepEqual(target.restoreBackup(JSON.parse(JSON.stringify(snapshot))), sourceState);
assert.equal(targetStorage.writes(), beforeRestoreWrites + 1, "Restore must commit in one write");
assert.deepEqual(target.getState(), sourceState, "Restore must replace, not merge with, current records");
assert.deepEqual(makeStore(targetStorage).getState(), sourceState);
assert.deepEqual(target.getState().imports, [fixture.id]);
assert.equal(target.question("fixture-multiple"), null);
assert.equal(target.chapter("fixture-chapter-beta"), null);
assert.equal(target.importBundle(fixture).skipped, true);
assert.equal(target.question("fixture-multiple"), null, "Import tombstones must survive a backup round trip");
assert.equal(target.chapter("fixture-chapter-beta"), null);

function reverseKeys(value) {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).reverse().map((key) => [key, reverseKeys(value[key])]));
}
assert.deepEqual(StudyStore.validateBackup(reverseKeys(snapshot)), sourceState, "JSON property order must not affect validity");

const invalidCases = [
  ["wrong format", (item) => { item.format = "other-app"; }],
  ["wrong backup version", (item) => { item.version = 2; }],
  ["wrong data version", (item) => { item.data.version = 1; }],
  ["invalid timestamp", (item) => { item.exportedAt = "not a date"; }],
  ["missing envelope field", (item) => { delete item.exportedAt; }],
  ["unknown envelope field", (item) => { item.extra = true; }],
  ["missing state field", (item) => { delete item.data.imports; }],
  ["unknown state field", (item) => { item.data.extra = "must not be discarded"; }],
  ["unknown category field", (item) => { item.data.custom[0].image = "not-stored.png"; }],
  ["invalid category name", (item) => { item.data.custom[0].name = ""; }],
  ["untrimmed category name", (item) => { item.data.custom[0].name = ` ${item.data.custom[0].name}`; }],
  ["duplicate category", (item) => { item.data.custom.push(copy(item.data.custom[0])); }],
  ["unknown override", (item) => { item.data.builtInOverrides.unknown = { name: "Unknown", color: "green" }; }],
  ["invalid override color", (item) => { item.data.builtInOverrides.network.color = "invalid"; }],
  ["duplicate chapter", (item) => { item.data.chapters.push(copy(item.data.chapters[0])); }],
  ["orphan chapter", (item) => { item.data.chapters[0].categoryId = "missing"; }],
  ["unknown chapter field", (item) => { item.data.chapters[0].extra = true; }],
  ["duplicate question", (item) => { item.data.questions.push(copy(item.data.questions[0])); }],
  ["orphan question", (item) => { item.data.questions[0].chapterId = "missing"; }],
  ["unknown question field", (item) => { item.data.questions[0].extra = true; }],
  ["missing question field", (item) => { delete item.data.questions[0].aliases; }],
  ["invalid question type", (item) => { item.data.questions[0].type = "unknown"; }],
  ["empty prompt", (item) => { item.data.questions[0].prompt = ""; }],
  ["empty explanation", (item) => { item.data.questions[0].explanation = ""; }],
  ["invalid answer", (item) => { item.data.questions[0].answer = "Z"; }],
  ["unknown option field", (item) => { item.data.questions[0].options[0].extra = true; }],
  ["duplicate option", (item) => { item.data.questions[0].options[1].id = item.data.questions[0].options[0].id; }],
  ["duplicate tag", (item) => { item.data.questions[0].tags.push(item.data.questions[0].tags[0]); }],
  ["invalid alias", (item) => { item.data.questions.at(-1).aliases.push(42); }],
  ["duplicate saved reference", (item) => { item.data.saved.push(item.data.saved[0]); }],
  ["missing saved question", (item) => { item.data.saved.push("missing"); }],
  ["unknown attempt reference", (item) => { item.data.attempts.missing = { answer: "A", correct: true, at: 1 }; }],
  ["missing attempt field", (item) => { delete item.data.attempts[userQuestion.id].at; }],
  ["invalid attempt type", (item) => { item.data.attempts[userQuestion.id].correct = "true"; }],
  ["empty submitted answer", (item) => { item.data.attempts[userQuestion.id].answer = ""; }],
  ["unknown recent category", (item) => { item.data.recent[0].id = "missing"; }],
  ["duplicate recent reference", (item) => { item.data.recent.push(copy(item.data.recent[0])); }],
  ["invalid recent timestamp", (item) => { item.data.recent[0].at = Infinity; }],
  ["invalid import marker", (item) => { item.data.imports.push("__proto__"); }],
  ["duplicate import marker", (item) => { item.data.imports.push(item.data.imports[0]); }],
  ["prototype pollution key", (item) => { Object.defineProperty(item.data.attempts, "__proto__", { value: {}, enumerable: true }); }],
  ["custom object prototype", (item) => { Object.setPrototypeOf(item.data.custom[0], { inherited: true }); }],
  ["non-enumerable field", (item) => { Object.defineProperty(item, "hidden", { value: true }); }],
  ["symbol field", (item) => { item[Symbol("hidden")] = true; }],
  ["accessor field", (item) => { Object.defineProperty(item, "version", { get: () => 1, enumerable: true }); }],
  ["array extra property", (item) => { item.data.saved.extra = true; }],
  ["sparse array", (item) => { delete item.data.questions[0]; }],
];
for (const [label, mutate] of invalidCases) {
  const invalid = copy(snapshot);
  mutate(invalid);
  const before = target.getState();
  const raw = targetStorage.raw();
  const writes = targetStorage.writes();
  assert.throws(() => target.restoreBackup(invalid), undefined, label);
  assert.deepEqual(target.getState(), before, `${label}: current state must not change`);
  assert.equal(targetStorage.raw(), raw, `${label}: current storage must not change`);
  assert.equal(targetStorage.writes(), writes, `${label}: no partial writes`);
}
for (const invalid of [null, [], "text", { data: snapshot.data }]) {
  assert.throws(() => target.restoreBackup(invalid));
}
assert.equal(Object.prototype.inherited, undefined);
assert.equal(Object.prototype.polluted, undefined);

const failedStorage = memoryStorage();
const failed = makeStore(failedStorage);
failed.saveCategory({ name: "写入失败时必须保留的分类" });
const beforeFailure = failed.getState();
const rawBeforeFailure = failedStorage.raw();
failedStorage.blockWrites(true);
assert.throws(() => failed.restoreBackup(snapshot), /原有记录未改变/);
assert.equal(failed.lastSaveOk, false);
assert.deepEqual(failed.getState(), beforeFailure);
assert.equal(failedStorage.raw(), rawBeforeFailure);
failedStorage.blockWrites(false);
assert.deepEqual(failed.restoreBackup(snapshot), sourceState);
assert.equal(failed.lastSaveOk, true);
assert.equal(failed.warning, "");
failedStorage.blockReads(true);
assert.throws(() => failed.exportBackup(), /无法安全读取/);
assert.deepEqual(JSON.parse(failedStorage.raw()), sourceState);
failedStorage.blockReads(false);
assert.deepEqual(failed.exportBackup().data, sourceState);
const corruptedStorage = memoryStorage("{broken json");
assert.throws(() => makeStore(corruptedStorage).exportBackup(), /无法安全读取/);
assert.equal(corruptedStorage.raw(), "{broken json");
assert.equal(corruptedStorage.writes(), 0);

const defaultsStorage = memoryStorage();
const defaults = makeStore(defaultsStorage);
defaults.saveCategory({ id: "network", name: "计算机网络", color: "blue" });
assert.deepEqual(defaults.exportBackup().data.builtInOverrides, {}, "Saving unchanged defaults must remain exportable");
defaults.saveCategory({ id: "network", name: "临时分类名称", color: "rose" });
defaults.saveCategory({ id: "network", name: "计算机网络", color: "blue" });
defaults.saveCategory({ id: "iot", name: "物联网技术", color: "orange" });
assert.deepEqual(defaults.exportBackup().data.builtInOverrides, {}, "Returning to defaults must remove redundant overrides");

const unsavedStorage = memoryStorage();
const unsaved = makeStore(unsavedStorage);
unsaved.saveCategory({ name: "已经保存的分类" });
const rawBeforeUnsaved = unsavedStorage.raw();
unsavedStorage.blockWrites(true);
const unsavedCategory = unsaved.saveCategory({ name: "尚未落盘的分类" });
assert.equal(unsaved.lastSaveOk, false);
const unsavedState = unsaved.getState();
const unsavedBackup = unsaved.exportBackup();
assert.deepEqual(unsavedBackup.data, unsavedState, "Export must retain the live store's in-memory edits after write failure");
assert.ok(unsavedBackup.data.custom.some((item) => item.id === unsavedCategory.id));
assert.equal(unsavedStorage.raw(), rawBeforeUnsaved, "An unsaved-data export must not change storage");
assert.equal(unsaved.lastSaveOk, false, "Export must not pretend the failed save succeeded");
const recovered = makeStore(memoryStorage());
assert.deepEqual(recovered.restoreBackup(unsavedBackup), unsavedState);

console.log(`PASS: versioned detached export, synthetic-fixture round trip, replace semantics, import-marker/deletion preservation, ${invalidCases.length} strict invalid/malicious snapshots, atomic write-failure recovery, unreadable-storage protection, default-category saves, and live unsaved-edit export.`);
