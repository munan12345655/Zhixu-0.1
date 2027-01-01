(function (root, factory) {
  "use strict";
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StudyStore = api;
})(typeof globalThis === "object" ? globalThis : this, function (root) {
  "use strict";

  const STORAGE_KEY = "zhixu.study-space.v1";
  const BACKUP_FORMAT = "zhixu.study-backup";
  const BACKUP_VERSION = 1;
  const COLORS = ["blue", "green", "orange", "violet", "rose"];
  const TYPES = ["single", "multiple", "judge", "text"];
  const BUILT_INS = [
    { id: "network", name: "计算机网络", color: "blue", icon: "network", image: "network.png", label: "COMPUTER NETWORKS", builtIn: true },
    { id: "iot", name: "物联网技术", color: "orange", icon: "cpu", image: "iot.png", label: "INTERNET OF THINGS", builtIn: true },
  ];
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const normalizedName = (value) => String(value ?? "").normalize("NFKC").replace(/\s+/gu, " ").trim();
  const nameKey = (value) => normalizedName(value).toLocaleLowerCase("zh-CN");
  const text = (value) => typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : "";
  const validId = (value) => typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/.test(value);
  const validTime = (value) => Number.isFinite(value) && Number.isFinite(new Date(value).getTime());
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

  function emptyState() {
    return { version: 2, custom: [], builtInOverrides: {}, recent: [], chapters: [], questions: [], saved: [], attempts: {}, imports: [] };
  }

  function requireValue(condition, message) {
    if (!condition) throw new Error(message);
  }

  function categoryMetadata(item) {
    return {
      id: item.id,
      name: item.name,
      color: COLORS.includes(item.color) ? item.color : "green",
      icon: "folder-open",
      image: "empty.png",
      label: "MY COLLECTION",
      builtIn: false,
    };
  }

  function stateCategories(state) {
    return [
      ...BUILT_INS.map((item) => ({ ...item, ...(state.builtInOverrides[item.id] || {}) })),
      ...state.custom.map(categoryMetadata),
    ];
  }

  function parseJudge(value) {
    if (value === true || ["true", "正确", "对"].includes(value)) return "true";
    if (value === false || ["false", "错误", "错"].includes(value)) return "false";
    return null;
  }

  function parseQuestion(input) {
    const type = input.type;
    const prompt = text(input.prompt);
    const explanation = text(input.explanation);
    requireValue(TYPES.includes(type), "请选择有效的题型。");
    requireValue(prompt.length > 0, "请填写题目内容。");
    requireValue(Array.from(prompt).length <= 10000, "题目内容最多为 10000 个字符。");
    requireValue(explanation.length > 0, "请填写题目解析。");
    requireValue(Array.from(explanation).length <= 20000, "题目解析最多为 20000 个字符。");
    let options = [];
    let answer;
    if (type === "single" || type === "multiple") {
      requireValue(Array.isArray(input.options) && input.options.length >= 2 && input.options.length <= 26, "选择题需要 2 至 26 个选项。");
      const seen = new Set();
      options = input.options.map((item, index) => {
        const id = typeof item?.id === "string" ? item.id.toUpperCase() : String.fromCharCode(65 + index);
        const optionText = text(item?.text);
        requireValue(/^[A-Z]$/.test(id) && !seen.has(id), "选项标识必须是不重复的 A 至 Z。");
        requireValue(optionText.length > 0, `请填写选项 ${id} 的内容。`);
        requireValue(Array.from(optionText).length <= 3000, `选项 ${id} 最多为 3000 个字符。`);
        seen.add(id);
        return { id, text: optionText };
      });
      if (type === "single") {
        answer = typeof input.answer === "string" ? input.answer.toUpperCase() : "";
        requireValue(seen.has(answer), "请选择一个正确答案。");
      } else {
        requireValue(Array.isArray(input.answer) && input.answer.length > 0, "请至少选择一个正确答案。");
        answer = [...new Set(input.answer.map((value) => typeof value === "string" ? value.toUpperCase() : ""))];
        requireValue(answer.every((value) => seen.has(value)), "正确答案包含不存在的选项。");
        answer.sort((a, b) => options.findIndex((item) => item.id === a) - options.findIndex((item) => item.id === b));
      }
    } else if (type === "judge") {
      answer = parseJudge(input.answer);
      requireValue(answer !== null, "请选择判断题的正确答案。");
    } else {
      answer = text(input.answer);
      requireValue(answer.length > 0, "请填写正确答案。");
      requireValue(Array.from(answer).length <= 10000, "正确答案最多为 10000 个字符。");
    }
    const aliases = [];
    const aliasKeys = new Set([nameKey(answer)]);
    if (type === "text" && Array.isArray(input.aliases)) {
      for (const value of input.aliases) {
        const alias = text(value);
        if (!alias || aliasKeys.has(nameKey(alias))) continue;
        requireValue(Array.from(alias).length <= 10000, "其他可接受答案最多为 10000 个字符。");
        requireValue(aliases.length < 30, "其他可接受答案最多添加 30 条。");
        aliases.push(alias);
        aliasKeys.add(nameKey(alias));
      }
    }
    const tags = [];
    const tagKeys = new Set();
    if (Array.isArray(input.tags)) {
      for (const value of input.tags) {
        if (typeof value !== "string") continue;
        const tag = normalizedName(value);
        if (!tag || tagKeys.has(nameKey(tag))) continue;
        requireValue(Array.from(tag).length <= 20, "每个标签最多为 20 个字符。");
        requireValue(tags.length < 20, "每道题最多添加 20 个标签。");
        tags.push(tag);
        tagKeys.add(nameKey(tag));
      }
    }
    return { type, prompt, options, answer, aliases, explanation, tags };
  }

  function parseAttempt(question, input) {
    requireValue(input && typeof input.correct === "boolean", "答题结果无效。");
    let answer;
    if (question.type === "multiple") {
      requireValue(Array.isArray(input.answer), "请选择本题答案。");
      const available = new Set(question.options.map((option) => option.id));
      answer = [...new Set(input.answer)];
      requireValue(answer.length > 0 && answer.every((value) => available.has(value)), "请选择本题答案。");
      answer.sort((a, b) => question.options.findIndex((option) => option.id === a) - question.options.findIndex((option) => option.id === b));
    } else if (question.type === "single") {
      answer = input.answer;
      requireValue(question.options.some((option) => option.id === answer), "请选择本题答案。");
    } else if (question.type === "judge") {
      answer = parseJudge(input.answer);
      requireValue(answer !== null, "请选择本题答案。");
    } else {
      answer = text(input.answer);
      requireValue(answer.length > 0, "请填写本题答案。");
      requireValue(Array.from(answer).length <= 10000, "本题答案最多为 10000 个字符。");
    }
    return { answer, correct: input.correct };
  }

  function hydrate(saved) {
    requireValue(saved && typeof saved === "object" && !Array.isArray(saved) && Array.isArray(saved.custom), "本机记录格式无效。");
    const state = emptyState();
    const names = new Set();
    for (const item of BUILT_INS) {
      const override = saved.builtInOverrides?.[item.id];
      const proposed = normalizedName(override?.name);
      const fallback = names.has(nameKey(item.name)) ? `${item.name}（${item.id}）` : item.name;
      const name = proposed && Array.from(proposed).length <= 20 && !names.has(nameKey(proposed)) ? proposed : fallback;
      const color = COLORS.includes(override?.color) ? override.color : item.color;
      if (name !== item.name || color !== item.color) state.builtInOverrides[item.id] = { name, color };
      names.add(nameKey(name));
    }
    const categoryIds = new Set(BUILT_INS.map((item) => item.id));
    for (const item of saved.custom) {
      if (!item || !validId(item.id) || categoryIds.has(item.id) || typeof item.name !== "string") continue;
      const name = normalizedName(item.name);
      if (!name || Array.from(name).length > 20 || names.has(nameKey(name))) continue;
      state.custom.push({ id: item.id, name, color: COLORS.includes(item.color) ? item.color : "green" });
      categoryIds.add(item.id);
      names.add(nameKey(name));
    }
    const recentIds = new Set();
    if (Array.isArray(saved.recent)) {
      state.recent = saved.recent.filter((item) => {
        if (!item || !categoryIds.has(item.id) || !validTime(item.at) || recentIds.has(item.id)) return false;
        recentIds.add(item.id);
        return true;
      }).slice(0, 3).map(({ id, at }) => ({ id, at }));
    }
    const chapterIds = new Set();
    if (Array.isArray(saved.chapters)) {
      for (const item of saved.chapters) {
        if (!item || !validId(item.id) || chapterIds.has(item.id) || !categoryIds.has(item.categoryId)) continue;
        const title = normalizedName(item.title);
        if (!title || Array.from(title).length > 100) continue;
        state.chapters.push({ id: item.id, categoryId: item.categoryId, title });
        chapterIds.add(item.id);
      }
    }
    const questionIds = new Set();
    if (Array.isArray(saved.questions)) {
      for (const item of saved.questions) {
        if (!item || !validId(item.id) || questionIds.has(item.id) || !chapterIds.has(item.chapterId)) continue;
        try {
          state.questions.push({ id: item.id, chapterId: item.chapterId, ...parseQuestion(item) });
          questionIds.add(item.id);
        } catch {
          // Invalid individual records must not prevent valid subjects from loading.
        }
      }
    }
    if (Array.isArray(saved.saved)) state.saved = [...new Set(saved.saved.filter((id) => questionIds.has(id)))];
    if (saved.attempts && typeof saved.attempts === "object" && !Array.isArray(saved.attempts)) {
      for (const question of state.questions) {
        if (!own(saved.attempts, question.id)) continue;
        const attempt = saved.attempts[question.id];
        if (!attempt || !validTime(attempt.at)) continue;
        try {
          state.attempts[question.id] = { ...parseAttempt(question, attempt), at: attempt.at };
        } catch {
          // A damaged submission does not invalidate its question.
        }
      }
    }
    if (Array.isArray(saved.imports)) state.imports = [...new Set(saved.imports.filter(validId))];
    return state;
  }

  function backupObject(value, keys = null) {
    requireValue(value && typeof value === "object" && !Array.isArray(value)
      && [Object.prototype, null].includes(Object.getPrototypeOf(value)), "备份包含无效的对象。");
    const properties = Reflect.ownKeys(value);
    requireValue(properties.every((key) => typeof key === "string"
      && Object.getOwnPropertyDescriptor(value, key).enumerable
      && own(Object.getOwnPropertyDescriptor(value, key), "value")), "备份包含不支持的属性。");
    if (keys) {
      requireValue(properties.length === keys.length && keys.every((key) => own(value, key)),
        "备份字段缺失或包含未知字段。");
    }
  }

  function backupArray(value) {
    requireValue(Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype, "备份包含无效的列表。");
    const keys = Reflect.ownKeys(value);
    requireValue(keys.length === value.length + 1, "备份列表包含缺失项或未知属性。");
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      requireValue(descriptor?.enumerable && own(descriptor, "value"), "备份列表包含无效的项目。");
    }
  }

  function sameBackupValue(left, right) {
    if (Object.is(left, right)) return true;
    if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
    if (Array.isArray(left) !== Array.isArray(right)) return false;
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length
      && keys.every((key) => own(right, key) && sameBackupValue(left[key], right[key]));
  }

  function validateBackup(snapshot) {
    backupObject(snapshot, ["format", "version", "exportedAt", "data"]);
    requireValue(snapshot.format === BACKUP_FORMAT && snapshot.version === BACKUP_VERSION, "不支持此备份格式或版本。");
    requireValue(typeof snapshot.exportedAt === "string"
      && validTime(Date.parse(snapshot.exportedAt))
      && new Date(snapshot.exportedAt).toISOString() === snapshot.exportedAt, "备份时间格式无效。");
    const data = snapshot.data;
    backupObject(data, ["version", "custom", "builtInOverrides", "recent", "chapters", "questions", "saved", "attempts", "imports"]);
    requireValue(data.version === 2, "不支持此数据版本。");
    for (const field of ["custom", "recent", "chapters", "questions", "saved", "imports"]) backupArray(data[field]);
    backupObject(data.builtInOverrides);
    backupObject(data.attempts);
    for (const item of data.custom) backupObject(item, ["id", "name", "color"]);
    for (const item of Object.values(data.builtInOverrides)) backupObject(item, ["name", "color"]);
    for (const item of data.recent) backupObject(item, ["id", "at"]);
    for (const item of data.chapters) backupObject(item, ["id", "categoryId", "title"]);
    for (const item of data.questions) {
      backupObject(item, ["id", "chapterId", "type", "prompt", "options", "answer", "aliases", "explanation", "tags"]);
      for (const field of ["options", "aliases", "tags"]) backupArray(item[field]);
      if (Array.isArray(item.answer)) backupArray(item.answer);
      for (const option of item.options) backupObject(option, ["id", "text"]);
    }
    for (const item of Object.values(data.attempts)) {
      backupObject(item, ["answer", "correct", "at"]);
      if (Array.isArray(item.answer)) backupArray(item.answer);
    }
    const validated = hydrate(data);
    requireValue(sameBackupValue(data, validated),
      "备份含有无效数据、重复记录或失效引用，已取消恢复。");
    return validated;
  }

  function createStore(options = {}) {
    let storage;
    try {
      storage = own(options, "storage") ? options.storage : root.localStorage;
    } catch {
      storage = null;
    }
    const now = typeof options.now === "function" ? options.now : Date.now;
    const idFactory = typeof options.idFactory === "function" ? options.idFactory : (kind) => `${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    let state = emptyState();
    let lastSeenRaw;
    let lastSaveOk = true;
    let warning = "";
    let warningSource = "";
    let dirty = false;

    function sync() {
      try {
        requireValue(storage && typeof storage.getItem === "function", "Storage unavailable");
        const raw = storage.getItem(STORAGE_KEY);
        if (warningSource === "read") {
          warning = "";
          warningSource = "";
        }
        if (raw === lastSeenRaw) return;
        if (dirty && lastSeenRaw === undefined && raw === null) {
          lastSeenRaw = raw;
          return;
        }
        if (raw === null) state = emptyState();
        else state = hydrate(JSON.parse(raw));
        lastSeenRaw = raw;
        dirty = false;
        if (warningSource !== "write") {
          warning = "";
          warningSource = "";
        }
      } catch (error) {
        if (!storage) lastSaveOk = false;
        const damaged = error instanceof SyntaxError || error.message === "本机记录格式无效。";
        warning = damaged
          ? "未能读取部分本机记录，已保留当前可用数据。"
          : "本机存储不可用，本次更改仅在当前页面保留。";
        warningSource = damaged ? "format" : "read";
      }
    }

    function persist() {
      dirty = true;
      try {
        requireValue(storage && typeof storage.setItem === "function", "Storage unavailable");
        const serialized = JSON.stringify(state);
        storage.setItem(STORAGE_KEY, serialized);
        lastSeenRaw = serialized;
        dirty = false;
        lastSaveOk = true;
        warning = "";
        warningSource = "";
      } catch {
        lastSaveOk = false;
        warning = "本机存储不可用，本次更改仅在当前页面保留。";
        warningSource = "write";
      }
    }

    function all() {
      return stateCategories(state);
    }

    function findCategory(id) {
      return all().find((item) => item.id === id);
    }

    function findChapter(id) {
      return state.chapters.find((item) => item.id === id);
    }

    function findQuestion(id) {
      return state.questions.find((item) => item.id === id);
    }

    function newId(kind, taken = new Set([...all(), ...state.chapters, ...state.questions].map((item) => item.id))) {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const id = idFactory(kind);
        if (validId(id) && !taken.has(id)) return id;
      }
      throw new Error("无法生成记录编号，请重试。");
    }

    function timestamp() {
      const value = Number(now());
      return validTime(value) ? value : Date.now();
    }

    function cleanQuestionReferences() {
      const ids = new Set(state.questions.map((item) => item.id));
      state.saved = state.saved.filter((id) => ids.has(id));
      for (const id of Object.keys(state.attempts)) if (!ids.has(id)) delete state.attempts[id];
    }

    function context(id) {
      const question = findQuestion(id);
      if (!question) return null;
      const chapter = findChapter(question.chapterId);
      const category = findCategory(chapter.categoryId);
      return { question, chapter, category };
    }

    function move(items, id, parentKey, delta) {
      const current = items.find((item) => item.id === id);
      requireValue(current, "这条记录已被删除，请刷新后重试。");
      requireValue(Number.isFinite(delta) && delta !== 0, "排序方向无效。");
      const siblings = items.filter((item) => item[parentKey] === current[parentKey]);
      const target = siblings[siblings.indexOf(current) + Math.sign(delta)];
      if (!target) return false;
      const from = items.indexOf(current);
      const to = items.indexOf(target);
      [items[from], items[to]] = [items[to], items[from]];
      persist();
      return true;
    }

    const store = {
      get lastSaveOk() { return lastSaveOk; },
      get warning() { return warning; },
      reload() { sync(); return clone(state); },
      getState() { return clone(state); },
      categories() { return clone(all()); },
      category(id) { return clone(findCategory(id) || null); },
      chapters(categoryId) { return clone(state.chapters.filter((item) => item.categoryId === categoryId)); },
      chapter(id) { return clone(findChapter(id) || null); },
      questions(chapterId) { return clone(state.questions.filter((item) => item.chapterId === chapterId)); },
      question(id) { return clone(findQuestion(id) || null); },
      questionContext(id) { return clone(context(id)); },
      savedQuestions() { return state.saved.map((id) => context(id)).filter(Boolean).map(clone); },

      exportBackup() {
        sync();
        requireValue(warningSource !== "read" && warningSource !== "format", "本机记录无法安全读取，未生成备份。");
        const snapshot = {
          format: BACKUP_FORMAT,
          version: BACKUP_VERSION,
          exportedAt: new Date(timestamp()).toISOString(),
          data: clone(state),
        };
        validateBackup(snapshot);
        return snapshot;
      },

      restoreBackup(snapshot) {
        const next = validateBackup(snapshot);
        let serialized;
        try {
          requireValue(storage && typeof storage.setItem === "function", "Storage unavailable");
          serialized = JSON.stringify(next);
          storage.setItem(STORAGE_KEY, serialized);
        } catch {
          lastSaveOk = false;
          warning = "备份恢复未能保存，原有记录未改变。";
          warningSource = "write";
          throw new Error(warning);
        }
        state = next;
        lastSeenRaw = serialized;
        dirty = false;
        lastSaveOk = true;
        warning = "";
        warningSource = "";
        return clone(state);
      },

      importBundle(bundle) {
        sync();
        if (warningSource === "read" || warningSource === "format") {
          lastSaveOk = false;
          throw new Error("本机记录无法安全读取，已取消导入并保留原始数据。");
        }
        requireValue(bundle && typeof bundle === "object" && !Array.isArray(bundle) && validId(bundle.id), "题库导入标识无效。");
        if (state.imports.includes(bundle.id)) return { addedChapters: 0, addedQuestions: 0, skipped: true };
        requireValue(Array.isArray(bundle.chapters) && Array.isArray(bundle.questions), "题库必须包含章节列表和题目列表。");
        const chapterIds = new Set();
        const chapters = bundle.chapters.map((item) => {
          requireValue(item && typeof item === "object" && validId(item.id) && !chapterIds.has(item.id), "导入章节的编号无效或重复。");
          requireValue(findCategory(item.categoryId), "导入章节的所属分类不存在。");
          const title = normalizedName(item.title);
          requireValue(title.length > 0 && Array.from(title).length <= 100, "导入章节名称须为 1 至 100 个字符。");
          chapterIds.add(item.id);
          return { id: item.id, categoryId: item.categoryId, title };
        });
        const questionIds = new Set();
        const questions = bundle.questions.map((item) => {
          requireValue(item && typeof item === "object" && validId(item.id) && !questionIds.has(item.id), "导入题目的编号无效或重复。");
          requireValue(chapterIds.has(item.chapterId) || findChapter(item.chapterId), "导入题目的所属章节不存在。");
          questionIds.add(item.id);
          return { id: item.id, chapterId: item.chapterId, ...parseQuestion(item) };
        });
        const next = clone(state);
        const taken = new Set([...all(), ...next.chapters, ...next.questions].map((item) => item.id));
        const chapterMap = new Map();
        let addedChapters = 0;
        for (const chapter of chapters) {
          const existing = next.chapters.find((item) => item.categoryId === chapter.categoryId && nameKey(item.title) === nameKey(chapter.title));
          if (existing) {
            chapterMap.set(chapter.id, existing.id);
            continue;
          }
          const id = taken.has(chapter.id) ? newId("chapter", taken) : chapter.id;
          taken.add(id);
          next.chapters.push({ ...chapter, id });
          chapterMap.set(chapter.id, id);
          addedChapters += 1;
        }
        for (const question of questions) {
          const id = taken.has(question.id) ? newId("question", taken) : question.id;
          taken.add(id);
          next.questions.push({ ...question, id, chapterId: chapterMap.get(question.chapterId) || question.chapterId });
        }
        next.imports.push(bundle.id);
        let currentRaw;
        try {
          currentRaw = storage.getItem(STORAGE_KEY);
        } catch {
          lastSaveOk = false;
          warning = "本机记录无法安全读取，已取消导入并保留原始数据。";
          warningSource = "read";
          throw new Error(warning);
        }
        if (currentRaw !== lastSeenRaw) {
          sync();
          throw new Error("本机数据已在其他页面更新，请重试导入。");
        }
        let serialized;
        try {
          requireValue(storage && typeof storage.setItem === "function", "Storage unavailable");
          serialized = JSON.stringify(next);
          storage.setItem(STORAGE_KEY, serialized);
        } catch {
          lastSaveOk = false;
          warning = "题库未能保存，本次未导入任何内容。";
          warningSource = "write";
          throw new Error(warning);
        }
        state = next;
        lastSeenRaw = serialized;
        dirty = false;
        lastSaveOk = true;
        warning = "";
        warningSource = "";
        return { addedChapters, addedQuestions: questions.length, skipped: false };
      },

      saveCategory(input) {
        sync();
        const existing = input.id ? findCategory(input.id) : null;
        requireValue(!input.id || existing, "此分类已被删除，请关闭后重试。");
        const name = normalizedName(input.name);
        requireValue(name.length > 0, "请输入分类名称。");
        requireValue(Array.from(name).length <= 20, "分类名称最多为 20 个字符。");
        requireValue(!all().some((item) => item.id !== input.id && nameKey(item.name) === nameKey(name)), "这个分类已存在，换一个名称吧。");
        const color = COLORS.includes(input.color) ? input.color : existing?.color || "green";
        const id = existing?.id || newId("custom");
        if (existing?.builtIn) {
          const original = BUILT_INS.find((item) => item.id === id);
          if (name === original.name && color === original.color) delete state.builtInOverrides[id];
          else state.builtInOverrides[id] = { name, color };
        }
        else if (existing) Object.assign(state.custom.find((item) => item.id === id), { name, color });
        else state.custom.push({ id, name, color });
        persist();
        return clone(findCategory(id));
      },

      removeCategory(id) {
        sync();
        const category = findCategory(id);
        requireValue(category, "此分类已被删除。");
        requireValue(!category.builtIn, "内置分类不能删除。");
        const chapterIds = new Set(state.chapters.filter((item) => item.categoryId === id).map((item) => item.id));
        state.custom = state.custom.filter((item) => item.id !== id);
        state.recent = state.recent.filter((item) => item.id !== id);
        state.chapters = state.chapters.filter((item) => !chapterIds.has(item.id));
        state.questions = state.questions.filter((item) => !chapterIds.has(item.chapterId));
        cleanQuestionReferences();
        persist();
        return true;
      },

      saveChapter(input) {
        sync();
        const existing = input.id ? findChapter(input.id) : null;
        requireValue(!input.id || existing, "此章节已被删除，请关闭后重试。");
        const categoryId = input.categoryId || existing?.categoryId;
        requireValue(findCategory(categoryId), "所属分类不存在。");
        const title = normalizedName(input.title);
        requireValue(title.length > 0, "请输入章节名称。");
        requireValue(Array.from(title).length <= 100, "章节名称最多为 100 个字符。");
        requireValue(!state.chapters.some((item) => item.id !== input.id && item.categoryId === categoryId && nameKey(item.title) === nameKey(title)), "这个章节已存在，请使用其他名称。");
        const record = { id: existing?.id || newId("chapter"), categoryId, title };
        if (existing) Object.assign(existing, record);
        else state.chapters.push(record);
        persist();
        return clone(record);
      },

      removeChapter(id) {
        sync();
        requireValue(findChapter(id), "此章节已被删除。");
        state.chapters = state.chapters.filter((item) => item.id !== id);
        state.questions = state.questions.filter((item) => item.chapterId !== id);
        cleanQuestionReferences();
        persist();
        return true;
      },

      moveChapter(id, delta) {
        sync();
        return move(state.chapters, id, "categoryId", delta);
      },

      saveQuestion(input) {
        sync();
        const existing = input.id ? findQuestion(input.id) : null;
        requireValue(!input.id || existing, "此题目已被删除，请关闭后重试。");
        const chapterId = input.chapterId || existing?.chapterId;
        requireValue(findChapter(chapterId), "所属章节不存在。");
        const parsed = parseQuestion({ ...existing, ...input });
        const record = { id: existing?.id || newId("question"), chapterId, ...parsed };
        if (existing) {
          Object.assign(existing, record);
          delete state.attempts[record.id];
        } else state.questions.push(record);
        persist();
        return clone(record);
      },

      removeQuestion(id) {
        sync();
        requireValue(findQuestion(id), "此题目已被删除。");
        state.questions = state.questions.filter((item) => item.id !== id);
        cleanQuestionReferences();
        persist();
        return true;
      },

      moveQuestion(id, delta) {
        sync();
        return move(state.questions, id, "chapterId", delta);
      },

      toggleSaved(id) {
        sync();
        requireValue(findQuestion(id), "此题目已被删除。");
        const index = state.saved.indexOf(id);
        const saved = index < 0;
        if (saved) state.saved.unshift(id);
        else state.saved.splice(index, 1);
        persist();
        return saved;
      },

      saveAttempt(id, input) {
        sync();
        const question = findQuestion(id);
        requireValue(question, "此题目已被删除。");
        if (input && own(input, "questionSnapshot")) {
          requireValue(JSON.stringify(question) === JSON.stringify(input.questionSnapshot), "这道题已在其他页面修改，请重新作答。");
        }
        const attempt = { ...parseAttempt(question, input), at: timestamp() };
        state.attempts[id] = attempt;
        persist();
        return clone(attempt);
      },

      clearAttempt(id) {
        sync();
        requireValue(findQuestion(id), "此题目已被删除。");
        delete state.attempts[id];
        persist();
        return true;
      },

      clearRecent() {
        sync();
        state.recent = [];
        persist();
        return [];
      },

      visit(id) {
        sync();
        requireValue(findCategory(id), "此分类不存在。");
        state.recent = [{ id, at: timestamp() }, ...state.recent.filter((item) => item.id !== id)].slice(0, 3);
        persist();
        return clone(state.recent);
      },
    };

    sync();
    return store;
  }

  return { create: createStore, validateBackup, STORAGE_KEY, BACKUP_FORMAT, BACKUP_VERSION, COLORS: [...COLORS], TYPES: [...TYPES] };
});
