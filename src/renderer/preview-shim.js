(function () {
  if (window.gameshub || (window.parent && window.parent.gameshub) || location.protocol === 'file:') return; // Inside Electron: use native preload IPC

  function getApiBase() {
    try {
      if (window.GH_API_BASE) return String(window.GH_API_BASE).replace(/\/+$/, '');
      const saved = localStorage.getItem('gh_server_url');
      if (saved && /^https?:\/\//i.test(saved.trim())) return saved.trim().replace(/\/+$/, '');
    } catch {}
    return '';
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
    const res = await fetch(`${base}/api/rpc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method, args })
    });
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
    const isCapacitor = Boolean(window.Capacitor || location.protocol === 'capacitor:' || (location.hostname === 'localhost' && !location.port));
    if (isCapacitor && !base) return;
    try {
      es = new EventSource(`${base}/api/events`);
      es.onmessage = ev => {
        try {
          const { channel, payload } = JSON.parse(ev.data);
          const data = rewriteCovers(payload);
          (listeners[channel] || []).forEach(cb => cb(data));
        } catch {}
      };
    } catch {}
  }
  connectEvents();
  window.GH_RECONNECT_EVENTS = connectEvents;
  window.GH_GET_API_BASE = getApiBase;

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
    installBridge: () => rpc('installBridge'),
    uninstallBridge: () => rpc('uninstallBridge'),
    getSettings: () => rpc('getSettings'),
    updateSettings: (patch) => rpc('updateSettings', patch),
    setSteamOverlayDisabled: (disabled) => rpc('setSteamOverlayDisabled', disabled),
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
