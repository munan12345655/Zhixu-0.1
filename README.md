# 知序 · 复习空间

一款支持自定义分类、章节与题目管理、答题解析、错题收藏和数据备份的离线复习工具，提供Windows 桌面版。

**[下载 Windows 桌面版](https://github.com/munan12345655/Zhixu-0.1/releases/latest)**

本仓库和桌面程序包均不附带题库、原始文档或个人复习记录。首次使用仅显示“计算机网络”和“物联网技术”两个空分类，可以自行添加分类、章节和题目。更新程序不会清除使用者已保存在本机的数据。

## 开始使用

在发布页下载 `Zhixu-Review-Windows-x64.zip`，解压后双击 `知序复习.exe`；也可以单独下载 `Zhixu-Review-Windows-x64.exe`。使用网页版时下载本仓库源码，解压后直接打开 `index.html`。两种版本均不需要启动服务器。

Windows 桌面版需要 Windows 10/11 64 位、.NET Framework 4.6.2 或以上和 Microsoft Edge WebView2 Runtime。缺少组件时程序会提示，不会静默下载安装。WebView2 Runtime 可从 [Microsoft 官方页面](https://developer.microsoft.com/microsoft-edge/webview2/) 获取。

页面资源已打包，日常复习无需联网。本程序未做商业代码签名，Windows 可能显示未知发布者；请核实来源后运行，不需要关闭系统防护。

## 复习与管理

- 添加、重命名和管理分类，修改分类颜色。
- 按章节新增、编辑、删除和排序题目，维护题干、标签、答案及解析。
- 支持单选、多选、判断和简答四种题型。
- 点击章节或独立题目进入答题页，支持上一题、下一题和答题卡跳转。
- 每题单独提交，不自动跳题。提交后展示“你的答案：”、正确答案和解析。
- 答对时用户答案与解析为绿色，答错时为红色，正确答案始终为绿色。
- 简答题按标准答案或其他可接受答案匹配，不进行语义判断，可通过自评调整结果。
- 手动收藏到错题本，支持搜索、标签筛选和最近访问。

编辑题目会清除本题的旧提交结果。管理页与答题页共用当前浏览器的本机记录，更换浏览器、设备或访问方式不会自动同步。

## 备份与隐私

管理页和答题页右上角提供“备份数据”和“恢复备份”。备份包含分类、章节、题目、标签、收藏和作答结果，请妥善保管。恢复会替换目标版本的全部记录，请先备份目标版本的新内容。

恢复前会校验文件格式、字段、引用及大小，再要求确认。无效文件、取消确认或保存失败不会覆盖现有记录。

- 桌面版记录保存在 `%LOCALAPPDATA%\ZhixuStudy\WebView2`，程序缓存位于 `%LOCALAPPDATA%\ZhixuStudy\App`。
- 替换或移动 EXE 不会更换本机记录位置。便携包不包含个人记录，换电脑需另行恢复备份。
- 网页版和桌面版使用独立记录。迁移时先在原版本备份，再在目标版本恢复。
- 网页版请固定使用同一浏览器打开同一目录。清理浏览器数据可能清除本机记录。
- 应用不会自动把题目或复习记录上传到 GitHub。请勿将自己的文档、题库或备份提交到公开仓库。

## 源码

- `index.html`、`practice.html`：管理页与独立答题页。
- `app.js`：分类和页面导航。
- `study-store.js`：数据校验、迁移和本机存储。
- `study.js`、`study.css`：章节、题目、收藏和答题界面。
- `data-backup.js`、`data-backup.css`：备份和恢复。
- `styles.css`、`assets/`：响应式样式、原创位图、图标和第三方许可。
- `desktop/`：Windows 启动程序、WebView2 窗口和使用说明。
- `scripts/`：页面生成、图标生成和桌面构建脚本。
- `tests/`：使用临时通用示例的数据、网页与桌面测试，不包含个人题库。

## 重新打包

在 Windows 上使用 PowerShell 7，于本目录运行。脚本使用 UTF-8，旧版 Windows PowerShell 5.1 可能错误读取中文。首次构建从官方 NuGet 获取固定版本 `Microsoft.Web.WebView2 1.0.4402.50`，之后复用本机缓存。

```powershell
pwsh -File .\scripts\build-practice-page.ps1
pwsh -File .\scripts\build-desktop.ps1
```

需要 Windows 的 .NET Framework C# 编译器，不要求安装 .NET SDK。EXE 输出到本目录，便携 ZIP 输出到 `dist/`。构建仅包含应用资源和使用说明，不打包测试、原始学习文档或个人记录。增加 `-CreateShortcut` 可创建桌面快捷方式。

## 验证

测试需要 Node.js。网页及桌面测试另需 `@playwright/test` 和 Chrome，可传入 Playwright 模块的安装路径：

```powershell
node tests/store.cjs
node tests/import-store.cjs
node tests/backup-store.cjs
node tests/browser.cjs C:\path\to\node_modules\@playwright\test
node tests/desktop.cjs C:\path\to\node_modules\@playwright\test .\知序复习.exe
```

`CHROME_PATH` 可指定 Chrome 安装路径。测试使用临时示例和隔离记录，不修改日常浏览器或桌面版的个人数据。

桌面测试仅在成对提供 `--verify-profile` 和 `--debug-port` 参数时启用本机诊断连接，记录目录必须位于系统临时目录。正常启动不开放该连接。

## 发布范围

公开仓库仅包含应用源码、图标、构建脚本、使用说明和通用测试。桌面程序通过 Releases 单独分发。构建目录、原始 Word/PDF、私人题库及备份文件不属于公开发布内容。

Lucide 图标许可保留在 `assets/lucide.LICENSE`；桌面便携包同时保留 Lucide 和 WebView2 的许可说明。项目暂未指定整体开源许可证。
