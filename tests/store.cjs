const assert = require("node:assert/strict");
const { memoryStorage, makeStore, question: sampleQuestion } = require("./fixtures.cjs");

const blank = makeStore();
assert.equal(blank.categories().length, 2);
assert.deepEqual(blank.getState().chapters, []);
assert.deepEqual(blank.getState().questions, []);
assert.deepEqual(blank.getState().imports, []);

const storage = memoryStorage(JSON.stringify({
  custom: [{ id: "custom-old", name: " Alpha ", color: "violet" }],
  recent: [{ id: "network", at: 1800000000000 }, { id: "iot", at: 1e100 }],
}));
const store = makeStore(storage);
assert.equal(store.getState().version, 2);
assert.equal(store.categories().length, 3);
assert.equal(store.category("custom-old").name, "Alpha");
assert.equal(store.getState().recent.length, 1);

const renamed = store.saveCategory({ id: "network", name: "Beta", color: "green" });
assert.equal(renamed.builtIn, true);
assert.equal(makeStore(storage).category("network").name, "Beta");
assert.throws(() => store.removeCategory("network"), /内置分类不能删除/);
assert.throws(() => store.saveCategory({ name: "  Alpha  " }), /已存在/);
assert.throws(() => store.saveCategory({ name: " ".repeat(10) }), /名称/);
assert.throws(() => store.saveCategory({ name: "长".repeat(21) }), /20/);

const first = store.saveChapter({ categoryId: "network", title: "Alpha chapter" });
const second = store.saveChapter({ categoryId: "network", title: "Beta chapter" });
const unrelated = store.saveChapter({ categoryId: "iot", title: "Gamma chapter" });
assert.throws(() => store.saveChapter({ categoryId: "missing", title: "第一章" }), /不存在/);
assert.throws(() => store.saveChapter({ categoryId: "network", title: first.title }), /已存在/);
assert.equal(store.moveChapter(first.id, -1), false);
assert.equal(store.moveChapter(second.id, -1), true);
assert.deepEqual(store.chapters("network").map((item) => item.id), [second.id, first.id]);
assert.equal(store.chapter(unrelated.id).categoryId, "iot");

const question = store.saveQuestion(sampleQuestion(first.id));
const multiple = store.saveQuestion(sampleQuestion(first.id, { type: "multiple", answer: ["B", "A", "A"], tags: ["alpha", " alpha ", "beta"] }));
const judge = store.saveQuestion(sampleQuestion(second.id, { type: "judge", answer: true, options: [] }));
const text = store.saveQuestion(sampleQuestion(first.id, { type: "text", options: [], answer: "Five", aliases: ["five", "5", " 5 "] }));
assert.deepEqual(store.question(multiple.id).answer, ["A", "B"]);
assert.deepEqual(store.question(multiple.id).tags, ["alpha", "beta"]);
assert.equal(store.question(judge.id).answer, "true");
assert.deepEqual(store.question(text.id).aliases, ["5"]);
assert.throws(() => store.saveQuestion(sampleQuestion(first.id, { explanation: "" })), /解析/);
assert.throws(() => store.saveQuestion(sampleQuestion(first.id, { answer: "Z" })), /正确答案/);
assert.throws(() => store.saveQuestion(sampleQuestion(first.id, { type: "multiple", answer: [] })), /至少选择/);
assert.equal(store.questionContext(question.id).category.id, "network");

store.saveAttempt(question.id, { answer: "B", correct: false });
store.saveAttempt(multiple.id, { answer: ["B", "A"], correct: true });
store.saveAttempt(judge.id, { answer: false, correct: false });
store.saveAttempt(text.id, { answer: "5", correct: true });
assert.equal(store.getState().attempts[question.id].correct, false);
assert.deepEqual(store.getState().attempts[multiple.id].answer, ["A", "B"]);
assert.equal(store.getState().attempts[judge.id].answer, "false");
store.clearAttempt(judge.id);
assert.equal(store.getState().attempts[judge.id], undefined);
assert.equal(store.question(judge.id).answer, "true");
assert.throws(() => store.saveAttempt(question.id, { answer: "", correct: false }), /请选择/);
assert.throws(() => store.saveAttempt(text.id, { answer: " ", correct: false }), /请填写/);
assert.throws(() => store.saveAttempt(text.id, { answer: "5", correct: "true" }), /无效/);
assert.equal(store.toggleSaved(question.id), true);
assert.equal(store.toggleSaved(text.id), true);
assert.equal(store.savedQuestions().length, 2);
assert.equal(store.toggleSaved(text.id), false);
assert.equal(store.savedQuestions()[0].question.id, question.id);

store.saveQuestion({ ...store.question(question.id), prompt: "新的题干" });
assert.equal(store.getState().attempts[question.id], undefined);
assert.equal(store.savedQuestions().length, 1);
assert.equal(store.moveQuestion(text.id, -1), true);
assert.deepEqual(store.questions(first.id).map((item) => item.id), [question.id, text.id, multiple.id]);
store.removeQuestion(multiple.id);
assert.equal(store.getState().attempts[multiple.id], undefined);
assert.equal(store.question(multiple.id), null);
store.removeChapter(first.id);
assert.equal(store.question(question.id), null);
assert.equal(store.savedQuestions().length, 0);
assert.equal(store.getState().attempts[text.id], undefined);

const custom = store.saveCategory({ name: "自定义学科", color: "rose" });
const customChapter = store.saveChapter({ categoryId: custom.id, title: "章节一" });
const customQuestion = store.saveQuestion(sampleQuestion(customChapter.id));
store.toggleSaved(customQuestion.id);
store.saveAttempt(customQuestion.id, { answer: "A", correct: true });
store.visit(custom.id);
store.removeCategory(custom.id);
assert.equal(store.category(custom.id), null);
assert.equal(store.chapter(customChapter.id), null);
assert.equal(store.question(customQuestion.id), null);
assert.equal(store.savedQuestions().length, 0);
assert.equal(store.getState().attempts[customQuestion.id], undefined);
assert.equal(store.getState().recent.some((item) => item.id === custom.id), false);

const stateCopy = store.getState();
stateCopy.custom.length = 0;
assert.equal(store.category("custom-old").name, "Alpha");
store.category("network").name = "外部篡改";
assert.equal(store.category("network").name, "Beta");

const tabA = makeStore(storage);
const tabB = makeStore(storage);
const fromA = tabA.saveCategory({ name: "多标签页甲" });
const fromB = tabB.saveCategory({ name: "多标签页乙" });
assert.notEqual(fromA.id, fromB.id);
const reopened = makeStore(storage);
assert.ok(reopened.categories().some((item) => item.name === "多标签页甲"));
assert.ok(reopened.categories().some((item) => item.name === "多标签页乙"));
tabA.reload();
assert.ok(tabA.categories().some((item) => item.name === "多标签页乙"));

const concurrentChapter = tabA.saveChapter({ categoryId: "iot", title: "并发保护" });
const concurrentQuestion = tabA.saveQuestion(sampleQuestion(concurrentChapter.id));
const oldSnapshot = tabA.question(concurrentQuestion.id);
tabB.saveQuestion({ ...oldSnapshot, answer: "A" });
assert.throws(() => tabA.saveAttempt(concurrentQuestion.id, {
  answer: "B", correct: true, questionSnapshot: oldSnapshot,
}), /这道题已在其他页面修改，请重新作答/);
assert.equal(tabA.getState().attempts[concurrentQuestion.id], undefined);
assert.equal(makeStore(storage).getState().attempts[concurrentQuestion.id], undefined);
const currentSnapshot = tabA.question(concurrentQuestion.id);
tabA.saveAttempt(concurrentQuestion.id, {
  answer: "A", correct: true, questionSnapshot: currentSnapshot,
});
assert.deepEqual(Object.keys(tabA.getState().attempts[concurrentQuestion.id]).sort(), ["answer", "at", "correct"]);

const unavailable = {
  getItem: () => null,
  setItem: () => { throw new Error("blocked"); },
};
const transient = makeStore(unavailable);
const transientCategory = transient.saveCategory({ name: "临时分类" });
const transientChapter = transient.saveChapter({ categoryId: transientCategory.id, title: "临时章节" });
assert.equal(transient.lastSaveOk, false);
assert.match(transient.warning, /当前页面/);
assert.equal(transient.category(transientCategory.id).name, "临时分类");
assert.equal(transient.chapter(transientChapter.id).title, "临时章节");
transient.reload();
assert.equal(transient.category(transientCategory.id).name, "临时分类");

const blockedReads = makeStore({
  getItem: () => { throw new Error("disabled"); },
  setItem: () => { throw new Error("disabled"); },
});
blockedReads.saveCategory({ name: "仍能使用" });
assert.equal(blockedReads.categories().length, 3);

const bad = makeStore(memoryStorage("{bad json"));
assert.equal(bad.categories().length, 2);
assert.match(bad.warning, /未能读取/);
bad.saveCategory({ name: "修复记录" });
assert.equal(bad.lastSaveOk, true);

const poison = makeStore(memoryStorage(JSON.stringify({
  custom: [{ id: "__proto__", name: "不合法" }],
  chapters: [{ id: "chapter-x", categoryId: "missing", title: "失效章节" }],
  questions: [{ id: "question-x", chapterId: "missing", type: "text", prompt: "题", answer: "答", explanation: "解析" }],
  saved: ["question-x"],
  attempts: { "question-x": { answer: "答", correct: true, at: 1800000000000 } },
})));
assert.equal(poison.categories().length, 2);
assert.equal(poison.getState().chapters.length, 0);
assert.equal(poison.getState().questions.length, 0);
assert.equal(poison.savedQuestions().length, 0);
assert.deepEqual(poison.getState().attempts, {});
assert.equal({}.polluted, undefined);

console.log("PASS: migration, categories, chapters, questions, sorting, validation, attempts, favorites, cascade removal, copies, multi-tab sync, storage failures, and damaged records.");
