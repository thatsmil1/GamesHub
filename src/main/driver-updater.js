const https = require('https');
const { execFileSync } = require('child_process');

const CHECK_URL = 'https://www.techpowerup.com/download/amd-radeon-graphics-drivers/';
const AMD_DOWNLOAD_URL = 'https://www.amd.com/en/products/graphics/desktops/radeon/9000-series/amd-radeon-rx-9070-xt.html';

let cachedInstalled = null;
let cachedCheck = null;
let cachedCheckAt = 0;

function getInstalledDriverInfo() {
  if (cachedInstalled) return cachedInstalled;
  try {
    const ps = `
      Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\000*' -ErrorAction SilentlyContinue |
      Where-Object { $_.DriverDesc -match 'RX\\s*9070|Radeon\\s+RX' } |
      Select-Object -First 1 DriverDesc, RadeonSoftwareEdition, RadeonSoftwareVersion, ReleaseVersion, DriverDate, DriverVersion |
      ConvertTo-Json -Compress
    `;
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], {
      encoding: 'utf8', timeout: 6000, stdio: ['ignore', 'pipe', 'ignore']
    });
    const obj = JSON.parse(out || '{}');
    cachedInstalled = {
      gpuDesc: obj.DriverDesc || 'AMD Radeon RX 9070 XT',
      edition: obj.RadeonSoftwareEdition || 'AMD Software: Adrenalin Edition',
      adrenalinVersion: obj.RadeonSoftwareVersion || 'N/D',
      driverDate: obj.DriverDate || 'N/D',
      infVersion: obj.DriverVersion || 'N/D',
      releaseVersion: obj.ReleaseVersion || ''
    };
  } catch {
    cachedInstalled = {
      gpuDesc: 'AMD Radeon RX 9070 XT',
      edition: 'AMD Software: Adrenalin Edition',
      adrenalinVersion: 'N/D',
      driverDate: 'N/D',
      infVersion: 'N/D',
      releaseVersion: ''
    };
  }
  return cachedInstalled;
}

function compareVersions(a, b) {
  const pa = String(a || '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '').split('.').map(n => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function fetchPage(url, timeoutMs = 7000) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html'
        },
        timeout: timeoutMs
      },
      res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks).toString('utf8') }));
      }
    );
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    req.on('error', reject);
  });
}

async function checkDriverUpdate(force = false) {
  const installed = getInstalledDriverInfo();
  const now = Date.now();
  if (!force && cachedCheck && now - cachedCheckAt < 30 * 60 * 1000) {
    return cachedCheck;
  }

  try {
    const res = await fetchPage(CHECK_URL, 7000);
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`HTTP ${res.status}`);
    }
    const matches = res.body.match(/\b2[5-9]\.\d{1,2}\.\d{1,2}\b/g) || [];
    const unique = [...new Set(matches)].sort((a, b) => compareVersions(b, a));
    const latestVersion = unique[0] || installed.adrenalinVersion;
    const cmp = installed.adrenalinVersion !== 'N/D' ? compareVersions(latestVersion, installed.adrenalinVersion) : 0;
    const releaseSlug = String(latestVersion || '26.12.1').replace(/\./g, '-');
    cachedCheck = {
      ok: true,
      installed,
      latestVersion,
      updateAvailable: cmp > 0,
      upToDate: cmp <= 0,
      releaseNotesUrl: `https://www.amd.com/en/resources/support-articles/release-notes/RN-RAD-WIN-${releaseSlug}.html`,
      downloadUrl: AMD_DOWNLOAD_URL,
      checkedAt: new Date().toISOString()
    };
    cachedCheckAt = now;
    return cachedCheck;
  } catch (err) {
    const fallbackSlug = String(installed.adrenalinVersion || '26.12.1').replace(/\./g, '-');
    return {
      ok: false,
      installed,
      latestVersion: installed.adrenalinVersion,
      updateAvailable: false,
      upToDate: false,
      releaseNotesUrl: `https://www.amd.com/en/resources/support-articles/release-notes/RN-RAD-WIN-${fallbackSlug}.html`,
      downloadUrl: AMD_DOWNLOAD_URL,
      checkedAt: new Date().toISOString(),
      error: err.message
    };
  }
}

module.exports = {
  getInstalledDriverInfo,
  checkDriverUpdate
};
