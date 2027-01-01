const StudyStore = require("../study-store.js");

const copy = (value) => JSON.parse(JSON.stringify(value));

function memoryStorage(initial = null) {
  let raw = initial;
  let writes = 0;
  let readBlocked = false;
  let writeBlocked = false;
  return {
    getItem: () => {
      if (readBlocked) throw new Error("read blocked");
      return raw;
    },
    setItem: (key, value) => {
      if (key !== StudyStore.STORAGE_KEY) throw new Error("unexpected storage key");
      if (writeBlocked) throw new Error("write blocked");
      raw = value;
      writes += 1;
    },
    raw: () => raw,
    writes: () => writes,
    blockReads: (value) => { readBlocked = value; },
    blockWrites: (value) => { writeBlocked = value; },
  };
}

function makeStore(storage = memoryStorage()) {
  let serial = 0;
  return StudyStore.create({
    storage,
    now: () => 1800000000000,
    idFactory: (kind) => `fixture-${kind}-${++serial}`,
  });
}

function question(chapterId, overrides = {}) {
  return {
    chapterId, type: "single", prompt: "What is 1 + 1?",
    options: [{ id: "A", text: "1" }, { id: "B", text: "2" }, { id: "C", text: "3" }],
    answer: "B", aliases: [], explanation: "Adding one and one gives two.", tags: ["alpha"],
    ...overrides,
  };
}

function bundle(overrides = {}) {
  return {
    id: "fixture-bundle-v1",
    chapters: [
      { id: "fixture-chapter-alpha", categoryId: "network", title: "Alpha" },
      { id: "fixture-chapter-beta", categoryId: "iot", title: "Beta" },
    ],
    questions: [
      question("fixture-chapter-alpha", { id: "fixture-single" }),
      question("fixture-chapter-alpha", {
        id: "fixture-multiple", type: "multiple", prompt: "Select the even numbers.",
        options: [{ id: "A", text: "2" }, { id: "B", text: "3" }, { id: "C", text: "4" }],
        answer: ["A", "C"], explanation: "Two and four are even.", tags: ["beta"],
      }),
      question("fixture-chapter-beta", {
        id: "fixture-judge", type: "judge", prompt: "2 + 2 = 4.", options: [],
        answer: "true", explanation: "Two plus two equals four.", tags: ["alpha"],
      }),
      question("fixture-chapter-beta", {
        id: "fixture-text", type: "text", prompt: "What is 2 + 3?", options: [],
        answer: "5", aliases: ["five"], explanation: "Adding two and three gives five.", tags: ["beta"],
      }),
    ],
    ...overrides,
  };
}

module.exports = { copy, memoryStorage, makeStore, question, bundle };
