// Domovapp.exe. Като услуга държи сървъра пуснат; отворена от човек, показва страницата в браузъра.
// Сглобява се с csc.exe от .NET Framework 4, който е част от Windows 10 и 11 (затова е на C# 5).
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Reflection;
using System.ServiceProcess;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Domovapp Server")]
[assembly: AssemblyProduct("Domovapp Server")]
[assembly: AssemblyCompany("Domovapp")]
[assembly: AssemblyCopyright("AGPL-3.0, github.com/domovapp")]

static class Place
{
	public const string Service = "Domovapp";
	public static readonly string App = AppDomain.CurrentDomain.BaseDirectory;
	public static readonly string Root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Domovapp");
	public static readonly string Settings = Path.Combine(Root, "nastroyki.txt");
	public static readonly string Data = Path.Combine(Root, "danni");
	public static readonly string Log = Path.Combine(Data, "server.log");
	public static readonly string Code = Path.Combine(Path.Combine(Root, "vhod"), "kod.txt");
	public static readonly string Node = Path.Combine(App, "node.exe");

	public static string Port()
	{
		try
		{
			Match m = Regex.Match(File.ReadAllText(Settings), @"^[ \t]*PORT[ \t]*=[ \t]*(\d+)", RegexOptions.Multiline);
			if (m.Success) return m.Groups[1].Value;
		}
		catch (IOException) { }
		catch (UnauthorizedAccessException) { }
		return "8080";
	}
}

/// Пуска node и го пуска пак, ако спре. При спиране затваря входа му, за да запише всичко.
class Keeper : ServiceBase
{
	readonly ManualResetEvent stop = new ManualResetEvent(false);
	readonly object gate = new object();
	Process node;
	Thread loop;

	public Keeper()
	{
		ServiceName = Place.Service;
		CanShutdown = true;
	}

	protected override void OnStart(string[] args)
	{
		loop = new Thread(Loop);
		loop.IsBackground = true;
		loop.Start();
	}
	protected override void OnStop() { End(); }
	protected override void OnShutdown() { End(); }

	void End()
	{
		stop.Set();
		Process p;
		lock (gate) p = node;
		if (p != null)
		{
			try
			{
				p.StandardInput.Close();
				if (!p.WaitForExit(15000)) p.Kill();
			}
			catch (InvalidOperationException) { }
			catch (IOException) { }
		}
		if (loop != null) loop.Join(5000);
	}

	void Loop()
	{
		int wait = 1;
		while (!stop.WaitOne(0))
		{
			DateTime from = DateTime.UtcNow;
			try { Once(); }
			catch (Exception e) { Write(e.ToString()); }
			if (stop.WaitOne(0)) break;
			// Веднага, а ако пада отново и отново — все по-рядко, до минута.
			wait = (DateTime.UtcNow - from).TotalMinutes > 5 ? 1 : Math.Min(wait * 2, 60);
			stop.WaitOne(wait * 1000);
		}
	}

	void Once()
	{
		try
		{
			FileInfo old = new FileInfo(Place.Log);
			if (old.Exists && old.Length > 5000000)
			{
				File.Delete(Place.Log + ".1");
				old.MoveTo(Place.Log + ".1");
			}
		}
		catch (IOException) { }
		ProcessStartInfo s = new ProcessStartInfo(Place.Node, "--disable-warning=ExperimentalWarning \"--env-file-if-exists=" + Place.Settings + "\" server\\main.ts");
		s.WorkingDirectory = Place.App;
		s.UseShellExecute = false;
		s.CreateNoWindow = true;
		s.RedirectStandardInput = s.RedirectStandardOutput = s.RedirectStandardError = true;
		s.StandardOutputEncoding = s.StandardErrorEncoding = Encoding.UTF8;
		s.EnvironmentVariables["NODE_ENV"] = "production";
		s.EnvironmentVariables["DATA_DIR"] = Place.Data;
		s.EnvironmentVariables["CODE_FILE"] = Place.Code;
		s.EnvironmentVariables["STOP_ON_STDIN"] = "1";
		using (Process p = new Process())
		{
			p.StartInfo = s;
			p.OutputDataReceived += delegate(object o, DataReceivedEventArgs e) { if (e.Data != null) Write(e.Data); };
			p.ErrorDataReceived += delegate(object o, DataReceivedEventArgs e) { if (e.Data != null) Write(e.Data); };
			lock (gate)
			{
				if (stop.WaitOne(0)) return;
				p.Start();
				node = p;
			}
			p.BeginOutputReadLine();
			p.BeginErrorReadLine();
			p.WaitForExit();
			lock (gate) node = null;
			Write("Спря с код " + p.ExitCode);
		}
	}

	void Write(string text)
	{
		lock (stop)
		{
			try { File.AppendAllText(Place.Log, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + text + Environment.NewLine, new UTF8Encoding(false)); }
			catch (IOException) { }
			catch (UnauthorizedAccessException) { }
		}
	}
}

static class Program
{
	[STAThread]
	static int Main(string[] args)
	{
		string what = args.Length > 0 ? args[0] : "";
		if (what == "usluga")
		{
			ServiceBase.Run(new Keeper());
			return 0;
		}
		Application.EnableVisualStyles();
		if (what == "proba" || what == "nastroyki" || what == "proverka") return Admin(Place.Node, "--disable-warning=ExperimentalWarning server\\host.ts " + what, false) ? 0 : 1;

		string url = Address(30);
		if (url == null && what == "")
		{
			DialogResult yes = MessageBox.Show("Domovapp Server е спрян. Да го пусна ли?", "Domovapp", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
			if (yes != DialogResult.Yes) return 1;
			if (Admin("net.exe", "start " + Place.Service, true)) url = Address(30);
		}
		if (url == null)
		{
			if (what == "") MessageBox.Show("Domovapp Server не отговаря. Причината пише в края на файла:\n" + Place.Log, "Domovapp", MessageBoxButtons.OK, MessageBoxIcon.Warning);
			return 1;
		}
		// „adres файл“ записва адреса, вместо да го отвори: за проверката в GitHub.
		if (what == "adres" && args.Length > 1) File.WriteAllText(args[1], url);
		else Process.Start(url);
		return 0;
	}

	static bool Admin(string file, string arguments, bool wait)
	{
		ProcessStartInfo s = new ProcessStartInfo(file, arguments);
		s.UseShellExecute = true;
		s.Verb = "runas";
		s.WorkingDirectory = Place.App;
		if (wait) s.WindowStyle = ProcessWindowStyle.Hidden;
		try
		{
			using (Process p = Process.Start(s))
			{
				if (wait) p.WaitForExit();
			}
			return true;
		}
		catch (System.ComponentModel.Win32Exception)
		{
			// Човекът е отказал правата.
			return false;
		}
	}

	/// Адресът за браузъра; при първото влизане е с попълнен код. null, ако сървърът не отговаря.
	static string Address(int seconds)
	{
		string home = "http://localhost:" + Place.Port();
		for (int i = 0; i <= seconds; i++)
		{
			try
			{
				using (WebClient web = new WebClient())
				{
					web.Proxy = null;
					string answer = web.DownloadString("http://127.0.0.1:" + Place.Port() + "/api/session");
					if (answer.Contains("\"setup\":true") && File.Exists(Place.Code)) return home + "/login#kod=" + File.ReadAllText(Place.Code).Trim();
					return home + "/";
				}
			}
			catch (WebException) { }
			catch (IOException) { }
			if (i < seconds) Thread.Sleep(1000);
		}
		return null;
	}
}
