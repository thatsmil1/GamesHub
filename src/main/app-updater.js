const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const logger = require('./logger');

const GITHUB_REPO = 'thatsmil1/GamesHub';
const LATEST_API_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
const CHECK_TTL_MS = 30 * 60 * 1000;
const WINDOWS_INSTALLER_RE = /^GamesHub.*Setup.*\.exe$/i;
const CHECKSUM_ASSET_RE = /^SHA256SUMS(\.txt)?$/i;

let cachedState = null;
let cachedAt = 0;
let dlState = {
  state: 'idle', // idle | downloading | verifying | launching | error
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

function assertHttpsUrl(url) {
  let parsed;
  try {
    parsed = new URL(String(url || ''));
  } catch {
    throw new Error('URL di aggiornamento non valido.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`Protocollo non sicuro rifiutato (${parsed.protocol}): richiesto HTTPS.`);
  }
  return parsed.toString();
}

function normalizeSha256(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/^sha256:/i, '').toLowerCase();
  return /^[a-f0-9]{64}$/.test(cleaned) ? cleaned : '';
}

function parseSha256Sums(content, targetFileName) {
  const target = String(targetFileName || '').trim().toLowerCase();
  if (!content || !target) return '';
  const lines = String(content).split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const m = trimmed.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (!m) continue;
    const hash = m[1].toLowerCase();
    const name = path.basename(m[2].trim()).toLowerCase();
    if (name === target) return hash;
  }
  return '';
}

function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(filePath);
    rs.on('error', reject);
    rs.on('data', chunk => hash.update(chunk));
    rs.on('end', () => resolve(hash.digest('hex').toLowerCase()));
  });
}

function fetchTextHttps(url, headers = {}, timeoutMs = 8000, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    if (redirectsLeft <= 0) return reject(new Error('Troppi redirect HTTPS'));
    let safeUrl;
    try {
      safeUrl = assertHttpsUrl(url);
    } catch (err) {
      return reject(err);
    }
    const req = https.get(safeUrl, {
      headers: {
        'User-Agent': 'GamesHub-Updater/1.0',
        ...headers
      },
      timeout: timeoutMs
    }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        let nextUrl;
        try {
          nextUrl = new URL(res.headers.location, safeUrl).toString();
          assertHttpsUrl(nextUrl);
        } catch (err) {
          return reject(err);
        }
        return fetchTextHttps(nextUrl, headers, timeoutMs, redirectsLeft - 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`GitHub HTTP ${res.statusCode}`));
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    req.on('timeout', () => req.destroy(new Error('Timeout controllo aggiornamenti')));
    req.on('error', reject);
  });
}

async function fetchJson(url, timeoutMs = 8000) {
  const text = await fetchTextHttps(url, { Accept: 'application/vnd.github+json' }, timeoutMs);
  return JSON.parse(text);
}

function pickAsset(assets, nameRegex) {
  const a = (Array.isArray(assets) ? assets : []).find(x => x && nameRegex.test(String(x.name || '')));
  if (!a) return null;
  return {
    name: String(a.name || ''),
    sizeMb: Math.round(((Number(a.size) || 0) / (1024 * 1024)) * 10) / 10,
    downloadUrl: String(a.browser_download_url || ''),
    sha256: normalizeSha256(a.digest || '')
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
    const windowsAsset = pickAsset(rel.assets, WINDOWS_INSTALLER_RE);
    const androidAsset = pickAsset(rel.assets, /\.apk$/i);
    const checksumAsset = pickAsset(rel.assets, CHECKSUM_ASSET_RE);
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
      checksumAsset,
      checkedAt: new Date().toISOString(),
      error: ''
    };
    cachedAt = now;
  } catch (err) {
    logger.warn('updater', 'Errore controllo aggiornamenti', err);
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
      checksumAsset: null,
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
    let safeUrl;
    try {
      safeUrl = assertHttpsUrl(url);
    } catch (err) {
      return reject(err);
    }
    const req = https.get(safeUrl, {
      headers: { 'User-Agent': 'GamesHub-Updater/1.0' },
      timeout: 30000
    }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        let nextUrl;
        try {
          nextUrl = new URL(res.headers.location, safeUrl).toString();
          assertHttpsUrl(nextUrl);
        } catch (err) {
          return reject(err);
        }
        return downloadFile(nextUrl, destPath, redirectsLeft - 1).then(resolve, reject);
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

async function resolveExpectedSha256(info) {
  const fromDigest = normalizeSha256(info && info.windowsAsset && info.windowsAsset.sha256);
  if (fromDigest) return fromDigest;
  const csUrl = info && info.checksumAsset && info.checksumAsset.downloadUrl;
  if (csUrl) {
    try {
      const content = await fetchTextHttps(csUrl, {}, 8000);
      return parseSha256Sums(content, info.windowsAsset.name);
    } catch (err) {
      logger.warn('updater', 'Impossibile leggere SHA256SUMS dalla release', err);
    }
  }
  return '';
}

async function verifyDownloadedInstaller(destPath, expectedSha256) {
  const expected = normalizeSha256(expectedSha256);
  if (!expected) {
    throw new Error('Hash SHA-256 mancante nella release GitHub: aggiornamento bloccato per sicurezza.');
  }
  const actual = await computeFileSha256(destPath);
  if (actual !== expected) {
    throw new Error(`Verifica integrita SHA-256 fallita (atteso ${expected.slice(0, 12)}…, trovato ${actual.slice(0, 12)}…).`);
  }
  return actual;
}

function cleanupTempDir(dirPath, filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {}
  try {
    if (dirPath && fs.existsSync(dirPath)) fs.rmSync(dirPath, { recursive: true, force: true });
  } catch {}
}

async function downloadAndInstallWindows(deps = {}) {
  if (dlState.state === 'downloading' || dlState.state === 'verifying' || dlState.state === 'launching') {
    return { ok: true, alreadyRunning: true, download: { ...dlState } };
  }
  const info = await checkForUpdates(true);
  if (!info.ok || !info.windowsAsset || !info.windowsAsset.downloadUrl) {
    return { ok: false, error: 'Nessun installer Windows (GamesHub Setup *.exe) trovato nell’ultima Release GitHub.' };
  }
  try {
    assertHttpsUrl(info.windowsAsset.downloadUrl);
  } catch (err) {
    return { ok: false, error: err.message };
  }
  const safeName = path.basename(info.windowsAsset.name).replace(/[^\w.-]/g, '_');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gameshub-upd-'));
  const destPath = path.join(tempDir, safeName);
  dlState = {
    state: 'downloading',
    pct: 1,
    downloadedMb: 0,
    totalMb: info.windowsAsset.sizeMb || 0,
    fileName: safeName,
    error: ''
  };

  // Run async download + SHA-256 verification in background so renderer polls progress smoothly
  (async () => {
    try {
      const expectedSha256 = await resolveExpectedSha256(info);
      if (!expectedSha256) {
        throw new Error('Hash SHA-256 mancante nella release GitHub: aggiornamento bloccato per sicurezza.');
      }
      await downloadFile(info.windowsAsset.downloadUrl, destPath);
      dlState = { ...dlState, state: 'verifying', pct: 99 };
      await verifyDownloadedInstaller(destPath, expectedSha256);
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
      cleanupTempDir(tempDir, destPath);
      logger.error('updater', 'Aggiornamento bloccato o fallito', err);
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
  assertHttpsUrl,
  normalizeSha256,
  parseSha256Sums,
  computeFileSha256,
  verifyDownloadedInstaller,
  checkForUpdates,
  downloadAndInstallWindows,
  getUpdateProgress
};
