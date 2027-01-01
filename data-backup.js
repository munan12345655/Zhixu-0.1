(function () {
  "use strict";

  const MAX_FILE_SIZE = 20 * 1024 * 1024;
  let toastTimer;

  function showToast(message, error = false) {
    let toast = document.querySelector("#backup-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "backup-toast";
      toast.className = "toast backup-toast";
      toast.setAttribute("role", "status");
      toast.setAttribute("aria-live", "polite");
      document.body.append(toast);
    }
    clearTimeout(toastTimer);
    const previous = document.querySelector("#toast");
    if (previous) previous.hidden = true;
    toast.textContent = message;
    toast.classList.toggle("error", error);
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, error ? 6500 : 3500);
  }

  function createButton(action, label, iconName) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "icon-button data-backup-button";
    button.dataset.backupAction = action;
    button.title = label;
    button.setAttribute("aria-label", label);
    const icon = document.createElement("i");
    icon.dataset.lucide = iconName;
    icon.setAttribute("aria-hidden", "true");
    button.append(icon);
    return button;
  }

  function init() {
    const header = document.querySelector(".topbar");
    const store = window.StudyApp?.store;
    if (!header || !window.StudyStore || !store || header.querySelector(".data-backup-actions")) return;
    const actions = document.createElement("div");
    actions.className = "data-backup-actions";
    actions.setAttribute("role", "group");
    actions.setAttribute("aria-label", "数据备份");
    const download = createButton("export", "备份数据", "download");
    const restore = createButton("restore", "恢复备份", "upload");
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.hidden = true;
    input.dataset.backupFile = "";
    actions.append(download, restore, input);
    header.append(actions);
    const saved = header.querySelector(".nav-saved");
    if (saved) {
      saved.title = "错题本";
      saved.setAttribute("aria-label", "错题本");
    }
    window.lucide?.createIcons({ attrs: { "aria-hidden": "true" } });
    let busy = false;

    download.addEventListener("click", () => {
      try {
        const snapshot = store.exportBackup();
        const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `zhixu-study-backup-${snapshot.exportedAt.replace(/[:.]/g, "-")}.json`;
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        showToast("数据备份已生成。");
      } catch (error) {
        showToast(error.message || "备份未能生成，请重试。", true);
      }
    });
    restore.addEventListener("click", () => { if (!busy) input.click(); });
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      input.value = "";
      if (!file || busy) return;
      busy = true;
      download.disabled = true;
      restore.disabled = true;
      try {
        if (file.size > MAX_FILE_SIZE) throw new Error("备份文件超过 20 MB，未恢复任何数据。");
        let snapshot;
        try {
          snapshot = JSON.parse((await file.text()).replace(/^\uFEFF/u, ""));
        } catch {
          throw new Error("无法读取此 JSON 备份文件，未恢复任何数据。");
        }
        window.StudyStore.validateBackup(snapshot);
        if (!window.confirm("恢复备份将替换本机当前的全部分类、章节、题目、收藏和作答记录。是否继续？")) return;
        store.restoreBackup(snapshot);
        location.reload();
      } catch (error) {
        showToast(error.message || "备份恢复失败，原有记录未改变。", true);
      } finally {
        busy = false;
        download.disabled = false;
        restore.disabled = false;
      }
    });
  }

  window.StudyBackup = { init };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
