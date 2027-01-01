(() => {
  "use strict";

  const STORAGE_KEY = "zhixu.study-space.v1";
  const COLORS = ["blue", "green", "orange", "violet", "rose"];
  const isPracticePage = document.body.dataset.page === "practice";
  const pageHref = window.StudyWorkspace.href;
  for (const anchor of document.querySelectorAll('a[href^="#"]')) {
    anchor.setAttribute("href", pageHref(anchor.getAttribute("href")));
  }
  const store = window.StudyStore.create();
  window.StudyApp = { store };
  const $ = (selector) => document.querySelector(selector);
  if (isPracticePage) $(".topbar").append($(".nav-saved"));
  const grid = $("#category-grid");
  const search = $("#category-search");
  const dialog = $("#category-dialog");
  const form = $("#category-form");
  const nameInput = $("#category-name");
  const nameError = $("#name-error");
  const deleteDialog = $("#delete-dialog");
  let state = store.getState();
  let filter = "all";
  let editingId = null;
  let deletingId = null;
  let dialogOpener = null;
  let deleteOpener = null;
  let menuOpener = null;
  let toastTimer;

  const normalizedName = (value) => value.normalize("NFKC").replace(/\s+/gu, " ").trim();
  const nameKey = (value) => normalizedName(value).toLocaleLowerCase("zh-CN");
  const allCategories = () => store.categories();
  const getCategory = (id) => store.category(id);
  const icon = (name) => {
    const element = document.createElement("i");
    element.dataset.lucide = name;
    element.setAttribute("aria-hidden", "true");
    return element;
  };
  const create = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const drawIcons = () => {
    if (window.lucide) window.lucide.createIcons({ attrs: { "aria-hidden": "true" } });
  };

  function showToast(message, error = false) {
    const toast = $("#toast");
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.toggle("error", error);
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, error ? 6500 : 3000);
  }

  function persist() {
    state = store.getState();
    if (!store.lastSaveOk) showToast(store.warning || "本机存储不可用，本次更改仅在当前页面保留。", true);
    return store.lastSaveOk;
  }

  function renderSidebar() {
    $("#side-count").textContent = allCategories().length;
    $("#saved-count").textContent = store.savedQuestions().length;
    const container = $("#side-categories");
    container.replaceChildren();
    const isSaved = location.hash === "#saved" || location.hash.startsWith("#practice/saved/");
    const currentId = isSaved ? null : readRoute();
    for (const category of allCategories()) {
      const link = create("a", `side-category theme-${category.color}`);
      link.href = pageHref(`#category/${category.id}`);
      if (category.id === currentId) {
        link.classList.add("active");
        link.setAttribute("aria-current", "page");
      }
      link.append(create("span", "category-dot"), create("span", "", category.name));
      container.append(link);
    }
    const home = $(".nav-home");
    const isHome = !currentId && !isSaved;
    home.classList.toggle("active", isHome);
    if (isHome) home.setAttribute("aria-current", "page");
    else home.removeAttribute("aria-current");
    $(".nav-saved").classList.toggle("active", isSaved);
    if (isSaved) $(".nav-saved").setAttribute("aria-current", "page");
    else $(".nav-saved").removeAttribute("aria-current");
  }

  function createCategoryCard(category, index) {
    const card = create("article", `category-card theme-${category.color}`);
    const link = create("a", "category-link");
    link.href = pageHref(`#category/${category.id}`);
    const chapters = store.chapters(category.id);
    const questionCount = chapters.reduce((sum, chapter) => sum + store.questions(chapter.id).length, 0);
    link.setAttribute("aria-label", `${category.name}，${chapters.length} 个章节，${questionCount} 道题目`);
    const art = create("div", "category-art");
    const image = create("img");
    image.src = `assets/${category.image}`;
    image.alt = "";
    image.width = 1200;
    image.height = 750;
    image.draggable = false;
    art.append(create("span", "art-label", category.label), image);
    if (category.builtIn) art.append(create("span", "art-number", String(index + 1).padStart(2, "0")));
    const info = create("div", "category-info");
    const count = create("p");
    count.append(icon("files"), create("span", "", `${chapters.length} 个章节 · ${questionCount} 道题目`));
    const footer = create("div", "category-card-footer");
    const arrow = create("span", "card-arrow");
    arrow.append(icon("arrow-up-right"));
    footer.append(create("span", "kind-label", category.builtIn ? "内置分类" : "自定义"), arrow);
    info.append(create("h2", "", category.name), count, footer);
    link.append(art, info);
    card.append(link);
    {
      const toggle = create("button", "icon-button card-menu-toggle");
      toggle.type = "button";
      toggle.title = `${category.name}的操作`;
      toggle.setAttribute("aria-label", `${category.name}的操作`);
      toggle.setAttribute("aria-expanded", "false");
      toggle.dataset.menuId = category.id;
      toggle.append(icon("ellipsis"));
      const menu = create("div", "card-menu");
      menu.id = `menu-${category.id}`;
      menu.hidden = true;
      toggle.setAttribute("aria-controls", menu.id);
      const actions = [["edit", "编辑分类", "pencil"]];
      if (!category.builtIn) actions.push(["delete", "删除分类", "trash-2"]);
      for (const [action, label, iconName] of actions) {
        const button = create("button", action === "delete" ? "danger" : "");
        button.type = "button";
        button.dataset.action = action;
        button.dataset.id = category.id;
        button.append(icon(iconName), create("span", "", label));
        menu.append(button);
      }
      card.append(toggle, menu);
    }
    return card;
  }

  function renderGrid() {
    const categories = allCategories();
    $("#all-count").textContent = categories.length;
    $("#custom-count").textContent = store.getState().custom.length;
    const query = nameKey(search.value);
    const visible = categories.filter((category) => (filter === "all" || !category.builtIn) && nameKey(category.name).includes(query));
    grid.replaceChildren();
    visible.forEach((category) => grid.append(createCategoryCard(category, categories.indexOf(category))));
    $("#search-empty").hidden = !query || visible.length > 0;
    if (!query) {
      const add = create("button", "add-card");
      add.type = "button";
      add.dataset.addCategory = "";
      const plus = create("span", "add-card-icon");
      plus.append(icon("plus"));
      add.append(plus, create("strong", "", "添加新分类"), create("span", "", "下一份知识，新的开始"));
      grid.append(add);
    }
    for (const tab of document.querySelectorAll("[data-filter]")) {
      const selected = tab.dataset.filter === filter;
      tab.classList.toggle("active", selected);
      tab.setAttribute("aria-selected", selected);
      tab.tabIndex = selected ? 0 : -1;
    }
    grid.setAttribute("aria-labelledby", `filter-${filter}`);
    drawIcons();
  }

  function relativeTime(timestamp) {
    const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
    if (minutes < 1) return "刚刚";
    if (minutes < 60) return `${minutes} 分钟前`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} 小时前`;
    return new Date(timestamp).toLocaleDateString("zh-CN", { month: "long", day: "numeric" });
  }

  function renderRecent() {
    const list = $("#recent-list");
    list.replaceChildren();
    $("#clear-recent").hidden = state.recent.length === 0;
    if (!state.recent.length) {
      const empty = create("div", "recent-empty");
      empty.append(icon("book-open"), create("span", "", "暂无访问记录"));
      list.append(empty);
      return;
    }
    for (const item of state.recent) {
      const category = getCategory(item.id);
      if (!category) continue;
      const row = create("a", `recent-row theme-${category.color}`);
      row.href = pageHref(`#category/${category.id}`);
      const mark = create("span", "recent-icon");
      mark.append(icon(category.icon));
      const time = create("time", "recent-meta", relativeTime(item.at));
      time.dateTime = new Date(item.at).toISOString();
      row.append(mark, create("span", "recent-name", category.name), time, icon("arrow-right"));
      list.append(row);
    }
  }

  function renderHome() {
    state = store.getState();
    renderSidebar();
    if (!isPracticePage) {
      renderGrid();
      renderRecent();
    }
    drawIcons();
  }

  function readRoute() {
    return workspace.resolve(location.hash).category?.id || null;
  }

  function route(recordVisit = true, scroll = true) {
    closeMenus();
    const view = workspace.resolve(location.hash);
    if (view.redirect) {
      location.replace(pageHref(view.redirect));
      return;
    }
    if (!isPracticePage && view.kind === "practice") {
      location.replace(pageHref(location.hash));
      return;
    }
    if (isPracticePage && view.kind !== "practice") {
      const first = view.kind === "chapter" ? store.questions(view.chapter.id)[0] : null;
      const destination = first ? `#practice/${view.chapter.id}/${first.id}` : (location.hash || "#home");
      location.replace(pageHref(destination));
      return;
    }
    $("#home-view").hidden = view.kind !== "home";
    $("#study-view").hidden = view.kind === "home";
    $("#breadcrumb-current").textContent = view.title || "我的分类";
    document.title = `${view.title || "我的复习"}${isPracticePage ? " · 答题" : ""} · 知序`;
    if (view.category && recordVisit && !store.warning) {
      store.visit(view.category.id);
      persist();
    }
    workspace.render(view);
    renderHome();
    if (scroll) window.scrollTo({ top: 0, behavior: "instant" });
  }

  const workspace = window.StudyWorkspace.create({
    store,
    showToast,
    changed: () => route(false, false),
    editCategory: openCategoryDialog,
  });

  function setError(message) {
    nameError.textContent = message;
    if (message) nameInput.setAttribute("aria-invalid", "true");
    else nameInput.removeAttribute("aria-invalid");
  }

  function updateNameCount() {
    $("#name-count").textContent = `${Array.from(nameInput.value).length} / 20`;
  }

  function openCategoryDialog(opener, category = null) {
    closeMenus();
    dialogOpener = opener;
    editingId = category?.id || null;
    form.reset();
    nameInput.value = category?.name || "";
    form.elements.color.value = category?.color || "green";
    setError("");
    updateNameCount();
    $("#dialog-title").textContent = category ? "编辑分类" : "添加分类";
    const submit = $("#submit-category");
    submit.replaceChildren(icon(category ? "check" : "plus"), create("span", "", category ? "保存修改" : "创建分类"));
    drawIcons();
    dialog.showModal();
    nameInput.focus();
    if (category) nameInput.select();
  }

  function restoreFocus(opener) {
    if (opener?.isConnected && !opener.closest("[hidden]")) {
      opener.focus();
    } else {
      const fallback = $("#home-view").hidden ? $("#study-view button") : $(".page-heading [data-add-category]");
      if (fallback && !fallback.hidden) fallback.focus();
      else $(".nav-home").focus();
    }
  }

  function closeMenus(returnFocus = false) {
    document.querySelectorAll(".card-menu").forEach((menu) => { menu.hidden = true; });
    document.querySelectorAll("[data-menu-id]").forEach((button) => button.setAttribute("aria-expanded", "false"));
    if (returnFocus && menuOpener?.isConnected) menuOpener.focus();
    menuOpener = null;
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = normalizedName(nameInput.value);
    if (!name) {
      setError("请输入分类名称。");
      nameInput.focus();
      return;
    }
    if (Array.from(name).length > 20) {
      setError("分类名称最多为 20 个字符。");
      nameInput.focus();
      return;
    }
    if (allCategories().some((item) => item.id !== editingId && nameKey(item.name) === nameKey(name))) {
      setError("这个分类已存在，换一个名称吧。");
      nameInput.focus();
      return;
    }
    const color = COLORS.includes(form.elements.color.value) ? form.elements.color.value : "green";
    const category = getCategory(editingId);
    if (editingId && !category) {
      setError("此分类已在其他页面删除，请关闭后重试。");
      return;
    }
    try {
      store.saveCategory({ id: editingId || undefined, name, color });
    } catch (error) {
      setError(error.message);
      return;
    }
    if (!category) {
      filter = "all";
      search.value = "";
    }
    const saved = persist();
    dialog.close();
    route(false);
    restoreFocus(dialogOpener);
    if (saved) showToast(category ? "分类已更新" : `已添加「${name}」`);
  });

  nameInput.addEventListener("input", () => {
    updateNameCount();
    if (nameError.textContent) setError("");
  });
  dialog.addEventListener("close", () => restoreFocus(dialogOpener));
  deleteDialog.addEventListener("close", () => restoreFocus(deleteOpener));
  for (const modal of [dialog, deleteDialog]) {
    modal.addEventListener("click", (event) => {
      if (event.target !== modal) return;
      const rect = modal.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) modal.close();
    });
  }

  document.addEventListener("click", (event) => {
    const add = event.target.closest("[data-add-category]");
    if (add) return openCategoryDialog(add);
    if (event.target.closest("[data-close-dialog]")) return dialog.close();
    if (event.target.closest("[data-close-delete]")) return deleteDialog.close();
    const toggle = event.target.closest("[data-menu-id]");
    if (toggle) {
      const wasOpen = toggle.getAttribute("aria-expanded") === "true";
      closeMenus();
      if (!wasOpen) {
        const menu = document.getElementById(`menu-${toggle.dataset.menuId}`);
        menu.hidden = false;
        toggle.setAttribute("aria-expanded", "true");
        menuOpener = toggle;
        menu.querySelector("button").focus();
      }
      return;
    }
    const action = event.target.closest("[data-action]");
    if (action) {
      const category = getCategory(action.dataset.id);
      if (!category) return;
      const opener = action.closest(".category-card").querySelector("[data-menu-id]");
      closeMenus();
      if (action.dataset.action === "edit") openCategoryDialog(opener, category);
      else {
        deletingId = category.id;
        deleteOpener = opener;
        const chapters = store.chapters(category.id);
        const count = chapters.reduce((sum, chapter) => sum + store.questions(chapter.id).length, 0);
        $("#delete-description").textContent = `确定删除「${category.name}」吗？所属 ${chapters.length} 个章节、${count} 道题目及对应收藏和答题记录将一并删除，此操作无法撤销。`;
        deleteDialog.showModal();
      }
      return;
    }
    if (!event.target.closest(".card-menu")) closeMenus();
  });

  $("#confirm-delete").addEventListener("click", () => {
    const category = getCategory(deletingId);
    if (!category || category.builtIn) {
      deleteDialog.close();
      return;
    }
    try {
      store.removeCategory(deletingId);
    } catch (error) {
      deleteDialog.close();
      showToast(error.message, true);
      route(false, false);
      return;
    }
    const saved = persist();
    deleteDialog.close();
    deletingId = null;
    if (readRoute() === category.id) location.hash = "#home";
    else renderHome();
    restoreFocus(deleteOpener);
    if (saved) showToast("分类已删除");
  });
  $("#clear-recent").addEventListener("click", () => {
    store.clearRecent();
    const saved = persist();
    renderRecent();
    drawIcons();
    $(".page-heading [data-add-category]").focus();
    if (saved) showToast("访问记录已清空");
  });
  search.addEventListener("input", renderGrid);
  $("#reset-search").addEventListener("click", () => {
    search.value = "";
    renderGrid();
    search.focus();
  });
  document.querySelectorAll("[data-filter]").forEach((tab) => {
    tab.addEventListener("click", () => {
      closeMenus();
      filter = tab.dataset.filter;
      renderGrid();
    });
    tab.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const tabs = [...document.querySelectorAll("[data-filter]")];
      const next = event.key === "Home" ? tabs[0] : event.key === "End" ? tabs.at(-1) : tabs.find((item) => item !== tab);
      next.click();
      next.focus();
    });
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menuOpener) closeMenus(true);
    if (event.key === "Tab" && menuOpener) {
      setTimeout(() => { if (!document.activeElement.closest(".card-menu")) closeMenus(); }, 0);
    }
    if (["ArrowDown", "ArrowUp"].includes(event.key) && document.activeElement.closest(".card-menu")) {
      event.preventDefault();
      const buttons = [...document.activeElement.closest(".card-menu").querySelectorAll("button")];
      buttons.find((button) => button !== document.activeElement)?.focus();
    }
  });
  window.addEventListener("hashchange", () => {
    route();
    $("#main-content").focus({ preventScroll: true });
  });
  function refreshFromStorage() {
    store.reload();
    state = store.getState();
    route(false, false);
    if (dialog.open && editingId && !getCategory(editingId)) setError("此分类已在其他页面删除，请关闭后重试。");
    if (deleteDialog.open && !getCategory(deletingId)) {
      deleteDialog.close();
      showToast("此分类已在其他页面删除。");
    }
  }
  window.addEventListener("storage", (event) => {
    if (event.key !== null && event.key !== STORAGE_KEY) return;
    refreshFromStorage();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) refreshFromStorage();
  });
  window.addEventListener("focus", () => {
    renderRecent();
    drawIcons();
  });

  const today = new Date();
  $("#today").dateTime = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  $("#today").textContent = today.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" });
  route();
  if (store.warning) showToast(store.warning, true);
})();
