const fs = require('fs');
const path = require('path');
const logger = require('./logger');
const secrets = require('./secrets');

function getDataDir() {
  try {
    const { app } = require('electron');
    if (app && app.getPath) {
      return path.join(app.getPath('appData'), 'GamesHub');
    }
  } catch {}
  return path.join(process.cwd(), 'data');
}

const DATA_DIR = getDataDir();
const COVERS_DIR = path.join(DATA_DIR, 'covers');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const CUSTOM_GAMES_PATH = path.join(DATA_DIR, 'custom-games.json');
const ACTIVITY_PATH = path.join(DATA_DIR, 'activity.json');
const PROFILES_PATH = path.join(DATA_DIR, 'game-profiles.json');
const ACCOUNTS_PATH = path.join(DATA_DIR, 'accounts.json');
const WISHLIST_PATH = path.join(DATA_DIR, 'wishlist.json');
const PRICE_HISTORY_PATH = path.join(DATA_DIR, 'price-history.json');
const LIBRARY_META_PATH = path.join(DATA_DIR, 'library-meta.json');
const MUSIC_ACCOUNTS_PATH = path.join(DATA_DIR, 'music-accounts.json');

const ALLOWED_GAME_TAGS = ['Preferiti', 'Da finire', 'In corso', 'Completati', 'Co-op', '4K Showcase'];

const DEFAULT_ACCOUNTS = {
  platforms: {},
  apiKeys: { itad: '', steam: '', openxbl: '' },
  ownedCache: { steam: [], updatedAt: null },
  redeemHistory: []
};

const DEFAULT_CONFIG = {
  replaceGameBar: true,
  previousGameBarValue: null,
  gameBarInitialized: false,
  autoStart: false,
  inputMode: 'xbox',
  hwProfile: 'Turbo',
  overlayShortcut: 'Alt+G',
  startFullscreen: true,
  hudMode: 'off',
  hudPosition: 'top-left',
  uiSounds: true,
  casaHubLightSync: false,
  companionLanEnabled: false,
  onboardingDone: false,
  fanConfig: {
    gpuMode: 'auto',
    gpuPreset: 'balanced',
    gpuTargetPct: 50,
    gpuZeroRpm: true,
    caseMode: 'auto',
    casePreset: 'balanced',
    caseTargetPct: 50,
    caseSource: 'max'
  }
};

function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(COVERS_DIR, { recursive: true });
}

function readJson(filePath, fallback) {
  const bakPath = `${filePath}.bak`;
  const tryParse = p => {
    const raw = fs.readFileSync(p, 'utf8');
    return JSON.parse(raw);
  };
  if (fs.existsSync(filePath)) {
    try {
      return tryParse(filePath);
    } catch (err) {
      logger.error('store', `Errore parsing JSON ${path.basename(filePath)}, provo backup`, err);
      if (fs.existsSync(bakPath)) {
        try {
          const recovered = tryParse(bakPath);
          logger.warn('store', `Ripristinato ${path.basename(filePath)} da backup .bak`);
          return recovered;
        } catch (bakErr) {
          logger.error('store', `Anche il backup ${path.basename(bakPath)} non e valido`, bakErr);
        }
      }
      return fallback;
    }
  }
  return fallback;
}

function writeJson(filePath, value) {
  ensureDirs();
  const tmpPath = `${filePath}.tmp`;
  const bakPath = `${filePath}.bak`;
  const content = JSON.stringify(value, null, 2);
  fs.writeFileSync(tmpPath, content, 'utf8');
  if (fs.existsSync(filePath)) {
    try {
      JSON.parse(fs.readFileSync(filePath, 'utf8'));
      fs.copyFileSync(filePath, bakPath);
    } catch {}
  }
  fs.renameSync(tmpPath, filePath);
}

function getConfig() {
  ensureDirs();
  const raw = readJson(CONFIG_PATH, {});
  const cfg = { ...DEFAULT_CONFIG, ...raw };
  if (raw.onboardingDone === undefined && raw.gameBarInitialized === true) {
    cfg.onboardingDone = true;
  }
  return cfg;
}

function saveConfig(patch) {
  const next = { ...getConfig(), ...patch };
  writeJson(CONFIG_PATH, next);
  return next;
}

function getCustomGames() {
  ensureDirs();
  const list = readJson(CUSTOM_GAMES_PATH, []);
  return Array.isArray(list) ? list : [];
}

function saveCustomGames(list) {
  writeJson(CUSTOM_GAMES_PATH, Array.isArray(list) ? list : []);
}

function getActivity() {
  ensureDirs();
  return readJson(ACTIVITY_PATH, {});
}

function recordLaunch(gameId) {
  const activity = getActivity();
  const prev = activity[gameId] || { lastPlayedAt: null, playSeconds: 0, launches: 0 };
  activity[gameId] = {
    ...prev,
    lastPlayedAt: new Date().toISOString(),
    launches: (prev.launches || 0) + 1
  };
  writeJson(ACTIVITY_PATH, activity);
  return activity[gameId];
}

function addPlayTime(gameId, seconds, meta = null) {
  if (!gameId || !seconds || seconds <= 0) return;
  const activity = getActivity();
  const prev = activity[gameId] || { lastPlayedAt: new Date().toISOString(), playSeconds: 0, launches: 0 };
  activity[gameId] = {
    ...prev,
    playSeconds: (prev.playSeconds || 0) + Math.round(seconds)
  };
  writeJson(ACTIVITY_PATH, activity);
  if (seconds >= 5) {
    recordSession({
      gameId,
      title: (meta && meta.title) || gameId,
      platform: (meta && meta.platform) || 'PC',
      durationSec: Math.round(seconds),
      endedAt: new Date().toISOString()
    });
  }
}

function getLibraryMeta() {
  ensureDirs();
  const raw = readJson(LIBRARY_META_PATH, {});
  return {
    tags: raw && typeof raw.tags === 'object' && raw.tags ? raw.tags : {},
    customCovers: raw && typeof raw.customCovers === 'object' && raw.customCovers ? raw.customCovers : {},
    saveDirs: raw && typeof raw.saveDirs === 'object' && raw.saveDirs ? raw.saveDirs : {},
    backups: raw && typeof raw.backups === 'object' && raw.backups ? raw.backups : {},
    sessions: Array.isArray(raw && raw.sessions) ? raw.sessions : [],
    hiddenGames: Array.isArray(raw && raw.hiddenGames) ? raw.hiddenGames : []
  };
}

function toggleHiddenGame(gameId) {
  if (!gameId) return getLibraryMeta();
  const meta = getLibraryMeta();
  const set = new Set(meta.hiddenGames || []);
  if (set.has(gameId)) set.delete(gameId);
  else set.add(gameId);
  meta.hiddenGames = [...set];
  return saveLibraryMeta(meta);
}

function saveLibraryMeta(data) {
  writeJson(LIBRARY_META_PATH, data);
  return data;
}

function toggleGameTag(gameId, tag) {
  if (!gameId || !ALLOWED_GAME_TAGS.includes(tag)) return getLibraryMeta();
  const meta = getLibraryMeta();
  const cur = Array.isArray(meta.tags[gameId]) ? meta.tags[gameId] : [];
  const next = cur.includes(tag) ? cur.filter(t => t !== tag) : [...cur, tag];
  if (next.length) meta.tags[gameId] = next;
  else delete meta.tags[gameId];
  return saveLibraryMeta(meta);
}

function setCustomCover(gameId, imagePath) {
  if (!gameId) return getLibraryMeta();
  const meta = getLibraryMeta();
  if (imagePath) meta.customCovers[gameId] = String(imagePath);
  else delete meta.customCovers[gameId];
  return saveLibraryMeta(meta);
}

function setGameSaveDir(gameId, dirPath) {
  if (!gameId) return getLibraryMeta();
  const meta = getLibraryMeta();
  if (dirPath) meta.saveDirs[gameId] = String(dirPath);
  else delete meta.saveDirs[gameId];
  return saveLibraryMeta(meta);
}

function addSaveBackupRecord(gameId, record) {
  if (!gameId || !record) return getLibraryMeta();
  const meta = getLibraryMeta();
  const list = Array.isArray(meta.backups[gameId]) ? meta.backups[gameId] : [];
  meta.backups[gameId] = [record, ...list].slice(0, 12);
  return saveLibraryMeta(meta);
}

function recordSession(entry) {
  const meta = getLibraryMeta();
  meta.sessions = [entry, ...meta.sessions].slice(0, 120);
  return saveLibraryMeta(meta);
}

function getGameProfiles() {
  ensureDirs();
  return readJson(PROFILES_PATH, {});
}

function getGameProfile(gameId) {
  if (!gameId) return null;
  return getGameProfiles()[gameId] || null;
}

function saveGameProfile(gameId, patch) {
  if (!gameId) return null;
  const all = getGameProfiles();
  all[gameId] = { ...(all[gameId] || {}), ...(patch || {}), updatedAt: new Date().toISOString() };
  writeJson(PROFILES_PATH, all);
  return all[gameId];
}

function deleteGameProfile(gameId) {
  if (!gameId) return false;
  const all = getGameProfiles();
  delete all[gameId];
  writeJson(PROFILES_PATH, all);
  return true;
}

function getAccountsConfig() {
  ensureDirs();
  const raw = readJson(ACCOUNTS_PATH, {});
  const rawKeys = raw && typeof raw.apiKeys === 'object' && raw.apiKeys ? raw.apiKeys : {};
  const mergedKeys = { ...DEFAULT_ACCOUNTS.apiKeys, ...rawKeys };
  let migrated = false;
  const decryptedKeys = {};
  for (const k of ['itad', 'steam', 'openxbl']) {
    const val = typeof mergedKeys[k] === 'string' ? mergedKeys[k] : '';
    if (secrets.needsMigration(val)) {
      migrated = true;
    }
    decryptedKeys[k] = secrets.decryptSecret(val);
  }
  const result = {
    platforms: raw && typeof raw.platforms === 'object' && raw.platforms ? raw.platforms : {},
    apiKeys: decryptedKeys,
    ownedCache: { ...DEFAULT_ACCOUNTS.ownedCache, ...(raw && typeof raw.ownedCache === 'object' && raw.ownedCache ? raw.ownedCache : {}) },
    redeemHistory: Array.isArray(raw && raw.redeemHistory) ? raw.redeemHistory : []
  };
  if (migrated) {
    logger.info('secrets', 'Migrazione trasparente chiavi API in accounts.json verso safeStorage');
    saveAccountsConfig(result);
  }
  return result;
}

function saveAccountsConfig(next) {
  const safeKeys = {};
  const srcKeys = (next && next.apiKeys && typeof next.apiKeys === 'object') ? next.apiKeys : {};
  for (const k of ['itad', 'steam', 'openxbl']) {
    const val = typeof srcKeys[k] === 'string' ? srcKeys[k] : '';
    safeKeys[k] = val ? secrets.encryptSecret(val) : '';
  }
  const toPersist = {
    ...(next || {}),
    apiKeys: safeKeys
  };
  writeJson(ACCOUNTS_PATH, toPersist);
  return next;
}

function updatePlatformAccount(platformId, patch) {
  if (!platformId) return null;
  const cfg = getAccountsConfig();
  cfg.platforms[platformId] = {
    ...(cfg.platforms[platformId] || {}),
    ...(patch || {})
  };
  saveAccountsConfig(cfg);
  return cfg.platforms[platformId];
}

function saveApiKey(provider, key) {
  const allowed = ['itad', 'steam', 'openxbl'];
  if (!allowed.includes(provider)) return null;
  const cfg = getAccountsConfig();
  cfg.apiKeys[provider] = String(key || '').trim();
  saveAccountsConfig(cfg);
  return cfg.apiKeys;
}

function getOwnedCache() {
  return getAccountsConfig().ownedCache;
}

function saveOwnedCache(platformId, items) {
  if (!platformId) return null;
  const cfg = getAccountsConfig();
  cfg.ownedCache[platformId] = Array.isArray(items) ? items : [];
  cfg.ownedCache.updatedAt = new Date().toISOString();
  saveAccountsConfig(cfg);
  return cfg.ownedCache;
}

function addRedeemHistory(entry) {
  const cfg = getAccountsConfig();
  const clean = {
    platformId: String(entry.platformId || ''),
    platformName: String(entry.platformName || ''),
    maskedCode: String(entry.maskedCode || '••••'),
    target: String(entry.target || 'inapp'),
    at: entry.at || new Date().toISOString()
  };
  cfg.redeemHistory = [clean, ...cfg.redeemHistory].slice(0, 20);
  saveAccountsConfig(cfg);
  return cfg.redeemHistory;
}

function getWishlistData() {
  ensureDirs();
  const raw = readJson(WISHLIST_PATH, {});
  return {
    items: Array.isArray(raw && raw.items) ? raw.items : [],
    alerts: Array.isArray(raw && raw.alerts) ? raw.alerts : []
  };
}

function saveWishlistData(data) {
  const clean = {
    items: Array.isArray(data && data.items) ? data.items : [],
    alerts: Array.isArray(data && data.alerts) ? data.alerts.slice(0, 50) : []
  };
  writeJson(WISHLIST_PATH, clean);
  return clean;
}

function getPriceHistoryMap() {
  ensureDirs();
  const raw = readJson(PRICE_HISTORY_PATH, {});
  return raw && typeof raw === 'object' ? raw : {};
}

function getPriceHistory(gameKey) {
  if (!gameKey) return [];
  const all = getPriceHistoryMap();
  const list = Array.isArray(all[gameKey]) ? all[gameKey] : [];
  return list.slice().sort((a, b) => (a.ts || 0) - (b.ts || 0));
}

function recordPricePoint(gameKey, point) {
  if (!gameKey || !point || typeof point.price !== 'number') return [];
  const all = getPriceHistoryMap();
  const list = Array.isArray(all[gameKey]) ? all[gameKey] : [];
  const ts = point.ts || Date.now();
  const last = list.length ? list[list.length - 1] : null;
  const changed = !last || Math.abs((last.price || 0) - point.price) >= 0.01 || (last.cut || 0) !== (point.cut || 0);
  const stale = !last || (ts - (last.ts || 0)) >= 6 * 3600 * 1000;
  if (changed || stale) {
    list.push({
      ts,
      price: Number(point.price),
      regular: Number(point.regular ?? point.price),
      cut: Number(point.cut || 0),
      currency: point.currency === 'USD' ? 'USD' : 'EUR',
      store: String(point.store || 'Store')
    });
    all[gameKey] = list.slice(-365);
    writeJson(PRICE_HISTORY_PATH, all);
  }
  return all[gameKey] || list;
}

function getMusicAccounts() {
  ensureDirs();
  const raw = readJson(MUSIC_ACCOUNTS_PATH, {});
  return {
    platforms: raw && typeof raw.platforms === 'object' && raw.platforms ? raw.platforms : {}
  };
}

function updateMusicAccount(platformId, patch) {
  if (!platformId) return null;
  const cfg = getMusicAccounts();
  cfg.platforms[platformId] = {
    ...(cfg.platforms[platformId] || {}),
    ...(patch || {})
  };
  writeJson(MUSIC_ACCOUNTS_PATH, cfg);
  return cfg.platforms[platformId];
}

module.exports = {
  DATA_DIR,
  COVERS_DIR,
  ensureDirs,
  readJson,
  writeJson,
  getConfig,
  saveConfig,
  getCustomGames,
  saveCustomGames,
  getActivity,
  recordLaunch,
  addPlayTime,
  getGameProfiles,
  getGameProfile,
  saveGameProfile,
  deleteGameProfile,
  getAccountsConfig,
  saveAccountsConfig,
  updatePlatformAccount,
  saveApiKey,
  getOwnedCache,
  saveOwnedCache,
  addRedeemHistory,
  getWishlistData,
  saveWishlistData,
  getPriceHistory,
  recordPricePoint,
  ALLOWED_GAME_TAGS,
  getLibraryMeta,
  saveLibraryMeta,
  toggleGameTag,
  toggleHiddenGame,
  setCustomCover,
  setGameSaveDir,
  addSaveBackupRecord,
  recordSession,
  getMusicAccounts,
  updateMusicAccount
};
