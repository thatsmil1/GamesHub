const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const GAMEBAR_KEY = 'HKCU\\Software\\Microsoft\\GameBar';
const GAMEBAR_VALUE = 'UseNexusForGameBarEnabled';
const GAMECONFIG_KEY = 'HKCU\\System\\GameConfigStore';
const GAMECONFIG_DVR_VALUE = 'GameDVR_Enabled';
const GAMEDVR_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR';
const GAMEDVR_CAPTURE_VALUE = 'AppCaptureEnabled';

const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const RUN_VALUE = 'GamesHub';

function regQueryDword(key, valueName) {
  try {
    const out = execFileSync('reg.exe', ['query', key, '/v', valueName], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const m = out.match(/REG_DWORD\s+0x([0-9a-fA-F]+)/i);
    return m ? parseInt(m[1], 16) : null;
  } catch {
    return null;
  }
}

function regSetDword(key, valueName, val) {
  execFileSync('reg.exe', ['add', key, '/v', valueName, '/t', 'REG_DWORD', '/d', String(val), '/f'], {
    stdio: 'ignore'
  });
}

function killGameBarProcesses() {
  for (const img of ['GameBar.exe', 'GameBarFTServer.exe']) {
    try {
      execFileSync('taskkill.exe', ['/IM', img, '/F'], { stdio: 'ignore' });
    } catch {}
  }
}

function getGameBarStatus() {
  const nexusRaw = regQueryDword(GAMEBAR_KEY, GAMEBAR_VALUE);
  const dvrRaw = regQueryDword(GAMECONFIG_KEY, GAMECONFIG_DVR_VALUE);
  const captureRaw = regQueryDword(GAMEDVR_KEY, GAMEDVR_CAPTURE_VALUE);
  const effectiveNexus = nexusRaw === null ? 1 : nexusRaw;
  const effectiveDvr = dvrRaw === null ? 1 : dvrRaw;
  return {
    rawValue: nexusRaw,
    gameDvrEnabled: effectiveDvr !== 0,
    appCaptureEnabled: (captureRaw === null ? 1 : captureRaw) !== 0,
    gameBarEnabled: effectiveNexus !== 0,
    replacedByGamesHub: effectiveNexus === 0 && effectiveDvr === 0
  };
}

function setReplaceGameBar(enabled, store) {
  const cfg = store.getConfig();

  if (enabled) {
    const patch = { replaceGameBar: true, gameBarInitialized: true };
    if (cfg.previousGameBarValue === null) {
      const curNexus = regQueryDword(GAMEBAR_KEY, GAMEBAR_VALUE);
      patch.previousGameBarValue = curNexus === null ? 1 : curNexus;
    }
    if (!cfg.previousGameDvrValues) {
      const curDvr = regQueryDword(GAMECONFIG_KEY, GAMECONFIG_DVR_VALUE);
      const curCap = regQueryDword(GAMEDVR_KEY, GAMEDVR_CAPTURE_VALUE);
      patch.previousGameDvrValues = {
        gameDvrEnabled: curDvr === null ? 1 : curDvr,
        appCaptureEnabled: curCap === null ? 1 : curCap
      };
    }
    regSetDword(GAMEBAR_KEY, GAMEBAR_VALUE, 0);
    regSetDword(GAMECONFIG_KEY, GAMECONFIG_DVR_VALUE, 0);
    regSetDword(GAMEDVR_KEY, GAMEDVR_CAPTURE_VALUE, 0);
    killGameBarProcesses();
    store.saveConfig(patch);
  } else {
    const restoreNexus = cfg.previousGameBarValue === null ? 1 : cfg.previousGameBarValue;
    const prevDvr = cfg.previousGameDvrValues || {};
    regSetDword(GAMEBAR_KEY, GAMEBAR_VALUE, restoreNexus);
    regSetDword(GAMECONFIG_KEY, GAMECONFIG_DVR_VALUE, prevDvr.gameDvrEnabled ?? 1);
    regSetDword(GAMEDVR_KEY, GAMEDVR_CAPTURE_VALUE, prevDvr.appCaptureEnabled ?? 1);
    store.saveConfig({ replaceGameBar: false, gameBarInitialized: true });
  }
  return getGameBarStatus();
}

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

function getSteamLocalConfigFiles() {
  const steamPath = getSteamPath();
  if (!steamPath) return [];
  const userdata = path.join(steamPath, 'userdata');
  if (!fs.existsSync(userdata)) return [];
  const files = [];
  try {
    for (const d of fs.readdirSync(userdata, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const lc = path.join(userdata, d.name, 'config', 'localconfig.vdf');
      if (fs.existsSync(lc)) files.push(lc);
    }
  } catch {}
  return files;
}

function isSteamRunning() {
  try {
    const out = execFileSync('tasklist.exe', ['/FI', 'IMAGENAME eq steam.exe', '/NH'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    return /steam\.exe/i.test(out);
  } catch {
    return false;
  }
}

function getSteamOverlayStatus() {
  const files = getSteamLocalConfigFiles();
  let disabled = false;
  if (files.length) {
    try {
      const content = fs.readFileSync(files[0], 'utf8');
      const inGameOff = /"InGameOverlayEnabled"\s+"0"/i.test(content);
      const enableOff = /"EnableGameOverlay"\s+"0"/i.test(content);
      disabled = inGameOff || enableOff;
    } catch {}
  }
  return {
    available: files.length > 0,
    disabled,
    steamRunning: isSteamRunning()
  };
}

function patchVdfSystemKey(content, key, value) {
  const kvRe = new RegExp(`("${key}"\\s+)"[^"]*"`, 'i');
  if (kvRe.test(content)) {
    return content.replace(kvRe, `$1"${value}"`);
  }
  const sysRe = /("system"\s*\{)/i;
  if (sysRe.test(content)) {
    return content.replace(sysRe, `$1\r\n\t\t"${key}"\t\t"${value}"`);
  }
  return content;
}

async function setSteamOverlayDisabled(disabled) {
  const steamPath = getSteamPath();
  const steamExe = steamPath ? path.join(steamPath, 'steam.exe') : null;
  const files = getSteamLocalConfigFiles();
  if (!files.length) {
    return { ok: false, error: 'Configurazione Steam non trovata.', status: getSteamOverlayStatus() };
  }

  const wasRunning = isSteamRunning();
  if (wasRunning && steamExe && fs.existsSync(steamExe)) {
    try {
      execFileSync(steamExe, ['-shutdown'], { stdio: 'ignore' });
    } catch {}
    const deadline = Date.now() + 6500;
    while (Date.now() < deadline && isSteamRunning()) {
      await new Promise(r => setTimeout(r, 350));
    }
  }

  const val = disabled ? '0' : '1';
  for (const file of files) {
    try {
      const bak = file + '.gameshub.bak';
      if (!fs.existsSync(bak)) fs.copyFileSync(file, bak);
      let content = fs.readFileSync(file, 'utf8');
      content = patchVdfSystemKey(content, 'InGameOverlayEnabled', val);
      content = patchVdfSystemKey(content, 'EnableGameOverlay', val);
      content = patchVdfSystemKey(content, 'GuideButtonFocusesSteam', val);
      fs.writeFileSync(file, content, 'utf8');
    } catch {}
  }

  if (wasRunning && steamExe && fs.existsSync(steamExe)) {
    try {
      const child = spawn(steamExe, ['-silent'], { detached: true, stdio: 'ignore' });
      child.unref();
    } catch {}
  }

  return { ok: true, status: getSteamOverlayStatus() };
}

function getAutoStartStatus() {
  try {
    const out = execFileSync('reg.exe', ['query', RUN_KEY, '/v', RUN_VALUE], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    return out.includes(RUN_VALUE);
  } catch {
    return false;
  }
}

function setAutoStart(enabled, appRoot) {
  if (enabled) {
    const isPackagedExe = /GamesHub\.exe$/i.test(process.execPath);
    const vbsPath = path.join(appRoot, 'Avvia_GamesHub_Tray.vbs');
    const cmd = (!isPackagedExe && fs.existsSync(vbsPath))
      ? `wscript.exe "${vbsPath}"`
      : `"${process.execPath}" --tray`;
    execFileSync('reg.exe', ['add', RUN_KEY, '/v', RUN_VALUE, '/t', 'REG_SZ', '/d', cmd, '/f'], {
      stdio: 'ignore'
    });
  } else {
    try {
      execFileSync('reg.exe', ['delete', RUN_KEY, '/v', RUN_VALUE, '/f'], {
        stdio: 'ignore'
      });
    } catch {}
  }
  return getAutoStartStatus();
}

module.exports = {
  getGameBarStatus,
  setReplaceGameBar,
  getSteamOverlayStatus,
  setSteamOverlayDisabled,
  getAutoStartStatus,
  setAutoStart
};
