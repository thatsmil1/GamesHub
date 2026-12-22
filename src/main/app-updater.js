const https = require('https');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const GITHUB_REPO = 'nicolomilonee/GamesHub';
const LATEST_API_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
const CHECK_TTL_MS = 30 * 60 * 1000;

let cachedState = null;
let cachedAt = 0;
let dlState = {
  state: 'idle', // idle | downloading | launching | error
  pct: 0,
  downloadedMb: 0,
  totalMb: 0,
  fileName: '',
  error: ''
};

function getCurrentVersion() {
  try {
    const pkg = require(path.resolve(__dirname, '..', '..', 'package.json'));
    if (pkg && pkg.version) return String(pkg.version).replace(/^v/i, '').trim();
  } catch {}
  return '0.0.0';
}

function compareSemver(a, b) {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

function fetchJson(url, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers: {
        'User-Agent': 'GamesHub-Updater/1.0',
        Accept: 'application/vnd.github+json'
      },
      timeout: timeoutMs
    }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return fetchJson(res.headers.location, timeoutMs).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`GitHub HTTP ${res.statusCode}`));
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch (err) { reject(err); }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('Timeout controllo aggiornamenti')); });
    req.on('error', reject);
  });
}

function pickAsset(assets, extRegex) {
  const a = (Array.isArray(assets) ? assets : []).find(x => x && extRegex.test(String(x.name || '')));
  if (!a) return null;
  return {
    name: String(a.name || ''),
    sizeMb: Math.round(((Number(a.size) || 0) / (1024 * 1024)) * 10) / 10,
    downloadUrl: String(a.browser_download_url || '')
  };
}

async function checkForUpdates(force = false) {
  const now = Date.now();
  const currentVersion = getCurrentVersion();
  if (!force && cachedState && now - cachedAt < CHECK_TTL_MS) {
    return { ...cachedState, currentVersion, download: { ...dlState } };
  }
  try {
    const rel = await fetchJson(LATEST_API_URL);
    const latestVersion = String(rel.tag_name || '').replace(/^v/i, '').trim() || currentVersion;
    const windowsAsset = pickAsset(rel.assets, /\.exe$/i);
    const androidAsset = pickAsset(rel.assets, /\.apk$/i);
    const updateAvailable = compareSemver(latestVersion, currentVersion) > 0;
    cachedState = {
      ok: true,
      repo: GITHUB_REPO,
      currentVersion,
      latestVersion,
      updateAvailable,
      releaseName: String(rel.name || `GamesHub v${latestVersion}`),
      releaseUrl: String(rel.html_url || `https://github.com/${GITHUB_REPO}/releases`),
      publishedAt: rel.published_at || null,
      notes: String(rel.body || '').trim(),
      windowsAsset,
      androidAsset,
      checkedAt: new Date().toISOString(),
      error: ''
    };
    cachedAt = now;
  } catch (err) {
    cachedState = {
      ok: false,
      repo: GITHUB_REPO,
      currentVersion,
      latestVersion: cachedState ? cachedState.latestVersion : currentVersion,
      updateAvailable: false,
      releaseName: '',
      releaseUrl: `https://github.com/${GITHUB_REPO}/releases`,
      publishedAt: null,
      notes: '',
      windowsAsset: null,
      androidAsset: null,
      checkedAt: new Date().toISOString(),
      error: String((err && err.message) || err || 'Errore controllo aggiornamenti')
    };
    cachedAt = now;
  }
  return { ...cachedState, download: { ...dlState } };
}

function downloadFile(url, destPath, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    if (redirectsLeft <= 0) return reject(new Error('Troppi redirect download'));
    const mod = /^https:/i.test(url) ? https : http;
    const req = mod.get(url, {
      headers: { 'User-Agent': 'GamesHub-Updater/1.0' },
      timeout: 30000
    }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return downloadFile(res.headers.location, destPath, redirectsLeft - 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`Download HTTP ${res.statusCode}`));
      }
      const totalBytes = Number(res.headers['content-length']) || 0;
      let received = 0;
      dlState.totalMb = totalBytes ? Math.round((totalBytes / (1024 * 1024)) * 10) / 10 : 0;
      const out = fs.createWriteStream(destPath);
      res.on('data', chunk => {
        received += chunk.length;
        dlState.downloadedMb = Math.round((received / (1024 * 1024)) * 10) / 10;
        dlState.pct = totalBytes ? Math.min(99, Math.round((received / totalBytes) * 100)) : 50;
      });
      res.pipe(out);
      out.on('finish', () => out.close(() => resolve(destPath)));
      out.on('error', err => {
        try { fs.unlinkSync(destPath); } catch {}
        reject(err);
      });
    });
    req.on('timeout', () => req.destroy(new Error('Timeout download installer')));
    req.on('error', err => {
      try { fs.unlinkSync(destPath); } catch {}
      reject(err);
    });
  });
}

async function downloadAndInstallWindows(deps = {}) {
  if (dlState.state === 'downloading' || dlState.state === 'launching') {
    return { ok: true, alreadyRunning: true, download: { ...dlState } };
  }
  const info = await checkForUpdates(true);
  if (!info.ok || !info.windowsAsset || !info.windowsAsset.downloadUrl) {
    return { ok: false, error: 'Nessun installer Windows (.exe) trovato nell’ultima Release GitHub.' };
  }
  const safeName = path.basename(info.windowsAsset.name).replace(/[^\w.-]/g, '_');
  const destPath = path.join(os.tmpdir(), safeName);
  dlState = {
    state: 'downloading',
    pct: 1,
    downloadedMb: 0,
    totalMb: info.windowsAsset.sizeMb || 0,
    fileName: safeName,
    error: ''
  };

  // Run async download in background so renderer polls progress smoothly
  (async () => {
    try {
      await downloadFile(info.windowsAsset.downloadUrl, destPath);
      dlState = { ...dlState, state: 'launching', pct: 100 };
      const child = spawn(destPath, [], { detached: true, stdio: 'ignore' });
      child.unref();
      setTimeout(() => {
        try {
          const { app } = require('electron');
          if (app && typeof app.quit === 'function') app.quit();
        } catch {}
      }, 900);
    } catch (err) {
      dlState = {
        ...dlState,
        state: 'error',
        error: String((err && err.message) || err || 'Errore download installer')
      };
    }
  })();

  return { ok: true, started: true, fileName: safeName, download: { ...dlState } };
}

function getUpdateProgress() {
  return { ...dlState };
}

module.exports = {
  getCurrentVersion,
  compareSemver,
  checkForUpdates,
  downloadAndInstallWindows,
  getUpdateProgress
};
