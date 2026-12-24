const fs = require('fs');
const path = require('path');

const MAX_LOG_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_BACKUPS = 3;

function getBaseDataDir() {
  try {
    const { app } = require('electron');
    if (app && typeof app.getPath === 'function') {
      return path.join(app.getPath('appData'), 'GamesHub');
    }
  } catch {}
  return path.join(process.cwd(), 'data');
}

function getLogDir() {
  return path.join(getBaseDataDir(), 'logs');
}

function getLogPath() {
  return path.join(getLogDir(), 'gameshub.log');
}

function ensureLogDir() {
  try {
    fs.mkdirSync(getLogDir(), { recursive: true });
    return true;
  } catch {
    return false;
  }
}

function rotateIfNeeded(logPath) {
  try {
    if (!fs.existsSync(logPath)) return;
    const stat = fs.statSync(logPath);
    if (stat.size < MAX_LOG_BYTES) return;
    for (let i = MAX_BACKUPS - 1; i >= 1; i--) {
      const src = `${logPath}.${i}`;
      const dst = `${logPath}.${i + 1}`;
      if (fs.existsSync(src)) {
        try { fs.renameSync(src, dst); } catch {}
      }
    }
    try { fs.renameSync(logPath, `${logPath}.1`); } catch {}
  } catch {}
}

function formatExtra(extra) {
  if (extra === undefined || extra === null) return '';
  if (extra instanceof Error) {
    return ` | ${extra.name}: ${extra.message}${extra.stack ? '\n' + extra.stack : ''}`;
  }
  if (typeof extra === 'string') return ` | ${extra}`;
  try {
    return ` | ${JSON.stringify(extra)}`;
  } catch {
    return ` | ${String(extra)}`;
  }
}

function write(level, scope, message, extra) {
  const line = `[${new Date().toISOString()}] [${level}] [${scope || 'app'}] ${String(message || '')}${formatExtra(extra)}\n`;
  if (!ensureLogDir()) return;
  const logPath = getLogPath();
  try {
    rotateIfNeeded(logPath);
    fs.appendFileSync(logPath, line, 'utf8');
  } catch {}
}

function info(scope, message, extra) {
  write('INFO', scope, message, extra);
}

function warn(scope, message, extra) {
  write('WARN', scope, message, extra);
}

function error(scope, message, extra) {
  write('ERROR', scope, message, extra);
}

function openLogDir(shell) {
  ensureLogDir();
  const dir = getLogDir();
  try {
    if (shell && typeof shell.openPath === 'function') {
      shell.openPath(dir);
    }
    return { ok: true, path: dir };
  } catch (err) {
    return { ok: false, error: err.message, path: dir };
  }
}

module.exports = {
  getLogDir,
  getLogPath,
  info,
  warn,
  error,
  openLogDir
};
