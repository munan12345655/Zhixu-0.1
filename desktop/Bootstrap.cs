using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("知序复习")]
[assembly: AssemblyDescription("知序个人复习空间")]
[assembly: AssemblyCompany("知序")]
[assembly: AssemblyProduct("知序复习")]
[assembly: AssemblyVersion("1.0.1.0")]
[assembly: AssemblyFileVersion("1.0.1.0")]

namespace ZhixuDesktop
{
    internal static class Bootstrap
    {
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindow(string className, string title);
        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr window);
        [DllImport("user32.dll")]
        private static extern bool ShowWindowAsync(IntPtr window, int command);

        [STAThread]
        private static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            string discriminator = "Main";
            for (int i = 0; i < args.Length - 1; i++)
                if (args[i] == "--verify-profile") discriminator = HashText(Path.GetFullPath(args[i + 1]));
            bool ownsMutex;
            using (var instance = new Mutex(true, @"Local\ZhixuStudy." + discriminator, out ownsMutex))
            {
                if (!ownsMutex)
                {
                    IntPtr window = FindWindow(null, "知序 · 复习空间");
                    if (window != IntPtr.Zero)
                    {
                        ShowWindowAsync(window, 9);
                        SetForegroundWindow(window);
                    }
                    return;
                }
                try
                {
                    string payload = PreparePayload();
                    Environment.SetEnvironmentVariable("ZHIXU_APP_PAYLOAD", payload);
                    AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs request)
                    {
                        string name = new AssemblyName(request.Name).Name;
                        if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms") return null;
                        return Assembly.LoadFrom(Path.Combine(payload, name + ".dll"));
                    };
                    Assembly host = Assembly.LoadFrom(Path.Combine(payload, "Zhixu.Host.dll"));
                    host.GetType("ZhixuDesktop.DesktopEntry", true).GetMethod("Run").Invoke(null, new object[] { args, payload });
                }
                catch (Exception error)
                {
                    Exception cause = error is TargetInvocationException && error.InnerException != null ? error.InnerException : error;
                    MessageBox.Show("程序未能启动，原有复习记录不会被清除。\n\n" + cause.Message,
                        "知序复习", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                finally { instance.ReleaseMutex(); }
            }
        }

        private static string HashText(string text)
        {
            using (var hash = SHA256.Create())
                return BitConverter.ToString(hash.ComputeHash(System.Text.Encoding.UTF8.GetBytes(text))).Replace("-", "").Substring(0, 20);
        }

        private static string PreparePayload()
        {
            Assembly executable = Assembly.GetExecutingAssembly();
            using (Stream resource = executable.GetManifestResourceStream("Zhixu.Payload.zip"))
            {
                if (resource == null) throw new InvalidDataException("程序资源不完整，请重新获取完整的 EXE。");
                string hash;
                using (var sha = SHA256.Create()) hash = BitConverter.ToString(sha.ComputeHash(resource)).Replace("-", "").ToLowerInvariant();
                resource.Position = 0;
                string root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ZhixuStudy", "App");
                string destination = Path.Combine(root, hash.Substring(0, 24));
                using (var extractionLock = new Mutex(false, @"Local\ZhixuStudy.Extract." + hash.Substring(0, 24)))
                {
                    if (!extractionLock.WaitOne(TimeSpan.FromSeconds(30))) throw new IOException("另一个程序正在准备资源，请稍后重试。");
                    try
                    {
                        if (File.Exists(Path.Combine(destination, ".ready")) &&
                            File.ReadAllText(Path.Combine(destination, ".ready")) == hash &&
                            File.Exists(Path.Combine(destination, "Zhixu.Host.dll")) &&
                            File.Exists(Path.Combine(destination, "web", "index.html")))
                            return destination;
                        Directory.CreateDirectory(destination);
                        string prefix = Path.GetFullPath(destination) + Path.DirectorySeparatorChar;
                        using (var archive = new ZipArchive(resource, ZipArchiveMode.Read, true))
                        {
                            foreach (ZipArchiveEntry entry in archive.Entries)
                            {
                                string path = Path.GetFullPath(Path.Combine(destination, entry.FullName));
                                if (!path.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                                    throw new InvalidDataException("程序资源路径无效。");
                                if (entry.Name.Length == 0) { Directory.CreateDirectory(path); continue; }
                                Directory.CreateDirectory(Path.GetDirectoryName(path));
                                using (Stream input = entry.Open())
                                using (var output = new FileStream(path, FileMode.Create, FileAccess.Write, FileShare.None))
                                    input.CopyTo(output);
                            }
                        }
                        File.WriteAllText(Path.Combine(destination, ".ready"), hash);
                    }
                    finally { extractionLock.ReleaseMutex(); }
                }
                return destination;
            }
        }
    }
}
