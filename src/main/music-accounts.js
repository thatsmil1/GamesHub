const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const MUSIC_PLATFORMS = [
  {
    id: 'spotify',
    name: 'Spotify',
    short: 'SP',
    color: '#1DB954',
    bg: 'rgba(29,185,84,0.16)',
    border: 'rgba(29,185,84,0.45)',
    homeUrl: 'https://open.spotify.com/',
    loginUrl: 'https://accounts.spotify.com/it/login',
    searchUrl: q => `https://open.spotify.com/search/${encodeURIComponent(q)}`,
    nativeUri: 'spotify:',
    nativeSearchUri: q => `spotify:search:${encodeURIComponent(q)}`,
    authCookies: [{ domain: 'spotify.com', names: ['sp_dc', 'sp_key'] }],
    drmNote: true
  },
  {
    id: 'ytmusic',
    name: 'YouTube Music',
    short: 'YT',
    color: '#FF3B30',
    bg: 'rgba(255,59,48,0.15)',
    border: 'rgba(255,59,48,0.45)',
    homeUrl: 'https://music.youtube.com/',
    loginUrl: 'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fmusic.youtube.com%2F',
    searchUrl: q => `https://music.youtube.com/search?q=${encodeURIComponent(q)}`,
    nativeUri: null,
    authCookies: [
      { domain: 'youtube.com', names: ['SAPISID', '__Secure-3PAPISID', 'LOGIN_INFO'] },
      { domain: 'google.com', names: ['SAPISID', '__Secure-3PAPISID', 'SID'] }
    ],
    drmNote: false
  },
  {
    id: 'applemusic',
    name: 'Apple Music',
    short: 'AM',
    color: '#FA2D48',
    bg: 'rgba(250,45,72,0.15)',
    border: 'rgba(250,45,72,0.45)',
    homeUrl: 'https://music.apple.com/it/browse',
    loginUrl: 'https://music.apple.com/it/browse',
    searchUrl: q => `https://music.apple.com/it/search?term=${encodeURIComponent(q)}`,
    nativeUri: 'music:',
    authCookies: [{ domain: 'apple.com', names: ['media-user-token', 'myacinfo', 'itspod'] }],
    drmNote: true
  },
  {
    id: 'amazonmusic',
    name: 'Amazon Music',
    short: 'AZ',
    color: '#25D1DA',
    bg: 'rgba(37,209,218,0.15)',
    border: 'rgba(37,209,218,0.45)',
    homeUrl: 'https://music.amazon.it/',
    loginUrl: 'https://music.amazon.it/',
    searchUrl: q => `https://music.amazon.it/search/${encodeURIComponent(q)}`,
    nativeUri: 'amazonmusic:',
    authCookies: [
      { domain: 'amazon.it', names: ['at-acbit', 'x-acbit', 'sess-at-acbit'] },
      { domain: 'amazon.com', names: ['at-main', 'x-main', 'sess-at-main'] }
    ],
    drmNote: true
  },
  {
    id: 'tidal',
    name: 'TIDAL',
    short: 'TD',
    color: '#E2E8F0',
    bg: 'rgba(226,232,240,0.12)',
    border: 'rgba(226,232,240,0.38)',
    homeUrl: 'https://listen.tidal.com/',
    loginUrl: 'https://login.tidal.com/',
    searchUrl: q => `https://listen.tidal.com/search?q=${encodeURIComponent(q)}`,
    nativeUri: 'tidal:',
    authCookies: [{ domain: 'tidal.com', names: ['token', 'sessionId', 'USER_ID', 'w'] }],
    drmNote: true
  },
  {
    id: 'deezer',
    name: 'Deezer',
    short: 'DZ',
    color: '#A238FF',
    bg: 'rgba(162,56,255,0.16)',
    border: 'rgba(162,56,255,0.45)',
    homeUrl: 'https://www.deezer.com/it/',
    loginUrl: 'https://www.deezer.com/it/login',
    searchUrl: q => `https://www.deezer.com/search/${encodeURIComponent(q)}`,
    nativeUri: 'deezer:',
    authCookies: [{ domain: 'deezer.com', names: ['arl', 'sid'] }],
    drmNote: true
  },
  {
    id: 'soundcloud',
    name: 'SoundCloud',
    short: 'SC',
    color: '#FF5500',
    bg: 'rgba(255,85,0,0.15)',
    border: 'rgba(255,85,0,0.45)',
    homeUrl: 'https://soundcloud.com/',
    loginUrl: 'https://soundcloud.com/signin',
    searchUrl: q => `https://soundcloud.com/search?q=${encodeURIComponent(q)}`,
    nativeUri: null,
    authCookies: [{ domain: 'soundcloud.com', names: ['oauth_token'] }],
    drmNote: false
  }
];

const openWindows = new Map();
let installedCache = { at: 0, map: {} };

function findPlatform(id) {
  return MUSIC_PLATFORMS.find(p => p.id === id) || null;
}

function isSafeExternalMusicUrl(url) {
  return typeof url === 'string' && /^(https?:\/\/|spotify:|music:|tidal:|deezer:|amazonmusic:)/i.test(url);
}

function detectInstalledApps() {
  const now = Date.now();
  if (now - installedCache.at < 60000 && Object.keys(installedCache.map).length) {
    return installedCache.map;
  }
  const localApp = process.env.LOCALAPPDATA || '';
  const appData = process.env.APPDATA || '';
  const map = {
    spotify: fs.existsSync(path.join(appData, 'Spotify', 'Spotify.exe')),
    ytmusic: fs.existsSync(path.join(localApp, 'Programs', 'youtube-music', 'YouTube Music.exe')),
    applemusic: false,
    amazonmusic: fs.existsSync(path.join(localApp, 'Amazon Music', 'Amazon Music.exe')),
    tidal: fs.existsSync(path.join(localApp, 'TIDAL', 'TIDAL.exe')),
    deezer: fs.existsSync(path.join(localApp, 'Programs', 'deezer-desktop', 'Deezer.exe')),
    soundcloud: false
  };
  try {
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-Command', "Get-AppxPackage | Where-Object { $_.Name -match 'Spotify|AppleMusic|YouTubeMusic|TIDAL|AmazonMusic|Deezer' } | Select-Object -ExpandProperty Name"],
      { encoding: 'utf8', timeout: 3500, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    const lines = out.toLowerCase();
    if (lines.includes('spotify')) map.spotify = true;
    if (lines.includes('applemusic')) map.applemusic = true;
    if (lines.includes('youtubemusic')) map.ytmusic = true;
    if (lines.includes('tidal')) map.tidal = true;
    if (lines.includes('amazonmusic')) map.amazonmusic = true;
    if (lines.includes('deezer')) map.deezer = true;
  } catch {}
  installedCache = { at: now, map };
  return map;
}

function detectLocalSpotifyLogin() {
  try {
    const localApp = process.env.LOCALAPPDATA || '';
    const appData = process.env.APPDATA || '';
    const candidates = [
      path.join(appData, 'Spotify', 'Users')
    ];
    // Microsoft Store Spotify Users directory
    const pkgsDir = path.join(localApp, 'Packages');
    if (fs.existsSync(pkgsDir)) {
      for (const name of fs.readdirSync(pkgsDir)) {
        if (/^SpotifyAB\.SpotifyMusic/i.test(name)) {
          candidates.push(path.join(pkgsDir, name, 'LocalState', 'Spotify', 'Users'));
        }
      }
    }
    for (const usersDir of candidates) {
      if (!fs.existsSync(usersDir)) continue;
      const dirs = fs.readdirSync(usersDir, { withFileTypes: true }).filter(d => d.isDirectory() && d.name.endsWith('-user'));
      if (dirs.length) {
        const raw = dirs[0].name.replace(/-user$/i, '');
        return { loggedIn: true, label: raw ? `Spotify (${raw})` : 'Account Spotify (App)' };
      }
    }
  } catch {}
  return { loggedIn: false, label: null };
}

async function checkMusicSessionLinked(session, plat) {
  if (!session || !Array.isArray(plat.authCookies) || !plat.authCookies.length) return false;
  try {
    const ses = session.fromPartition(`persist:music-${plat.id}`);
    for (const rule of plat.authCookies) {
      const cookies = await ses.cookies.get({ domain: rule.domain });
      if (cookies.some(c => rule.names.includes(c.name) && String(c.value || '').length > 4)) {
        return true;
      }
    }
  } catch {}
  return false;
}

async function getMusicSnapshot(deps = {}) {
  const { store, session } = deps;
  const savedMap = (store && store.getMusicAccounts().platforms) || {};
  const installedMap = detectInstalledApps();
  const localSpotify = detectLocalSpotifyLogin();

  const platforms = await Promise.all(MUSIC_PLATFORMS.map(async plat => {
    const saved = savedMap[plat.id] || {};
    const disconnectedByUser = Boolean(saved.disconnectedByUser);
    const webLinked = session ? await checkMusicSessionLinked(session, plat) : false;
    const localLogin = plat.id === 'spotify' ? localSpotify : { loggedIn: false, label: null };
    const installed = Boolean(installedMap[plat.id]);

    let label = saved.label || localLogin.label || null;
    if (!disconnectedByUser && (webLinked || localLogin.loggedIn)) {
      const nextSource = (webLinked && localLogin.loggedIn) ? 'both' : (webLinked ? 'web-session' : 'local-app');
      if (store && (!saved.linked || saved.label !== label || saved.linkedSource !== nextSource)) {
        store.updateMusicAccount(plat.id, {
          linked: true,
          disconnectedByUser: false,
          label: label || `Sessione ${plat.name}`,
          linkedSource: nextSource,
          linkedAt: saved.linkedAt || new Date().toISOString(),
          lastCheckedAt: new Date().toISOString()
        });
      }
      if (!label) label = `Sessione ${plat.name}`;
    }

    const linked = !disconnectedByUser && Boolean(saved.linked || webLinked || localLogin.loggedIn);
    return {
      id: plat.id,
      name: plat.name,
      short: plat.short,
      color: plat.color,
      bg: plat.bg,
      border: plat.border,
      homeUrl: plat.homeUrl,
      nativeUri: plat.nativeUri,
      installed,
      linked,
      webLinked,
      localLoggedIn: localLogin.loggedIn,
      drmNote: plat.drmNote,
      label: linked ? (label || 'Collegato') : (installed ? 'App installata' : 'Non collegato')
    };
  }));

  return {
    platforms,
    linkedCount: platforms.filter(p => p.linked).length,
    totalCount: platforms.length
  };
}

async function openMusicPlatform(opts = {}, deps = {}) {
  const { platformId, url, target = 'auto' } = opts;
  const plat = findPlatform(platformId);
  if (!plat) return { ok: false, error: 'Piattaforma musicale non valida.' };
  const { BrowserWindow, session, shell, store, getMainWindow, broadcast } = deps;

  if (store) {
    store.updateMusicAccount(plat.id, { disconnectedByUser: false });
  }

  const installedMap = detectInstalledApps();
  const isInstalled = Boolean(installedMap[plat.id]);
  const finalUrl = (url && /^https?:\/\//i.test(url)) ? url : plat.homeUrl;

  if (target === 'browser' || (target === 'auto' && !(isInstalled && plat.drmNote && plat.nativeUri))) {
    if (shell && isSafeExternalMusicUrl(finalUrl)) await shell.openExternal(finalUrl);
    return { ok: true, mode: 'browser', url: finalUrl, name: plat.name };
  }

  if ((target === 'native' || (target === 'auto' && isInstalled && plat.drmNote)) && plat.nativeUri) {
    const uri = (opts.nativeUrl && isSafeExternalMusicUrl(opts.nativeUrl)) ? opts.nativeUrl : plat.nativeUri;
    if (shell) await shell.openExternal(uri);
    return { ok: true, mode: 'native', url: uri, name: plat.name };
  }

  if (!BrowserWindow) {
    if (shell) await shell.openExternal(finalUrl);
    return { ok: true, mode: 'browser', url: finalUrl, name: plat.name };
  }

  const existing = openWindows.get(plat.id);
  if (existing && !existing.isDestroyed()) {
    try {
      if (existing.getURL() !== finalUrl) await existing.loadURL(finalUrl);
      existing.show();
      existing.focus();
      return { ok: true, mode: 'inapp', reused: true, url: finalUrl, name: plat.name };
    } catch {}
  }

  const mainWin = typeof getMainWindow === 'function' ? getMainWindow() : null;
  const win = new BrowserWindow({
    width: 1220,
    height: 820,
    minWidth: 880,
    minHeight: 600,
    title: `GamesHub Musica — ${plat.name}`,
    backgroundColor: '#090612',
    autoHideMenuBar: true,
    parent: (mainWin && !mainWin.isDestroyed() && mainWin.isVisible()) ? mainWin : undefined,
    webPreferences: {
      partition: `persist:music-${plat.id}`,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  try {
    const cleanUa = win.webContents.getUserAgent()
      .replace(/\s*Electron\/\S+/i, '')
      .replace(/\s*GamesHub\/\S+/i, '');
    win.webContents.setUserAgent(cleanUa);
  } catch {}

  const syncAfterNav = async () => {
    try {
      if (!session || !store) return;
      const linkedNow = await checkMusicSessionLinked(session, plat);
      if (linkedNow) {
        store.updateMusicAccount(plat.id, {
          linked: true,
          disconnectedByUser: false,
          label: `Sessione ${plat.name}`,
          linkedSource: 'web-session',
          lastCheckedAt: new Date().toISOString()
        });
        if (typeof broadcast === 'function') {
          const snap = await getMusicSnapshot(deps);
          broadcast('music:updated', snap);
        }
      }
    } catch {}
  };

  win.webContents.on('did-navigate', () => { setTimeout(syncAfterNav, 800); });
  win.webContents.on('did-finish-load', () => { setTimeout(syncAfterNav, 800); });
  win.on('closed', () => {
    openWindows.delete(plat.id);
    syncAfterNav();
  });

  openWindows.set(plat.id, win);
  await win.loadURL(finalUrl).catch(() => {});
  return { ok: true, mode: 'inapp', url: finalUrl, name: plat.name };
}

async function searchMusic({ platformId = 'spotify', query = '', target = 'auto' } = {}, deps = {}) {
  const plat = findPlatform(platformId);
  if (!plat) return { ok: false, error: 'Piattaforma non valida.' };
  const q = String(query || '').trim();
  if (!q) return openMusicPlatform({ platformId, target }, deps);
  const webUrl = plat.searchUrl(q);
  const nativeUrl = typeof plat.nativeSearchUri === 'function' ? plat.nativeSearchUri(q) : null;
  return openMusicPlatform({ platformId, url: webUrl, nativeUrl, target }, deps);
}

async function unlinkMusicPlatform(platformId, deps = {}) {
  const plat = findPlatform(platformId);
  if (!plat) return { ok: false, error: 'Piattaforma musicale non valida.' };

  const existing = openWindows.get(plat.id);
  if (existing && !existing.isDestroyed()) {
    try { existing.close(); } catch {}
    openWindows.delete(plat.id);
  }
  if (deps.session) {
    try {
      const ses = deps.session.fromPartition(`persist:music-${plat.id}`);
      await ses.clearStorageData();
    } catch {}
  }
  if (deps.store) {
    deps.store.updateMusicAccount(plat.id, {
      linked: false,
      disconnectedByUser: true,
      label: null,
      linkedSource: null,
      unlinkedAt: new Date().toISOString()
    });
  }
  const snapshot = await getMusicSnapshot(deps);
  if (typeof deps.broadcast === 'function') deps.broadcast('music:updated', snapshot);
  return { ok: true, name: plat.name, snapshot };
}

module.exports = {
  MUSIC_PLATFORMS,
  getMusicSnapshot,
  openMusicPlatform,
  searchMusic,
  unlinkMusicPlatform
};
