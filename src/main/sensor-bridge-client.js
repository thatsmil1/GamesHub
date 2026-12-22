const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile, execFileSync } = require('child_process');

const BRIDGE_HOST = '127.0.0.1';
const BRIDGE_PORT = 8428;
const TASK_NAME = 'GamesHub_SensorBridge';

let cachedTaskInstalled = null;
let cachedTaskCheckedAt = 0;
let lastOnline = false;
let lastSnapshot = null;

function getTokenPath(dataDir) {
  return path.join(dataDir, 'bridge-token.txt');
}

function getOrCreateToken(dataDir) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const p = getTokenPath(dataDir);
    if (fs.existsSync(p)) {
      const val = fs.readFileSync(p, 'utf8').trim();
      if (val.length >= 16) return val;
    }
    const token = crypto.randomBytes(16).toString('hex');
    fs.writeFileSync(p, token, 'utf8');
    return token;
  } catch {
    return '';
  }
}

function httpJson(method, urlPath, body, token, timeoutMs = 420) {
  return new Promise(resolve => {
    const data = body ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    const headers = {};
    if (token) headers['X-GamesHub-Token'] = token;
    if (data) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = data.length;
    }

    const req = http.request(
      { hostname: BRIDGE_HOST, port: BRIDGE_PORT, path: urlPath, method, headers, timeout: timeoutMs },
      res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          try {
            const text = Buffer.concat(chunks).toString('utf8');
            const parsed = text ? JSON.parse(text) : {};
            resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, data: parsed });
          } catch {
            resolve({ ok: false, status: res.statusCode || 0, error: 'invalid_json' });
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, status: 0, error: 'timeout' });
    });
    req.on('error', err => {
      resolve({ ok: false, status: 0, error: err.code || err.message });
    });
    if (data) req.write(data);
    req.end();
  });
}

function isTaskInstalled(force = false) {
  const now = Date.now();
  if (!force && cachedTaskInstalled !== null && now - cachedTaskCheckedAt < 15000) {
    return cachedTaskInstalled;
  }
  try {
    execFileSync('schtasks.exe', ['/query', '/tn', TASK_NAME], {
      stdio: ['ignore', 'ignore', 'ignore'],
      timeout: 2500
    });
    cachedTaskInstalled = true;
  } catch {
    cachedTaskInstalled = false;
  }
  cachedTaskCheckedAt = now;
  return cachedTaskInstalled;
}

async function getHealth() {
  const res = await httpJson('GET', '/health', null, '', 380);
  if (res.ok && res.data && res.data.ok) {
    lastOnline = true;
    return {
      running: true,
      elevated: Boolean(res.data.elevated),
      fanControlCount: res.data.fanControlCount || 0,
      cpuTempAvailable: Boolean(res.data.cpuTempAvailable),
      taskInstalled: isTaskInstalled()
    };
  }
  lastOnline = false;
  return {
    running: false,
    elevated: false,
    fanControlCount: 0,
    cpuTempAvailable: false,
    taskInstalled: isTaskInstalled()
  };
}

async function fetchSnapshot(dataDir, gpuHotspotC = 0) {
  const token = getOrCreateToken(dataDir);
  const q = Number.isFinite(gpuHotspotC) && gpuHotspotC > 0 ? `?gpuTemp=${gpuHotspotC.toFixed(1)}` : '';
  const res = await httpJson('GET', `/snapshot${q}`, null, token, 450);
  if (res.ok && res.data) {
    lastOnline = true;
    lastSnapshot = res.data;
    return { online: true, snapshot: res.data };
  }
  lastOnline = false;
  return { online: false, snapshot: null, status: res.status, error: res.error };
}

async function setFan(dataDir, payload) {
  const token = getOrCreateToken(dataDir);
  const res = await httpJson('POST', '/fan/set', payload, token, 900);
  if (res.ok && res.data) {
    if (lastSnapshot && Array.isArray(res.data.fans)) lastSnapshot.fans = res.data.fans;
    return res.data;
  }
  return { ok: false, error: res.error || 'bridge_offline' };
}

async function resetAllFans(dataDir) {
  const token = getOrCreateToken(dataDir);
  const res = await httpJson('POST', '/fan/reset-all', {}, token, 600);
  return { ok: Boolean(res.ok) };
}

function runElevatedScript(scriptPath) {
  return new Promise(resolve => {
    const escaped = scriptPath.replace(/'/g, "''");
    const cmd = `Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','${escaped}'`;
    execFile('powershell.exe', ['-NoProfile', '-Command', cmd], { timeout: 60000, windowsHide: true }, err => {
      if (err) return resolve({ ok: false, error: 'Permesso Admin annullato o errore avvio.' });
      resolve({ ok: true });
    });
  });
}

function resolveBridgeDir(appRoot) {
  try {
    const { app } = require('electron');
    if (app && app.isPackaged && process.resourcesPath) {
      return path.join(process.resourcesPath, 'bridge');
    }
  } catch {}
  return path.join(appRoot, 'bridge');
}

async function installBridgeTask(appRoot, dataDir) {
  getOrCreateToken(dataDir);
  const scriptPath = path.join(resolveBridgeDir(appRoot), 'install-bridge-task.ps1');
  if (!fs.existsSync(scriptPath)) {
    return { ok: false, error: 'Script installazione bridge non trovato.' };
  }
  const run = await runElevatedScript(scriptPath);
  isTaskInstalled(true);
  if (!run.ok) return run;

  for (let i = 0; i < 10; i++) {
    const h = await getHealth();
    if (h.running) {
      return { ok: true, ...h };
    }
    await new Promise(r => setTimeout(r, 450));
  }
  return { ok: false, running: false, error: 'Il servizio non ha risposto su 127.0.0.1:8428.' };
}

async function uninstallBridgeTask(appRoot, dataDir) {
  await resetAllFans(dataDir).catch(() => {});
  const scriptPath = path.join(resolveBridgeDir(appRoot), 'uninstall-bridge-task.ps1');
  if (!fs.existsSync(scriptPath)) {
    return { ok: false, error: 'Script rimozione bridge non trovato.' };
  }
  const run = await runElevatedScript(scriptPath);
  isTaskInstalled(true);
  lastOnline = false;
  lastSnapshot = null;
  return { ok: run.ok, error: run.error };
}

module.exports = {
  isTaskInstalled,
  getHealth,
  fetchSnapshot,
  setFan,
  resetAllFans,
  installBridgeTask,
  uninstallBridgeTask,
  getLastOnline: () => lastOnline,
  getLastSnapshot: () => lastSnapshot
};
