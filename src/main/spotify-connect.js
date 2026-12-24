const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const logger = require('./logger');
const secrets = require('./secrets');

const REDIRECT_URI = 'http://127.0.0.1:8430/api/spotify/callback';
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing';

let pendingAuth = null; // { verifier, state, createdAt }
let cachedDevices = { at: 0, items: [], error: null };
let cachedPlayback = { at: 0, data: null };

function getAuthPath(store) {
  return path.join(store.DATA_DIR, 'spotify-auth.json');
}

function readAuth(store) {
  try {
    const p = getAuthPath(store);
    if (!fs.existsSync(p)) return {};
    const raw = store && typeof store.readJson === 'function'
      ? store.readJson(p, {})
      : JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!raw || typeof raw !== 'object') return {};
    let migrated = false;
    const out = { ...raw };
    for (const field of ['accessToken', 'refreshToken']) {
      if (typeof out[field] === 'string' && out[field]) {
        if (secrets.needsMigration(out[field])) migrated = true;
        out[field] = secrets.decryptSecret(out[field]);
      }
    }
    if (migrated) {
      logger.info('secrets', 'Migrazione trasparente token Spotify verso safeStorage');
      writeAuth(store, out);
    }
    return out;
  } catch (err) {
    logger.warn('spotify', 'Errore lettura spotify-auth.json', err);
    return {};
  }
}

function writeAuth(store, data) {
  store.ensureDirs();
  const toPersist = { ...(data || {}) };
  for (const field of ['accessToken', 'refreshToken']) {
    if (typeof toPersist[field] === 'string' && toPersist[field]) {
      toPersist[field] = secrets.encryptSecret(toPersist[field]);
    }
  }
  if (store && typeof store.writeJson === 'function') {
    store.writeJson(getAuthPath(store), toPersist);
  } else {
    fs.writeFileSync(getAuthPath(store), JSON.stringify(toPersist, null, 2), 'utf8');
  }
  return data;
}

function maskId(id) {
  const s = String(id || '').trim();
  if (!s) return '';
  if (s.length <= 10) return '••••';
  return `${s.slice(0, 6)}…${s.slice(-4)}`;
}

function base64Url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function isLocalPcDevice(dev) {
  if (!dev) return false;
  const host = String(os.hostname() || '').toLowerCase();
  const dName = String(dev.name || '').toLowerCase();
  const dType = String(dev.type || '').toLowerCase();
  if (host && dName === host) return true;
  if (host && dName.includes(host) && dType === 'computer') return true;
  return false;
}

function htmlPage(title, message, ok) {
  const accent = ok ? '#34D399' : '#FB7185';
  const safeT = String(title).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const safeM = String(message).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  return `<!DOCTYPE html><html lang="it"><head><meta charset="UTF-8"><title>${safeT}</title>
  <style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#080510;color:#F2F0FA;font-family:'Segoe UI',sans-serif;}
  .card{max-width:460px;padding:28px 32px;border-radius:14px;background:#110B1F;border:1px solid ${accent}66;box-shadow:0 20px 50px rgba(0,0,0,.7);text-align:center;}
  h1{margin:0 0 10px;font-size:20px;color:${accent};}p{margin:0;font-size:14px;line-height:1.55;color:#D6D0E8;}</style></head>
  <body><div class="card"><h1>${safeT}</h1><p>${safeM}</p></div></body></html>`;
}

function saveClientId(clientId, deps = {}) {
  const clean = String(clientId || '').trim();
  if (!/^[a-zA-Z0-9]{20,64}$/.test(clean)) {
    return { ok: false, error: 'Client ID Spotify non valido (copia il codice alfanumerico di 32 caratteri da developer.spotify.com).' };
  }
  const cur = readAuth(deps.store);
  writeAuth(deps.store, { ...cur, clientId: clean });
  return { ok: true, status: getPublicStatus(deps.store) };
}

function getPublicStatus(store) {
  const a = readAuth(store);
  const configured = Boolean(a.clientId);
  const connected = Boolean(a.clientId && (a.accessToken || a.refreshToken));
  return {
    configured,
    connected,
    clientIdMasked: maskId(a.clientId),
    displayName: a.displayName || null,
    redirectUri: REDIRECT_URI,
    devices: connected ? cachedDevices.items : [],
    lastError: cachedDevices.error || null
  };
}

async function startAuthFlow(deps = {}) {
  const { store, shell } = deps;
  const a = readAuth(store);
  if (!a.clientId) return { ok: false, error: 'Salva prima il Client ID Spotify.' };
  const verifier = base64Url(crypto.randomBytes(48));
  const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
  const state = base64Url(crypto.randomBytes(16));
  pendingAuth = { verifier, state, createdAt: Date.now() };

  const params = new URLSearchParams({
    client_id: a.clientId,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
    scope: SCOPES,
    show_dialog: 'true'
  });
  const authUrl = `https://accounts.spotify.com/authorize?${params.toString()}`;
  if (shell) await shell.openExternal(authUrl);
  return { ok: true, message: 'Autorizza GamesHub nella scheda del browser predefinito.' };
}

async function handleCallback(code, state, error, deps = {}) {
  const { store, broadcast } = deps;
  if (error) {
    pendingAuth = null;
    return htmlPage('Autorizzazione annullata', `Spotify ha risposto: ${error}. Puoi chiudere questa scheda e riprovare da GamesHub.`, false);
  }
  if (!code && !error) {
    return `<!DOCTYPE html><html lang="it"><head><meta charset="UTF-8"><title>Redirect URI Spotify Connect</title>
    <style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#080510;color:#F2F0FA;font-family:'Segoe UI',sans-serif;}
    .card{max-width:480px;padding:28px 32px;border-radius:14px;background:#110B1F;border:1px solid #A78BFA66;box-shadow:0 20px 50px rgba(0,0,0,.7);text-align:center;}
    h1{margin:0 0 10px;font-size:20px;color:#A78BFA;}p{margin:0 0 14px;font-size:14px;line-height:1.55;color:#D6D0E8;}
    a{display:inline-block;padding:10px 18px;border-radius:8px;background:#7C3AED;color:#fff;text-decoration:none;font-weight:700;}</style></head>
    <body><div class="card"><h1>Indirizzo di ritorno (Redirect URI)</h1>
    <p>Questo indirizzo <strong>non va aperto a mano</strong>: va solo incollato nel campo <strong>Redirect URIs</strong> della tua app su Spotify Developer Dashboard.</p>
    <p>Poi copia il <strong>Client ID</strong> (32 caratteri), incollalo in GamesHub e premi <strong>Salva &amp; Collega</strong>.</p>
    <a href="https://developer.spotify.com/dashboard">Apri Spotify Developer Dashboard</a></div></body></html>`;
  }
  if (!pendingAuth || Date.now() - pendingAuth.createdAt > 10 * 60 * 1000) {
    return htmlPage('Sessione scaduta', 'Riavvia il collegamento da GamesHub → Social & Media → Spotify Connect.', false);
  }
  if (!code || state !== pendingAuth.state) {
    pendingAuth = null;
    return htmlPage('Verifica fallita', 'Parametro state non valido. Riprova da GamesHub.', false);
  }
  const verifier = pendingAuth.verifier;
  pendingAuth = null;
  const a = readAuth(store);
  if (!a.clientId) return htmlPage('Client ID mancante', 'Inserisci prima il Client ID in GamesHub.', false);
  try {
    const body = new URLSearchParams({
      client_id: a.clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier
    });
    const tokRes = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(12000)
    });
    const tok = await tokRes.json();
    if (!tokRes.ok || !tok.access_token) {
      return htmlPage('Errore token Spotify', tok.error_description || tok.error || `HTTP ${tokRes.status}`, false);
    }
    let displayName = a.displayName || 'Spotify';
    try {
      const meRes = await fetch('https://api.spotify.com/v1/me', {
        headers: { Authorization: `Bearer ${tok.access_token}` },
        signal: AbortSignal.timeout(8000)
      });
      if (meRes.ok) {
        const me = await meRes.json();
        if (me && (me.display_name || me.id)) displayName = me.display_name || me.id;
      }
    } catch {}
    writeAuth(store, {
      clientId: a.clientId,
      accessToken: tok.access_token,
      refreshToken: tok.refresh_token || a.refreshToken || '',
      expiresAt: Date.now() + Number(tok.expires_in || 3600) * 1000,
      displayName
    });
    cachedDevices = { at: 0, items: [], error: null };
    if (typeof broadcast === 'function') broadcast('spotify:updated', getPublicStatus(store));
    return htmlPage('Spotify Connect collegato!', `Account collegato: ${displayName}. Torna su GamesHub per scegliere tra PC, telefono, TV e casse.`, true);
  } catch (err) {
    return htmlPage('Errore connessione', err.message || 'Impossibile completare il collegamento.', false);
  }
}

async function ensureValidToken(store) {
  const a = readAuth(store);
  if (!a.clientId) return { ok: false, error: 'Client ID Spotify non configurato.' };
  if (a.accessToken && a.expiresAt && Date.now() < a.expiresAt - 60000) {
    return { ok: true, token: a.accessToken, auth: a };
  }
  if (!a.refreshToken) return { ok: false, error: 'Collega il tuo account Spotify.' };
  try {
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: a.refreshToken,
      client_id: a.clientId
    });
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(10000)
    });
    const tok = await res.json();
    if (!res.ok || !tok.access_token) {
      return { ok: false, error: 'Sessione Spotify scaduta: ricollega l’account.' };
    }
    const next = {
      ...a,
      accessToken: tok.access_token,
      refreshToken: tok.refresh_token || a.refreshToken,
      expiresAt: Date.now() + Number(tok.expires_in || 3600) * 1000
    };
    writeAuth(store, next);
    return { ok: true, token: next.accessToken, auth: next };
  } catch (err) {
    return { ok: false, error: `Errore refresh Spotify: ${err.message}` };
  }
}

function formatSpotifyError(status, fallback) {
  if (status === 401) return 'Sessione scaduta: ricollega Spotify.';
  if (status === 403) return 'Spotify ha rifiutato il comando (serve Spotify Premium e account autorizzato in Dashboard).';
  if (status === 404) return 'Dispositivo non pronto: apri l’app Spotify sul dispositivo scelto e riprova.';
  if (status === 429) return 'Troppi comandi ravvicinati, riprova tra qualche secondo.';
  return fallback || `Errore Spotify (HTTP ${status})`;
}

async function getDevices(deps = {}, force = false) {
  const { store } = deps;
  const authCheck = await ensureValidToken(store);
  if (!authCheck.ok) {
    cachedDevices = { at: Date.now(), items: [], error: authCheck.error };
    return { ok: false, devices: [], error: authCheck.error, status: getPublicStatus(store) };
  }
  const now = Date.now();
  if (!force && now - cachedDevices.at < 2500 && cachedDevices.items.length) {
    return { ok: true, devices: cachedDevices.items, status: getPublicStatus(store) };
  }
  try {
    const res = await fetch('https://api.spotify.com/v1/me/player/devices', {
      headers: { Authorization: `Bearer ${authCheck.token}` },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) {
      const msg = formatSpotifyError(res.status);
      cachedDevices = { at: now, items: [], error: msg };
      return { ok: false, devices: [], error: msg, status: getPublicStatus(store) };
    }
    const data = await res.json();
    const list = Array.isArray(data?.devices)
      ? data.devices.map(d => ({
          id: d.id,
          name: d.name || 'Dispositivo',
          type: d.type || 'Speaker',
          isActive: Boolean(d.is_active),
          isRestricted: Boolean(d.is_restricted),
          isLocalPc: isLocalPcDevice(d),
          volumePct: d.volume_percent !== null && d.volume_percent !== undefined ? Number(d.volume_percent) : null
        }))
      : [];
    cachedDevices = { at: Date.now(), items: list, error: null };
    return { ok: true, devices: list, status: getPublicStatus(store) };
  } catch (err) {
    const msg = `Errore rete Spotify: ${err.message}`;
    cachedDevices = { at: now, items: [], error: msg };
    return { ok: false, devices: [], error: msg, status: getPublicStatus(store) };
  }
}

async function getPlaybackState(deps = {}, force = false) {
  const { store } = deps;
  const authCheck = await ensureValidToken(store);
  if (!authCheck.ok) return { ok: false, active: false, error: authCheck.error };
  const now = Date.now();
  if (!force && cachedPlayback.data && now - cachedPlayback.at < 900) {
    return cachedPlayback.data;
  }
  try {
    const res = await fetch('https://api.spotify.com/v1/me/player', {
      headers: { Authorization: `Bearer ${authCheck.token}` },
      signal: AbortSignal.timeout(7000)
    });
    if (res.status === 204) {
      const out = { ok: true, active: false, isPlaying: false, device: null };
      cachedPlayback = { at: Date.now(), data: out };
      return out;
    }
    if (!res.ok) return { ok: false, active: false, error: formatSpotifyError(res.status) };
    const data = await res.json();
    const item = data?.item || null;
    const imgs = Array.isArray(item?.album?.images) ? item.album.images : [];
    const cover = imgs[1]?.url || imgs[0]?.url || null;
    const dev = data?.device ? {
      id: data.device.id,
      name: data.device.name,
      type: data.device.type,
      isActive: true,
      isLocalPc: isLocalPcDevice(data.device),
      volumePct: data.device.volume_percent !== null && data.device.volume_percent !== undefined ? Number(data.device.volume_percent) : null
    } : null;
    const out = {
      ok: true,
      active: Boolean(item),
      isPlaying: Boolean(data?.is_playing),
      title: item?.name || '',
      artist: Array.isArray(item?.artists) ? item.artists.map(x => x.name).join(', ') : '',
      album: item?.album?.name || '',
      thumbnail: cover,
      app: dev ? `Spotify · ${dev.name}` : 'Spotify',
      device: dev
    };
    cachedPlayback = { at: Date.now(), data: out };
    return out;
  } catch (err) {
    return { ok: false, active: false, error: err.message };
  }
}

async function controlPlayback(action, deps = {}, deviceId = '') {
  const { store } = deps;
  const authCheck = await ensureValidToken(store);
  if (!authCheck.ok) return { ok: false, error: authCheck.error };

  let targetId = deviceId || '';
  if (!targetId) {
    const active = cachedDevices.items.find(d => d.isActive);
    if (active) targetId = active.id;
  }
  const q = targetId ? `?device_id=${encodeURIComponent(targetId)}` : '';
  let method = 'PUT';
  let endpoint = `/v1/me/player/pause${q}`;

  if (action === 'play_pause') {
    const pb = await getPlaybackState(deps, true);
    if (pb && pb.isPlaying) { method = 'PUT'; endpoint = `/v1/me/player/pause${q}`; }
    else { method = 'PUT'; endpoint = `/v1/me/player/play${q}`; }
  } else if (action === 'play') {
    method = 'PUT'; endpoint = `/v1/me/player/play${q}`;
  } else if (action === 'pause') {
    method = 'PUT'; endpoint = `/v1/me/player/pause${q}`;
  } else if (action === 'next') {
    method = 'POST'; endpoint = `/v1/me/player/next${q}`;
  } else if (action === 'prev') {
    method = 'POST'; endpoint = `/v1/me/player/previous${q}`;
  }

  try {
    const res = await fetch(`https://api.spotify.com${endpoint}`, {
      method,
      headers: { Authorization: `Bearer ${authCheck.token}` },
      signal: AbortSignal.timeout(7000)
    });
    if (res.status !== 204 && res.status !== 200 && !res.ok) {
      return { ok: false, error: formatSpotifyError(res.status) };
    }
    await new Promise(r => setTimeout(r, action === 'next' || action === 'prev' ? 320 : 180));
    const pb = await getPlaybackState(deps, true);
    return { ok: true, playback: pb };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function transferDevice(deviceId, play = true, deps = {}) {
  const { store } = deps;
  if (!deviceId) return { ok: false, error: 'Dispositivo non valido.' };
  const authCheck = await ensureValidToken(store);
  if (!authCheck.ok) return { ok: false, error: authCheck.error };

  const target = cachedDevices.items.find(d => d.id === deviceId) || null;
  const doTransfer = async shouldPlay => await fetch('https://api.spotify.com/v1/me/player', {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${authCheck.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ device_ids: [String(deviceId)], play: Boolean(shouldPlay) }),
    signal: AbortSignal.timeout(8000)
  });

  try {
    let res = await doTransfer(play);
    let warning = null;
    if (play && (res.status === 404 || res.status === 403 || res.status === 502)) {
      res = await doTransfer(false);
    }
    if (res.status !== 204 && res.status !== 200 && !res.ok) {
      return { ok: false, error: formatSpotifyError(res.status) };
    }

    // Wait briefly so Spotify cloud reflects the new active device
    await new Promise(r => setTimeout(r, 650));
    const refreshed = await getDevices(deps, true);
    const list = (refreshed.devices || []).map(d => ({
      ...d,
      isActive: d.id === deviceId ? true : (refreshed.devices.some(x => x.isActive) ? d.isActive : false)
    }));
    cachedDevices.items = list;
    const newActive = list.find(d => d.id === deviceId) || target;
    if (newActive && newActive.volumePct === 0) {
      warning = `Attenzione: "${newActive.name}" è al 0% di volume — alza il volume!`;
    }
    const pb = await getPlaybackState(deps, true).catch(() => null);
    return { ok: true, devices: list, playback: pb, warning, status: getPublicStatus(store) };
  } catch (err) {
    return { ok: false, error: `Errore trasferimento: ${err.message}` };
  }
}

async function setDeviceVolume(deviceId, volumePct, deps = {}) {
  const { store } = deps;
  const authCheck = await ensureValidToken(store);
  if (!authCheck.ok) return { ok: false, error: authCheck.error };
  const v = Math.max(0, Math.min(100, Math.round(Number(volumePct) || 0)));
  const q = new URLSearchParams({ volume_percent: String(v) });
  if (deviceId) q.set('device_id', String(deviceId));
  try {
    const res = await fetch(`https://api.spotify.com/v1/me/player/volume?${q.toString()}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${authCheck.token}` },
      signal: AbortSignal.timeout(8000)
    });
    if (res.status !== 204 && !res.ok) return { ok: false, error: formatSpotifyError(res.status) };
    cachedDevices.items = cachedDevices.items.map(d => (!deviceId && d.isActive) || d.id === deviceId ? { ...d, volumePct: v } : d);
    return { ok: true, volumePct: v, devices: cachedDevices.items };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function disconnect(deps = {}, clearClientId = false) {
  const { store, broadcast } = deps;
  const cur = readAuth(store);
  const next = clearClientId ? {} : { clientId: cur.clientId || '' };
  writeAuth(store, next);
  cachedDevices = { at: 0, items: [], error: null };
  cachedPlayback = { at: 0, data: null };
  const status = getPublicStatus(store);
  if (typeof broadcast === 'function') broadcast('spotify:updated', status);
  return { ok: true, status };
}

module.exports = {
  REDIRECT_URI,
  isLocalPcDevice,
  getPublicStatus,
  saveClientId,
  startAuthFlow,
  handleCallback,
  getDevices,
  getPlaybackState,
  controlPlayback,
  transferDevice,
  setDeviceVolume,
  disconnect
};
