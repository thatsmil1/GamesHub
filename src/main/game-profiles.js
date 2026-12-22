const telemetry = require('./telemetry');
const peripherals = require('./peripherals');

const PRESET_TEMPLATES = {
  'quality-4k': { fsr4: true, fsrFg: true, afmf2: false, antiLag: true, rsr: false, boost: false, ris: true, risSharpness: 40, enhancedSync: false, frtc: false, chill: false },
  'hypr-rx': { fsr4: true, fsrFg: true, afmf2: true, antiLag: true, rsr: true, boost: true, ris: true, risSharpness: 60, enhancedSync: false, frtc: false, chill: false },
  competitive: { fsr4: true, fsrFg: false, afmf2: false, antiLag: true, rsr: false, boost: false, ris: true, risSharpness: 50, enhancedSync: false, frtc: true, frtcFps: 157, chill: false },
  'eco-silent': { fsr4: true, fsrFg: false, afmf2: false, antiLag: false, rsr: false, boost: false, ris: false, enhancedSync: false, frtc: false, chill: true, chillMin: 60, chillMax: 90 }
};

const RGB_COLORS = {
  violet: '#7C3AED',
  red: '#FF0000',
  cyan: '#00D4FF'
};

let desktopBackup = null;
let activeProfileInfo = null;

function pickGameAccentHex(game) {
  if (game && typeof game.accent === 'string' && /^#[0-9A-Fa-f]{6}$/.test(game.accent)) {
    return game.accent;
  }
  const palette = ['#7C3AED', '#2563EB', '#059669', '#D97706', '#DC2626', '#0891B2'];
  const str = String(game?.id || game?.title || 'gh');
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

function build3DPatchFromProfile(profile) {
  const patch = {};
  if (profile.preset && PRESET_TEMPLATES[profile.preset]) {
    Object.assign(patch, PRESET_TEMPLATES[profile.preset]);
  }
  for (const k of ['fsr4', 'fsrFg', 'afmf2', 'antiLag', 'ris', 'enhancedSync', 'frtc', 'chill']) {
    if (typeof profile[k] === 'boolean') patch[k] = profile[k];
  }
  if (typeof profile.frtcFps === 'number' && profile.frtcFps >= 30) patch.frtcFps = profile.frtcFps;
  if (typeof profile.risSharpness === 'number') patch.risSharpness = profile.risSharpness;
  return patch;
}

async function applyProfileOnLaunch(game, store) {
  if (!game || !store) return { applied: false };
  const profile = store.getGameProfile(game.id) || {};
  const cfg = store.getConfig();
  const globalLightSync = Boolean(cfg.casaHubLightSync);

  const has3D = Boolean((profile.preset && profile.preset !== 'global') || Object.keys(build3DPatchFromProfile(profile)).length > 0);
  const hasFan = Boolean(profile.fanPreset && profile.fanPreset !== 'keep');
  const effectiveRgbMode = profile.rgbMode && profile.rgbMode !== 'keep'
    ? profile.rgbMode
    : (globalLightSync ? 'game-accent' : 'keep');
  const effectiveLightsMode = profile.lightsMode && profile.lightsMode !== 'keep'
    ? profile.lightsMode
    : (globalLightSync ? 'game-accent' : 'keep');
  const hasRgb = effectiveRgbMode !== 'keep';
  const hasLights = effectiveLightsMode !== 'keep';
  if (!has3D && !hasFan && !hasRgb && !hasLights) return { applied: false };

  // Snapshot desktop state once before overriding
  if (!desktopBackup) {
    const casaState = (hasRgb || hasLights) ? await peripherals.getCasaHubState().catch(() => null) : null;
    const rgbState = casaState ? casaState.rgb : null;
    const lightsState = casaState ? casaState.lights : null;
    const cur3D = telemetry.get3DSettings();
    desktopBackup = {
      gpu3D: cur3D && cur3D.available ? {
        fsr4: cur3D.fsr4.enabled,
        fsrFg: cur3D.fsrFg.enabled,
        afmf2: cur3D.afmf2.enabled,
        antiLag: cur3D.antiLag.enabled,
        rsr: cur3D.rsr.enabled,
        boost: cur3D.boost.enabled,
        ris: cur3D.ris.enabled,
        risSharpness: cur3D.ris.sharpness,
        enhancedSync: cur3D.enhancedSync.enabled,
        frtc: cur3D.frtc.enabled,
        frtcFps: cur3D.frtc.fps,
        chill: cur3D.chill.enabled,
        chillMin: cur3D.chill.minFps,
        chillMax: cur3D.chill.maxFps
      } : null,
      rgb: rgbState && rgbState.online ? {
        on: rgbState.on,
        effect: rgbState.effect,
        color1: rgbState.color1,
        color2: rgbState.color2,
        brightness: rgbState.brightness,
        include_keyboard: rgbState.include_keyboard
      } : null,
      lights: lightsState && lightsState.online && Array.isArray(lightsState.bulbs)
        ? lightsState.bulbs.map(b => ({
            id: b.id,
            on: b.on,
            brightness: b.brightness,
            color_temp: b.color_temp,
            color: b.color
          }))
        : null,
      fanChanged: false,
      rgbChanged: false,
      lightsChanged: false
    };
  }

  const appliedParts = [];
  const accentHex = pickGameAccentHex(game);
  if (has3D) {
    const patch = build3DPatchFromProfile(profile);
    telemetry.update3DSettings(patch);
    appliedParts.push(profile.preset && profile.preset !== 'global' ? `GPU: ${profile.preset}` : 'GPU custom');
  }
  if (hasFan) {
    await telemetry.applyGlobalFanPreset(profile.fanPreset);
    desktopBackup.fanChanged = true;
    appliedParts.push(`Ventole: ${profile.fanPreset}`);
  }
  if (hasRgb) {
    if (effectiveRgbMode === 'off') {
      await peripherals.controlRgb({ on: false });
    } else if (effectiveRgbMode === 'game-accent') {
      await peripherals.controlRgb({ on: true, effect: 'static', color1: accentHex, include_keyboard: true });
    } else if (RGB_COLORS[effectiveRgbMode]) {
      await peripherals.controlRgb({ on: true, effect: 'static', color1: RGB_COLORS[effectiveRgbMode], include_keyboard: true });
    }
    desktopBackup.rgbChanged = true;
    appliedParts.push(`RGB: ${effectiveRgbMode}`);
  }
  if (hasLights && desktopBackup.lights) {
    if (effectiveLightsMode === 'off') {
      await peripherals.controlCasaHubLights({ on: false }).catch(() => {});
    } else if (effectiveLightsMode === 'dim') {
      await peripherals.controlCasaHubLights({ on: true, brightness: 20, color_temp: 2700 }).catch(() => {});
    } else if (effectiveLightsMode === 'game-accent') {
      await peripherals.controlCasaHubLights({ on: true, brightness: 45, color: accentHex }).catch(() => {});
    }
    desktopBackup.lightsChanged = true;
    appliedParts.push(`Luci: ${effectiveLightsMode}`);
  }

  activeProfileInfo = { gameId: game.id, title: game.title, summary: appliedParts.join(' · ') };
  return { applied: true, summary: activeProfileInfo.summary };
}

async function restoreDesktopAfterGame() {
  if (!desktopBackup) {
    activeProfileInfo = null;
    return { restored: false };
  }
  const b = desktopBackup;
  desktopBackup = null;
  activeProfileInfo = null;

  try {
    if (b.gpu3D) telemetry.update3DSettings(b.gpu3D);
  } catch {}
  try {
    if (b.fanChanged) await telemetry.applyGlobalFanPreset('auto');
  } catch {}
  try {
    if (b.rgbChanged && b.rgb) await peripherals.controlRgb(b.rgb);
  } catch {}
  try {
    if (b.lightsChanged && Array.isArray(b.lights)) {
      for (const bulb of b.lights) {
        const restorePatch = { bulb_id: bulb.id, on: bulb.on };
        if (bulb.on) {
          restorePatch.brightness = bulb.brightness;
          if (bulb.color) restorePatch.color = bulb.color;
          else if (bulb.color_temp) restorePatch.color_temp = bulb.color_temp;
        }
        await peripherals.controlCasaHubLights(restorePatch).catch(() => {});
      }
    }
  } catch {}
  return { restored: true };
}

module.exports = {
  PRESET_TEMPLATES,
  applyProfileOnLaunch,
  restoreDesktopAfterGame,
  getActiveAppliedProfile: () => activeProfileInfo
};
