const fs = require('fs');
const path = require('path');
const storeCatalog = require('./store-catalog');
const storeInsights = require('./store-insights');
const driverUpdater = require('./driver-updater');
const logger = require('./logger');
const secrets = require('./secrets');

const DEFAULT_SETTINGS = {
  enabled: true,
  epicFreebies: true,
  wishlistDrops: true,
  driverUpdates: true,
  telegramToken: '',
  telegramChatId: ''
};

function getStatePath(store) {
  return path.join(store.DATA_DIR, 'smart-alerts.json');
}

function readState(store) {
  try {
    const p = getStatePath(store);
    if (!fs.existsSync(p)) return { settings: { ...DEFAULT_SETTINGS }, seenKeys: [], items: [], lastCheckAt: null };
    const raw = store && typeof store.readJson === 'function'
      ? store.readJson(p, {})
      : JSON.parse(fs.readFileSync(p, 'utf8'));
    const settings = { ...DEFAULT_SETTINGS, ...(raw.settings || {}) };
    let migrated = false;
    if (typeof settings.telegramToken === 'string' && settings.telegramToken) {
      if (secrets.needsMigration(settings.telegramToken)) migrated = true;
      settings.telegramToken = secrets.decryptSecret(settings.telegramToken);
    }
    const state = {
      settings,
      seenKeys: Array.isArray(raw.seenKeys) ? raw.seenKeys : [],
      items: Array.isArray(raw.items) ? raw.items : [],
      lastCheckAt: raw.lastCheckAt || null
    };
    if (migrated) {
      logger.info('secrets', 'Migrazione trasparente token Telegram verso safeStorage');
      writeState(store, state);
    }
    return state;
  } catch (err) {
    logger.warn('smart-notifier', 'Errore lettura smart-alerts.json', err);
    return { settings: { ...DEFAULT_SETTINGS }, seenKeys: [], items: [], lastCheckAt: null };
  }
}

function writeState(store, data) {
  store.ensureDirs();
  const toPersist = {
    ...(data || {}),
    settings: {
      ...((data && data.settings) || {}),
      telegramToken: data && data.settings && data.settings.telegramToken
        ? secrets.encryptSecret(data.settings.telegramToken)
        : ''
    }
  };
  if (store && typeof store.writeJson === 'function') {
    store.writeJson(getStatePath(store), toPersist);
  } else {
    fs.writeFileSync(getStatePath(store), JSON.stringify(toPersist, null, 2), 'utf8');
  }
  return data;
}

function getPublicState(store) {
  const s = readState(store);
  return {
    settings: {
      enabled: Boolean(s.settings.enabled),
      epicFreebies: Boolean(s.settings.epicFreebies),
      wishlistDrops: Boolean(s.settings.wishlistDrops),
      driverUpdates: Boolean(s.settings.driverUpdates),
      telegramConfigured: Boolean(s.settings.telegramToken && s.settings.telegramChatId),
      telegramChatId: s.settings.telegramChatId ? `••••${String(s.settings.telegramChatId).slice(-4)}` : ''
    },
    items: s.items.slice(0, 30),
    unreadCount: s.items.filter(i => !i.read).length,
    lastCheckAt: s.lastCheckAt
  };
}

function updateSettings(patch = {}, deps = {}) {
  const s = readState(deps.store);
  const next = { ...s.settings };
  for (const k of ['enabled', 'epicFreebies', 'wishlistDrops', 'driverUpdates']) {
    if (typeof patch[k] === 'boolean') next[k] = patch[k];
  }
  if (typeof patch.telegramToken === 'string' && patch.telegramToken.trim()) {
    next.telegramToken = patch.telegramToken.trim();
  }
  if (patch.clearTelegram === true) {
    next.telegramToken = '';
    next.telegramChatId = '';
  }
  if (typeof patch.telegramChatId === 'string' && patch.telegramChatId.trim()) {
    next.telegramChatId = patch.telegramChatId.trim();
  }
  s.settings = next;
  writeState(deps.store, s);
  return { ok: true, state: getPublicState(deps.store) };
}

function markAllRead(deps = {}) {
  const s = readState(deps.store);
  s.items = s.items.map(i => ({ ...i, read: true }));
  writeState(deps.store, s);
  return { ok: true, state: getPublicState(deps.store) };
}

async function sendTelegram(settings, text) {
  if (!settings.telegramToken || !settings.telegramChatId) return { ok: false, skipped: true };
  try {
    const url = `https://api.telegram.org/bot${encodeURIComponent(settings.telegramToken)}/sendMessage`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: settings.telegramChatId,
        text,
        disable_web_page_preview: false
      }),
      signal: AbortSignal.timeout(8000)
    });
    return { ok: res.ok };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function showOsNotification(deps, title, body) {
  try {
    if (deps.Notification && typeof deps.Notification.isSupported === 'function' && deps.Notification.isSupported()) {
      new deps.Notification({ title, body }).show();
    }
  } catch {}
}

async function pushAlert(s, deps, entry) {
  if (s.seenKeys.includes(entry.key)) return false;
  const item = {
    id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    key: entry.key,
    category: entry.category,
    title: entry.title,
    body: entry.body,
    url: entry.url || null,
    read: false,
    at: new Date().toISOString()
  };
  s.seenKeys = [entry.key, ...s.seenKeys].slice(0, 120);
  s.items = [item, ...s.items].slice(0, 40);
  showOsNotification(deps, item.title, item.body);
  if (s.settings.telegramToken && s.settings.telegramChatId) {
    const msg = `${item.title}\n${item.body}${item.url ? '\n' + item.url : ''}`;
    await sendTelegram(s.settings, msg);
  }
  return true;
}

async function checkAll(deps = {}, { forceDriver = false } = {}) {
  const { store, broadcast } = deps;
  const s = readState(store);
  if (!s.settings.enabled) {
    return { ok: true, addedCount: 0, state: getPublicState(store) };
  }
  let added = 0;

  if (s.settings.epicFreebies) {
    try {
      const feed = await storeCatalog.getStoreFeed({ force: false }, deps);
      for (const f of (feed?.freebies || []).slice(0, 4)) {
        const key = `epic_free:${f.id || f.title}`;
        const hit = await pushAlert(s, deps, {
          key,
          category: 'epic',
          title: '🎁 Gioco GRATIS su Epic!',
          body: `${f.title} è riscattabile gratuitamente ora.`,
          url: f.url || 'https://store.epicgames.com/it/free-games'
        });
        if (hit) added++;
      }
    } catch {}
  }

  if (s.settings.wishlistDrops) {
    try {
      const wl = store.getWishlistData();
      if (wl.items.some(i => i.favorite)) {
        const r = await storeInsights.checkWishlistPrices(deps);
        const alerts = r?.snapshot?.alerts || [];
        for (const a of alerts.filter(x => !x.read).slice(0, 4)) {
          const key = `wl_drop:${a.id || a.title}:${a.newPrice}`;
          const hit = await pushAlert(s, deps, {
            key,
            category: 'wishlist',
            title: '💸 Ribasso Wishlist!',
            body: `${a.title}: ora a ${Number(a.newPrice || 0).toFixed(2).replace('.', ',')} €`,
            url: a.url || null
          });
          if (hit) added++;
        }
      }
    } catch {}
  }

  if (s.settings.driverUpdates) {
    try {
      const drv = await driverUpdater.checkDriverUpdate(forceDriver);
      if (drv && drv.updateAvailable && drv.latestVersion) {
        const key = `amd_drv:${drv.latestVersion}`;
        const hit = await pushAlert(s, deps, {
          key,
          category: 'driver',
          title: '🎮 Nuovo driver AMD Adrenalin',
          body: `Disponibile la versione ${drv.latestVersion}.`,
          url: drv.releaseNotesUrl || null
        });
        if (hit) added++;
      }
    } catch {}
  }

  s.lastCheckAt = new Date().toISOString();
  writeState(store, s);
  const pub = getPublicState(store);
  if (added > 0 && typeof broadcast === 'function') broadcast('alerts:updated', pub);
  return { ok: true, addedCount: added, state: pub };
}

async function sendTest(deps = {}) {
  const s = readState(deps.store);
  showOsNotification(deps, 'GamesHub — Test Notifiche Smart', 'Le notifiche locali Windows funzionano correttamente!');
  let tgOk = null;
  if (s.settings.telegramToken && s.settings.telegramChatId) {
    const r = await sendTelegram(s.settings, '🔔 GamesHub — Test Notifiche Smart riuscito!');
    tgOk = Boolean(r.ok);
  }
  return { ok: true, telegramSent: tgOk };
}

module.exports = {
  getPublicState,
  updateSettings,
  markAllRead,
  checkAll,
  sendTest
};
