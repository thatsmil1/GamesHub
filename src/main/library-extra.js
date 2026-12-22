const fs = require('fs');
const path = require('path');

const MAX_BACKUP_BYTES = 250 * 1024 * 1024;
const MAX_BACKUP_FILES = 1000;

function safeId(id) {
  return String(id || 'game').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
}

function toAssetUrl(filePath) {
  if (!filePath) return null;
  const normalized = path.resolve(filePath).replace(/\\/g, '/');
  return `gh-asset://local/${encodeURIComponent(normalized)}`;
}

function listImagesInDir(dir, limit = 30) {
  if (!dir || !fs.existsSync(dir)) return [];
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter(d => d.isFile() && /\.(png|jpe?g|webp)$/i.test(d.name))
      .map(d => {
        const full = path.join(dir, d.name);
        let mtimeMs = 0;
        try { mtimeMs = fs.statSync(full).mtimeMs; } catch {}
        return { path: full, name: d.name, mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, limit);
  } catch {
    return [];
  }
}

function getLocalScreenshots(game) {
  if (!game) return { ok: true, items: [], source: 'local' };
  const found = [];
  const seen = new Set();
  const pushItem = (it, source) => {
    if (!it || !it.path || seen.has(it.path)) return;
    seen.add(it.path);
    found.push({
      name: it.name,
      source,
      url: toAssetUrl(it.path),
      date: it.mtimeMs ? new Date(it.mtimeMs).toISOString() : null,
      mtimeMs: it.mtimeMs || 0
    });
  };

  // 1. Steam game-specific screenshots
  if (game.steamAppId) {
    const steamUserdata = 'C:\\Program Files (x86)\\Steam\\userdata';
    if (fs.existsSync(steamUserdata)) {
      try {
        for (const d of fs.readdirSync(steamUserdata, { withFileTypes: true })) {
          if (!d.isDirectory()) continue;
          const shotDir = path.join(steamUserdata, d.name, '760', 'remote', String(game.steamAppId), 'screenshots');
          for (const img of listImagesInDir(shotDir, 40)) {
            pushItem(img, 'Steam');
          }
        }
      } catch {}
    }
  }

  // 2. Windows Screenshots & Xbox Captures matching game title accurately
  const profile = process.env.USERPROFILE || '';
  const cleanTitle = String(game.title || '')
    .toLowerCase()
    .replace(/[®™:–—\-_/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const stopWords = new Set(['the', 'and', 'for', 'with', 'from', 'edition', 'ultimate', 'deluxe', 'game', 'year', 'home', 'come', 'star', 'wars']);
  const titleWords = cleanTitle
    .split(/\s+/)
    .filter(w => w.length >= 4 && !stopWords.has(w));
  const fullCompact = cleanTitle.replace(/\s+/g, '');

  const generalDirs = [
    { dir: path.join(profile, 'Videos', 'Captures'), label: 'Catture Windows' },
    { dir: path.join(profile, 'Pictures', 'Screenshots'), label: 'Screenshot PC' }
  ];
  for (const gDir of generalDirs) {
    const imgs = listImagesInDir(gDir.dir, 80);
    for (const img of imgs) {
      const low = img.name.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ');
      const compact = low.replace(/\s+/g, '');
      const exactMatch = (cleanTitle.length >= 4 && low.includes(cleanTitle)) || (fullCompact.length >= 5 && compact.includes(fullCompact));
      const strongWords = titleWords.filter(w => w.length >= 6);
      const wordMatch = titleWords.length >= 2
        ? titleWords.every(w => low.includes(w))
        : (strongWords.length > 0 && strongWords.some(w => low.includes(w)));
      if (exactMatch || wordMatch) {
        pushItem(img, gDir.label);
      }
    }
  }

  found.sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0));
  return { ok: true, items: found.slice(0, 40) };
}

function getDirStats(dir, stats = { bytes: 0, files: 0 }) {
  if (!fs.existsSync(dir)) return stats;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      getDirStats(full, stats);
    } else if (e.isFile()) {
      stats.files++;
      try { stats.bytes += fs.statSync(full).size; } catch {}
      if (stats.files > MAX_BACKUP_FILES || stats.bytes > MAX_BACKUP_BYTES) return stats;
    }
  }
  return stats;
}

function copyDirRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) copyDirRecursive(s, d);
    else if (e.isFile()) fs.copyFileSync(s, d);
  }
}

async function backupGameSaves(gameId, title, deps) {
  const { store } = deps;
  const meta = store.getLibraryMeta();
  const srcDir = meta.saveDirs[gameId];
  if (!srcDir || !fs.existsSync(srcDir)) {
    return { ok: false, error: 'Seleziona prima la cartella dei salvataggi di questo gioco.' };
  }
  const stats = getDirStats(srcDir);
  if (stats.files === 0) {
    return { ok: false, error: 'La cartella dei salvataggi selezionata è vuota.' };
  }
  if (stats.files > MAX_BACKUP_FILES || stats.bytes > MAX_BACKUP_BYTES) {
    return { ok: false, error: 'Cartella troppo grande per backup rapido (>250 MB o >1000 file).' };
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const backupRoot = path.join(store.DATA_DIR, 'save-backups', safeId(gameId));
  const targetDir = path.join(backupRoot, stamp);
  try {
    copyDirRecursive(srcDir, targetDir);
    const rec = {
      id: stamp,
      title: title || gameId,
      path: targetDir,
      files: stats.files,
      sizeKb: Math.round(stats.bytes / 1024),
      createdAt: new Date().toISOString()
    };
    store.addSaveBackupRecord(gameId, rec);
    return { ok: true, backup: rec, meta: store.getLibraryMeta() };
  } catch (err) {
    return { ok: false, error: `Errore backup: ${err.message}` };
  }
}

async function openBackupFolder(gameId, deps) {
  const { store, shell } = deps;
  const backupRoot = path.join(store.DATA_DIR, 'save-backups', safeId(gameId));
  fs.mkdirSync(backupRoot, { recursive: true });
  if (shell) await shell.openPath(backupRoot);
  return { ok: true, path: backupRoot };
}

function getGamerDiary(store, games = []) {
  const meta = store.getLibraryMeta();
  const sessions = Array.isArray(meta.sessions) ? meta.sessions : [];
  const weekAgo = Date.now() - 7 * 86400 * 1000;
  const weekSeconds = sessions
    .filter(s => s.endedAt && Date.parse(s.endedAt) >= weekAgo)
    .reduce((acc, s) => acc + Number(s.durationSec || 0), 0);

  const totalHours = Math.round((games.reduce((acc, g) => acc + Number(g.hours || 0), 0)) * 10) / 10;
  const topGames = games
    .filter(g => Number(g.hours || 0) > 0)
    .slice()
    .sort((a, b) => Number(b.hours || 0) - Number(a.hours || 0))
    .slice(0, 5)
    .map(g => ({ id: g.id, title: g.title, platform: g.platform, hours: g.hours }));

  return {
    totalHours,
    weekHours: Math.round((weekSeconds / 3600) * 10) / 10,
    totalSessions: sessions.length,
    topGames,
    recentSessions: sessions.slice(0, 20)
  };
}

function applyCustomCovers(games, store) {
  if (!store || !Array.isArray(games)) return games;
  const custom = store.getLibraryMeta().customCovers || {};
  return games.map(g => {
    const file = custom[g.id];
    if (file && fs.existsSync(file)) {
      const url = toAssetUrl(file);
      return { ...g, posterUrl: url, heroUrl: url, hasCustomCover: true };
    }
    return { ...g, hasCustomCover: false };
  });
}

async function openScreenshotsFolder(game, deps) {
  const { shell } = deps || {};
  if (!shell) return { ok: false };
  if (game && game.steamAppId) {
    const steamUserdata = 'C:\\Program Files (x86)\\Steam\\userdata';
    if (fs.existsSync(steamUserdata)) {
      try {
        for (const d of fs.readdirSync(steamUserdata, { withFileTypes: true })) {
          if (!d.isDirectory()) continue;
          const shotDir = path.join(steamUserdata, d.name, '760', 'remote', String(game.steamAppId), 'screenshots');
          if (fs.existsSync(shotDir)) {
            await shell.openPath(shotDir);
            return { ok: true, path: shotDir };
          }
        }
      } catch {}
    }
  }
  const profile = process.env.USERPROFILE || '';
  const captures = path.join(profile, 'Videos', 'Captures');
  const shots = path.join(profile, 'Pictures', 'Screenshots');
  const target = fs.existsSync(captures) ? captures : (fs.existsSync(shots) ? shots : profile);
  await shell.openPath(target);
  return { ok: true, path: target };
}

module.exports = {
  toAssetUrl,
  getLocalScreenshots,
  openScreenshotsFolder,
  backupGameSaves,
  openBackupFolder,
  getGamerDiary,
  applyCustomCovers
};
