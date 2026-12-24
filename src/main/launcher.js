const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { shell } = require('electron');
const logger = require('./logger');

const ALLOWED_LAUNCH_URI_RE = /^(https?:\/\/|steam:\/\/|discord:\/\/|xbox:\/\/|ms-xbox-app:\/\/|ms-windows-store:\/\/|com\.epicgames\.launcher:\/\/|goggalaxy:\/\/|uplay:\/\/|origin2:\/\/|battlenet:\/\/|amazon-games:\/\/)/i;

function isAllowedLaunchUri(uri) {
  return typeof uri === 'string' && ALLOWED_LAUNCH_URI_RE.test(uri.trim());
}

function isAllowedExePath(exePath) {
  if (typeof exePath !== 'string' || !exePath.trim() || exePath.includes('\0')) return false;
  const resolved = path.resolve(exePath);
  if (path.extname(resolved).toLowerCase() !== '.exe') return false;
  return fs.existsSync(resolved);
}

let activeSession = null;
let watchTimer = null;

function stopWatcher() {
  if (watchTimer) {
    clearInterval(watchTimer);
    watchTimer = null;
  }
}

function getSteamRunningAppId() {
  try {
    const out = execFileSync('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'RunningAppID'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const m = out.match(/REG_DWORD\s+0x([0-9a-fA-F]+)/i);
    return m ? parseInt(m[1], 16) : 0;
  } catch {
    return 0;
  }
}

function getActiveGame() {
  return activeSession
    ? { id: activeSession.id, title: activeSession.title, platform: activeSession.platform, startedAt: activeSession.startedAt }
    : null;
}

function clearActiveGame(store) {
  stopWatcher();
  if (!activeSession) return null;
  const elapsedSec = Math.max(0, Math.round((Date.now() - activeSession.startedAt) / 1000));
  if (store && elapsedSec >= 5) {
    store.addPlayTime(activeSession.id, elapsedSec, {
      title: activeSession.title,
      platform: activeSession.platform
    });
  }
  activeSession = null;
  return null;
}

async function launchGame(game, store, onSessionEnd) {
  if (!game || !game.launch) {
    return { ok: false, error: 'Configurazione di avvio non valida.' };
  }

  stopWatcher();
  const spec = game.launch;
  try {
    if (spec.type === 'steam') {
      if (spec.steamExe && isAllowedExePath(spec.steamExe)) {
        const child = spawn(spec.steamExe, ['-silent', '-applaunch', String(spec.appid)], {
          detached: true,
          stdio: 'ignore'
        });
        child.unref();
      } else {
        if (!isAllowedLaunchUri(spec.uri)) {
          return { ok: false, error: 'URI Steam non consentito.' };
        }
        await shell.openExternal(spec.uri);
      }

      const targetId = Number(spec.appid);
      const startedAt = Date.now();
      let sawRunning = false;
      watchTimer = setInterval(() => {
        const running = getSteamRunningAppId();
        if (running === targetId) {
          sawRunning = true;
          return;
        }
        const timedOut = !sawRunning && Date.now() - startedAt > 30000;
        if ((sawRunning && running === 0) || timedOut) {
          const endedGameId = game.id;
          clearActiveGame(store);
          if (typeof onSessionEnd === 'function') {
            onSessionEnd({ gameId: endedGameId, sawRunning });
          }
        }
      }, 2500);
    } else if (spec.type === 'uri') {
      if (!isAllowedLaunchUri(spec.uri)) {
        logger.warn('launcher', `Tentativo di avvio URI non consentito: ${String(spec.uri || '').slice(0, 64)}`);
        return { ok: false, error: 'URI di avvio non consentito.' };
      }
      await shell.openExternal(spec.uri);
    } else if (spec.type === 'aumid') {
      if (!spec.aumid) return { ok: false, error: 'AppID Xbox non trovato.' };
      const child = spawn('explorer.exe', [`shell:AppsFolder\\${spec.aumid}`], {
        detached: true,
        stdio: 'ignore'
      });
      child.unref();
    } else if (spec.type === 'ps5deck') {
      const creds = path.join(spec.cwd, 'config', 'ps5_credentials.json');
      let child = null;
      if (fs.existsSync(creds) && fs.existsSync(spec.exe)) {
        child = spawn(spec.exe, ['--stream'], {
          cwd: spec.cwd,
          detached: true,
          stdio: 'ignore'
        });
      } else if (fs.existsSync(spec.bat)) {
        child = spawn('cmd.exe', ['/c', spec.bat], {
          cwd: spec.cwd,
          detached: true,
          stdio: 'ignore'
        });
      } else {
        return { ok: false, error: 'PS5RemoteDeck non trovato.' };
      }
      child.once('exit', () => {
        const endedGameId = game.id;
        clearActiveGame(store);
        if (typeof onSessionEnd === 'function') {
          onSessionEnd({ gameId: endedGameId, sawRunning: true });
        }
      });
      child.unref();
    } else if (spec.type === 'exe') {
      if (!spec.exe || !isAllowedExePath(spec.exe)) {
        logger.warn('launcher', `Eseguibile non valido o non trovato: ${String(spec.exe || '').slice(0, 120)}`);
        return { ok: false, error: 'File eseguibile non valido (.exe richiesto) o non trovato sul disco.' };
      }
      const child = spawn(spec.exe, Array.isArray(spec.args) ? spec.args : [], {
        cwd: spec.cwd && fs.existsSync(spec.cwd) ? spec.cwd : path.dirname(spec.exe),
        detached: true,
        stdio: 'ignore'
      });
      child.once('exit', () => {
        const endedGameId = game.id;
        clearActiveGame(store);
        if (typeof onSessionEnd === 'function') {
          onSessionEnd({ gameId: endedGameId, sawRunning: true });
        }
      });
      child.unref();
    } else {
      return { ok: false, error: 'Tipo di avvio non supportato.' };
    }

    if (store) store.recordLaunch(game.id);
    activeSession = {
      id: game.id,
      title: game.title,
      platform: game.platform,
      startedAt: Date.now()
    };
    return { ok: true, activeGame: getActiveGame() };
  } catch (err) {
    logger.error('launcher', `Errore avvio gioco ${game.id || game.title}`, err);
    return { ok: false, error: err.message };
  }
}

module.exports = {
  launchGame,
  getActiveGame,
  clearActiveGame,
  stopWatcher,
  isAllowedLaunchUri,
  isAllowedExePath
};
