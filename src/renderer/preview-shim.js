(function () {
  if (window.gameshub || (window.parent && window.parent.gameshub) || location.protocol === 'file:') return; // Inside Electron: use native preload IPC

  const TOKEN_KEY = 'gh_companion_token';

  // Capture pairing token from URL (?token=...) once, store it locally, and strip it from address bar
  try {
    const params = new URLSearchParams(location.search || '');
    const urlToken = params.get('token');
    if (urlToken && urlToken.trim()) {
      localStorage.setItem(TOKEN_KEY, urlToken.trim());
      params.delete('token');
      const nextSearch = params.toString();
      const nextUrl = location.pathname + (nextSearch ? `?${nextSearch}` : '') + (location.hash || '');
      if (window.history && typeof window.history.replaceState === 'function') {
        window.history.replaceState({}, '', nextUrl);
      }
    }
  } catch {}

  function getApiBase() {
    try {
      if (window.GH_API_BASE) return String(window.GH_API_BASE).replace(/\/+$/, '');
      const saved = localStorage.getItem('gh_server_url');
      if (saved && /^https?:\/\//i.test(saved.trim())) return saved.trim().replace(/\/+$/, '');
    } catch {}
    return '';
  }

  function getPairingToken() {
    try {
      if (window.GH_PAIRING_TOKEN) return String(window.GH_PAIRING_TOKEN).trim();
      return String(localStorage.getItem(TOKEN_KEY) || '').trim();
    } catch {}
    return '';
  }

  function setPairingToken(tok) {
    try {
      const clean = String(tok || '').trim();
      if (clean) localStorage.setItem(TOKEN_KEY, clean);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {}
  }

  function rewriteCovers(val) {
    if (!val) return val;
    const base = getApiBase();
    if (typeof val === 'string') return val.replace(/^gh-asset:\/\/local\//, `${base}/gh-asset/local/`);
    if (Array.isArray(val)) return val.map(rewriteCovers);
    if (typeof val === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(val)) out[k] = rewriteCovers(v);
      return out;
    }
    return val;
  }

  async function rpc(method, ...args) {
    const base = getApiBase();
    const token = getPairingToken();
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-GamesHub-Token'] = token;
    let res;
    try {
      res = await fetch(`${base}/api/rpc`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ method, args })
      });
    } catch (netErr) {
      const e = new Error('Server non raggiungibile (PC spento/S3, Wi-Fi diversa o LAN disattivata).');
      e.code = 'UNREACHABLE';
      e.cause = netErr;
      throw e;
    }
    if (res.status === 401) {
      const e = new Error('Token rifiutato (401): token mancante, errato o rigenerato sul PC.');
      e.code = 'UNAUTHORIZED';
      e.status = 401;
      throw e;
    }
    if (res.status === 403) {
      const txt = await res.text().catch(() => '');
      const isLanOff = /LAN Companion disabled/i.test(txt);
      const e = new Error(isLanOff
        ? 'Accesso LAN disattivato sul PC (403): attiva "LAN: ON" in GamesHub → Sistema → Companion LAN.'
        : `Operazione non consentita dal companion remoto (403: ${method}).`);
      e.code = isLanOff ? 'LAN_DISABLED' : 'FORBIDDEN';
      e.status = 403;
      throw e;
    }
    const data = await res.json();
    return rewriteCovers(data);
  }

  const listeners = {
    'covers:updated': [],
    'telemetry:tick': [],
    'game:active': [],
    'guide:pressed': [],
    'gamepad:action': [],
    'overlay:tab': [],
    'main:embeddedOverlay': [],
    'hud:mode': []
  };
  let localOverlayOpen = false;

  let es = null;
  function connectEvents() {
    try { if (es) es.close(); } catch {}
    const base = getApiBase();
    const token = getPairingToken();
    const isCapacitor = Boolean(window.Capacitor || location.protocol === 'capacitor:' || (location.hostname === 'localhost' && !location.port));
    if (isCapacitor && !base) return;
    if (!token) return;
    try {
      es = new EventSource(`${base}/api/events?token=${encodeURIComponent(token)}`);
      es.onmessage = ev => {
        try {
          const { channel, payload } = JSON.parse(ev.data);
          const data = rewriteCovers(payload);
          (listeners[channel] || []).forEach(cb => cb(data));
        } catch {}
      };
    } catch {}
  }

  async function testServer(url, tokenOverride) {
    let raw = String(url || '').trim();
    let token = typeof tokenOverride === 'string' ? tokenOverride.trim() : getPairingToken();
    // Allow pasting full pairing link containing ?token=...
    try {
      const parsed = new URL(raw);
      const qTok = parsed.searchParams.get('token');
      if (qTok && !tokenOverride) token = qTok.trim();
      parsed.search = '';
      parsed.hash = '';
      raw = parsed.toString();
    } catch {}
    const clean = raw.replace(/\/+$/, '').replace(/\/mobile\.html$/i, '');
    const t0 = Date.now();
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 6000) : null;
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers['X-GamesHub-Token'] = token;
      const res = await fetch(`${clean}/api/rpc`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ method: 'ping', args: [] }),
        signal: ctrl ? ctrl.signal : undefined
      });
      if (res.status === 401) {
        return {
          ok: false,
          code: 'UNAUTHORIZED',
          status: 401,
          error: 'Token rifiutato (401): il token non coincide con quello attivo su GamesHub PC. Scansiona il QR o copia il link/token aggiornato.'
        };
      }
      if (res.status === 403) {
        const txt = await res.text().catch(() => '');
        const isLanOff = /LAN Companion disabled/i.test(txt);
        return {
          ok: false,
          code: isLanOff ? 'LAN_DISABLED' : 'FORBIDDEN',
          status: 403,
          error: isLanOff
            ? 'Accesso LAN disattivato sul PC (403): apri GamesHub → Sistema → Companion LAN e attiva "LAN: ON".'
            : 'Accesso rifiutato dal server (403): verifica che PC e telefono siano sulla stessa rete LAN o Tailscale.'
        };
      }
      if (!res.ok) return { ok: false, code: 'HTTP_ERROR', status: res.status, error: `Errore server HTTP ${res.status} (${res.statusText || 'errore'})` };
      const data = await res.json().catch(() => null);
      if (data && data.ok) return { ok: true, latencyMs: Date.now() - t0, url: clean, token };
      return { ok: false, code: 'BAD_RESPONSE', error: 'Risposta non valida dal server GamesHub' };
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return {
          ok: false,
          code: 'UNREACHABLE',
          error: 'Server non raggiungibile (timeout 6s): controlla che GamesHub sia aperto, che "LAN: ON" sia attivo sul PC, che la Wi-Fi sia la stessa e che il Firewall consenta la porta 8430.'
        };
      }
      return {
        ok: false,
        code: 'UNREACHABLE',
        error: `Server non raggiungibile (${String((err && err.message) || err || 'errore di rete')}): controlla che GamesHub sia aperto sul PC, che "LAN: ON" sia attivo e che la porta 8430 sia aperta sul Firewall.`
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  connectEvents();
  window.GH_RECONNECT_EVENTS = connectEvents;
  window.GH_GET_API_BASE = getApiBase;
  window.GH_GET_PAIRING_TOKEN = getPairingToken;
  window.GH_SET_PAIRING_TOKEN = setPairingToken;
  window.GH_TEST_SERVER = testServer;

  const on = (ch, cb) => { if (listeners[ch]) listeners[ch].push(cb); };

  const api = {
    getLibrary: () => rpc('getLibrary'),
    rescanLibrary: () => rpc('rescanLibrary'),
    launchGame: (gameId) => rpc('launchGame', gameId),
    clearActiveGame: () => rpc('clearActiveGame'),
    addCustomGame: () => Promise.resolve({ ok: false, error: 'Disponibile nell app nativa.' }),
    removeCustomGame: () => Promise.resolve({ ok: false }),
    pickExeFile: () => Promise.resolve(null),
    pickImageFile: () => Promise.resolve(null),
    getTelemetry: () => rpc('getTelemetry'),
    setGpuFan: (opts) => rpc('setGpuFan', opts),
    setCaseFan: (opts) => rpc('setCaseFan', opts),
    applyGlobalFanPreset: (preset) => rpc('applyGlobalFanPreset', preset),
    resetAllFans: () => rpc('resetAllFans'),
    getBridgeStatus: () => rpc('getBridgeStatus'),
    installBridge: () => Promise.resolve({ ok: false, error: 'Solo da PC' }),
    uninstallBridge: () => Promise.resolve({ ok: false, error: 'Solo da PC' }),
    getSettings: () => rpc('getSettings'),
    updateSettings: () => Promise.resolve({ ok: false, error: 'Solo da PC' }),
    setSteamOverlayDisabled: () => Promise.resolve({ ok: false, error: 'Solo da PC' }),
    toggleOverlay: (force, tab) => {
      if (window !== window.parent && window.parent.gameshub) {
        return window.parent.gameshub.toggleOverlay(force, tab);
      }
      localOverlayOpen = typeof force === 'boolean' ? force : !localOverlayOpen;
      listeners['main:embeddedOverlay'].forEach(cb => cb({ open: localOverlayOpen, tab: tab || null }));
      return Promise.resolve(localOverlayOpen);
    },
    showMain: () => Promise.resolve(true),
    hideMain: () => Promise.resolve(true),
    toggleFullscreen: () => Promise.resolve(false),
    openExternal: (url) => rpc('openExternal', url),
    suspendPc: () => rpc('suspendPc'),
    launchTool: (name) => rpc('launchTool', name),
    quitApp: () => Promise.resolve(true),
    cmd: (name, ...args) => rpc(name, ...args),

    getPeripherals: () => rpc('getPeripherals'),
    setAudioVolume: (flow, volumePct, deviceId) => rpc('setAudioVolume', flow, volumePct, deviceId),
    setAudioMute: (flow, muted, deviceId) => rpc('setAudioMute', flow, muted, deviceId),
    setDefaultAudio: (deviceId) => rpc('setDefaultAudio', deviceId),
    setSessionVolume: (pid, volumePct) => rpc('setSessionVolume', pid, volumePct),
    setSessionMute: (pid, muted) => rpc('setSessionMute', pid, muted),
    sendMediaKey: (key) => rpc('sendMediaKey', key),
    setMonitorBrightness: (value) => rpc('setMonitorBrightness', value),
    controlRgb: (patch) => rpc('controlRgb', patch),
    setMouseSpeed: (speed) => rpc('setMouseSpeed', speed),
    setMouseAccel: (enabled) => rpc('setMouseAccel', enabled),
    pulseRumble: () => rpc('pulseRumble'),

    getSocial: () => rpc('getSocial'),
    setVoiceDeafen: (deafened) => rpc('setVoiceDeafen', deafened),
    setSteamStatus: (status) => rpc('setSteamStatus', status),
    openSocialApp: (target) => rpc('openSocialApp', target),

    getGpu3D: () => rpc('getGpu3D'),
    setGpu3D: (patch) => rpc('setGpu3D', patch),
    applyGpuPreset: (presetId) => rpc('applyGpuPreset', presetId),
    resetShaderCache: () => rpc('resetShaderCache'),
    checkDriverUpdate: (force) => rpc('checkDriverUpdate', force),
    getGameProfiles: () => rpc('getGameProfiles'),
    saveGameProfile: (gameId, profile) => rpc('saveGameProfile', gameId, profile),
    deleteGameProfile: (gameId) => rpc('deleteGameProfile', gameId),

    onCoversUpdated: (cb) => on('covers:updated', cb),
    onTelemetry: (cb) => on('telemetry:tick', cb),
    onActiveGame: (cb) => on('game:active', cb),
    onGuidePressed: (cb) => on('guide:pressed', cb),
    onGamepadAction: (cb) => on('gamepad:action', cb),
    onOverlayTab: (cb) => on('overlay:tab', cb),
    onEmbeddedOverlay: (cb) => on('main:embeddedOverlay', cb),
    onHudMode: (cb) => on('hud:mode', cb)
  };

  window.gameshub = new Proxy(api, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop !== 'string' || prop === 'then') return undefined;
      return (...args) => rpc(prop, ...args);
    }
  });
})();
