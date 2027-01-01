(function () {
  "use strict";

  const TYPES = { single: "单选题", multiple: "多选题", judge: "判断题", text: "简答题" };
  const $ = (selector) => document.querySelector(selector);
  const node = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const icon = (name) => {
    const element = node("i");
    element.dataset.lucide = name;
    element.setAttribute("aria-hidden", "true");
    return element;
  };
  const drawIcons = () => window.lucide?.createIcons({ attrs: { "aria-hidden": "true" } });
  const answerKey = (value) => String(value).normalize("NFKC").replace(/\s+/gu, " ").trim().toLocaleLowerCase("zh-CN");
  const questionSignature = (question) => JSON.stringify(question);

  function href(hash) {
    const target = hash.startsWith("#practice/") ? "practice" : "library";
    const current = document.body.dataset.page === "practice" ? "practice" : "library";
    if (target === current) return hash;
    return `${target === "practice" ? "practice.html" : "index.html"}${hash}`;
  }

  function grade(question, answer) {
    if (question.type === "multiple") {
      return Array.isArray(answer) && answer.length === question.answer.length && question.answer.every((item) => answer.includes(item));
    }
    if (question.type === "text") return [question.answer, ...question.aliases].some((item) => answerKey(item) === answerKey(answer));
    return question.answer === answer;
  }

  function createWorkspace({ store, changed, showToast, editCategory }) {
    const view = $("#study-view");
    const chapterDialog = $("#chapter-dialog");
    const questionDialog = $("#question-dialog");
    const deleteDialog = $("#study-delete-dialog");
    const drafts = new Map();
    let active = { kind: "home" };
    let chapterEditing = null;
    let chapterParent = null;
    let questionEditing = null;
    let questionParent = null;
    let editorOptions = [];
    let editorType = "single";
    let pendingDelete = null;
    let questionQuery = "";
    let tagFilter = "";
    let queryScope = "";
    let practiceError = "";
    const openers = new WeakMap();

    function button(action, label, iconName, className = "action-button", id) {
      const element = node("button", className);
      element.type = "button";
      element.dataset.studyAction = action;
      if (id) element.dataset.id = id;
      if (iconName) element.append(icon(iconName));
      if (className.includes("icon-button")) {
        element.title = label;
        element.setAttribute("aria-label", label);
      } else element.append(node("span", "", label));
      return element;
    }

    function link(href, label, className = "", iconName) {
      const element = node("a", className);
      element.href = window.StudyWorkspace.href(href);
      if (iconName) element.append(icon(iconName));
      element.append(node("span", "", label));
      return element;
    }

    function savedButton(question, compact = false) {
      const saved = store.getState().saved.includes(question.id);
      const element = button("toggle-saved", saved ? "已收藏到错题本" : "收藏到错题本", "bookmark", compact ? "icon-button saved-button" : "action-button saved-button", question.id);
      element.classList.toggle("is-saved", saved);
      element.setAttribute("aria-pressed", String(saved));
      return element;
    }

    function resolve(hash) {
      const parts = hash.replace(/^#/, "").split("/");
      if (!parts[0] || parts[0] === "home") return { kind: "home", title: "我的分类" };
      if (parts[0] === "saved") return { kind: "saved", title: "错题本" };
      if (parts[0] === "category") {
        const category = store.category(parts[1]);
        return category ? { kind: "category", category, title: category.name } : { redirect: "#home" };
      }
      if (parts[0] === "chapter") {
        const chapter = store.chapter(parts[1]);
        if (!chapter) return { redirect: "#home" };
        return { kind: "chapter", chapter, category: store.category(chapter.categoryId), title: chapter.title };
      }
      if (parts[0] === "practice") {
        const context = store.questionContext(parts[2]);
        if (!context) {
          const chapter = store.chapter(parts[1]);
          return { redirect: parts[1] === "saved" ? "#saved" : chapter ? `#chapter/${chapter.id}` : "#home" };
        }
        const scope = parts[1] === "saved" ? "saved" : context.chapter.id;
        if (scope !== "saved" && parts[1] !== context.chapter.id) return { redirect: `#practice/${context.chapter.id}/${context.question.id}` };
        const questions = scope === "saved" ? store.savedQuestions().map((item) => item.question) : store.questions(scope);
        if (!questions.some((item) => item.id === context.question.id)) return { redirect: "#saved" };
        return { kind: "practice", ...context, questions, scope, title: context.chapter.title };
      }
      return { redirect: "#home" };
    }

    function heading(title, subtitle, actions, eyebrow) {
      const wrapper = node("div", "study-heading");
      const main = node("div", "study-heading-main");
      if (eyebrow) main.append(node("div", "eyebrow", eyebrow));
      const h1 = node("h1", "", title);
      h1.id = "study-title";
      main.append(h1, node("p", "study-summary", subtitle));
      wrapper.append(main);
      if (actions?.length) {
        const controls = node("div", "study-heading-actions");
        controls.append(...actions);
        wrapper.append(controls);
      }
      return wrapper;
    }

    function empty(title, description) {
      const wrapper = node("div", "study-empty");
      const image = node("img");
      image.src = "assets/empty.png";
      image.alt = "";
      image.width = 1200;
      image.height = 750;
      wrapper.append(image, node("h2", "", title), node("p", "", description));
      return wrapper;
    }

    function tags(question) {
      const wrapper = node("div", "tag-list");
      question.tags.forEach((tag) => wrapper.append(node("span", "question-tag", tag)));
      return wrapper;
    }

    function toolbar(title, count) {
      const wrapper = node("div", "study-toolbar");
      const tabs = node("div", "study-tabs");
      const tab = node("span", "active", `${title} ${count}`);
      tabs.append(tab);
      wrapper.append(tabs);
      return wrapper;
    }

    function renderCategory(category) {
      const chapters = store.chapters(category.id);
      const count = chapters.reduce((sum, chapter) => sum + store.questions(chapter.id).length, 0);
      view.append(link("#home", "全部分类", "back-link", "arrow-left"));
      view.append(heading(category.name, `${chapters.length} 个章节 · ${count} 道题目`, [
        button("edit-category", "编辑分类", "pencil"),
        button("add-chapter", "添加章节", "plus", "primary-button"),
      ], category.builtIn ? "内置分类" : "自定义分类"));
      view.append(toolbar("章节目录", chapters.length));
      if (!chapters.length) return view.append(empty("还没有章节", "0 个章节 · 0 道题目"));
      const list = node("div", "chapter-list");
      chapters.forEach((chapter, index) => {
        const questions = store.questions(chapter.id);
        const attempts = store.getState().attempts;
        const done = questions.filter((question) => attempts[question.id]).length;
        const row = node("article", "chapter-row");
        row.append(node("span", "chapter-number", String(index + 1).padStart(2, "0")));
        const copy = node("div", "chapter-copy");
        const title = node("h2");
        const entry = questions.length ? `#practice/${chapter.id}/${questions[0].id}` : `#chapter/${chapter.id}`;
        title.append(link(entry, chapter.title));
        copy.append(title, node("p", "", `${questions.length} 道题目 · 已答 ${done} 题`));
        const actions = node("div", "row-actions");
        const up = button("move-chapter-up", `上移章节：${chapter.title}`, "arrow-up", "icon-button", chapter.id);
        const down = button("move-chapter-down", `下移章节：${chapter.title}`, "arrow-down", "icon-button", chapter.id);
        up.disabled = index === 0;
        down.disabled = index === chapters.length - 1;
        actions.append(
          link(`#chapter/${chapter.id}`, "管理题目", "compact-button", "list"),
          up, down,
          button("edit-chapter", `编辑章节：${chapter.title}`, "pencil", "icon-button", chapter.id),
          button("delete-chapter", `删除章节：${chapter.title}`, "trash-2", "icon-button danger-text", chapter.id),
        );
        row.append(copy, actions);
        list.append(row);
      });
      view.append(list);
    }

    function renderQuestionRows(container, contexts, savedView = false) {
      container.replaceChildren();
      const attempts = store.getState().attempts;
      contexts.forEach(({ question, chapter, category, index }) => {
        const row = node("article", "question-row");
        row.append(node("span", "question-number", String(index + 1).padStart(2, "0")));
        const copy = node("div", "question-copy");
        const title = node("h2");
        const preview = question.prompt.length > 140 ? `${question.prompt.slice(0, 140)}…` : question.prompt;
        title.append(link(`#practice/${savedView ? "saved" : chapter.id}/${question.id}`, preview));
        const status = attempts[question.id] ? (attempts[question.id].correct ? "已答对" : "已答错") : "未作答";
        copy.append(title, node("p", "", `${TYPES[question.type]} · ${status}${savedView ? ` · ${category.name} / ${chapter.title}` : ""}`), tags(question));
        const actions = node("div", "row-actions");
        actions.append(savedButton(question, true));
        if (!savedView) {
          const siblings = store.questions(chapter.id);
          const up = button("move-question-up", `上移第 ${index + 1} 题`, "arrow-up", "icon-button", question.id);
          const down = button("move-question-down", `下移第 ${index + 1} 题`, "arrow-down", "icon-button", question.id);
          up.disabled = index === 0;
          down.disabled = index === siblings.length - 1;
          actions.append(up, down);
        }
        actions.append(
          button("edit-question", `编辑第 ${index + 1} 题`, "pencil", "icon-button", question.id),
          button("delete-question", `删除第 ${index + 1} 题`, "trash-2", "icon-button danger-text", question.id),
        );
        row.append(copy, actions);
        container.append(row);
      });
      if (!contexts.length) {
        const message = node("div", "recent-empty", "没有符合条件的题目");
        container.append(message);
      }
      drawIcons();
    }

    function renderQuestionList(contexts, savedView) {
      const scope = savedView ? "saved" : active.chapter.id;
      if (queryScope !== scope) {
        queryScope = scope;
        questionQuery = "";
        tagFilter = "";
      }
      const tools = toolbar(savedView ? "已收藏题目" : "题目列表", contexts.length);
      const controls = node("div", "question-list-filters");
      const searchLabel = node("label", "toolbar-search");
      const input = node("input");
      input.type = "search";
      input.placeholder = "搜索题干或标签";
      input.setAttribute("aria-label", "搜索题干或标签");
      input.value = questionQuery;
      searchLabel.append(icon("search"), input);
      const select = node("select", "tag-filter");
      select.setAttribute("aria-label", "筛选标签");
      const all = node("option", "", "全部标签");
      all.value = "";
      select.append(all);
      const allTags = [...new Set(contexts.flatMap(({ question }) => question.tags))];
      if (!allTags.includes(tagFilter)) tagFilter = "";
      allTags.forEach((tag) => {
        const option = node("option", "", tag);
        option.value = tag;
        select.append(option);
      });
      select.value = tagFilter;
      controls.append(searchLabel, select);
      tools.append(controls);
      view.append(tools);
      const list = node("div", "question-list");
      const render = () => {
        const query = answerKey(questionQuery);
        const filtered = contexts.filter(({ question }) => (!tagFilter || question.tags.includes(tagFilter)) && (!query || answerKey(`${question.prompt} ${question.tags.join(" ")}`).includes(query)));
        renderQuestionRows(list, filtered, savedView);
      };
      input.addEventListener("input", () => { questionQuery = input.value; render(); });
      select.addEventListener("change", () => { tagFilter = select.value; render(); });
      render();
      view.append(list);
    }

    function renderChapter(chapter, category) {
      const questions = store.questions(chapter.id);
      view.append(link(`#category/${category.id}`, category.name, "back-link", "arrow-left"));
      const actions = [
        button("edit-chapter", "编辑章节", "pencil", "action-button", chapter.id),
        button("add-question", "添加题目", "plus", "primary-button"),
      ];
      if (questions.length) actions.unshift(link(`#practice/${chapter.id}/${questions[0].id}`, "开始复习", "action-button", "play"));
      view.append(heading(chapter.title, `${questions.length} 道题目`, actions, category.name));
      if (!questions.length) {
        view.append(toolbar("题目列表", 0), empty("还没有题目", "0 道题目"));
      } else renderQuestionList(questions.map((question, index) => ({ question, chapter, category, index })), false);
    }

    function renderSaved() {
      const contexts = store.savedQuestions().map((context, index) => ({ ...context, index }));
      view.append(link("#home", "全部分类", "back-link", "arrow-left"));
      const actions = contexts.length ? [link(`#practice/saved/${contexts[0].question.id}`, "复习错题本", "primary-button", "play")] : [];
      view.append(heading("错题本", `${contexts.length} 道收藏题目`, actions, "我的收藏"));
      if (!contexts.length) view.append(toolbar("已收藏题目", 0), empty("错题本还是空的", "0 道收藏题目"));
      else renderQuestionList(contexts, true);
    }

    function formatAnswer(question, value) {
      if (question.type === "judge") return value === "true" ? "正确" : "错误";
      if (question.type === "single" || question.type === "multiple") {
        const values = Array.isArray(value) ? value : [value];
        return question.options.filter((option) => values.includes(option.id)).map((option) => `${option.id}. ${option.text}`).join("\n");
      }
      return String(value ?? "");
    }

    function renderFeedback(question, attempt) {
      const feedback = node("section", `answer-feedback ${attempt.correct ? "result-correct" : "result-wrong"}`);
      feedback.id = "answer-feedback";
      feedback.setAttribute("aria-label", "本题提交结果");
      const title = node("h2", "feedback-title");
      title.append(icon(attempt.correct ? "circle-check" : "circle-x"), node("span", "", attempt.correct ? "回答正确" : "回答错误"));
      feedback.append(title);
      for (const [className, label, value] of [
        ["user-answer", "你的答案：", formatAnswer(question, attempt.answer)],
        ["correct-answer", "正确答案：", formatAnswer(question, question.answer)],
        ["answer-explanation", "解析：", question.explanation],
      ]) {
        const block = node("div", `feedback-block ${className}`);
        block.append(node("h3", "", label), node("p", "", value));
        feedback.append(block);
      }
      if (question.type === "text") {
        const self = node("div", "self-assessment");
        self.append(node("span", "quiet-text", "自评："),
          button("mark-correct", "判为正确", "check", "compact-button", question.id),
          button("mark-wrong", "判为错误", "x", "compact-button", question.id));
        feedback.append(self);
      }
      return feedback;
    }

    function renderPractice(route) {
      const { question, chapter, category, questions, scope } = route;
      const index = questions.findIndex((item) => item.id === question.id);
      const attempt = store.getState().attempts[question.id];
      let draft = drafts.get(question.id);
      if (draft && draft.signature !== questionSignature(question)) {
        drafts.delete(question.id);
        draft = null;
      }
      const answer = attempt ? attempt.answer : draft?.answer ?? (question.type === "multiple" ? [] : "");
      view.append(link(scope === "saved" ? "#saved" : `#chapter/${chapter.id}`, scope === "saved" ? "错题本" : "章节题目", "back-link", "arrow-left"));
      view.append(heading(chapter.title, `${category.name} · 第 ${index + 1} / ${questions.length} 题`, [
        button("edit-question", "编辑本题", "pencil", "action-button", question.id),
      ], scope === "saved" ? "错题本复习" : "章节复习"));
      const layout = node("div", "practice-layout");
      const main = node("div", "practice-main");
      const top = node("div", "practice-topline");
      const labels = node("div", "practice-question-label");
      labels.append(node("span", "quiet-text", `第 ${index + 1} 题`), node("span", "question-type", TYPES[question.type]));
      if (question.type === "text") labels.append(node("span", "quiet-text", "文本匹配 / 自评"));
      top.append(labels, savedButton(question));
      const prompt = node("h2", "question-prompt", question.prompt);
      prompt.id = "practice-prompt";
      main.append(top, tags(question), prompt);
      const form = node("form", "practice-form");
      form.id = "practice-form";
      if (attempt) form.classList.add(attempt.correct ? "submitted-correct" : "submitted-wrong");
      form.setAttribute("aria-labelledby", "practice-prompt");
      if (question.type === "text") {
        const input = node("textarea", "answer-input");
        input.id = "practice-answer";
        input.name = "practice-answer";
        input.rows = 5;
        input.maxLength = 10000;
        input.placeholder = "你的答案";
        input.setAttribute("aria-label", "你的答案");
        input.value = answer;
        input.disabled = Boolean(attempt);
        form.append(input);
      } else {
        const choices = node("div", "answer-options");
        const options = question.type === "judge" ? [{ id: "true", text: "正确" }, { id: "false", text: "错误" }] : question.options;
        options.forEach((option) => {
          const label = node("label", "answer-option");
          const input = node("input");
          input.type = question.type === "multiple" ? "checkbox" : "radio";
          input.name = "practice-answer";
          input.value = option.id;
          input.checked = Array.isArray(answer) ? answer.includes(option.id) : answer === option.id;
          input.disabled = Boolean(attempt);
          label.append(input);
          if (question.type !== "judge") label.append(node("span", "option-letter", `${option.id}.`));
          label.append(node("span", "option-text", option.text));
          choices.append(label);
        });
        form.append(choices);
      }
      const error = node("p", "editor-error", practiceError);
      error.id = "practice-error";
      error.setAttribute("role", "alert");
      form.append(error);
      form.addEventListener("input", () => {
        drafts.set(question.id, { signature: questionSignature(question), answer: readPracticeAnswer(form, question) });
        error.textContent = "";
        practiceError = "";
      });
      const actions = node("div", "practice-actions");
      if (!attempt) {
        const submit = node("button", "primary-button");
        submit.type = "submit";
        submit.append(icon("check"), node("span", "", "提交本题答案"));
        actions.append(submit);
      } else actions.append(button("retry-question", "重新作答", "rotate-ccw", "secondary-button", question.id));
      form.append(actions);
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (store.getState().attempts[question.id]) return;
        const answer = readPracticeAnswer(form, question);
        try {
          store.saveAttempt(question.id, { answer, correct: grade(question, answer), questionSnapshot: question });
          drafts.delete(question.id);
          practiceError = "";
          afterMutation();
          const status = $("#answer-feedback");
          status.tabIndex = -1;
          status.focus({ preventScroll: true });
        } catch (error) {
          practiceError = error.message;
          if (questionSignature(store.question(question.id)) !== questionSignature(question)) {
            drafts.delete(question.id);
            changed();
          }
          const errorElement = $("#practice-error");
          if (errorElement) errorElement.textContent = error.message;
          else showToast(error.message, true);
        }
      });
      main.append(form);
      if (attempt) main.append(renderFeedback(question, attempt));
      const navigation = node("div", "practice-navigation");
      const previous = button("previous-question", "上一题", "arrow-left", "secondary-button");
      const next = button("next-question", "下一题", "arrow-right", "secondary-button");
      previous.disabled = index === 0;
      next.disabled = index === questions.length - 1;
      navigation.append(previous, node("span", "", `${index + 1} / ${questions.length}`), next);
      main.append(navigation);
      const sidebar = node("aside", "practice-sidebar");
      sidebar.setAttribute("aria-label", "答题卡");
      const paletteHeading = node("div", "palette-heading");
      const attempts = store.getState().attempts;
      paletteHeading.append(node("h2", "", "答题卡"), node("span", "", `已答 ${questions.filter((item) => attempts[item.id]).length} / ${questions.length}`));
      const palette = node("div", "question-palette");
      const saved = store.getState().saved;
      questions.forEach((item, number) => {
        const jump = button("jump-question", String(number + 1), null, "", item.id);
        jump.title = `第 ${number + 1} 题`;
        jump.setAttribute("aria-label", jump.title);
        jump.classList.toggle("current", item.id === question.id);
        if (item.id === question.id) jump.setAttribute("aria-current", "step");
        jump.classList.toggle("answered", Boolean(attempts[item.id]?.correct));
        jump.classList.toggle("wrong", Boolean(attempts[item.id] && !attempts[item.id].correct));
        jump.classList.toggle("saved", saved.includes(item.id));
        palette.append(jump);
      });
      const legend = node("div", "palette-legend");
      [["已答对", ""], ["已答错", "legend-wrong"], ["已收藏", "legend-saved"]].forEach(([label, className]) => {
        const entry = node("span");
        entry.append(node("i", `legend-dot ${className}`), node("span", "", label));
        legend.append(entry);
      });
      sidebar.append(paletteHeading, palette, legend);
      layout.append(main, sidebar);
      view.append(layout);
    }

    function readPracticeAnswer(form, question) {
      if (question.type === "text") return form.querySelector("textarea").value;
      const checked = [...form.querySelectorAll('input[name="practice-answer"]:checked')].map((input) => input.value);
      return question.type === "multiple" ? checked : checked[0] || "";
    }

    function render(route) {
      const questionId = active.question?.id;
      active = route;
      if (questionId !== active.question?.id) practiceError = "";
      view.replaceChildren();
      if (route.kind === "category") renderCategory(route.category);
      if (route.kind === "chapter") renderChapter(route.chapter, route.category);
      if (route.kind === "practice") renderPractice(route);
      if (route.kind === "saved") renderSaved();
      drawIcons();
    }

    function afterMutation(message) {
      changed();
      if (!store.lastSaveOk) showToast(store.warning, true);
      else if (message) showToast(message);
    }

    function openModal(modal, opener) {
      openers.set(modal, opener);
      modal.showModal();
    }

    for (const modal of [chapterDialog, questionDialog, deleteDialog]) {
      modal.addEventListener("close", () => {
        const opener = openers.get(modal);
        if (opener?.isConnected && !opener.closest("[hidden]")) opener.focus();
        else {
          const fallback = view.querySelector("[data-study-action]") || $("#main-content");
          fallback.focus({ preventScroll: true });
        }
      });
      modal.addEventListener("click", (event) => {
        if (event.target.closest("[data-close-modal]")) modal.close();
        if (event.target !== modal) return;
        const rect = modal.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) modal.close();
      });
    }

    function openChapter(opener, chapter = null) {
      chapterEditing = chapter?.id || null;
      chapterParent = chapter?.categoryId || active.category?.id;
      $("#chapter-form").reset();
      $("#chapter-title").value = chapter?.title || "";
      $("#chapter-dialog-title").textContent = chapter ? "编辑章节" : "添加章节";
      $("#chapter-error").textContent = "";
      openModal(chapterDialog, opener);
      $("#chapter-title").focus();
      if (chapter) $("#chapter-title").select();
    }

    $("#chapter-form").addEventListener("submit", (event) => {
      event.preventDefault();
      try {
        store.saveChapter({ id: chapterEditing || undefined, categoryId: chapterParent, title: $("#chapter-title").value });
        chapterDialog.close();
        afterMutation(chapterEditing ? "章节已更新" : "章节已添加");
      } catch (error) {
        $("#chapter-error").textContent = error.message;
        $("#chapter-title").focus();
      }
    });
    $("#chapter-title").addEventListener("input", () => { $("#chapter-error").textContent = ""; });

    function captureOptions() {
      editorOptions = [...$("#option-editor").querySelectorAll(".option-editor-row")].map((row) => ({
        text: row.querySelector('input[type="text"]').value,
        correct: row.querySelector('[name="correct-option"]').checked,
      }));
    }

    function renderOptions() {
      const container = $("#option-editor");
      container.replaceChildren();
      editorOptions.forEach((option, index) => {
        const id = String.fromCharCode(65 + index);
        const row = node("div", "option-editor-row");
        const label = node("label");
        const correct = node("input");
        correct.type = editorType === "multiple" ? "checkbox" : "radio";
        correct.name = "correct-option";
        correct.value = id;
        correct.checked = option.correct;
        correct.setAttribute("aria-label", `选项 ${id} 为正确答案`);
        label.append(correct, node("span", "", id));
        const input = node("input");
        input.type = "text";
        input.maxLength = 3000;
        input.value = option.text;
        input.placeholder = `选项 ${id}`;
        input.setAttribute("aria-label", `选项 ${id} 的内容`);
        const remove = button("remove-option", `删除选项 ${id}`, "x", "icon-button", String(index));
        remove.disabled = editorOptions.length <= 2;
        row.append(label, input, remove);
        container.append(row);
      });
      $("#add-option").disabled = editorOptions.length >= 26;
      drawIcons();
    }

    function updateEditorType() {
      const type = $("#question-type").value;
      const choices = type === "single" || type === "multiple";
      $("#choice-editor").hidden = !choices;
      $("#judge-editor").hidden = type !== "judge";
      $("#text-editor").hidden = type !== "text";
      editorType = type;
      if (type === "single") {
        let selected = false;
        editorOptions.forEach((option) => {
          if (selected) option.correct = false;
          else if (option.correct) selected = true;
        });
      }
      renderOptions();
    }

    function openQuestion(opener, question = null) {
      questionEditing = question?.id || null;
      questionParent = question?.chapterId || active.chapter?.id;
      $("#question-form").reset();
      $("#question-dialog-title").textContent = question ? "编辑题目" : "添加题目";
      $("#question-type").value = question?.type || "single";
      $("#question-prompt").value = question?.prompt || "";
      $("#question-explanation").value = question?.explanation || "";
      $("#question-tags").value = question?.tags.join("，") || "";
      $("#question-answer").value = question?.type === "text" ? question.answer : "";
      $("#question-aliases").value = question?.aliases.join("\n") || "";
      const selected = question ? (Array.isArray(question.answer) ? question.answer : [question.answer]) : [];
      editorOptions = question?.options.length ? question.options.map((option) => ({ text: option.text, correct: selected.includes(option.id) })) : Array.from({ length: 4 }, () => ({ text: "", correct: false }));
      if (question?.type === "judge") $("#question-form").elements["judge-answer"].value = question.answer;
      $("#question-error").textContent = "";
      updateEditorType();
      openModal(questionDialog, opener);
      $("#question-prompt").focus();
    }

    $("#question-type").addEventListener("change", () => {
      captureOptions();
      updateEditorType();
    });
    $("#add-option").addEventListener("click", () => {
      captureOptions();
      if (editorOptions.length < 26) editorOptions.push({ text: "", correct: false });
      renderOptions();
      $("#option-editor .option-editor-row:last-child input[type=text]").focus();
    });
    $("#option-editor").addEventListener("click", (event) => {
      const remove = event.target.closest('[data-study-action="remove-option"]');
      if (!remove) return;
      captureOptions();
      if (editorOptions.length > 2) editorOptions.splice(Number(remove.dataset.id), 1);
      renderOptions();
    });
    $("#question-form").addEventListener("input", () => { $("#question-error").textContent = ""; });
    $("#question-form").addEventListener("submit", (event) => {
      event.preventDefault();
      captureOptions();
      const type = $("#question-type").value;
      const options = editorOptions.map((option, index) => ({ id: String.fromCharCode(65 + index), text: option.text }));
      const correctIds = editorOptions.flatMap((option, index) => option.correct ? [String.fromCharCode(65 + index)] : []);
      const answer = type === "text" ? $("#question-answer").value : type === "judge" ? $("#question-form").elements["judge-answer"].value : type === "single" ? correctIds[0] || "" : correctIds;
      try {
        const question = store.saveQuestion({
          id: questionEditing || undefined,
          chapterId: questionParent,
          type,
          prompt: $("#question-prompt").value,
          options,
          answer,
          explanation: $("#question-explanation").value,
          aliases: $("#question-aliases").value.split(/\r?\n/u),
          tags: $("#question-tags").value.split(/[,，、;；\n]/u),
        });
        drafts.delete(question.id);
        questionDialog.close();
        afterMutation(questionEditing ? "题目已更新" : "题目已添加");
      } catch (error) {
        $("#question-error").textContent = error.message;
        $("#question-error").scrollIntoView({ block: "nearest" });
      }
    });

    function requestDelete(kind, id, opener) {
      const record = kind === "chapter" ? store.chapter(id) : store.question(id);
      if (!record) return showToast("此内容已被删除。", true);
      pendingDelete = { kind, id };
      $("#study-delete-title").textContent = kind === "chapter" ? "删除章节" : "删除题目";
      $("#study-delete-description").textContent = kind === "chapter"
        ? `确定删除「${record.title}」及其 ${store.questions(id).length} 道题目吗？对应收藏和答题记录也将删除，此操作无法撤销。`
        : `确定删除这道题目吗？对应收藏和答题记录也将删除，此操作无法撤销。`;
      openModal(deleteDialog, opener);
    }

    $("#study-confirm-delete").addEventListener("click", () => {
      if (!pendingDelete) return;
      try {
        const { kind, id } = pendingDelete;
        if (kind === "chapter") {
          store.questions(id).forEach((question) => drafts.delete(question.id));
          store.removeChapter(id);
        } else {
          store.removeQuestion(id);
          drafts.delete(id);
        }
        deleteDialog.close();
        pendingDelete = null;
        afterMutation("已删除");
      } catch (error) {
        deleteDialog.close();
        showToast(error.message, true);
        changed();
      }
    });

    function jump(id) {
      if (!id) return;
      practiceError = "";
      location.hash = `#practice/${active.scope}/${id}`;
    }

    view.addEventListener("click", (event) => {
      const target = event.target.closest("[data-study-action]");
      if (!target || target.disabled) return;
      const action = target.dataset.studyAction;
      const id = target.dataset.id;
      try {
        if (action === "add-chapter") return openChapter(target);
        if (action === "edit-category") return editCategory(target, active.category);
        if (action === "edit-chapter") return openChapter(target, store.chapter(id));
        if (action === "add-question") return openQuestion(target);
        if (action === "edit-question") return openQuestion(target, store.question(id));
        if (action === "delete-chapter") return requestDelete("chapter", id, target);
        if (action === "delete-question") return requestDelete("question", id, target);
        if (action === "previous-question" || action === "next-question") {
          const index = active.questions.findIndex((question) => question.id === active.question.id);
          return jump(active.questions[index + (action === "next-question" ? 1 : -1)]?.id);
        }
        if (action === "jump-question") return jump(id);
        if (action === "toggle-saved") {
          store.toggleSaved(id);
          afterMutation();
          const replacement = [...view.querySelectorAll('[data-study-action="toggle-saved"]')].find((element) => element.dataset.id === id);
          replacement?.focus({ preventScroll: true });
          return;
        }
        if (action.startsWith("move-chapter")) {
          store.moveChapter(id, action.endsWith("up") ? -1 : 1);
          afterMutation();
          focusRowAction(action, id);
        }
        if (action.startsWith("move-question")) {
          store.moveQuestion(id, action.endsWith("up") ? -1 : 1);
          afterMutation();
          focusRowAction(action, id);
        }
        if (action === "retry-question") {
          store.clearAttempt(id);
          drafts.delete(id);
          afterMutation();
          view.querySelector("#practice-answer, [name=practice-answer]")?.focus({ preventScroll: true });
        }
        if (action === "mark-correct" || action === "mark-wrong") {
          const previous = store.getState().attempts[id];
          if (previous) {
            store.saveAttempt(id, { answer: previous.answer, correct: action === "mark-correct", questionSnapshot: active.question });
            afterMutation();
          }
        }
      } catch (error) {
        showToast(error.message, true);
      }
    });

    function focusRowAction(action, id) {
      const controls = [...view.querySelectorAll("[data-study-action]")].filter((element) => element.dataset.id === id && !element.disabled);
      const control = controls.find((element) => element.dataset.studyAction === action) || controls.find((element) => element.dataset.studyAction.startsWith("edit-"));
      control?.focus({ preventScroll: true });
    }

    return { resolve, render };
  }

  window.StudyWorkspace = { create: createWorkspace, grade, href };
})();
