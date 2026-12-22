using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;

namespace GamesHubAudioHelper
{
    internal static class Native
    {
        [DllImport("ole32.dll")]
        public static extern int PropVariantClear(ref PROPVARIANT pvar);

        [DllImport("user32.dll")]
        public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

        public const uint KEYEVENTF_KEYUP = 0x0002;
        public const byte VK_MEDIA_NEXT_TRACK = 0xB0;
        public const byte VK_MEDIA_PREV_TRACK = 0xB1;
        public const byte VK_MEDIA_PLAY_PAUSE = 0xB3;
    }

    internal enum EDataFlow { eRender = 0, eCapture = 1, eAll = 2 }
    internal enum ERole { eConsole = 0, eMultimedia = 1, eCommunications = 2 }

    [StructLayout(LayoutKind.Sequential)]
    internal struct PROPERTYKEY
    {
        public Guid fmtid;
        public uint pid;
    }

    [StructLayout(LayoutKind.Sequential)]
    internal struct PROPVARIANT
    {
        public ushort vt;
        public ushort r1, r2, r3;
        public IntPtr ptrVal;
        public IntPtr extra;
    }

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    internal class MMDeviceEnumeratorCom { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDeviceEnumerator
    {
        int EnumAudioEndpoints(EDataFlow flow, int stateMask, out IMMDeviceCollection devices);
        int GetDefaultAudioEndpoint(EDataFlow flow, ERole role, out IMMDevice device);
        int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice device);
        int RegisterEndpointNotificationCallback(IntPtr client);
        int UnregisterEndpointNotificationCallback(IntPtr client);
    }

    [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDeviceCollection
    {
        int GetCount(out uint count);
        int Item(uint index, out IMMDevice device);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDevice
    {
        int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
        int OpenPropertyStore(int access, out IPropertyStore props);
        int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
        int GetState(out int state);
    }

    [ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IPropertyStore
    {
        int GetCount(out uint count);
        int GetAt(uint index, out PROPERTYKEY key);
        int GetValue(ref PROPERTYKEY key, out PROPVARIANT value);
        int SetValue(ref PROPERTYKEY key, ref PROPVARIANT value);
        int Commit();
    }

    [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioEndpointVolume
    {
        int RegisterControlChangeNotify(IntPtr notify);
        int UnregisterControlChangeNotify(IntPtr notify);
        int GetChannelCount(out uint count);
        int SetMasterVolumeLevel(float levelDb, ref Guid ctx);
        int SetMasterVolumeLevelScalar(float level, ref Guid ctx);
        int GetMasterVolumeLevel(out float levelDb);
        int GetMasterVolumeLevelScalar(out float level);
        int SetChannelVolumeLevel(uint ch, float levelDb, ref Guid ctx);
        int SetChannelVolumeLevelScalar(uint ch, float level, ref Guid ctx);
        int GetChannelVolumeLevel(uint ch, out float levelDb);
        int GetChannelVolumeLevelScalar(uint ch, out float level);
        int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
        int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }

    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioSessionManager2
    {
        int GetAudioSessionControl(IntPtr guid, uint flags, IntPtr ctrl);
        int GetSimpleAudioVolume(IntPtr guid, uint flags, IntPtr vol);
        int GetSessionEnumerator(out IAudioSessionEnumerator enumerator);
    }

    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioSessionEnumerator
    {
        int GetCount(out int count);
        int GetSession(int index, out IAudioSessionControl2 control);
    }

    [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioSessionControl2
    {
        // IAudioSessionControl base (9 methods)
        int GetState(out int state);
        int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string name, ref Guid ctx);
        int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string path);
        int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string path, ref Guid ctx);
        int GetGroupingParam(out Guid param);
        int SetGroupingParam(ref Guid param, ref Guid ctx);
        int RegisterAudioSessionNotification(IntPtr client);
        int UnregisterAudioSessionNotification(IntPtr client);
        // IAudioSessionControl2
        int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        int GetProcessId(out uint pid);
        int IsSystemSoundsSession();
        int SetDuckingPreference([MarshalAs(UnmanagedType.Bool)] bool optOut);
    }

    [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ISimpleAudioVolume
    {
        int SetMasterVolume(float level, ref Guid ctx);
        int GetMasterVolume(out float level);
        int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
        int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }

    [ComImport, Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")]
    internal class PolicyConfigCom { }

    [ComImport, Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IPolicyConfig
    {
        int GetMixFormat(string id, IntPtr fmt);
        int GetDeviceFormat(string id, int def, IntPtr fmt);
        int ResetDeviceFormat(string id);
        int SetDeviceFormat(string id, IntPtr epFmt, IntPtr mixFmt);
        int GetProcessingPeriod(string id, int def, IntPtr defP, IntPtr minP);
        int SetProcessingPeriod(string id, IntPtr period);
        int GetShareMode(string id, IntPtr mode);
        int SetShareMode(string id, IntPtr mode);
        int GetPropertyValue(string id, int store, IntPtr key, IntPtr val);
        int SetPropertyValue(string id, int store, IntPtr key, IntPtr val);
        int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, ERole role);
        int SetEndpointVisibility(string id, int visible);
    }

    internal static class Program
    {
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
        private static readonly Guid IidEndpointVol = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
        private static readonly Guid IidSessionMgr = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
        private static readonly PROPERTYKEY PkeyFriendly = new PROPERTYKEY { fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), pid = 14 };
        private static readonly PROPERTYKEY PkeyDesc = new PROPERTYKEY { fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), pid = 2 };

        [STAThread]
        private static void Main()
        {
            Console.InputEncoding = Encoding.UTF8;
            Console.OutputEncoding = Encoding.UTF8;

            IMMDeviceEnumerator enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorCom();
            string line;
            while ((line = Console.ReadLine()) != null)
            {
                if (string.IsNullOrWhiteSpace(line)) continue;
                int id = 0;
                try
                {
                    Dictionary<string, object> req = Json.Deserialize<Dictionary<string, object>>(line);
                    if (req == null) continue;
                    id = GetInt(req, "id", 0);
                    string cmd = GetStr(req, "cmd", "");

                    if (cmd == "quit")
                    {
                        WriteResp(id, true, null);
                        break;
                    }
                    if (cmd == "state")
                    {
                        WriteResp(id, true, BuildState(enumerator));
                    }
                    else if (cmd == "setEndpointVolume")
                    {
                        EDataFlow flow = GetStr(req, "flow", "render") == "capture" ? EDataFlow.eCapture : EDataFlow.eRender;
                        string devId = GetStr(req, "deviceId", "");
                        float pct = Math.Max(0f, Math.Min(100f, GetFloat(req, "volumePct", 50f)));
                        IMMDevice dev = ResolveDevice(enumerator, flow, devId);
                        if (dev == null) { WriteErr(id, "device_not_found"); continue; }
                        IAudioEndpointVolume vol = GetEndpointVol(dev);
                        Guid ctx = Guid.Empty;
                        vol.SetMasterVolumeLevelScalar(pct / 100f, ref ctx);
                        WriteResp(id, true, Dict("volumePct", (int)Math.Round(pct)));
                    }
                    else if (cmd == "setEndpointMute")
                    {
                        EDataFlow flow = GetStr(req, "flow", "render") == "capture" ? EDataFlow.eCapture : EDataFlow.eRender;
                        string devId = GetStr(req, "deviceId", "");
                        bool muted = GetBool(req, "muted", false);
                        IMMDevice dev = ResolveDevice(enumerator, flow, devId);
                        if (dev == null) { WriteErr(id, "device_not_found"); continue; }
                        IAudioEndpointVolume vol = GetEndpointVol(dev);
                        Guid ctx = Guid.Empty;
                        vol.SetMute(muted, ref ctx);
                        WriteResp(id, true, Dict("muted", muted));
                    }
                    else if (cmd == "setDefaultDevice")
                    {
                        string devId = GetStr(req, "deviceId", "");
                        if (string.IsNullOrEmpty(devId)) { WriteErr(id, "missing_id"); continue; }
                        IPolicyConfig pc = (IPolicyConfig)new PolicyConfigCom();
                        pc.SetDefaultEndpoint(devId, ERole.eConsole);
                        pc.SetDefaultEndpoint(devId, ERole.eMultimedia);
                        pc.SetDefaultEndpoint(devId, ERole.eCommunications);
                        WriteResp(id, true, Dict("deviceId", devId));
                    }
                    else if (cmd == "setSessionVolume")
                    {
                        int pid = GetInt(req, "pid", 0);
                        float pct = Math.Max(0f, Math.Min(100f, GetFloat(req, "volumePct", 100f)));
                        bool hit = UpdateSession(enumerator, pid, true, pct / 100f, false);
                        WriteResp(id, hit, Dict("pid", pid, "volumePct", (int)Math.Round(pct)));
                    }
                    else if (cmd == "setSessionMute")
                    {
                        int pid = GetInt(req, "pid", 0);
                        bool muted = GetBool(req, "muted", false);
                        bool hit = UpdateSession(enumerator, pid, false, 0f, muted);
                        WriteResp(id, hit, Dict("pid", pid, "muted", muted));
                    }
                    else if (cmd == "mediaKey")
                    {
                        string key = GetStr(req, "key", "");
                        byte vk = 0;
                        if (key == "play_pause") vk = Native.VK_MEDIA_PLAY_PAUSE;
                        else if (key == "next") vk = Native.VK_MEDIA_NEXT_TRACK;
                        else if (key == "prev") vk = Native.VK_MEDIA_PREV_TRACK;
                        if (vk != 0)
                        {
                            Native.keybd_event(vk, 0, 0, UIntPtr.Zero);
                            Native.keybd_event(vk, 0, Native.KEYEVENTF_KEYUP, UIntPtr.Zero);
                            WriteResp(id, true, Dict("key", key));
                        }
                        else WriteErr(id, "bad_key");
                    }
                    else
                    {
                        WriteErr(id, "unknown_cmd");
                    }
                }
                catch (Exception ex)
                {
                    WriteErr(id, ex.Message);
                }
            }
        }

        private static Dictionary<string, object> BuildState(IMMDeviceEnumerator enumerator)
        {
            List<Dictionary<string, object>> outputs = ListEndpoints(enumerator, EDataFlow.eRender);
            List<Dictionary<string, object>> inputs = ListEndpoints(enumerator, EDataFlow.eCapture);
            object defOut = null;
            object defIn = null;
            foreach (Dictionary<string, object> o in outputs) if ((bool)o["isDefault"]) defOut = o;
            foreach (Dictionary<string, object> i in inputs) if ((bool)i["isDefault"]) defIn = i;
            List<Dictionary<string, object>> sessions = ListSessions(enumerator);
            return Dict("outputs", outputs, "inputs", inputs, "defaultOutput", defOut, "defaultInput", defIn, "sessions", sessions);
        }

        private static List<Dictionary<string, object>> ListEndpoints(IMMDeviceEnumerator enumerator, EDataFlow flow)
        {
            List<Dictionary<string, object>> list = new List<Dictionary<string, object>>();
            string defId = "";
            try
            {
                IMMDevice defDev;
                if (enumerator.GetDefaultAudioEndpoint(flow, ERole.eMultimedia, out defDev) == 0 && defDev != null)
                {
                    defDev.GetId(out defId);
                }
            }
            catch { }

            IMMDeviceCollection col;
            if (enumerator.EnumAudioEndpoints(flow, 1, out col) != 0 || col == null) return list;
            uint count = 0;
            col.GetCount(out count);
            for (uint idx = 0; idx < count; idx++)
            {
                try
                {
                    IMMDevice dev;
                    if (col.Item(idx, out dev) != 0 || dev == null) continue;
                    string devId;
                    dev.GetId(out devId);
                    string name = GetDeviceName(dev);
                    IAudioEndpointVolume vol = GetEndpointVol(dev);
                    float scalar = 0f;
                    bool muted = false;
                    vol.GetMasterVolumeLevelScalar(out scalar);
                    vol.GetMute(out muted);
                    list.Add(Dict(
                        "id", devId,
                        "name", name,
                        "isDefault", string.Equals(devId, defId, StringComparison.OrdinalIgnoreCase),
                        "volumePct", (int)Math.Round(scalar * 100f),
                        "muted", muted
                    ));
                }
                catch { }
            }
            return list;
        }

        private static List<Dictionary<string, object>> ListSessions(IMMDeviceEnumerator enumerator)
        {
            List<Dictionary<string, object>> list = new List<Dictionary<string, object>>();
            HashSet<uint> seen = new HashSet<uint>();
            try
            {
                IMMDevice defOut;
                if (enumerator.GetDefaultAudioEndpoint(EDataFlow.eRender, ERole.eMultimedia, out defOut) != 0 || defOut == null)
                    return list;
                object mgrObj;
                Guid iid = IidSessionMgr;
                defOut.Activate(ref iid, 23, IntPtr.Zero, out mgrObj);
                IAudioSessionManager2 mgr = (IAudioSessionManager2)mgrObj;
                IAudioSessionEnumerator en;
                mgr.GetSessionEnumerator(out en);
                int count = 0;
                en.GetCount(out count);
                for (int i = 0; i < count; i++)
                {
                    try
                    {
                        IAudioSessionControl2 ctrl;
                        if (en.GetSession(i, out ctrl) != 0 || ctrl == null) continue;
                        if (ctrl.IsSystemSoundsSession() == 0) continue;
                        uint pid = 0;
                        ctrl.GetProcessId(out pid);
                        if (pid == 0 || seen.Contains(pid)) continue;
                        int state = 0;
                        ctrl.GetState(out state);
                        string pName = "";
                        try { pName = Process.GetProcessById((int)pid).ProcessName; } catch { continue; }
                        if (string.IsNullOrEmpty(pName)) continue;

                        ISimpleAudioVolume sv = (ISimpleAudioVolume)ctrl;
                        float vol = 1f;
                        bool muted = false;
                        sv.GetMasterVolume(out vol);
                        sv.GetMute(out muted);
                        seen.Add(pid);
                        list.Add(Dict(
                            "pid", (int)pid,
                            "name", pName,
                            "volumePct", (int)Math.Round(vol * 100f),
                            "muted", muted,
                            "state", state
                        ));
                    }
                    catch { }
                }
            }
            catch { }
            return list;
        }

        private static bool UpdateSession(IMMDeviceEnumerator enumerator, int targetPid, bool setVol, float scalar, bool mute)
        {
            bool found = false;
            try
            {
                IMMDevice defOut;
                if (enumerator.GetDefaultAudioEndpoint(EDataFlow.eRender, ERole.eMultimedia, out defOut) != 0 || defOut == null)
                    return false;
                object mgrObj;
                Guid iid = IidSessionMgr;
                defOut.Activate(ref iid, 23, IntPtr.Zero, out mgrObj);
                IAudioSessionManager2 mgr = (IAudioSessionManager2)mgrObj;
                IAudioSessionEnumerator en;
                mgr.GetSessionEnumerator(out en);
                int count = 0;
                en.GetCount(out count);
                for (int i = 0; i < count; i++)
                {
                    try
                    {
                        IAudioSessionControl2 ctrl;
                        if (en.GetSession(i, out ctrl) != 0 || ctrl == null) continue;
                        uint pid = 0;
                        ctrl.GetProcessId(out pid);
                        if ((int)pid != targetPid) continue;
                        ISimpleAudioVolume sv = (ISimpleAudioVolume)ctrl;
                        Guid ctx = Guid.Empty;
                        if (setVol) sv.SetMasterVolume(scalar, ref ctx);
                        else sv.SetMute(mute, ref ctx);
                        found = true;
                    }
                    catch { }
                }
            }
            catch { }
            return found;
        }

        private static IMMDevice ResolveDevice(IMMDeviceEnumerator enumerator, EDataFlow flow, string devId)
        {
            IMMDevice dev = null;
            if (!string.IsNullOrEmpty(devId))
            {
                enumerator.GetDevice(devId, out dev);
                return dev;
            }
            enumerator.GetDefaultAudioEndpoint(flow, ERole.eMultimedia, out dev);
            return dev;
        }

        private static IAudioEndpointVolume GetEndpointVol(IMMDevice dev)
        {
            object obj;
            Guid iid = IidEndpointVol;
            dev.Activate(ref iid, 23, IntPtr.Zero, out obj);
            return (IAudioEndpointVolume)obj;
        }

        private static string GetDeviceName(IMMDevice dev)
        {
            try
            {
                IPropertyStore ps;
                dev.OpenPropertyStore(0, out ps);
                PROPVARIANT pv;
                PROPERTYKEY k = PkeyFriendly;
                if (ps.GetValue(ref k, out pv) == 0 && pv.vt == 31 && pv.ptrVal != IntPtr.Zero)
                {
                    string s = Marshal.PtrToStringUni(pv.ptrVal);
                    Native.PropVariantClear(ref pv);
                    if (!string.IsNullOrEmpty(s)) return s;
                }
                k = PkeyDesc;
                if (ps.GetValue(ref k, out pv) == 0 && pv.vt == 31 && pv.ptrVal != IntPtr.Zero)
                {
                    string s = Marshal.PtrToStringUni(pv.ptrVal);
                    Native.PropVariantClear(ref pv);
                    if (!string.IsNullOrEmpty(s)) return s;
                }
            }
            catch { }
            return "Dispositivo Audio";
        }

        private static void WriteResp(int id, bool ok, Dictionary<string, object> data)
        {
            Dictionary<string, object> d = data ?? new Dictionary<string, object>();
            d["id"] = id;
            d["ok"] = ok;
            Console.WriteLine(Json.Serialize(d));
            Console.Out.Flush();
        }

        private static void WriteErr(int id, string err)
        {
            WriteResp(id, false, Dict("error", err));
        }

        private static Dictionary<string, object> Dict(params object[] kv)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            for (int i = 0; i + 1 < kv.Length; i += 2) d[kv[i].ToString()] = kv[i + 1];
            return d;
        }

        private static string GetStr(Dictionary<string, object> d, string k, string fb)
        {
            object v;
            return (d.TryGetValue(k, out v) && v != null) ? v.ToString() : fb;
        }

        private static int GetInt(Dictionary<string, object> d, string k, int fb)
        {
            object v;
            int n;
            return (d.TryGetValue(k, out v) && v != null && int.TryParse(v.ToString(), out n)) ? n : fb;
        }

        private static float GetFloat(Dictionary<string, object> d, string k, float fb)
        {
            object v;
            float n;
            return (d.TryGetValue(k, out v) && v != null && float.TryParse(v.ToString(), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out n)) ? n : fb;
        }

        private static bool GetBool(Dictionary<string, object> d, string k, bool fb)
        {
            object v;
            bool b;
            return (d.TryGetValue(k, out v) && v != null && bool.TryParse(v.ToString(), out b)) ? b : fb;
        }
    }
}
