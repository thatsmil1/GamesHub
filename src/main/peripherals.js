const http = require('http');
const fs = require('fs');
const audioClient = require('./audio-client');

let koffi = null;
try { koffi = require('koffi'); } catch { koffi = null; }

const CASAHUB_HOST = '127.0.0.1';
const CASAHUB_PORT = 8420;
const JBL_EXE = 'C:\\Program Files\\JBL\\QuantumENGINE\\QuantumEngine.exe';

// Pre-declare DDC/CI & Mouse Win32 APIs once at module load
let monitorApi = null;
let mouseApi = null;
if (koffi) {
  try {
    const user32 = koffi.load('user32.dll');
    const dxva2 = koffi.load('dxva2.dll');
    const POINT = koffi.struct('GH_POINT', { x: 'long', y: 'long' });
    const PHYS_MON = koffi.struct('GH_PHYSICAL_MONITOR', {
      hPhysicalMonitor: 'void*',
      szPhysicalMonitorDescription: koffi.array('uint16', 128)
    });
    const MonitorFromPoint = user32.func('void* MonitorFromPoint(GH_POINT pt, uint32 dwFlags)');
    const GetNum = dxva2.func('int GetNumberOfPhysicalMonitorsFromHMONITOR(void* hMon, _Out_ uint32* cnt)');
    const GetPhys = dxva2.func('int GetPhysicalMonitorsFromHMONITOR(void* hMon, uint32 cnt, _Out_ GH_PHYSICAL_MONITOR* arr)');
    const GetBri = dxva2.func('int GetMonitorBrightness(void* hPhys, _Out_ uint32* min, _Out_ uint32* cur, _Out_ uint32* max)');
    const SetBri = dxva2.func('int SetMonitorBrightness(void* hPhys, uint32 newBri)');
    const Destroy = dxva2.func('int DestroyPhysicalMonitors(uint32 cnt, GH_PHYSICAL_MONITOR* arr)');
    monitorApi = { MonitorFromPoint, GetNum, GetPhys, GetBri, SetBri, Destroy };
  } catch {}

  try {
    const user32 = koffi.load('user32.dll');
    const SystemParametersInfoGetInt = user32.func('int SystemParametersInfoW(uint32 uiAction, uint32 uiParam, _Out_ uint32* pvParam, uint32 fWinIni)');
    const SystemParametersInfoSetInt = user32.func('int SystemParametersInfoW(uint32 uiAction, uint32 uiParam, uintptr pvParam, uint32 fWinIni)');
    const SystemParametersInfoGetArr = user32.func('int SystemParametersInfoW(uint32 uiAction, uint32 uiParam, _Out_ int* pvParam, uint32 fWinIni)');
    const SystemParametersInfoSetArr = user32.func('int SystemParametersInfoW(uint32 uiAction, uint32 uiParam, int* pvParam, uint32 fWinIni)');
    mouseApi = { SystemParametersInfoGetInt, SystemParametersInfoSetInt, SystemParametersInfoGetArr, SystemParametersInfoSetArr };
  } catch {}
}

let cachedMonitor = { available: false, name: '', min: 0, current: 70, max: 100 };
let cachedMonitorAt = 0;

function decodeUtf16Arr(arr) {
  if (!Array.isArray(arr)) return '';
  let out = '';
  for (let i = 0; i < arr.length; i++) {
    if (!arr[i]) break;
    out += String.fromCharCode(arr[i]);
  }
  return out.replace(/^Generic PnP Monitor$/i, '').trim();
}

function withPrimaryPhysicalMonitor(fn) {
  if (!monitorApi) return null;
  let arr = null;
  try {
    const hMon = monitorApi.MonitorFromPoint({ x: 100, y: 100 }, 1);
    if (!hMon) return null;
    const cnt = [0];
    if (!monitorApi.GetNum(hMon, cnt) || cnt[0] <= 0) return null;
    arr = [{ hPhysicalMonitor: null, szPhysicalMonitorDescription: new Array(128).fill(0) }];
    if (!monitorApi.GetPhys(hMon, 1, arr) || !arr[0].hPhysicalMonitor) return null;
    return fn(arr[0].hPhysicalMonitor, decodeUtf16Arr(arr[0].szPhysicalMonitorDescription));
  } catch {
    return null;
  } finally {
    if (arr && arr[0] && arr[0].hPhysicalMonitor) {
      try { monitorApi.Destroy(1, arr); } catch {}
    }
  }
}

function getMonitorBrightness(force = false) {
  const now = Date.now();
  if (!force && now - cachedMonitorAt < 3000) return cachedMonitor;
  const res = withPrimaryPhysicalMonitor((hPhys, name) => {
    const mn = [0], cur = [0], mx = [0];
    if (monitorApi.GetBri(hPhys, mn, cur, mx) || monitorApi.GetBri(hPhys, mn, cur, mx)) {
      return { available: true, name: name || '', min: mn[0], current: cur[0], max: mx[0] };
    }
    return null;
  });
  cachedMonitor = res || (cachedMonitor.available ? cachedMonitor : { available: false, name: '', min: 0, current: 70, max: 100 });
  cachedMonitorAt = now;
  return cachedMonitor;
}

function setMonitorBrightness(value) {
  const v = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  const ok = withPrimaryPhysicalMonitor(hPhys => Boolean(monitorApi.SetBri(hPhys, v)));
  if (ok) {
    cachedMonitor = { ...cachedMonitor, available: true, current: v };
    cachedMonitorAt = Date.now();
  }
  return { ok: Boolean(ok), brightness: cachedMonitor.current };
}

function getMouseSettings() {
  if (!mouseApi) return { available: false, speed: 10, acceleration: false };
  try {
    const sp = [10];
    mouseApi.SystemParametersInfoGetInt(0x0070, 0, sp, 0);
    const params = [0, 0, 0];
    mouseApi.SystemParametersInfoGetArr(0x0003, 0, params, 0);
    return {
      available: true,
      speed: sp[0] || 10,
      acceleration: Boolean(params[2])
    };
  } catch {
    return { available: false, speed: 10, acceleration: false };
  }
}

function setMouseSpeed(speed) {
  if (!mouseApi) return { ok: false };
  const s = Math.max(1, Math.min(20, Math.round(Number(speed) || 10)));
  try {
    const ok = Boolean(mouseApi.SystemParametersInfoSetInt(0x0071, 0, s, 3));
    return { ok, speed: s };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function setMouseAcceleration(enabled) {
  if (!mouseApi) return { ok: false };
  const on = Boolean(enabled);
  const arr = on ? [6, 10, 1] : [0, 0, 0];
  try {
    const ok = Boolean(mouseApi.SystemParametersInfoSetArr(0x0004, 0, arr, 3));
    return { ok, acceleration: on };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function httpCasaHub(method, urlPath, body, timeoutMs = 600) {
  return new Promise(resolve => {
    const data = body ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    const headers = {};
    if (data) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = data.length;
    }
    const req = http.request(
      { hostname: CASAHUB_HOST, port: CASAHUB_PORT, path: urlPath, method, headers, timeout: timeoutMs },
      res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          try {
            resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, data: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
          } catch {
            resolve({ ok: false });
          }
        });
      }
    );
    req.on('timeout', () => { req.destroy(); resolve({ ok: false }); });
    req.on('error', () => resolve({ ok: false }));
    if (data) req.write(data);
    req.end();
  });
}

function sanitizeRgbBody(patch = {}) {
  const allowedEffects = ['scroll', 'comet', 'static', 'breathing', 'off'];
  const body = {};
  if (typeof patch.on === 'boolean') body.on = patch.on;
  if (typeof patch.include_keyboard === 'boolean') body.include_keyboard = patch.include_keyboard;
  if (patch.effect && allowedEffects.includes(patch.effect)) body.effect = patch.effect;
  if (typeof patch.color1 === 'string' && /^#[0-9A-Fa-f]{6}$/.test(patch.color1)) body.color1 = patch.color1;
  if (typeof patch.color2 === 'string' && /^#[0-9A-Fa-f]{6}$/.test(patch.color2)) body.color2 = patch.color2;
  if (patch.brightness !== undefined) body.brightness = Math.max(1, Math.min(100, Math.round(Number(patch.brightness) || 1)));
  return body;
}

function normalizeLights(data) {
  const sl = data && data.studio_lights;
  if (!sl || typeof sl !== 'object') {
    return { online: false, demoMode: false, all_on: false, brightness: 0, color_temp: 4000, bulbs: [] };
  }
  const bulbs = Array.isArray(sl.bulbs)
    ? sl.bulbs.map(b => ({
        id: b.id,
        name: b.name || `Lampada ${b.id}`,
        on: Boolean(b.on),
        brightness: Math.max(1, Math.min(100, Math.round(Number(b.brightness) || 100))),
        color_temp: Number(b.color_temp) || 4000,
        color: b.color || null,
        reachable: b.reachable !== false,
        control_channel: b.control_channel || null
      }))
    : [];
  return {
    online: true,
    demoMode: Boolean(data.demo_mode),
    all_on: Boolean(sl.all_on),
    brightness: Math.max(0, Math.min(100, Math.round(Number(sl.brightness) || 0))),
    color_temp: Number(sl.color_temp) || 4000,
    bulbs
  };
}

async function getCasaHubState() {
  const res = await httpCasaHub('GET', '/api/state', null, 600);
  if (res.ok && res.data) {
    return {
      online: true,
      demoMode: Boolean(res.data.demo_mode),
      rgb: res.data.pc_rgb
        ? { online: true, ...res.data.pc_rgb }
        : { online: false, on: false, effect: 'static', color1: '#A78BFA', brightness: 100, include_keyboard: true, devices: [] },
      lights: normalizeLights(res.data)
    };
  }
  return {
    online: false,
    demoMode: false,
    rgb: { online: false, on: false, effect: 'static', color1: '#A78BFA', brightness: 100, include_keyboard: true, devices: [] },
    lights: { online: false, demoMode: false, all_on: false, brightness: 0, color_temp: 4000, bulbs: [] }
  };
}

async function getRgbState() {
  const st = await getCasaHubState();
  return st.rgb;
}

async function getCasaHubLights() {
  const st = await getCasaHubState();
  return st.lights;
}

async function controlCasaHubLights(patch = {}) {
  const body = {};
  if (patch.bulb_id !== undefined && patch.bulb_id !== null && patch.bulb_id !== '') {
    body.bulb_id = Math.round(Number(patch.bulb_id));
  }
  if (typeof patch.on === 'boolean') body.on = patch.on;
  if (patch.brightness !== undefined && patch.brightness !== null) {
    body.brightness = Math.max(1, Math.min(100, Math.round(Number(patch.brightness) || 1)));
  }
  if (patch.color_temp !== undefined && patch.color_temp !== null) {
    body.color_temp = Math.max(2000, Math.min(6500, Math.round(Number(patch.color_temp) || 4000)));
  }
  if (typeof patch.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(patch.color)) {
    body.color = patch.color;
  }
  const res = await httpCasaHub('POST', '/api/lights/control', body, 2500);
  if (res.ok && res.data) {
    return { ok: true, lights: normalizeLights(res.data) };
  }
  return { ok: false, error: 'CasaHub non raggiungibile (porta 8420).' };
}

async function controlRgb(patch = {}) {
  const body = sanitizeRgbBody(patch);
  const res = await httpCasaHub('POST', '/api/pc-rgb/control', body, 1200);
  return { ok: Boolean(res.ok), state: res.data || null };
}

async function getPeripheralsSnapshot(padStatus) {
  const [audio, casa] = await Promise.all([
    audioClient.getState(),
    getCasaHubState()
  ]);
  const rgb = casa.rgb;
  const lights = casa.lights;
  const monitor = getMonitorBrightness();
  const mouse = getMouseSettings();

  const jblInstalled = fs.existsSync(JBL_EXE);
  const jblConnected = Boolean(
    (audio.outputs || []).some(d => /JBL|Quantum/i.test(d.name)) ||
    (audio.inputs || []).some(d => /JBL|Quantum/i.test(d.name))
  );
  const aulaPresent = Boolean(
    (rgb.devices || []).some(d => /AULA/i.test(d.name))
  );

  return {
    audio,
    monitor,
    rgb,
    lights,
    mouse,
    controller: padStatus || { available: false, connected: false, batteryLabel: 'Pad scollegato' },
    devices: {
      jblInstalled,
      jblConnected,
      aulaPresent
    }
  };
}

module.exports = {
  getPeripheralsSnapshot,
  getMonitorBrightness,
  setMonitorBrightness,
  getMouseSettings,
  setMouseSpeed,
  setMouseAcceleration,
  getCasaHubState,
  getCasaHubLights,
  controlCasaHubLights,
  getRgbState,
  controlRgb
};
