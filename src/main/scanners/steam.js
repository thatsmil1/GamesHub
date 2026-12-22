const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const EXCLUDED_APPIDS = new Set(['228980']); // Steamworks Common Redistributables
const EXCLUDED_NAME_RE = /Steamworks Common Redistributables|Proton\s|Steam Linux Runtime|SteamVR|Steam Controller Config/i;

function getSteamPath() {
  try {
    const out = execFileSync('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const m = out.match(/SteamPath\s+REG_SZ\s+(.+)/i);
    if (m) return path.normalize(m[1].trim());
  } catch {}
  const fallback = 'C:\\Program Files (x86)\\Steam';
  return fs.existsSync(fallback) ? fallback : null;
}

function getLibraryFolders(steamPath) {
  const folders = new Set([steamPath]);
  const vdfPath = path.join(steamPath, 'steamapps', 'libraryfolders.vdf');
  if (!fs.existsSync(vdfPath)) return [...folders];
  try {
    const content = fs.readFileSync(vdfPath, 'utf8');
    const matches = content.matchAll(/"path"\s+"([^"]+)"/g);
    for (const m of matches) {
      const p = m[1].replace(/\\\\/g, '\\');
      if (fs.existsSync(p)) folders.add(path.normalize(p));
    }
  } catch {}
  return [...folders];
}

function walkFiles(dir, depth = 0, out = []) {
  if (depth > 2 || !fs.existsSync(dir)) return out;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walkFiles(full, depth + 1, out);
      else out.push(full);
    }
  } catch {}
  return out;
}

function findSteamImages(steamPath, appid) {
  const cacheDir = path.join(steamPath, 'appcache', 'librarycache', appid);
  const files = walkFiles(cacheDir, 0, []);
  const byName = re => files.find(f => re.test(path.basename(f))) || null;

  const poster =
    byName(/^library_600x900(_2x)?\.(jpg|png)$/i) ||
    byName(/^library_capsule\.(jpg|png)$/i) ||
    byName(/^library_header\.(jpg|png)$/i);

  const hero =
    byName(/^library_hero\.(jpg|png)$/i) ||
    byName(/^library_header\.(jpg|png)$/i) ||
    byName(/^library_hero_blur\.(jpg|png)$/i);

  return { poster, hero };
}

function parseAcfField(content, key) {
  const re = new RegExp(`"${key}"\\s+"([^"]*)"`, 'i');
  const m = content.match(re);
  return m ? m[1] : '';
}

function getSteamPlaytimes(steamPath) {
  const map = {};
  const userdata = path.join(steamPath, 'userdata');
  if (!fs.existsSync(userdata)) return map;
  try {
    for (const d of fs.readdirSync(userdata, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const lc = path.join(userdata, d.name, 'config', 'localconfig.vdf');
      if (!fs.existsSync(lc)) continue;
      const text = fs.readFileSync(lc, 'utf8');
      const appsRe = /"(\d+)"\s*\{[^{}]*?"Playtime"\s+"(\d+)"/gi;
      let m;
      while ((m = appsRe.exec(text)) !== null) {
        const id = m[1];
        const mins = Number(m[2]);
        if (!map[id] || mins > map[id]) map[id] = mins;
      }
    }
  } catch {}
  return map;
}

function scanSteam() {
  const steamPath = getSteamPath();
  if (!steamPath) return { platform: 'Steam', installed: false, games: [] };

  const libraries = getLibraryFolders(steamPath);
  const playtimes = getSteamPlaytimes(steamPath);
  const seen = new Set();
  const games = [];

  for (const lib of libraries) {
    const appsDir = path.join(lib, 'steamapps');
    if (!fs.existsSync(appsDir)) continue;
    let files = [];
    try {
      files = fs.readdirSync(appsDir).filter(f => /^appmanifest_\d+\.acf$/i.test(f));
    } catch {
      continue;
    }

    for (const file of files) {
      try {
        const content = fs.readFileSync(path.join(appsDir, file), 'utf8');
        const appid = parseAcfField(content, 'appid');
        const name = parseAcfField(content, 'name');
        if (!appid || !name || seen.has(appid)) continue;
        if (EXCLUDED_APPIDS.has(appid) || EXCLUDED_NAME_RE.test(name)) continue;
        seen.add(appid);

        const sizeBytes = Number(parseAcfField(content, 'SizeOnDisk') || 0);
        const lastPlayedEpoch = Number(parseAcfField(content, 'LastPlayed') || 0);
        const imgs = findSteamImages(steamPath, appid);

        games.push({
          id: `steam:${appid}`,
          title: name,
          platform: 'Steam',
          genre: 'Libreria Steam',
          installed: true,
          sizeGb: sizeBytes > 0 ? Math.round((sizeBytes / 1024 / 1024 / 1024) * 10) / 10 : null,
          lastPlayedAt: lastPlayedEpoch > 0 ? new Date(lastPlayedEpoch * 1000).toISOString() : null,
          steamPlayMinutes: playtimes[appid] || 0,
          localPosterPath: imgs.poster,
          localHeroPath: imgs.hero,
          steamAppId: appid,
          launch: {
            type: 'steam',
            appid,
            steamExe: path.join(steamPath, 'steam.exe'),
            uri: `steam://rungameid/${appid}`
          }
        });
      } catch {}
    }
  }

  return { platform: 'Steam', installed: true, games };
}

module.exports = { scanSteam };
