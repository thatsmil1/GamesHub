using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using LibreHardwareMonitor.Hardware;

namespace GamesHubSensorBridge
{
    internal sealed class UpdateVisitor : IVisitor
    {
        public void VisitComputer(IComputer computer)
        {
            computer.Traverse(this);
        }

        public void VisitHardware(IHardware hardware)
        {
            hardware.Update();
            IHardware[] subs = hardware.SubHardware;
            if (subs != null)
            {
                for (int i = 0; i < subs.Length; i++)
                {
                    subs[i].Accept(this);
                }
            }
        }

        public void VisitSensor(ISensor sensor) { }
        public void VisitParameter(IParameter parameter) { }
    }

    internal sealed class FanChannelState
    {
        public string Id;
        public string Name;
        public string HardwareName;
        public ISensor RpmSensor;
        public ISensor ControlSensor;
        public IControl Control;
        public bool IsPump;
        public float MinPct;
        public string Mode = "auto";
        public string Preset = "balanced";
        public string Source = "max";
        public float ManualPct = 50f;
        public float AppliedPct = 0f;
        public float LastCurveTemp = 0f;
        public bool WasSoftwareSet = false;
    }

    internal sealed class CurvePoint
    {
        public float TempC;
        public float Pct;
        public CurvePoint(float t, float p) { TempC = t; Pct = p; }
    }

    internal static class Program
    {
        private const string ListenPrefix = "http://127.0.0.1:8428/";
        private const string MutexName = "Global\\GamesHubSensorBridge_v1";

        private static readonly object HwLock = new object();
        private static readonly UpdateVisitor Visitor = new UpdateVisitor();
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();

        private static readonly Dictionary<string, FanChannelState> FanChannels =
            new Dictionary<string, FanChannelState>(StringComparer.OrdinalIgnoreCase);
        private static readonly HashSet<string> EverSeenSpinning =
            new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        private static readonly Dictionary<string, CurvePoint[]> Curves =
            new Dictionary<string, CurvePoint[]>(StringComparer.OrdinalIgnoreCase)
            {
                { "silent", new CurvePoint[] { new CurvePoint(38, 25), new CurvePoint(55, 35), new CurvePoint(68, 50), new CurvePoint(78, 72), new CurvePoint(86, 100) } },
                { "balanced", new CurvePoint[] { new CurvePoint(35, 35), new CurvePoint(52, 48), new CurvePoint(65, 65), new CurvePoint(76, 82), new CurvePoint(84, 100) } },
                { "turbo", new CurvePoint[] { new CurvePoint(32, 55), new CurvePoint(48, 70), new CurvePoint(62, 85), new CurvePoint(74, 95), new CurvePoint(80, 100) } }
            };

        private static Computer _computer;
        private static HttpListener _listener;
        private static Thread _watchdogThread;
        private static volatile bool _running = true;
        private static DateTime _startUtc = DateTime.UtcNow;
        private static DateTime _lastClientUtc = DateTime.MinValue;
        private static float _lastGpuHotspotC = 0f;
        private static float _lastCpuTempC = 0f;
        private static bool _emergencyActive = false;
        private static string _emergencyReason = "";
        private static bool _isElevated = false;
        private static string _authToken = "";

        [STAThread]
        private static void Main(string[] args)
        {
            bool createdNew;
            using (Mutex mutex = new Mutex(true, MutexName, out createdNew))
            {
                if (!createdNew)
                {
                    return;
                }

                _isElevated = CheckIsAdministrator();
                _authToken = LoadOrCreateToken();

                AppDomain.CurrentDomain.ProcessExit += OnProcessExit;

                try
                {
                    _computer = new Computer();
                    _computer.IsCpuEnabled = true;
                    _computer.IsMotherboardEnabled = true;
                    _computer.IsControllerEnabled = true;
                    _computer.IsStorageEnabled = true;
                    _computer.IsMemoryEnabled = true;
                    _computer.IsNetworkEnabled = true;
                    _computer.IsGpuEnabled = false; // ADLX owns GPU RX 9070 XT exclusively
                    _computer.Open();
                    _computer.Accept(Visitor);
                    RefreshFanChannelsLocked();
                }
                catch (Exception)
                {
                    // Continue serving /health with error status if hardware access fails
                }

                _listener = new HttpListener();
                _listener.Prefixes.Add(ListenPrefix);
                try
                {
                    _listener.Start();
                }
                catch (Exception)
                {
                    Cleanup();
                    return;
                }

                _watchdogThread = new Thread(WatchdogLoop);
                _watchdogThread.IsBackground = true;
                _watchdogThread.Start();

                while (_running)
                {
                    HttpListenerContext ctx = null;
                    try
                    {
                        ctx = _listener.GetContext();
                    }
                    catch (HttpListenerException)
                    {
                        break;
                    }
                    catch (ObjectDisposedException)
                    {
                        break;
                    }
                    catch (Exception)
                    {
                        continue;
                    }

                    if (ctx != null)
                    {
                        ThreadPool.QueueUserWorkItem(delegate(object state)
                        {
                            HandleRequest((HttpListenerContext)state);
                        }, ctx);
                    }
                }

                Cleanup();
            }
        }

        private static bool CheckIsAdministrator()
        {
            try
            {
                WindowsIdentity id = WindowsIdentity.GetCurrent();
                WindowsPrincipal principal = new WindowsPrincipal(id);
                return principal.IsInRole(WindowsBuiltInRole.Administrator);
            }
            catch
            {
                return false;
            }
        }

        private static string LoadOrCreateToken()
        {
            try
            {
                string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
                string dir = Path.Combine(appData, "GamesHub");
                if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);
                string path = Path.Combine(dir, "bridge-token.txt");
                if (File.Exists(path))
                {
                    string existing = File.ReadAllText(path, Encoding.UTF8).Trim();
                    if (existing.Length >= 16) return existing;
                }
                string created = Guid.NewGuid().ToString("N");
                File.WriteAllText(path, created, Encoding.UTF8);
                return created;
            }
            catch
            {
                return "";
            }
        }

        private static void OnProcessExit(object sender, EventArgs e)
        {
            Cleanup();
        }

        private static void Cleanup()
        {
            _running = false;
            lock (HwLock)
            {
                try { RestoreAllToDefaultLocked(); } catch { }
                try { if (_computer != null) { _computer.Close(); _computer = null; } } catch { }
            }
            try { if (_listener != null && _listener.IsListening) _listener.Stop(); } catch { }
        }

        private static void WatchdogLoop()
        {
            while (_running)
            {
                Thread.Sleep(1000);
                if (!_running) break;

                bool clientActive;
                lock (HwLock)
                {
                    if (_computer == null) continue;
                    double idleSec = (_lastClientUtc == DateTime.MinValue)
                        ? 9999.0
                        : (DateTime.UtcNow - _lastClientUtc).TotalSeconds;
                    clientActive = idleSec <= 12.0;

                    if (!clientActive)
                    {
                        bool anyOverride = false;
                        foreach (KeyValuePair<string, FanChannelState> kv in FanChannels)
                        {
                            if (!string.Equals(kv.Value.Mode, "auto", StringComparison.OrdinalIgnoreCase) || kv.Value.WasSoftwareSet)
                            {
                                anyOverride = true;
                                break;
                            }
                        }
                        if (anyOverride)
                        {
                            RestoreAllToDefaultLocked();
                        }
                        continue; // 0% CPU idle when no client is polling
                    }

                    try
                    {
                        _computer.Accept(Visitor);
                        RefreshFanChannelsLocked();
                        EvaluateSafetyAndFansLocked();
                    }
                    catch { }
                }
            }
        }

        private static void HandleRequest(HttpListenerContext ctx)
        {
            HttpListenerRequest req = ctx.Request;
            HttpListenerResponse res = ctx.Response;
            try
            {
                string path = (req.Url != null ? req.Url.AbsolutePath : "/").ToLowerInvariant();
                string method = (req.HttpMethod ?? "GET").ToUpperInvariant();

                if (path == "/health")
                {
                    Dictionary<string, object> health = new Dictionary<string, object>();
                    lock (HwLock)
                    {
                        health["ok"] = true;
                        health["elevated"] = _isElevated;
                        health["fanControlCount"] = CountControllableFansLocked();
                        health["cpuTempAvailable"] = _lastCpuTempC > 0.5f;
                        health["uptimeSec"] = (int)(DateTime.UtcNow - _startUtc).TotalSeconds;
                    }
                    WriteJson(res, 200, health);
                    return;
                }

                // Token check for all control & snapshot routes
                string reqToken = req.Headers["X-GamesHub-Token"] ?? "";
                if (string.IsNullOrEmpty(_authToken) || !string.Equals(reqToken, _authToken, StringComparison.Ordinal))
                {
                    WriteJson(res, 401, Dict("ok", false, "error", "unauthorized"));
                    return;
                }

                if (path == "/snapshot" && method == "GET")
                {
                    string gpuTempStr = req.QueryString["gpuTemp"];
                    float gpuTempVal;
                    if (!string.IsNullOrEmpty(gpuTempStr) &&
                        float.TryParse(gpuTempStr, NumberStyles.Float, CultureInfo.InvariantCulture, out gpuTempVal))
                    {
                        lock (HwLock) { _lastGpuHotspotC = gpuTempVal; }
                    }

                    Dictionary<string, object> snap;
                    lock (HwLock)
                    {
                        _lastClientUtc = DateTime.UtcNow;
                        if (_computer != null)
                        {
                            _computer.Accept(Visitor);
                            RefreshFanChannelsLocked();
                            EvaluateSafetyAndFansLocked();
                        }
                        snap = BuildSnapshotLocked();
                    }
                    WriteJson(res, 200, snap);
                    return;
                }

                if (path == "/fan/set" && method == "POST")
                {
                    string body = ReadBody(req);
                    Dictionary<string, object> payload = Json.Deserialize<Dictionary<string, object>>(body);
                    if (payload == null) payload = new Dictionary<string, object>();

                    string id = GetStr(payload, "id", "all_case");
                    string mode = GetStr(payload, "mode", "auto").ToLowerInvariant();
                    string preset = GetStr(payload, "preset", "balanced").ToLowerInvariant();
                    string source = GetStr(payload, "source", "max").ToLowerInvariant();
                    float targetPct = GetFloat(payload, "targetPct", 50f);

                    List<Dictionary<string, object>> fansOut;
                    int appliedCount = 0;
                    lock (HwLock)
                    {
                        _lastClientUtc = DateTime.UtcNow;
                        if (_computer != null)
                        {
                            _computer.Accept(Visitor);
                            RefreshFanChannelsLocked();
                        }

                        if (string.Equals(id, "all_case", StringComparison.OrdinalIgnoreCase))
                        {
                            foreach (KeyValuePair<string, FanChannelState> kv in FanChannels)
                            {
                                FanChannelState ch = kv.Value;
                                if (ch.Control == null) continue;
                                // Skip pump if user didn't explicitly target it when setting manual low values, still allow safe clamp
                                ApplyFanConfigLocked(ch, mode, targetPct, preset, source);
                                appliedCount++;
                            }
                        }
                        else if (FanChannels.ContainsKey(id))
                        {
                            FanChannelState ch = FanChannels[id];
                            if (ch.Control != null)
                            {
                                ApplyFanConfigLocked(ch, mode, targetPct, preset, source);
                                appliedCount++;
                            }
                        }

                        EvaluateSafetyAndFansLocked();
                        fansOut = BuildFansListLocked();
                    }

                    Dictionary<string, object> resp = new Dictionary<string, object>();
                    resp["ok"] = appliedCount > 0;
                    resp["appliedCount"] = appliedCount;
                    resp["fans"] = fansOut;
                    WriteJson(res, 200, resp);
                    return;
                }

                if (path == "/fan/reset-all" && method == "POST")
                {
                    lock (HwLock)
                    {
                        RestoreAllToDefaultLocked();
                    }
                    WriteJson(res, 200, Dict("ok", true));
                    return;
                }

                if (path == "/shutdown" && method == "POST")
                {
                    lock (HwLock)
                    {
                        RestoreAllToDefaultLocked();
                    }
                    WriteJson(res, 200, Dict("ok", true));
                    _running = false;
                    ThreadPool.QueueUserWorkItem(delegate(object s)
                    {
                        Thread.Sleep(150);
                        Cleanup();
                        Environment.Exit(0);
                    });
                    return;
                }

                WriteJson(res, 404, Dict("ok", false, "error", "not_found"));
            }
            catch (Exception ex)
            {
                try { WriteJson(res, 500, Dict("ok", false, "error", ex.Message)); } catch { }
            }
            finally
            {
                try { res.OutputStream.Close(); } catch { }
            }
        }

        private static void ApplyFanConfigLocked(FanChannelState ch, string mode, float targetPct, string preset, string source)
        {
            if (mode != "manual" && mode != "dynamic") mode = "auto";
            if (!Curves.ContainsKey(preset)) preset = "balanced";
            if (source != "cpu" && source != "gpu") source = "max";

            ch.Mode = mode;
            ch.Preset = preset;
            ch.Source = source;
            ch.ManualPct = Clamp(targetPct, ch.MinPct, 100f);

            if (mode == "auto" && ch.Control != null && ch.WasSoftwareSet)
            {
                try { ch.Control.SetDefault(); } catch { }
                ch.WasSoftwareSet = false;
            }
        }

        private static void RestoreAllToDefaultLocked()
        {
            foreach (KeyValuePair<string, FanChannelState> kv in FanChannels)
            {
                FanChannelState ch = kv.Value;
                ch.Mode = "auto";
                if (ch.Control != null && ch.WasSoftwareSet)
                {
                    try { ch.Control.SetDefault(); } catch { }
                    ch.WasSoftwareSet = false;
                }
            }
        }

        private static int CountControllableFansLocked()
        {
            int c = 0;
            foreach (KeyValuePair<string, FanChannelState> kv in FanChannels)
            {
                if (kv.Value.Control != null) c++;
            }
            return c;
        }

        private static void RefreshFanChannelsLocked()
        {
            if (_computer == null) return;
            foreach (IHardware hw in _computer.Hardware)
            {
                ScanHardwareForFansLocked(hw);
                if (hw.SubHardware != null)
                {
                    foreach (IHardware sub in hw.SubHardware)
                    {
                        ScanHardwareForFansLocked(sub);
                    }
                }
            }
        }

        private static void ScanHardwareForFansLocked(IHardware hw)
        {
            if (hw.HardwareType != HardwareType.Motherboard &&
                hw.HardwareType != HardwareType.SuperIO &&
                hw.HardwareType != HardwareType.Cooler &&
                hw.HardwareType != HardwareType.EmbeddedController)
            {
                return;
            }

            Dictionary<string, ISensor> rpmByKey = new Dictionary<string, ISensor>(StringComparer.OrdinalIgnoreCase);
            Dictionary<string, ISensor> ctrlByKey = new Dictionary<string, ISensor>(StringComparer.OrdinalIgnoreCase);

            foreach (ISensor s in hw.Sensors)
            {
                string key = ExtractTrailingIndex(s.Identifier.ToString());
                if (string.IsNullOrEmpty(key)) key = s.Name;

                if (s.SensorType == SensorType.Fan)
                {
                    rpmByKey[key] = s;
                }
                else if (s.SensorType == SensorType.Control)
                {
                    ctrlByKey[key] = s;
                }
            }

            HashSet<string> allKeys = new HashSet<string>(rpmByKey.Keys, StringComparer.OrdinalIgnoreCase);
            allKeys.UnionWith(ctrlByKey.Keys);

            foreach (string key in allKeys)
            {
                ISensor rpmSensor = rpmByKey.ContainsKey(key) ? rpmByKey[key] : null;
                ISensor ctrlSensor = ctrlByKey.ContainsKey(key) ? ctrlByKey[key] : null;
                string id = hw.Identifier.ToString() + "/fan/" + key;

                FanChannelState ch;
                if (!FanChannels.TryGetValue(id, out ch))
                {
                    string displayName = rpmSensor != null ? rpmSensor.Name : (ctrlSensor != null ? ctrlSensor.Name : ("Fan " + key));
                    bool isPump = Regex.IsMatch(displayName, "pump|aio", RegexOptions.IgnoreCase);
                    ch = new FanChannelState();
                    ch.Id = id;
                    ch.Name = displayName;
                    ch.HardwareName = hw.Name;
                    ch.IsPump = isPump;
                    ch.MinPct = isPump ? 50f : 20f;
                    FanChannels[id] = ch;
                }

                ch.RpmSensor = rpmSensor;
                ch.ControlSensor = ctrlSensor;
                ch.Control = ctrlSensor != null ? ctrlSensor.Control : null;

                if (rpmSensor != null && rpmSensor.Value.HasValue && rpmSensor.Value.Value > 50f)
                {
                    EverSeenSpinning.Add(id);
                }
            }
        }

        private static string ExtractTrailingIndex(string identifier)
        {
            Match m = Regex.Match(identifier ?? "", @"(\d+)\s*$");
            return m.Success ? m.Groups[1].Value : "";
        }

        private static void EvaluateSafetyAndFansLocked()
        {
            float cpuTemp = ReadCurrentCpuTempLocked();
            _lastCpuTempC = cpuTemp;
            float gpuHot = _lastGpuHotspotC;

            if (cpuTemp >= 88f || gpuHot >= 90f)
            {
                _emergencyActive = true;
                if (cpuTemp >= 88f && gpuHot >= 90f)
                    _emergencyReason = "CPU & GPU HOT";
                else if (cpuTemp >= 88f)
                    _emergencyReason = "CPU " + Math.Round(cpuTemp) + "°C";
                else
                    _emergencyReason = "GPU " + Math.Round(gpuHot) + "°C";
            }
            else if (_emergencyActive && cpuTemp < 80f && gpuHot < 82f)
            {
                _emergencyActive = false;
                _emergencyReason = "";
            }

            foreach (KeyValuePair<string, FanChannelState> kv in FanChannels)
            {
                FanChannelState ch = kv.Value;
                if (ch.Control == null) continue;

                if (ch.Mode == "auto")
                {
                    if (ch.WasSoftwareSet)
                    {
                        try { ch.Control.SetDefault(); } catch { }
                        ch.WasSoftwareSet = false;
                    }
                    continue;
                }

                float target = ch.ManualPct;
                if (ch.Mode == "dynamic")
                {
                    float refTemp = cpuTemp;
                    if (ch.Source == "gpu") refTemp = Math.Max(20f, gpuHot - 8f);
                    else if (ch.Source == "max") refTemp = Math.Max(cpuTemp, gpuHot - 8f);

                    if (Math.Abs(refTemp - ch.LastCurveTemp) >= 2.0f || !ch.WasSoftwareSet)
                    {
                        ch.LastCurveTemp = refTemp;
                    }
                    target = InterpolateCurve(ch.Preset, ch.LastCurveTemp);
                    target = Clamp(target, ch.MinPct, 100f);

                    if (ch.WasSoftwareSet)
                    {
                        float delta = target - ch.AppliedPct;
                        if (delta > 8f) target = ch.AppliedPct + 8f;
                        else if (delta < -3f) target = ch.AppliedPct - 3f;
                    }
                }
                else
                {
                    target = Clamp(ch.ManualPct, ch.MinPct, 100f);
                }

                if (_emergencyActive)
                {
                    float floor = (cpuTemp >= 93f || gpuHot >= 95f) ? 100f : 88f;
                    if (target < floor) target = floor;
                }

                ch.AppliedPct = (float)Math.Round(Clamp(target, ch.MinPct, 100f));
                try
                {
                    ch.Control.SetSoftware(ch.AppliedPct);
                    ch.WasSoftwareSet = true;
                }
                catch { }
            }
        }

        private static float InterpolateCurve(string preset, float tempC)
        {
            CurvePoint[] pts = Curves.ContainsKey(preset) ? Curves[preset] : Curves["balanced"];
            if (tempC <= pts[0].TempC) return pts[0].Pct;
            for (int i = 1; i < pts.Length; i++)
            {
                if (tempC <= pts[i].TempC)
                {
                    float t0 = pts[i - 1].TempC;
                    float t1 = pts[i].TempC;
                    float p0 = pts[i - 1].Pct;
                    float p1 = pts[i].Pct;
                    float ratio = (t1 - t0) > 0.01f ? (tempC - t0) / (t1 - t0) : 1f;
                    return p0 + ratio * (p1 - p0);
                }
            }
            return pts[pts.Length - 1].Pct;
        }

        private static float ReadCurrentCpuTempLocked()
        {
            if (_computer == null) return 0f;
            float best = 0f;
            float maxTemp = 0f;
            foreach (IHardware hw in _computer.Hardware)
            {
                if (hw.HardwareType != HardwareType.Cpu) continue;
                foreach (ISensor s in hw.Sensors)
                {
                    if (s.SensorType != SensorType.Temperature || !s.Value.HasValue) continue;
                    float v = s.Value.Value;
                    if (v <= 5f || v > 125f) continue;
                    if (v > maxTemp) maxTemp = v;
                    if (s.Name.IndexOf("Tctl", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        s.Name.IndexOf("Package", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        best = v;
                    }
                }
            }
            return best > 0f ? best : maxTemp;
        }

        private static Dictionary<string, object> BuildSnapshotLocked()
        {
            Dictionary<string, object> root = new Dictionary<string, object>();
            Dictionary<string, object> cpu = new Dictionary<string, object>();
            Dictionary<string, object> mobo = new Dictionary<string, object>();
            List<Dictionary<string, object>> moboTemps = new List<Dictionary<string, object>>();
            List<Dictionary<string, object>> storage = new List<Dictionary<string, object>>();
            double dlBytes = 0, ulBytes = 0;

            cpu["name"] = "";
            cpu["tempC"] = null;
            cpu["powerW"] = null;
            cpu["coreClockMHz"] = null;
            cpu["voltageV"] = null;
            cpu["loadPct"] = null;

            mobo["name"] = "";
            mobo["superIoName"] = "";

            if (_computer != null)
            {
                foreach (IHardware hw in _computer.Hardware)
                {
                    if (hw.HardwareType == HardwareType.Cpu)
                    {
                        cpu["name"] = hw.Name;
                        float clkSum = 0; int clkCnt = 0;
                        float tempBest = 0, tempMax = 0;
                        float powerPkg = 0;
                        float voltBest = 0;
                        float loadTotal = 0; bool hasLoad = false;

                        foreach (ISensor s in hw.Sensors)
                        {
                            if (!s.Value.HasValue) continue;
                            float v = s.Value.Value;
                            if (s.SensorType == SensorType.Temperature && v > 5f && v < 125f)
                            {
                                if (v > tempMax) tempMax = v;
                                if (s.Name.IndexOf("Tctl", StringComparison.OrdinalIgnoreCase) >= 0 ||
                                    s.Name.IndexOf("Package", StringComparison.OrdinalIgnoreCase) >= 0)
                                    tempBest = v;
                            }
                            else if (s.SensorType == SensorType.Power && s.Name.IndexOf("Package", StringComparison.OrdinalIgnoreCase) >= 0)
                            {
                                powerPkg = v;
                            }
                            else if (s.SensorType == SensorType.Clock && s.Name.IndexOf("Core #", StringComparison.OrdinalIgnoreCase) >= 0 && v > 100f)
                            {
                                clkSum += v; clkCnt++;
                            }
                            else if (s.SensorType == SensorType.Voltage &&
                                (s.Name.IndexOf("SVI", StringComparison.OrdinalIgnoreCase) >= 0 ||
                                 s.Name.IndexOf("Core", StringComparison.OrdinalIgnoreCase) >= 0) && v > 0.3f && v < 2.0f)
                            {
                                if (voltBest == 0f || s.Name.IndexOf("Core", StringComparison.OrdinalIgnoreCase) >= 0) voltBest = v;
                            }
                            else if (s.SensorType == SensorType.Load && s.Name.IndexOf("Total", StringComparison.OrdinalIgnoreCase) >= 0)
                            {
                                loadTotal = v; hasLoad = true;
                            }
                        }

                        float cTemp = tempBest > 0f ? tempBest : tempMax;
                        if (cTemp > 0f) cpu["tempC"] = Math.Round(cTemp, 1);
                        if (powerPkg > 0f) cpu["powerW"] = Math.Round(powerPkg, 1);
                        if (clkCnt > 0) cpu["coreClockMHz"] = (int)Math.Round(clkSum / clkCnt);
                        if (voltBest > 0f) cpu["voltageV"] = Math.Round(voltBest, 3);
                        if (hasLoad) cpu["loadPct"] = (int)Math.Round(loadTotal);
                    }
                    else if (hw.HardwareType == HardwareType.Motherboard)
                    {
                        mobo["name"] = hw.Name;
                        if (hw.SubHardware != null)
                        {
                            foreach (IHardware sub in hw.SubHardware)
                            {
                                if (string.IsNullOrEmpty((string)mobo["superIoName"])) mobo["superIoName"] = sub.Name;
                                foreach (ISensor s in sub.Sensors)
                                {
                                    if (s.SensorType == SensorType.Temperature && s.Value.HasValue &&
                                        s.Value.Value > 5f && s.Value.Value < 120f && moboTemps.Count < 6)
                                    {
                                        moboTemps.Add(Dict("id", s.Identifier.ToString(), "name", s.Name, "valueC", Math.Round(s.Value.Value, 1)));
                                    }
                                }
                            }
                        }
                    }
                    else if (hw.HardwareType == HardwareType.Storage)
                    {
                        object sTemp = null;
                        object sUsed = null;
                        foreach (ISensor s in hw.Sensors)
                        {
                            if (!s.Value.HasValue) continue;
                            if (s.SensorType == SensorType.Temperature && sTemp == null && s.Value.Value > 5f && s.Value.Value < 110f)
                                sTemp = Math.Round(s.Value.Value, 1);
                            else if (s.SensorType == SensorType.Load && s.Name.IndexOf("Used", StringComparison.OrdinalIgnoreCase) >= 0)
                                sUsed = Math.Round(s.Value.Value, 0);
                        }
                        if (sTemp != null || sUsed != null)
                        {
                            storage.Add(Dict("name", hw.Name, "tempC", sTemp, "usedPct", sUsed));
                        }
                    }
                    else if (hw.HardwareType == HardwareType.Network)
                    {
                        foreach (ISensor s in hw.Sensors)
                        {
                            if (s.SensorType != SensorType.Throughput || !s.Value.HasValue) continue;
                            if (s.Name.IndexOf("Download", StringComparison.OrdinalIgnoreCase) >= 0) dlBytes += s.Value.Value;
                            else if (s.Name.IndexOf("Upload", StringComparison.OrdinalIgnoreCase) >= 0) ulBytes += s.Value.Value;
                        }
                    }
                }
            }

            mobo["temps"] = moboTemps;
            root["cpu"] = cpu;
            root["motherboard"] = mobo;
            root["storage"] = storage;
            root["network"] = Dict(
                "downloadKBps", Math.Round(dlBytes / 1024.0, 1),
                "uploadKBps", Math.Round(ulBytes / 1024.0, 1)
            );
            root["fans"] = BuildFansListLocked();
            root["safety"] = Dict(
                "emergencyActive", _emergencyActive,
                "reason", _emergencyReason,
                "cpuTempC", Math.Round(_lastCpuTempC, 1),
                "gpuHotspotC", Math.Round(_lastGpuHotspotC, 1)
            );
            root["meta"] = Dict(
                "elevated", _isElevated,
                "uptimeSec", (int)(DateTime.UtcNow - _startUtc).TotalSeconds,
                "active", true,
                "fanControlCount", CountControllableFansLocked()
            );
            return root;
        }

        private static List<Dictionary<string, object>> BuildFansListLocked()
        {
            List<Dictionary<string, object>> list = new List<Dictionary<string, object>>();
            bool anySpinning = EverSeenSpinning.Count > 0;
            int fallbackAdded = 0;

            foreach (KeyValuePair<string, FanChannelState> kv in FanChannels)
            {
                FanChannelState ch = kv.Value;
                int rpm = (ch.RpmSensor != null && ch.RpmSensor.Value.HasValue) ? (int)Math.Round(ch.RpmSensor.Value.Value) : 0;
                int pct = (ch.ControlSensor != null && ch.ControlSensor.Value.HasValue) ? (int)Math.Round(ch.ControlSensor.Value.Value) : 0;
                bool include = (rpm > 0) || EverSeenSpinning.Contains(ch.Id) || (ch.Mode != "auto");
                if (!include && !anySpinning && ch.Control != null && fallbackAdded < 4)
                {
                    include = true;
                    fallbackAdded++;
                }
                if (!include) continue;

                Dictionary<string, object> item = new Dictionary<string, object>();
                item["id"] = ch.Id;
                item["name"] = ch.Name;
                item["hardware"] = ch.HardwareName;
                item["rpm"] = rpm;
                item["pct"] = pct;
                item["controllable"] = ch.Control != null;
                item["isPump"] = ch.IsPump;
                item["minPct"] = (int)ch.MinPct;
                item["mode"] = ch.Mode;
                item["preset"] = ch.Preset;
                item["source"] = ch.Source;
                item["targetPct"] = (int)Math.Round(ch.ManualPct);
                item["appliedPct"] = (int)Math.Round(ch.AppliedPct);
                list.Add(item);
            }
            return list;
        }

        private static float Clamp(float v, float min, float max)
        {
            if (v < min) return min;
            if (v > max) return max;
            return v;
        }

        private static string ReadBody(HttpListenerRequest req)
        {
            if (req.InputStream == null) return "";
            using (StreamReader sr = new StreamReader(req.InputStream, req.ContentEncoding ?? Encoding.UTF8))
            {
                return sr.ReadToEnd();
            }
        }

        private static void WriteJson(HttpListenerResponse res, int statusCode, object obj)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(Json.Serialize(obj));
            res.StatusCode = statusCode;
            res.ContentType = "application/json; charset=utf-8";
            res.ContentLength64 = bytes.Length;
            res.OutputStream.Write(bytes, 0, bytes.Length);
        }

        private static Dictionary<string, object> Dict(params object[] kv)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            for (int i = 0; i + 1 < kv.Length; i += 2)
            {
                d[kv[i].ToString()] = kv[i + 1];
            }
            return d;
        }

        private static string GetStr(Dictionary<string, object> d, string key, string fallback)
        {
            object v;
            if (d.TryGetValue(key, out v) && v != null) return v.ToString();
            return fallback;
        }

        private static float GetFloat(Dictionary<string, object> d, string key, float fallback)
        {
            object v;
            if (d.TryGetValue(key, out v) && v != null)
            {
                float f;
                if (float.TryParse(v.ToString(), NumberStyles.Float, CultureInfo.InvariantCulture, out f))
                    return f;
            }
            return fallback;
        }
    }
}
