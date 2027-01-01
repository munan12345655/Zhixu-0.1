using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace ZhixuDesktop
{
    public static class DesktopEntry
    {
        public static void Run(string[] args, string payload)
        {
            string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ZhixuStudy", "WebView2");
            int port = 0;
            bool suppliedProfile = false;
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--verify-profile" && i + 1 < args.Length)
                {
                    profile = Path.GetFullPath(args[++i]);
                    string temp = Path.GetFullPath(Path.GetTempPath()).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
                    if (!profile.StartsWith(temp, StringComparison.OrdinalIgnoreCase))
                        throw new ArgumentException("测试数据目录必须位于本机临时目录内。");
                    suppliedProfile = true;
                }
                else if (args[i] == "--debug-port" && i + 1 < args.Length)
                {
                    if (!Int32.TryParse(args[++i], out port) || port < 1024 || port > 65535)
                        throw new ArgumentException("测试端口无效。");
                }
                else throw new ArgumentException("不支持此启动参数。");
            }
            if (suppliedProfile != (port != 0)) throw new ArgumentException("测试参数不完整。");
            Directory.CreateDirectory(profile);
            if (!SetDllDirectory(payload)) throw new IOException("无法加载桌面组件。");
            using (var window = new StudyWindow(payload, profile, port))
                Application.Run(window);
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool SetDllDirectory(string path);
    }

    internal sealed class StudyWindow : Form
    {
        private const string AppOrigin = "https://zhixu.local";
        private readonly string payload;
        private readonly string profile;
        private readonly int debugPort;
        private readonly WebView2 webView;
        private readonly Label loading;
        private bool initialized;

        internal StudyWindow(string payload, string profile, int debugPort)
        {
            this.payload = payload;
            this.profile = profile;
            this.debugPort = debugPort;
            Text = "知序 · 复习空间";
            StartPosition = FormStartPosition.CenterScreen;
            Size = new Size(1280, 900);
            MinimumSize = new Size(400, 580);
            BackColor = Color.FromArgb(247, 249, 248);
            AutoScaleMode = AutoScaleMode.Dpi;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            webView = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor };
            loading = new Label {
                Dock = DockStyle.Fill, Text = "正在打开复习空间…", TextAlign = ContentAlignment.MiddleCenter,
                Font = new Font("Microsoft YaHei UI", 12), ForeColor = Color.FromArgb(45, 118, 89)
            };
            Controls.Add(webView);
            Controls.Add(loading);
            Shown += async delegate { await InitializeAsync(); };
            FormClosed += delegate { webView.Dispose(); };
        }

        private async Task InitializeAsync()
        {
            if (initialized) return;
            initialized = true;
            try
            {
                string runtimeVersion = CoreWebView2Environment.GetAvailableBrowserVersionString();
                if (String.IsNullOrWhiteSpace(runtimeVersion)) throw new InvalidOperationException("未找到 WebView2 Runtime。");
                var options = new CoreWebView2EnvironmentOptions();
                if (debugPort != 0)
                    options.AdditionalBrowserArguments = "--remote-debugging-port=" + debugPort + " --remote-debugging-address=127.0.0.1";
                var environment = await CoreWebView2Environment.CreateAsync(null, profile, options);
                await webView.EnsureCoreWebView2Async(environment);
                CoreWebView2 core = webView.CoreWebView2;
                core.SetVirtualHostNameToFolderMapping("zhixu.local", Path.Combine(payload, "web"), CoreWebView2HostResourceAccessKind.Deny);
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.AreDevToolsEnabled = debugPort != 0;
                core.Settings.AreHostObjectsAllowed = false;
                core.Settings.IsWebMessageEnabled = false;
                core.Settings.IsGeneralAutofillEnabled = false;
                core.Settings.IsPasswordAutosaveEnabled = false;
                core.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs e)
                {
                    if (!IsAppUri(e.Uri)) e.Cancel = true;
                };
                core.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs e) { e.Handled = true; };
                core.PermissionRequested += delegate(object sender, CoreWebView2PermissionRequestedEventArgs e) { e.State = CoreWebView2PermissionState.Deny; };
                core.DownloadStarting += OnDownloadStarting;
                core.NavigationCompleted += delegate(object sender, CoreWebView2NavigationCompletedEventArgs e)
                {
                    loading.Visible = false;
                    if (!e.IsSuccess && e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                        MessageBox.Show(this, "页面加载未完成，请关闭程序后重新打开。复习记录仍保留在本机。",
                            "知序复习", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                };
                core.ProcessFailed += delegate
                {
                    MessageBox.Show(this, "显示组件已退出，请关闭并重新打开程序。已保存的复习记录不会被清除。",
                        "知序复习", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                };
                core.Navigate(AppOrigin + "/index.html");
            }
            catch (WebView2RuntimeNotFoundException)
            {
                ShowStartupError("此电脑缺少 Microsoft Edge WebView2 Runtime。\n请安装该组件后重新打开；题库文件和复习记录不会被清除。");
            }
            catch (Exception error)
            {
                ShowStartupError("无法打开复习空间，复习记录不会被清除。\n\n" + error.Message);
            }
        }

        private static bool IsAppUri(string value)
        {
            Uri uri;
            return Uri.TryCreate(value, UriKind.Absolute, out uri) &&
                uri.Scheme == Uri.UriSchemeHttps &&
                String.Equals(uri.Host, "zhixu.local", StringComparison.OrdinalIgnoreCase) &&
                uri.IsDefaultPort && String.IsNullOrEmpty(uri.UserInfo);
        }

        private void ShowStartupError(string message)
        {
            loading.Text = "暂时无法打开复习空间";
            MessageBox.Show(this, message, "知序复习", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }

        private void OnDownloadStarting(object sender, CoreWebView2DownloadStartingEventArgs e)
        {
            string uri = e.DownloadOperation.Uri;
            if (!uri.StartsWith("blob:" + AppOrigin + "/", StringComparison.OrdinalIgnoreCase))
            {
                e.Cancel = true;
                e.Handled = true;
                return;
            }
            e.Handled = true;
            if (debugPort != 0)
            {
                string downloads = Path.Combine(profile, "TestDownloads");
                Directory.CreateDirectory(downloads);
                e.ResultFilePath = Path.Combine(downloads, Path.GetFileName(e.ResultFilePath));
                return;
            }
            // Open the modal dialog after the WebView2 callback returns.
            var deferral = e.GetDeferral();
            try
            {
                BeginInvoke(new Action(delegate
                {
                    using (deferral)
                    {
                        try
                        {
                            using (var dialog = new SaveFileDialog {
                                Title = "保存复习数据备份", Filter = "JSON 备份文件 (*.json)|*.json",
                                FileName = Path.GetFileName(e.ResultFilePath), DefaultExt = "json",
                                AddExtension = true, OverwritePrompt = true
                            })
                            {
                                if (dialog.ShowDialog(this) == DialogResult.OK) e.ResultFilePath = dialog.FileName;
                                else e.Cancel = true;
                            }
                        }
                        catch (Exception error)
                        {
                            e.Cancel = true;
                            MessageBox.Show(this, "备份文件未能保存，复习记录仍保留在本机。\n\n" + error.Message,
                                "知序复习", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                        }
                    }
                }));
            }
            catch (InvalidOperationException)
            {
                e.Cancel = true;
                deferral.Dispose();
            }
        }
    }
}
