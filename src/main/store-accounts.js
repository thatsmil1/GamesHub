const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const STEAM_LOGINUSERS = 'C:\\Program Files (x86)\\Steam\\config\\loginusers.vdf';
const SAFE_NATIVE_PROTO_RE = /^(steam|ms-windows-store|xbox|ms-xbox-app|com\.epicgames\.launcher|goggalaxy|uplay|origin2|battlenet|amazon-games):\/\//i;
let xboxRegCache = { at: 0, info: { loggedIn: false, label: null, accountId: null } };

const PLATFORMS = [
  {
    id: 'steam',
    name: 'Steam',
    brandKey: 'Steam',
    storeUrl: 'https://store.steampowered.com/?l=italian',
    loginUrl: 'https://store.steampowered.com/login/',
    redeemUrl: 'https://store.steampowered.com/account/registerkey',
    redeemTemplate: 'https://store.steampowered.com/account/registerkey?key={CODE}',
    nativeStoreUri: 'steam://store/',
    nativeRedeemUri: 'steam://open/main',
    authCookies: ['steamLoginSecure'],
    tip: 'Il codice viene precompilato automaticamente nella pagina ufficiale Steam con il tuo account collegato.'
  },
  {
    id: 'xbox',
    name: 'Xbox',
    brandKey: 'Xbox',
    storeUrl: 'https://www.xbox.com/it-IT/games/all-games/pc',
    loginUrl: 'https://www.xbox.com/it-IT/',
    redeemUrl: 'https://redeem.microsoft.com/',
    redeemTemplate: null,
    nativeStoreUri: 'xbox://',
    nativeRedeemUri: 'ms-windows-store://redeem',
    authCookies: ['RPSSecAuth', 'WLSSC', 'MSAuth', 'MSPAuth'],
    tip: 'Usa "Apri App Ufficiale" per aprire direttamente il riscatto del Microsoft Store, oppure riscatta nella sessione Xbox collegata (codice copiato negli appunti).'
  },
  {
    id: 'epic',
    name: 'Epic Games',
    brandKey: 'Epic',
    storeUrl: 'https://store.epicgames.com/it/',
    loginUrl: 'https://www.epicgames.com/id/login',
    redeemUrl: 'https://store.epicgames.com/it/redeem',
    redeemTemplate: null,
    nativeStoreUri: 'com.epicgames.launcher://store',
    nativeRedeemUri: 'com.epicgames.launcher://store',
    authCookies: ['EPIC_SSO_RM', 'EPIC_SESSION_AP', 'EPIC_BEARER_TOKEN'],
    tip: 'Il codice viene copiato negli appunti e si apre subito la pagina ufficiale Epic Redeem con la tua sessione.'
  },
  {
    id: 'gog',
    name: 'GOG',
    brandKey: 'GOG',
    storeUrl: 'https://www.gog.com/en/games?discounted=true',
    loginUrl: 'https://www.gog.com/',
    redeemUrl: 'https://www.gog.com/redeem',
    redeemTemplate: 'https://www.gog.com/redeem/{CODE}',
    nativeStoreUri: 'goggalaxy://',
    nativeRedeemUri: 'goggalaxy://',
    authCookies: ['gog-al'],
    tip: 'Il codice viene precompilato automaticamente nella pagina GOG Redeem nella tua sessione collegata.'
  },
  {
    id: 'amazon',
    name: 'Amazon Gaming',
    brandKey: 'Amazon',
    storeUrl: 'https://gaming.amazon.com/home',
    loginUrl: 'https://gaming.amazon.com/home',
    redeemUrl: 'https://gaming.amazon.com/home',
    redeemTemplate: null,
    nativeStoreUri: 'amazon-games://',
    nativeRedeemUri: null,
    authCookies: ['at-main', 'x-main', 'sess-at-main'],
    tip: 'Apre Prime/Amazon Gaming con la tua sessione collegata (codice copiato negli appunti).'
  },
  {
    id: 'ea',
    name: 'EA App',
    brandKey: 'EA',
    storeUrl: 'https://www.ea.com/it-it/games',
    loginUrl: 'https://www.ea.com/it-it/login',
    redeemUrl: 'https://www.ea.com/redeem',
    redeemTemplate: null,
    nativeStoreUri: 'origin2://',
    nativeRedeemUri: 'origin2://',
    authCookies: ['remid', 'sid'],
    tip: 'Codice copiato negli appunti: incolla nella pagina EA Redeem o nella EA App.'
  },
  {
    id: 'ubisoft',
    name: 'Ubisoft',
    brandKey: 'Ubisoft',
    storeUrl: 'https://store.ubisoft.com/it/home',
    loginUrl: 'https://connect.ubisoft.com/login',
    redeemUrl: 'https://redeem.ubisoft.com/',
    redeemTemplate: null,
    nativeStoreUri: 'uplay://',
    nativeRedeemUri: 'uplay://',
    authCookies: ['ubi_session', 'auth_token'],
    tip: 'Codice copiato negli appunti: incolla su Ubisoft Redeem o in Ubisoft Connect.'
  },
  {
    id: 'battlenet',
    name: 'Battle.net',
    brandKey: 'Battle.net',
    storeUrl: 'https://eu.shop.battle.net/it-it',
    loginUrl: 'https://eu.battle.net/login/it/',
    redeemUrl: 'https://account.battle.net/overview',
    redeemTemplate: null,
    nativeStoreUri: 'battlenet://',
    nativeRedeemUri: 'battlenet://',
    authCookies: ['BA-tassadar', 'web.id'],
    tip: 'Codice copiato negli appunti: incolla nella sezione Riscatta un codice del tuo account Battle.net.'
  },
  {
    id: 'playstation',
    name: 'PlayStation',
    brandKey: 'PS5 Remote',
    storeUrl: 'https://store.playstation.com/it-it/pages/latest',
    loginUrl: 'https://store.playstation.com/it-it/pages/latest',
    redeemUrl: 'https://store.playstation.com/it-it/pages/latest',
    redeemTemplate: null,
    nativeStoreUri: null,
    nativeRedeemUri: null,
    authCookies: ['npsso', 'pdccws_p'],
    tip: 'Codice copiato negli appunti: apri il menu profilo su PlayStation Store → Riscatta codice.'
  }
];

const openWindows = new Map();

function findPlatform(platformId) {
  return PLATFORMS.find(p => p.id === platformId) || null;
}

function detectLocalSteamUser() {
  try {
    if (!fs.existsSync(STEAM_LOGINUSERS)) return null;
    const raw = fs.readFileSync(STEAM_LOGINUSERS, 'utf8');
    const re = /"(\d{15,20})"\s*\{([^{}]*)\}/g;
    let match;
    let fallback = null;
    while ((match = re.exec(raw)) !== null) {
      const steamId64 = match[1];
      const body = match[2];
      const pMatch = body.match(/"PersonaName"\s+"([^"]+)"/i);
      const aMatch = body.match(/"AccountName"\s+"([^"]+)"/i);
      const recent = /"MostRecent"\s+"1"/i.test(body);
      const info = {
        steamId64,
        personaName: pMatch ? pMatch[1] : null,
        accountName: aMatch ? aMatch[1] : null
      };
      if (recent) return info;
      if (!fallback) fallback = info;
    }
    return fallback;
  } catch {
    return null;
  }
}

async function checkSessionLinked(sessionMod, plat) {
  if (!sessionMod || !plat) return false;
  try {
    const ses = sessionMod.fromPartition(`persist:store-${plat.id}`);
    const cookies = await ses.cookies.get({});
    const wanted = new Set((plat.authCookies || []).map(c => c.toLowerCase()));
    return cookies.some(c => wanted.has(String(c.name || '').toLowerCase()) && Boolean(c.value));
  } catch {
    return false;
  }
}

function maskKey(k) {
  const s = String(k || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function maskCode(code) {
  const s = String(code || '').trim();
  if (!s) return '••••';
  if (s.length <= 6) return '••••';
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}

function isSafeHttpUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}

async function emitAccountsUpdate(deps) {
  if (!deps || typeof deps.broadcast !== 'function') return;
  try {
    const snap = await getAccountsSnapshot(deps);
    deps.broadcast('accounts:updated', snap);
  } catch {}
}

function detectLocalXboxUser() {
  const now = Date.now();
  if (now - xboxRegCache.at < 30000) return xboxRegCache.info;
  let info = { loggedIn: false, label: null, accountId: null };
  try {
    const out = execFileSync('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\XboxLive'], {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const readVal = name => {
      const m = out.match(new RegExp(`^\\s*${name}\\s+REG_\\w+\\s+(.+)$`, 'im'));
      return m ? m[1].trim() : '';
    };
    const signedIn = readVal('HasFiredSignInEvent');
    const modernTag = readVal('ModernGamertag');
    const tag = readVal('Gamertag');
    const xuid = readVal('Xuid');
    if (signedIn === '0x1' || modernTag || tag) {
      info = {
        loggedIn: true,
        label: modernTag || tag || 'Account Xbox',
        accountId: xuid || null
      };
    }
  } catch {}
  xboxRegCache = { at: now, info };
  return info;
}

function detectLocalPlatformLogin(platformId) {
  const none = { loggedIn: false, label: null, accountId: null };
  const localApp = process.env.LOCALAPPDATA || '';
  const appData = process.env.APPDATA || '';
  try {
    if (platformId === 'steam') {
      const s = detectLocalSteamUser();
      if (!s) return none;
      return { loggedIn: true, label: s.personaName || s.accountName || 'Account Steam', accountId: s.steamId64 || null };
    }
    if (platformId === 'xbox') {
      return detectLocalXboxUser();
    }
    if (platformId === 'gog') {
      const p = path.join(localApp, 'GOG.com', 'Galaxy', 'Configuration', 'config.json');
      if (!fs.existsSync(p)) return none;
      const cfg = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (cfg && (cfg.username || cfg.userId) && cfg.keepLoggedIn !== false) {
        return { loggedIn: true, label: cfg.username || String(cfg.userId), accountId: cfg.userId ? String(cfg.userId) : null };
      }
      return none;
    }
    if (platformId === 'epic') {
      const paths = [
        path.join(localApp, 'EpicGamesLauncher', 'Saved', 'Config', 'Windows', 'GameUserSettings.ini'),
        path.join(localApp, 'EpicGamesLauncher', 'Saved', 'Config', 'WindowsEditor', 'GameUserSettings.ini')
      ];
      for (const p of paths) {
        if (!fs.existsSync(p)) continue;
        const txt = fs.readFileSync(p, 'utf8');
        const sec = txt.split(/\[RememberMe\]/i)[1] || '';
        const block = sec.split(/\r?\n\[/)[0] || '';
        if (/Enable=True/i.test(block) && /Data=\S{11,}/i.test(block)) {
          return { loggedIn: true, label: 'Account Epic (App)', accountId: null };
        }
      }
      return none;
    }
    if (platformId === 'amazon') {
      const db = path.join(localApp, 'Amazon Games', 'Data', 'Games', 'Sql', 'GameInstallInfo.sqlite');
      const fuel = path.join(localApp, 'Amazon Games', 'Data', 'fuel.json');
      const ud = path.join(localApp, 'Amazon Games', 'Data', 'UserData');
      if (fs.existsSync(db) || fs.existsSync(fuel) || fs.existsSync(ud)) {
        return { loggedIn: true, label: 'Account Amazon (App)', accountId: null };
      }
      return none;
    }
    if (platformId === 'ea') {
      const dir = path.join(localApp, 'Electronic Arts', 'EA Desktop');
      if (!fs.existsSync(dir)) return none;
      const files = fs.readdirSync(dir);
      if (files.some(f => /^user_.*\.ini$/i.test(f))) {
        return { loggedIn: true, label: 'Account EA (App)', accountId: null };
      }
      return none;
    }
    if (platformId === 'ubisoft') {
      const usersDat = path.join(localApp, 'Ubisoft Game Launcher', 'users.dat');
      const settingsYaml = path.join(localApp, 'Ubisoft Game Launcher', 'settings.yaml');
      if (fs.existsSync(usersDat)) {
        return { loggedIn: true, label: 'Account Ubisoft (App)', accountId: null };
      }
      if (fs.existsSync(settingsYaml)) {
        const y = fs.readFileSync(settingsYaml, 'utf8');
        if (/^\s*user:\s*\S+/m.test(y)) {
          return { loggedIn: true, label: 'Account Ubisoft (App)', accountId: null };
        }
      }
      return none;
    }
    if (platformId === 'battlenet') {
      const p = path.join(appData, 'Battle.net', 'Battle.net.config');
      if (!fs.existsSync(p)) return none;
      const cfg = JSON.parse(fs.readFileSync(p, 'utf8'));
      const names = String(cfg?.Client?.SavedAccountNames || '').trim();
      if (names) {
        const first = names.split(',')[0].trim();
        return { loggedIn: true, label: first || 'Account Battle.net', accountId: null };
      }
      return none;
    }
    if (platformId === 'playstation') {
      const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
      const pf = process.env.ProgramFiles || 'C:\\Program Files';
      const sonyExe = fs.existsSync(path.join(pf86, 'Sony', 'PS Remote Play', 'RemotePlay.exe')) || fs.existsSync(path.join(pf, 'Sony', 'PS Remote Play', 'RemotePlay.exe'));
      if (sonyExe) {
        return { loggedIn: true, label: 'PS Remote Play (App)', accountId: null };
      }
      const p = 'C:\\Dev\\PS5RemoteDeck\\config\\ps5_credentials.json';
      if (!fs.existsSync(p)) return none;
      const cfg = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (cfg && cfg.host) {
        return { loggedIn: true, label: String(cfg.server_nickname || 'PS5 Remote Play'), accountId: null };
      }
      return none;
    }
  } catch {}
  return none;
}

async function getAccountsSnapshot(deps) {
  const { store, session, getCurrentLibrary } = deps || {};
  const cfg = store ? store.getAccountsConfig() : { platforms: {}, apiKeys: {}, ownedCache: { steam: [] }, redeemHistory: [] };
  const libSummary = (typeof getCurrentLibrary === 'function' ? getCurrentLibrary()?.platformSummary : []) || [];
  const localSteam = detectLocalSteamUser();

  const platforms = await Promise.all(PLATFORMS.map(async plat => {
    const saved = cfg.platforms[plat.id] || {};
    const webSessionLinked = session ? await checkSessionLinked(session, plat) : false;
    const localLogin = detectLocalPlatformLogin(plat.id);
    const disconnectedByUser = Boolean(saved.disconnectedByUser);
    const summaryHit = libSummary.find(s => s.platform === plat.brandKey);
    const localInstalled = Boolean(summaryHit && summaryHit.installed);

    let nextLabel = saved.label || localLogin.label || null;
    let nextAccountId = saved.accountId || localLogin.accountId || null;
    let nextSource = saved.linkedSource || null;

    if (!disconnectedByUser && (webSessionLinked || localLogin.loggedIn)) {
      nextSource = (webSessionLinked && localLogin.loggedIn)
        ? 'both'
        : (webSessionLinked ? 'web-session' : 'local-app');
      if (store && (!saved.linked || !saved.permanent || saved.label !== nextLabel || saved.linkedSource !== nextSource)) {
        store.updatePlatformAccount(plat.id, {
          linked: true,
          permanent: true,
          disconnectedByUser: false,
          label: nextLabel,
          accountId: nextAccountId,
          linkedSource: nextSource,
          linkedAt: saved.linkedAt || new Date().toISOString(),
          lastCheckedAt: new Date().toISOString()
        });
      }
    }

    const linked = !disconnectedByUser && Boolean(saved.linked || webSessionLinked || localLogin.loggedIn);
    return {
      id: plat.id,
      name: plat.name,
      brandKey: plat.brandKey,
      storeUrl: plat.storeUrl,
      loginUrl: plat.loginUrl,
      redeemUrl: plat.redeemUrl,
      hasPrefillRedeem: Boolean(plat.redeemTemplate),
      nativeStoreUri: plat.nativeStoreUri,
      nativeRedeemUri: plat.nativeRedeemUri,
      tip: plat.tip,
      linked,
      permanent: linked,
      disconnectedByUser,
      localLoggedIn: Boolean(localLogin.loggedIn),
      webSessionLinked,
      linkedSource: nextSource,
      localInstalled,
      localGamesCount: summaryHit ? summaryHit.count : 0,
      label: nextLabel,
      lastCheckedAt: saved.lastCheckedAt || null
    };
  }));

  const apiKeys = cfg.apiKeys || {};
  const apiKeysMeta = {
    itad: { configured: Boolean(apiKeys.itad), masked: maskKey(apiKeys.itad) },
    steam: { configured: Boolean(apiKeys.steam), masked: maskKey(apiKeys.steam) },
    openxbl: { configured: Boolean(apiKeys.openxbl), masked: maskKey(apiKeys.openxbl) }
  };

  return {
    platforms,
    linkedCount: platforms.filter(p => p.linked).length,
    totalCount: platforms.length,
    apiKeysMeta,
    localSteam,
    steamOwnedCount: Array.isArray(cfg.ownedCache?.steam) ? cfg.ownedCache.steam.length : 0,
    steamOwnedUpdatedAt: cfg.ownedCache?.updatedAt || null,
    redeemHistory: cfg.redeemHistory || []
  };
}

async function openStoreWindow(opts = {}, deps = {}) {
  const { platformId, url, title, target = 'browser' } = opts;
  const isWebReader = platformId === 'web' && isSafeHttpUrl(url);
  const plat = isWebReader
    ? { id: 'web', name: title || 'Browser', storeUrl: url, nativeStoreUri: null, authCookies: [] }
    : findPlatform(platformId);
  if (!plat) return { ok: false, error: 'Piattaforma non valida.' };

  const finalUrl = isSafeHttpUrl(url) ? url : plat.storeUrl;
  const { BrowserWindow, session, shell, store, getMainWindow } = deps;

  if (!isWebReader && store && (target === 'inapp' || target === 'native' || target === 'browser')) {
    const localLogin = detectLocalPlatformLogin(plat.id);
    if (localLogin.loggedIn) {
      store.updatePlatformAccount(plat.id, {
        linked: true,
        permanent: true,
        disconnectedByUser: false,
        label: localLogin.label,
        accountId: localLogin.accountId,
        linkedSource: 'local-app',
        linkedAt: new Date().toISOString(),
        lastCheckedAt: new Date().toISOString()
      });
    } else if (target !== 'browser') {
      store.updatePlatformAccount(plat.id, { disconnectedByUser: false });
    }
  }

  if (isWebReader || target === 'browser') {
    if (shell) await shell.openExternal(finalUrl);
    return { ok: true, mode: 'browser', url: finalUrl };
  }

  if (target === 'native' && plat.nativeStoreUri) {
    if (shell) await shell.openExternal(plat.nativeStoreUri);
    return { ok: true, mode: 'native', url: plat.nativeStoreUri };
  }

  if (!BrowserWindow) {
    if (shell) await shell.openExternal(finalUrl);
    return { ok: true, mode: 'browser', url: finalUrl };
  }

  const existing = openWindows.get(plat.id);
  if (existing && !existing.isDestroyed()) {
    try {
      if (existing.getURL() !== finalUrl) await existing.loadURL(finalUrl);
      existing.show();
      existing.focus();
      return { ok: true, mode: 'inapp', reused: true, url: finalUrl };
    } catch {}
  }

  const mainWin = typeof getMainWindow === 'function' ? getMainWindow() : null;
  const partition = `persist:store-${plat.id}`;
  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: `GamesHub — ${plat.name}`,
    backgroundColor: '#090612',
    autoHideMenuBar: true,
    parent: (mainWin && !mainWin.isDestroyed() && mainWin.isVisible()) ? mainWin : undefined,
    webPreferences: {
      partition,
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

  win.webContents.setWindowOpenHandler(({ url: popupUrl }) => {
    if (SAFE_NATIVE_PROTO_RE.test(popupUrl || '')) {
      if (shell) shell.openExternal(popupUrl);
      return { action: 'deny' };
    }
    if (isSafeHttpUrl(popupUrl)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          backgroundColor: '#090612',
          webPreferences: {
            partition,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
          }
        }
      };
    }
    return { action: 'deny' };
  });

  const refreshLinkedState = async () => {
    if (!store || !session) return;
    const cookieLinked = await checkSessionLinked(session, plat);
    const prev = store.getAccountsConfig().platforms[plat.id] || {};
    if (cookieLinked && !prev.disconnectedByUser) {
      store.updatePlatformAccount(plat.id, {
        linked: true,
        permanent: true,
        disconnectedByUser: false,
        linkedSource: prev.linkedSource === 'local-app' ? 'both' : 'web-session',
        linkedAt: prev.linkedAt || new Date().toISOString(),
        lastCheckedAt: new Date().toISOString()
      });
      await emitAccountsUpdate(deps);
    }
  };

  win.webContents.on('did-finish-load', () => { refreshLinkedState().catch(() => {}); });
  win.on('closed', () => {
    openWindows.delete(plat.id);
    refreshLinkedState().catch(() => {});
  });

  openWindows.set(plat.id, win);
  await win.loadURL(finalUrl).catch(() => {});
  return { ok: true, mode: 'inapp', url: finalUrl };
}

async function unlinkPlatform(platformId, deps = {}) {
  const plat = findPlatform(platformId);
  if (!plat) return { ok: false, error: 'Piattaforma non valida.' };

  const existing = openWindows.get(plat.id);
  if (existing && !existing.isDestroyed()) {
    try { existing.close(); } catch {}
    openWindows.delete(plat.id);
  }

  if (deps.session) {
    try {
      const ses = deps.session.fromPartition(`persist:store-${plat.id}`);
      await ses.clearStorageData();
    } catch {}
  }

  if (deps.store) {
    deps.store.updatePlatformAccount(plat.id, {
      linked: false,
      permanent: false,
      disconnectedByUser: true,
      label: null,
      accountId: null,
      linkedSource: null,
      unlinkedAt: new Date().toISOString(),
      lastCheckedAt: new Date().toISOString()
    });
  }

  const snapshot = await getAccountsSnapshot(deps);
  await emitAccountsUpdate(deps);
  return { ok: true, platformName: plat.name, snapshot };
}

async function syncSteamOwnedGames(deps = {}) {
  const { store } = deps;
  if (!store) return { ok: false, error: 'Store non disponibile.' };
  const cfg = store.getAccountsConfig();
  const key = String(cfg.apiKeys?.steam || '').trim();
  const localSteam = detectLocalSteamUser();
  if (!key) return { ok: false, error: 'Inserisci prima la Steam Web API Key.' };
  if (!localSteam || !localSteam.steamId64) {
    return { ok: false, error: 'SteamID64 locale non rilevato. Apri Steam almeno una volta.' };
  }

  try {
    const url = `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${encodeURIComponent(key)}&steamid=${encodeURIComponent(localSteam.steamId64)}&include_appinfo=1&include_played_free_games=1`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8500) });
    if (!res.ok) return { ok: false, error: `Steam ha risposto HTTP ${res.status}.` };
    const data = await res.json();
    const gamesRaw = Array.isArray(data?.response?.games) ? data.response.games : [];
    const normalized = gamesRaw.map(g => ({
      appid: String(g.appid),
      name: String(g.name || ''),
      playtimeMinutes: Number(g.playtime_forever || 0)
    }));
    store.saveOwnedCache('steam', normalized);
    return { ok: true, count: normalized.length, snapshot: await getAccountsSnapshot(deps) };
  } catch (err) {
    return { ok: false, error: `Errore sync Steam: ${err.message}` };
  }
}

async function saveAndVerifyApiKey({ provider, apiKey } = {}, deps = {}) {
  const allowed = ['itad', 'steam', 'openxbl'];
  if (!allowed.includes(provider)) return { ok: false, error: 'Provider API non valido.' };
  const key = String(apiKey || '').trim();
  if (!key) return { ok: false, error: 'Inserisci una chiave API valida.' };

  try {
    if (provider === 'itad') {
      const url = `https://api.isthereanydeal.com/games/search/v1?title=Control&results=1&key=${encodeURIComponent(key)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return { ok: false, error: `Chiave IsThereAnyDeal rifiutata (HTTP ${res.status}).` };
      const data = await res.json();
      if (!Array.isArray(data)) return { ok: false, error: 'Risposta ITAD inattesa.' };
      deps.store.saveApiKey('itad', key);
      return { ok: true, message: 'Chiave IsThereAnyDeal verificata e salvata!', snapshot: await getAccountsSnapshot(deps) };
    }

    if (provider === 'steam') {
      const localSteam = detectLocalSteamUser();
      const testId = (localSteam && localSteam.steamId64) || '76561197960435530';
      const url = `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${encodeURIComponent(key)}&steamids=${encodeURIComponent(testId)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return { ok: false, error: `Chiave Steam Web API rifiutata (HTTP ${res.status}).` };
      const data = await res.json();
      const player = data?.response?.players?.[0] || null;
      deps.store.saveApiKey('steam', key);
      if (localSteam && player?.personaname) {
        deps.store.updatePlatformAccount('steam', { label: player.personaname });
        await syncSteamOwnedGames(deps).catch(() => {});
      }
      return {
        ok: true,
        message: player?.personaname ? `Steam API collegata (${player.personaname})!` : 'Steam Web API verificata e salvata!',
        snapshot: await getAccountsSnapshot(deps)
      };
    }

    if (provider === 'openxbl') {
      const headers = {
        'X-Authorization': key,
        Accept: 'application/json',
        'Accept-Language': 'it-IT,en-US;q=0.9',
        'User-Agent': 'GamesHub/0.1'
      };
      let res = null;
      let lastErr = null;
      try {
        res = await fetch('https://api.xbl.io/v2/account', {
          headers,
          signal: AbortSignal.timeout(25000)
        });
      } catch (e1) {
        lastErr = e1;
        res = await fetch('https://xbl.io/api/v2/account', {
          headers,
          signal: AbortSignal.timeout(25000)
        });
      }
      if (!res && lastErr) throw lastErr;
      if (res.status === 401 || res.status === 403) {
        return { ok: false, error: `Chiave OpenXBL non valida o scaduta (HTTP ${res.status}).` };
      }
      if (!res.ok) return { ok: false, error: `Chiave OpenXBL rifiutata (HTTP ${res.status}).` };
      const data = await res.json().catch(() => ({}));
      const settings = data?.profileUsers?.[0]?.settings || [];
      const tagSetting =
        settings.find(s => s && s.id === 'ModernGamertag' && s.value) ||
        settings.find(s => s && s.id === 'Gamertag' && s.value) ||
        null;
      const gamertag = tagSetting ? String(tagSetting.value).trim() : '';
      deps.store.saveApiKey('openxbl', key);
      if (gamertag) {
        deps.store.updatePlatformAccount('xbox', { label: gamertag });
      }
      return {
        ok: true,
        message: gamertag ? `OpenXBL collegato (${gamertag})!` : 'Chiave OpenXBL verificata e salvata!',
        snapshot: await getAccountsSnapshot(deps)
      };
    }
  } catch (err) {
    if (err && (err.name === 'TimeoutError' || /timeout|aborted/i.test(err.message || ''))) {
      return {
        ok: false,
        error: 'Timeout server esterno (riprova tra qualche secondo — Xbox Live/OpenXBL a volte impiega 10-20s al primo accesso).'
      };
    }
    return { ok: false, error: `Verifica fallita: ${err.message}` };
  }

  return { ok: false, error: 'Errore sconosciuto.' };
}

async function clearApiKey(provider, deps = {}) {
  const allowed = ['itad', 'steam', 'openxbl'];
  if (!allowed.includes(provider)) return { ok: false, error: 'Provider non valido.' };
  deps.store.saveApiKey(provider, '');
  return { ok: true, snapshot: await getAccountsSnapshot(deps) };
}

async function redeemCode({ platformId, code, target = 'browser' } = {}, deps = {}) {
  const plat = findPlatform(platformId);
  if (!plat) return { ok: false, error: 'Piattaforma non valida.' };

  const cleanCode = String(code || '').trim();
  const copied = Boolean(cleanCode && deps.clipboard);
  if (copied) {
    try { deps.clipboard.writeText(cleanCode); } catch {}
  }

  const prefilled = Boolean(cleanCode && plat.redeemTemplate);
  const url = prefilled
    ? plat.redeemTemplate.replace('{CODE}', encodeURIComponent(cleanCode))
    : plat.redeemUrl;

  if (target === 'native' && plat.nativeRedeemUri && deps.shell) {
    await deps.shell.openExternal(plat.nativeRedeemUri);
  } else if (target === 'inapp') {
    await openStoreWindow({ platformId: plat.id, url, target: 'inapp' }, deps);
  } else if (deps.shell) {
    await deps.shell.openExternal(url);
  }

  let history = deps.store ? deps.store.getAccountsConfig().redeemHistory : [];
  if (cleanCode && deps.store) {
    history = deps.store.addRedeemHistory({
      platformId: plat.id,
      platformName: plat.name,
      maskedCode: maskCode(cleanCode),
      target
    });
  }

  const message = prefilled
    ? `Codice precompilato su ${plat.name} (anche copiato negli appunti).`
    : (copied ? `Codice copiato negli appunti! Incollalo su ${plat.name}.` : `Pagina riscatto ${plat.name} aperta.`);

  return { ok: true, copied, prefilled, message, history };
}

async function installOwnedGame({ steamAppId, installUri, platformId, url } = {}, deps = {}) {
  const targetUri = installUri || (steamAppId ? `steam://install/${steamAppId}` : null);
  if (targetUri && SAFE_NATIVE_PROTO_RE.test(targetUri) && deps.shell) {
    await deps.shell.openExternal(targetUri);
    return { ok: true, mode: 'install', uri: targetUri };
  }
  return await openStoreWindow({ platformId: platformId || 'steam', url, target: 'browser' }, deps);
}

module.exports = {
  PLATFORMS,
  detectLocalSteamUser,
  getAccountsSnapshot,
  openStoreWindow,
  unlinkPlatform,
  saveAndVerifyApiKey,
  clearApiKey,
  syncSteamOwnedGames,
  redeemCode,
  installOwnedGame
};
