const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { spawn, execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { chromium } = require(process.argv[2] || "@playwright/test");
const { bundle } = require("./fixtures.cjs");

const ROOT = path.resolve(__dirname, "..");
const EXE = path.resolve(process.argv[3] || process.env.ZHIXU_DESKTOP_EXE || path.join(ROOT, "知序复习.exe"));
const OUTPUT = path.join(ROOT, "tests", "screenshots");
const ORIGIN = "https://zhixu.local";
const INDEX_URL = `${ORIGIN}/index.html`;
const execFileAsync = promisify(execFile);
const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function exited(child) {
  return child.exitCode !== null || child.signalCode !== null;
}

async function powershell(script) {
  const { stdout } = await execFileAsync(path.join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), [
    "-NoLogo", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden",
    "-Command", script,
  ], { windowsHide: true, timeout: 20000, maxBuffer: 1024 * 1024 });
  return stdout.trim();
}

async function ownProcesses(pid) {
  const result = await powershell(`
$all = @(Get-CimInstance Win32_Process)
$ids = [Collections.Generic.HashSet[int]]::new()
[void]$ids.Add(${pid})
do {
  $added = $false
  foreach ($item in $all) {
    if ($ids.Contains([int]$item.ParentProcessId) -and $ids.Add([int]$item.ProcessId)) { $added = $true }
  }
} while ($added)
$items = @($all | Where-Object { $ids.Contains([int]$_.ProcessId) } | ForEach-Object {
  [pscustomobject]@{
    pid = [int]$_.ProcessId
    created = $_.CreationDate.ToString("o")
    name = $_.Name
    commandLine = $_.CommandLine
  }
})
ConvertTo-Json -InputObject $items -Compress
`);
  return JSON.parse(result || "[]");
}

async function closeOwnWindows(pid) {
  await powershell(`
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class ZhixuDesktopTestWindows {
  public delegate bool EnumProc(IntPtr window, IntPtr parameter);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc callback, IntPtr parameter);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
}
"@
$callback = [ZhixuDesktopTestWindows+EnumProc] {
  param([IntPtr]$window, [IntPtr]$parameter)
  [uint32]$ownerId = 0
  [void][ZhixuDesktopTestWindows]::GetWindowThreadProcessId($window, [ref]$ownerId)
  if ($ownerId -eq ${pid}) {
    [void][ZhixuDesktopTestWindows]::PostMessage($window, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)
  }
  return $true
}
[void][ZhixuDesktopTestWindows]::EnumWindows($callback, [IntPtr]::Zero)
`);
}

async function cleanupOwnProcesses(processes) {
  if (!processes.length) return;
  const encoded = Buffer.from(JSON.stringify(processes), "utf8").toString("base64");
  await powershell(`
$expected = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String("${encoded}")) | ConvertFrom-Json
foreach ($item in $expected) {
  $current = Get-CimInstance Win32_Process -Filter ("ProcessId = " + [int]$item.pid)
  if ($current -and $current.CreationDate.ToString("o") -eq $item.created) {
    Stop-Process -Id ([int]$item.pid) -Force -ErrorAction SilentlyContinue
  }
}
`);
}

async function waitForExit(child, timeout) {
  const deadline = Date.now() + timeout;
  while (!exited(child) && Date.now() < deadline) await delay(100);
  return exited(child);
}

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function stopHost(session) {
  if (!session) return;
  let owned = session.owned || [];
  if (session.child.pid && !exited(session.child)) {
    owned = await ownProcesses(session.child.pid).catch(() => owned);
    await closeOwnWindows(session.child.pid).catch(() => {});
    session.graceful = await waitForExit(session.child, 10000);
    if (!session.graceful && !exited(session.child)) {
      await execFileAsync("taskkill.exe", ["/PID", String(session.child.pid), "/T", "/F"], {
        windowsHide: true, timeout: 15000,
      }).catch(() => {});
      await waitForExit(session.child, 5000);
    }
  }
  if (session.browser) await session.browser.close().catch(() => {});
  await delay(500);
  await cleanupOwnProcesses(owned);
  assert.ok(!session.child.pid || exited(session.child), "The host started by this test must exit");
}

async function launchHost(profile, errors) {
  const port = await freePort();
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith("WEBVIEW2_")) delete env[key];
  const child = spawn(EXE, ["--verify-profile", profile, "--debug-port", String(port)], {
    cwd: path.dirname(EXE), env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
  });
  const session = { child, port, output: "", graceful: false };
  child.stdout.on("data", (chunk) => { session.output += chunk.toString(); });
  child.stderr.on("data", (chunk) => { session.output += chunk.toString(); });
  child.on("error", (error) => { session.launchError = error; });
  try {
    const endpoint = `http://127.0.0.1:${port}`;
    const deadline = Date.now() + 60000;
    let connected = false;
    while (Date.now() < deadline) {
      if (session.launchError) throw session.launchError;
      assert.equal(exited(child), false, `Host exited before CDP was ready: ${session.output}`);
      try {
        const response = await fetch(`${endpoint}/json/version`, { signal: AbortSignal.timeout(1000) });
        const data = await response.json();
        if (response.ok && data.webSocketDebuggerUrl) {
          connected = true;
          break;
        }
      } catch {}
      await delay(200);
    }
    assert.equal(connected, true, `Host did not expose its diagnostic CDP endpoint: ${session.output}`);
    session.browser = await chromium.connectOverCDP(endpoint);
    session.context = session.browser.contexts()[0];
    assert.ok(session.context, "WebView2 must expose its existing browser context");
    const pageDeadline = Date.now() + 30000;
    while (Date.now() < pageDeadline) {
      session.page = session.context.pages().find((page) => page.url().startsWith(`${ORIGIN}/`));
      if (session.page) break;
      await delay(100);
    }
    assert.ok(session.page, `The app must load its local virtual host: ${session.context.pages().map((page) => page.url())}`);
    session.page.on("pageerror", (error) => errors.push(error.message));
    await session.page.locator(".category-card").first().waitFor();
    await session.page.setViewportSize({ width: 1440, height: 1040 });
    session.owned = await ownProcesses(child.pid);
    const normalizedProfile = profile.replaceAll("/", "\\").toLowerCase();
    assert.ok(session.owned.some((item) => (
      item.name.toLowerCase() === "msedgewebview2.exe"
      && String(item.commandLine).replaceAll("/", "\\").toLowerCase().includes(normalizedProfile)
    )), "The actual WebView2 subprocess must use this test's isolated profile");
    assert.notEqual(path.resolve(profile).toLowerCase(), path.resolve(process.env.LOCALAPPDATA, "ZhixuStudy", "WebView2").toLowerCase());
    return session;
  } catch (error) {
    await stopHost(session).catch((cleanupError) => console.error("Host cleanup failed:", cleanupError));
    throw error;
  }
}

async function state(page) {
  return page.evaluate(() => window.StudyStore.create().getState());
}

async function waitQuestion(page, question) {
  await page.waitForURL((url) => url.origin === ORIGIN && url.pathname === "/practice.html" && url.hash.endsWith(`/${question.id}`));
  await page.waitForFunction((prompt) => document.querySelector(".question-prompt")?.textContent === prompt, question.prompt);
}

async function offlineResources(session) {
  const { page, context } = session;
  const failed = [];
  const responses = [];
  const onFailed = (request) => failed.push({ url: request.url(), error: request.failure()?.errorText });
  const onResponse = (response) => responses.push({ url: response.url(), status: response.status() });
  page.on("requestfailed", onFailed);
  page.on("response", onResponse);
  await context.setOffline(true);
  await page.reload({ waitUntil: "load" });
  await page.locator(".category-card").first().waitFor();
  assert.equal(await page.evaluate(() => navigator.onLine), false, "The offline check must really disable network connectivity");
  assert.equal(await page.locator(".category-card").count(), 2);
  assert.equal(await page.locator(".category-art img").evaluateAll((images) => (
    images.length === 2 && images.every((image) => image.complete && image.naturalWidth > 0)
  )), true, "Both category images must render offline");
  const resources = await page.evaluate(() => performance.getEntriesByType("resource").map((entry) => entry.name));
  for (const filename of ["styles.css", "study.css", "assets/lucide.min.js", "study-store.js", "study.js", "app.js"]) {
    assert.ok(resources.some((url) => new URL(url).pathname === `/${filename}`), `Offline resource missing: ${filename}`);
  }
  assert.ok(resources.every((url) => new URL(url).origin === ORIGIN), `The app must not depend on remote resources: ${JSON.stringify(resources)}`);
  assert.ok(responses.every((response) => response.status < 400), `Offline resource errors: ${JSON.stringify(responses)}`);
  assert.deepEqual(failed, []);
  assert.equal(await page.evaluate(() => [...document.styleSheets].every((sheet) => sheet.cssRules.length > 0)), true);
  page.off("requestfailed", onFailed);
  page.off("response", onResponse);
}

async function protectedResources(page) {
  const files = [
    "README.md", "tests/fixtures.cjs", "scripts/build-desktop.ps1",
    "desktop/DesktopHost.cs", "desktop/Bootstrap.cs", "Microsoft.Web.WebView2.Core.dll", "WebView2Loader.dll",
    "private.docx", "private-data.json",
    ".git/config", "../README.md", "%2e%2e/README.md",
  ];
  const results = await page.evaluate(async (paths) => {
    const output = [];
    for (const filename of paths) {
      try {
        const response = await fetch(`/${filename}`, { cache: "no-store" });
        output.push({ filename, accessible: response.ok, status: response.status });
        await response.body?.cancel();
      } catch {
        output.push({ filename, accessible: false });
      }
    }
    return output;
  }, files);
  assert.ok(results.every((item) => !item.accessible), `Workspace-only files must not be served: ${JSON.stringify(results)}`);
}

async function navigationBoundaries(session) {
  const { page, context } = session;
  const received = [];
  const newPages = [];
  const onPage = (created) => newPages.push(created);
  const server = http.createServer((request, response) => {
    received.push(request.url);
    response.writeHead(200, { "Content-Type": "text/html", Connection: "close" });
    response.end("<!doctype html><title>Desktop navigation probe</title><p>Reachable</p>");
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const probe = `http://127.0.0.1:${server.address().port}/navigation-probe`;
  context.on("page", onPage);
  try {
    await context.setOffline(false);
    const control = await fetch(probe, { signal: AbortSignal.timeout(3000) });
    assert.equal(control.status, 200, "The independent navigation probe must be reachable");
    assert.match(await control.text(), /Reachable/);
    assert.deepEqual(received, ["/navigation-probe"]);
    received.length = 0;
    const before = page.url();
    const documentMarker = `desktop-boundary-${Date.now()}`;
    await page.evaluate((marker) => { window.__desktopNavigationBoundary = marker; }, documentMarker);
    for (const destination of [probe, "https://example.com/zhixu-desktop-test", "https://zhixu.local.evil.invalid/", "http://zhixu.local/"]) {
      await page.evaluate((url) => {
        const link = document.createElement("a");
        link.id = "desktop-test-external-navigation";
        link.href = url;
        link.textContent = "desktop navigation test";
        document.body.append(link);
      }, destination);
      await page.locator("#desktop-test-external-navigation").click({ noWaitAfter: true });
      await delay(500);
      assert.equal(page.url(), before, `The native host must reject navigation to ${destination}`);
      assert.equal(await page.evaluate(() => window.__desktopNavigationBoundary), documentMarker, "Blocked navigation must retain the existing document");
      await page.locator("#desktop-test-external-navigation").evaluate((link) => link.remove());
    }
    // WebView2 permits GET requests to race NavigationStarting cancellation.
    // Its contract guarantees that cancellation preserves the current document.
    await page.evaluate((url) => {
      const button = document.createElement("button");
      button.id = "desktop-test-popup";
      button.textContent = "desktop popup test";
      button.addEventListener("click", () => window.open(url, "_blank"));
      document.body.append(button);
    }, probe);
    await page.locator("#desktop-test-popup").click();
    await delay(700);
    assert.equal(page.url(), before);
    assert.equal(newPages.length, 0, "The host must handle and block popups");
    console.log(`Navigation probe: ${received.length} optional GET request(s); external navigation preserved the app document and opened no windows.`);
    await page.locator("#desktop-test-popup").evaluate((button) => button.remove());
  } finally {
    context.off("page", onPage);
    for (const created of newPages) await created.close().catch(() => {});
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

async function backupDownload(session, profile, expected) {
  const { page, browser } = session;
  const directory = path.join(profile, "TestDownloads");
  const before = fs.existsSync(directory) ? fs.readdirSync(directory) : [];
  const cdp = await browser.newBrowserCDPSession();
  const events = [];
  cdp.on("Browser.downloadWillBegin", (event) => events.push({ event: "begin", ...event }));
  cdp.on("Browser.downloadProgress", (event) => events.push({ event: "progress", ...event }));
  try {
    // CDP attachment defaults to denying downloads; preserve the native host's policy.
    await cdp.send("Browser.setDownloadBehavior", { behavior: "default", eventsEnabled: true });
    await page.locator('[data-backup-action="export"]').click();
    const deadline = Date.now() + 20000;
    let result;
    while (Date.now() < deadline) {
      const files = fs.existsSync(directory) ? fs.readdirSync(directory) : [];
      const filename = files.find((item) => item.endsWith(".json") && !before.includes(item));
      if (filename) {
        try {
          result = { filename, snapshot: JSON.parse(fs.readFileSync(path.join(directory, filename), "utf8").replace(/^\uFEFF/u, "")) };
          if (events.some((event) => event.state === "completed")) break;
        } catch {}
      }
      await delay(100);
    }
    assert.ok(result, `The real export button must complete a native download inside ${directory}; CDP events: ${JSON.stringify(events)}`);
    assert.match(result.filename, /^zhixu-study-backup-.*\.json$/);
    assert.ok(events.some((event) => event.event === "begin" && event.url.startsWith(`blob:${ORIGIN}/`)), "The real local Blob download must start");
    assert.ok(events.some((event) => event.state === "completed"), `The native download must finish: ${JSON.stringify(events)}`);
    assert.deepEqual(result.snapshot.data, expected, "The native downloaded backup must include all current desktop data");
    assert.equal(await page.evaluate((snapshot) => {
      window.StudyStore.validateBackup(snapshot);
      return true;
    }, result.snapshot), true);
    console.log(`Native backup download completed: ${result.filename}`);
  } finally {
    await cdp.detach().catch(() => {});
  }
}

async function main() {
  assert.equal(process.platform, "win32", "This test targets the Windows desktop executable");
  assert.ok(fs.existsSync(EXE), `Desktop executable not found: ${EXE}`);
  const executableHash = createHash("sha256").update(fs.readFileSync(EXE)).digest("hex");
  fs.mkdirSync(OUTPUT, { recursive: true });
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "zhixu-desktop-test-"));
  const profile = path.join(temporary, "WebView2");
  const errors = [];
  let session;
  try {
    session = await launchHost(profile, errors);
    console.log(`Connected to desktop PID ${session.child.pid}, isolated profile ${profile}`);
    let page = session.page;
    assert.equal(new URL(page.url()).origin, ORIGIN);
    let initial = await state(page);
    assert.equal(initial.questions.length, 0);
    assert.equal(initial.chapters.length, 0);
    assert.deepEqual(initial.imports, []);
    assert.equal(initial.custom.length, 0, "Each test must start with a fresh, isolated profile");
    await offlineResources(session);
    console.log("Verified empty startup and offline local resources.");
    await protectedResources(page);
    await page.screenshot({ path: path.join(OUTPUT, "desktop-app-home.png"), fullPage: true });

    await page.locator(".page-heading [data-add-category]").click();
    await page.locator("#category-name").fill("桌面持久化验证");
    await page.locator('input[name="color"][value="rose"]').check();
    await page.locator("#submit-category").click();
    await page.waitForFunction(() => !document.querySelector("#category-dialog").open);
    assert.equal(await page.locator(".category-card").count(), 3);
    await page.evaluate((fixture) => window.StudyApp.store.importBundle(fixture), bundle());
    await page.locator('.category-card a[href="#category/network"]').click();
    await page.locator(".chapter-row").first().waitFor();
    const fixture = await page.evaluate(() => {
      const store = window.StudyStore.create();
      const chapter = store.chapters("network")[0];
      const questions = store.questions(chapter.id);
      return { chapter, first: questions[0], second: questions[1] };
    });
    await page.locator(".chapter-row").first().locator("h2 a").click();
    await waitQuestion(page, fixture.first);
    assert.equal(fixture.first.type, "single");
    const firstUrl = page.url();
    await page.locator(`input[name="practice-answer"][value="${fixture.first.answer}"]`).check();
    await page.locator('#practice-form button[type="submit"]').click();
    await page.locator("#answer-feedback.result-correct").waitFor();
    assert.equal(page.url(), firstUrl, "Desktop submissions must not auto-advance");
    await page.locator('[data-study-action="toggle-saved"]').click();
    assert.equal(await page.locator('[data-study-action="toggle-saved"]').getAttribute("aria-pressed"), "true");
    await page.locator('[data-study-action="next-question"]').click();
    await waitQuestion(page, fixture.second);
    await page.locator('[data-study-action="previous-question"]').click();
    await waitQuestion(page, fixture.first);
    await page.locator("#answer-feedback.result-correct").waitFor();
    await page.screenshot({ path: path.join(OUTPUT, "desktop-app-question.png"), fullPage: true });
    const backup = await page.evaluate(() => window.StudyStore.create().exportBackup());
    assert.equal(backup.data.questions.length, 4);
    assert.equal(backup.data.chapters.length, 2);
    assert.equal(backup.data.custom.some((item) => item.name === "桌面持久化验证"), true);
    assert.equal(backup.data.saved.includes(fixture.first.id), true);
    assert.equal(backup.data.attempts[fixture.first.id].correct, true);
    assert.equal(await page.evaluate((snapshot) => {
      window.StudyStore.validateBackup(snapshot);
      return true;
    }, backup), true, "The desktop data must export a valid portable backup");
    await backupDownload(session, profile, backup.data);
    console.log("Verified question flow, records, and the real native backup download.");
    await stopHost(session);
    assert.equal(session.graceful, true, "Persistence must be tested after a normal close");
    session = null;

    session = await launchHost(profile, errors);
    console.log(`Reopened desktop PID ${session.child.pid} with the same isolated profile.`);
    page = session.page;
    initial = await state(page);
    assert.deepEqual(initial, backup.data, "Closing and reopening the executable must preserve all local records");
    assert.equal(await page.locator(".category-card").count(), 3);
    await page.goto(`${INDEX_URL}#saved`);
    await page.locator(`.question-row h2 a[href$="/${fixture.first.id}"]`).click();
    await waitQuestion(page, fixture.first);
    await page.locator("#answer-feedback.result-correct").waitFor();
    assert.equal(await page.locator('[data-study-action="toggle-saved"]').getAttribute("aria-pressed"), "true");
    await page.screenshot({ path: path.join(OUTPUT, "desktop-app-reopened.png"), fullPage: true });
    await page.setViewportSize({ width: 375, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(OUTPUT, "desktop-app-mobile.png"), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1040 });
    await navigationBoundaries(session);
    assert.deepEqual(errors, []);
    console.log("PASS: actual desktop host, empty startup, test-only synthetic fixtures, isolated profile, offline resources, categories, separate answer page, manual navigation, saves/results, valid native backup download, normal-close persistence, external/popup blocking, protected workspace files, and mobile layout.");
    console.log(`Executable: ${EXE}`);
    console.log(`Executable SHA256: ${executableHash}`);
    console.log(`Isolated test profile: ${profile}`);
    console.log(`Screenshots: ${OUTPUT}`);
  } finally {
    await stopHost(session);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
