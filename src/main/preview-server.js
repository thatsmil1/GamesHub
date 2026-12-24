const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync, execFile } = require('child_process');
const logger = require('./logger');
const { resolveAllowedMediaFile } = require('./safe-media');

const LOCAL_HOST = '127.0.0.1';
const LAN_HOST = '0.0.0.0';
const PORT = 8430;
const TOKEN_FILE = 'companion-token.txt';
const FIREWALL_RULE_NAME = 'GamesHub Companion (TCP 8430)';
const FIREWALL_MANUAL_CMD = `netsh advfirewall firewall add rule name="${FIREWALL_RULE_NAME}" dir=in action=allow protocol=TCP localport=${PORT} profile=private`;

// Strict static allowlist ONLY for the native Capacitor mobile app WebView origins.
// Arbitrary web origins are NEVER reflected and continue to receive 403 on OPTIONS.
const ALLOWED_NATIVE_ORIGINS = new Set([
  'https://localhost',
  'capacitor://localhost'
]);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

// Explicit remote RPC allowlist (blocks installBridge, uninstallBridge, accountsSaveKey,
// accountsClearKey, accountsUnlink, storeReadClipboard, appDownloadUpdate, etc. with 403).
// suspendPc is allowed ONLY with a valid pairing token.
const REMOTE_ALLOWED_METHODS = new Set([
  'ping',
  'getLibrary',
  'rescanLibrary',
  'launchGame',
  'clearActiveGame',
  'getTelemetry',
  'setGpuFan',
  'setCaseFan',
  'applyGlobalFanPreset',
  'resetAllFans',
  'getBridgeStatus',
  'getSettings',
  'getPeripherals',
  'setAudioVolume',
  'setAudioMute',
  'setDefaultAudio',
  'setSessionVolume',
  'setSessionMute',
  'sendMediaKey',
  'setMonitorBrightness',
  'controlRgb',
  'setMouseSpeed',
  'setMouseAccel',
  'pulseRumble',
  'getSocial',
  'setVoiceDeafen',
  'setSteamStatus',
  'openSocialApp',
  'getGpu3D',
  'setGpu3D',
  'applyGpuPreset',
  'resetShaderCache',
  'checkDriverUpdate',
  'getGameProfiles',
  'saveGameProfile',
  'deleteGameProfile',
  'launchTool',
  'openExternal',
  'suspendPc',
  // cmd-handlers safe commands
  'accountsGet',
  'storeGetFeed',
  'storeSearch',
  'storeRedeemCode',
  'storeInstallGame',
  'storeGameDetails',
  'storeGameReviews',
  'storeOpenModManager',
  'storeGetPlatformCatalog',
  'storeGetCatalogMeta',
  'wishlistGet',
  'wishlistToggle',
  'wishlistUpdate',
  'wishlistRemove',
  'wishlistCheckPrices',
  'wishlistMarkAlertsRead',
  'socialGetOverview',
  'socialRefreshFriends',
  'mediaGetNowPlaying',
  'mediaCommand',
  'musicGetAccounts',
  'musicOpen',
  'musicSearch',
  'spotifyGetStatus',
  'spotifySaveClientId',
  'spotifyStartAuth',
  'spotifyDisconnect',
  'spotifyGetDevices',
  'spotifyGetPlayback',
  'spotifyControl',
  'spotifyTransferDevice',
  'spotifySetVolume',
  'cloudGetStatus',
  'cloudLaunch',
  'alertsGetState',
  'alertsMarkRead',
  'alertsCheckNow',
  'appCheckUpdate',
  'appGetUpdateProgress',
  'libMetaGet',
  'libToggleTag',
  'libToggleHidden',
  'libGetScreenshots',
  'casaHubGetState',
  'casaHubControlLights',
  'hudGetState',
  'hudSetState',
  'getCompanionInfo'
]);

function isAllowedClientIp(rawAddr) {
  const ip = String(rawAddr || '').replace(/^::ffff:/i, '');
  if (ip === '127.0.0.1' || ip === '::1') return true;
  if (/^192\.168\./.test(ip)) return true;
  if (/^10\./.test(ip)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) return true;
  const m = ip.match(/^100\.(\d+)\./);
  if (m) {
    const second = Number(m[1]);
    if (second >= 64 && second <= 127) return true; // Tailscale CGNAT 100.64.0.0/10
  }
  return false;
}

function isLocalhostAddr(rawAddr) {
  const ip = String(rawAddr || '').replace(/^::ffff:/i, '');
  return ip === '127.0.0.1' || ip === '::1';
}

function getTokenPath(dataDir) {
  return path.join(dataDir, TOKEN_FILE);
}

function generateNewToken() {
  return crypto.randomBytes(32).toString('hex');
}

function getOrCreateToken(dataDir) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const p = getTokenPath(dataDir);
    if (fs.existsSync(p)) {
      const val = fs.readFileSync(p, 'utf8').trim();
      if (/^[a-f0-9]{64,}$/i.test(val)) return val;
    }
    const token = generateNewToken();
    fs.writeFileSync(p, token, 'utf8');
    return token;
  } catch (err) {
    logger.error('preview-server', 'Impossibile leggere/creare companion token', err);
    return '';
  }
}

function regenerateTokenFile(dataDir) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const token = generateNewToken();
    fs.writeFileSync(getTokenPath(dataDir), token, 'utf8');
    return token;
  } catch (err) {
    logger.error('preview-server', 'Impossibile rigenerare companion token', err);
    return '';
  }
}

function tokensMatch(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(provided.trim(), 'utf8');
  const b = Buffer.from(expected.trim(), 'utf8');
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

class PreviewServer {
  constructor(appRoot, opts = {}) {
    this.appRoot = appRoot;
    this.rendererDir = path.join(appRoot, 'src', 'renderer');
    this.assetsDir = path.join(appRoot, 'assets');
    this.dataDir = opts.dataDir || path.join(appRoot, 'data');
    this.store = opts.store || null;
    this.getCurrentLibrary = typeof opts.getCurrentLibrary === 'function' ? opts.getCurrentLibrary : null;
    this.server = null;
    this.sseClients = new Set();
    this.handlers = {};
    this.onSpotifyCallback = null;
    this.token = '';
    this.lanEnabled = false;
    this.listenHost = LOCAL_HOST;
    this.listenError = '';
    this._fwCache = { at: 0, ok: null };
  }

  checkFirewallRule(force = false) {
    const now = Date.now();
    if (!force && this._fwCache.ok !== null && now - this._fwCache.at < 30000) {
      return this._fwCache.ok;
    }
    let ok = false;
    try {
      const ps = `
        $r = Get-NetFirewallRule -Direction Inbound -Enabled True -Action Allow -ErrorAction SilentlyContinue |
          Where-Object {
            $pf = $_ | Get-NetFirewallPortFilter -ErrorAction SilentlyContinue;
            $pf -and $pf.Protocol -eq 'TCP' -and ($pf.LocalPort -contains '${PORT}' -or $pf.LocalPort -eq '${PORT}')
          } | Select-Object -First 1;
        if ($r) { 'OK' } else { 'MISSING' }
      `;
      const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], {
        encoding: 'utf8',
        timeout: 4000,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore']
      });
      ok = String(out || '').trim() === 'OK';
    } catch {
      ok = false;
    }
    this._fwCache = { at: now, ok };
    return ok;
  }

  ensureFirewallRule() {
    return new Promise(resolve => {
      const args = `advfirewall firewall add rule name="${FIREWALL_RULE_NAME}" dir=in action=allow protocol=TCP localport=${PORT} profile=private`;
      const ps = `Start-Process netsh.exe -Verb RunAs -Wait -ArgumentList '${args.replace(/'/g, "''")}'`;
      execFile('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 45000, windowsHide: true }, err => {
        const ok = this.checkFirewallRule(true);
        if (err && !ok) {
          resolve({ ok: false, firewallOk: false, error: 'Permesso Admin annullato o regola firewall non creata.' });
          return;
        }
        resolve({ ok, firewallOk: ok, error: ok ? '' : 'Regola firewall non rilevata dopo il comando.' });
      });
    });
  }

  configure(opts = {}) {
    if (opts.dataDir) this.dataDir = opts.dataDir;
    if (opts.store) this.store = opts.store;
    if (typeof opts.getCurrentLibrary === 'function') this.getCurrentLibrary = opts.getCurrentLibrary;
    if (!this.token) this.token = getOrCreateToken(this.dataDir);
  }

  getToken() {
    if (!this.token) this.token = getOrCreateToken(this.dataDir);
    return this.token;
  }

  regenerateToken() {
    const next = regenerateTokenFile(this.dataDir);
    if (next) this.token = next;
    // Disconnect all currently paired SSE streams immediately
    for (const res of this.sseClients) {
      try { res.end(); } catch {}
    }
    this.sseClients.clear();
    logger.info('preview-server', 'Token Companion rigenerato; client SSE disconnessi');
    return this.token;
  }

  getStatus({ checkFirewall = false } = {}) {
    const fwOk = checkFirewall ? this.checkFirewallRule(false) : this._fwCache.ok;
    return {
      port: PORT,
      lanEnabled: Boolean(this.lanEnabled),
      listenHost: this.listenHost,
      running: Boolean(this.server && this.server.listening),
      listenError: this.listenError || '',
      firewallOk: fwOk,
      firewallCmd: FIREWALL_MANUAL_CMD
    };
  }

  start(handlers = {}, { lanEnabled = false, port = PORT } = {}) {
    return this.startAsync(handlers, { lanEnabled, port });
  }

  startAsync(handlers = {}, { lanEnabled = false, port = PORT } = {}) {
    this.handlers = handlers || this.handlers;
    this.lanEnabled = Boolean(lanEnabled);
    this.listenHost = this.lanEnabled ? LAN_HOST : LOCAL_HOST;
    if (!this.token) this.token = getOrCreateToken(this.dataDir);

    if (this.server && this.server.listening) {
      return Promise.resolve(this.getStatus());
    }
    this.listenError = '';
    return new Promise(resolve => {
      try {
        const srv = http.createServer((req, res) => this._handle(req, res));
        this.server = srv;
        let settled = false;
        const finish = () => { if (!settled) { settled = true; resolve(this.getStatus()); } };
        srv.on('error', err => {
          const code = err && err.code ? err.code : 'UNKNOWN';
          this.listenError = code === 'EADDRINUSE'
            ? `Porta ${port} gia in uso da un'altra applicazione.`
            : `Errore avvio server Companion (${code}): ${err.message}`;
          logger.error('preview-server', this.listenError, err);
          if (this.server === srv) this.server = null;
          finish();
        });
        srv.listen(port, this.listenHost, () => {
          this.listenError = '';
          logger.info('preview-server', `Server Companion in ascolto su ${this.listenHost}:${port}`);
          finish();
        });
      } catch (err) {
        this.listenError = `Errore avvio server Companion: ${err.message}`;
        logger.error('preview-server', this.listenError, err);
        this.server = null;
        resolve(this.getStatus());
      }
    });
  }

  stopAsync() {
    for (const res of this.sseClients) { try { res.end(); } catch {} }
    this.sseClients.clear();
    const srv = this.server;
    this.server = null;
    if (!srv) return Promise.resolve();
    return new Promise(resolve => {
      try { if (typeof srv.closeAllConnections === 'function') srv.closeAllConnections(); } catch {}
      try {
        srv.close(() => resolve());
      } catch {
        resolve();
      }
    });
  }

  restart(handlers, opts = {}) {
    return this.restartAsync(handlers, opts);
  }

  async restartAsync(handlers, opts = {}) {
    await this.stopAsync();
    return this.startAsync(handlers || this.handlers, opts);
  }

  hasClients() {
    return this.sseClients.size > 0;
  }

  broadcast(channel, payload) {
    if (!this.sseClients.size) return;
    const line = `data: ${JSON.stringify({ channel, payload })}\n\n`;
    for (const res of this.sseClients) {
      try { res.write(line); } catch { this.sseClients.delete(res); }
    }
  }

  _extractToken(req, u) {
    const hdr = req.headers['x-gameshub-token'];
    if (typeof hdr === 'string' && hdr.trim()) return hdr.trim();
    if (u && u.searchParams) {
      const q = u.searchParams.get('token');
      if (typeof q === 'string' && q.trim()) return q.trim();
    }
    return '';
  }

  _isAuthorized(req, u, allowQueryToken = false) {
    const expected = this.getToken();
    if (!expected) return false;
    const hdr = req.headers['x-gameshub-token'];
    if (typeof hdr === 'string' && hdr.trim()) {
      return tokensMatch(hdr, expected);
    }
    if (allowQueryToken && u && u.searchParams) {
      const q = u.searchParams.get('token');
      if (typeof q === 'string' && q.trim()) {
        return tokensMatch(q, expected);
      }
    }
    return false;
  }

  _serveFile(res, filePath) {
    try {
      if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404); res.end('Not found'); return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      logger.warn('preview-server', `Errore lettura file ${filePath}`, err);
      res.writeHead(500); res.end('Error');
    }
  }

  _handle(req, res) {
    const remoteAddr = req.socket && req.socket.remoteAddress;
    if (!this.lanEnabled && !isLocalhostAddr(remoteAddr)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden: LAN Companion disabled');
      return;
    }
    if (!isAllowedClientIp(remoteAddr)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden: LAN/Tailscale only');
      return;
    }

    // Strict CORS ONLY for native Capacitor mobile WebView origins (https://localhost, capacitor://localhost).
    // Arbitrary web origins are NEVER reflected and receive 403 on OPTIONS.
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    const isAllowedNativeOrigin = Boolean(reqOrigin && ALLOWED_NATIVE_ORIGINS.has(reqOrigin));

    if (req.method === 'OPTIONS') {
      if (isAllowedNativeOrigin) {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': reqOrigin,
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, X-GamesHub-Token',
          'Access-Control-Max-Age': '600',
          Vary: 'Origin'
        });
        res.end();
        return;
      }
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden: cross-origin preflight disabled');
      return;
    }

    if (isAllowedNativeOrigin) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    }

    let u;
    try { u = new URL(req.url, `http://${LOCAL_HOST}:${PORT}`); } catch { res.writeHead(400); res.end(); return; }
    const pathname = u.pathname;

    // Spotify OAuth callback is strictly localhost-only
    if (pathname === '/api/spotify/callback' && req.method === 'GET') {
      if (!isLocalhostAddr(remoteAddr)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden: localhost only');
        return;
      }
      const code = u.searchParams.get('code') || '';
      const state = u.searchParams.get('state') || '';
      const error = u.searchParams.get('error') || '';
      if (typeof this.onSpotifyCallback === 'function') {
        Promise.resolve(this.onSpotifyCallback(code, state, error))
          .then(html => {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(html);
          })
          .catch(err => {
            logger.error('preview-server', 'Errore Spotify callback', err);
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Spotify callback error');
          });
      } else {
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Spotify callback handler non pronto');
      }
      return;
    }

    // SSE events require valid token (header X-GamesHub-Token or query ?token= for EventSource)
    if (pathname === '/api/events' && req.method === 'GET') {
      if (!this._isAuthorized(req, u, true)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'unauthorized' }));
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
      });
      res.write(': connected\n\n');
      this.sseClients.add(res);
      req.on('close', () => this.sseClients.delete(res));
      return;
    }

    // RPC requires X-GamesHub-Token header AND method in REMOTE_ALLOWED_METHODS
    if (pathname === '/api/rpc' && req.method === 'POST') {
      if (!this._isAuthorized(req, u, false)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'unauthorized' }));
        return;
      }
      const chunks = [];
      let totalBytes = 0;
      const MAX_BODY = 1024 * 1024;
      req.on('data', c => {
        totalBytes += c.length;
        if (totalBytes > MAX_BODY) {
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      req.on('end', async () => {
        try {
          const { method, args = [] } = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          if (typeof method !== 'string' || !REMOTE_ALLOWED_METHODS.has(method)) {
            logger.warn('preview-server', `Metodo RPC bloccato dalla allowlist: ${String(method)}`);
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'method_not_allowed' }));
            return;
          }
          const fn = this.handlers[method];
          if (typeof fn !== 'function') {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'unknown_method' }));
            return;
          }
          const result = await fn(...(Array.isArray(args) ? args : []));
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(result !== undefined ? result : null));
        } catch (err) {
          logger.error('preview-server', 'Errore esecuzione RPC', err);
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: err.message }));
        }
      });
      return;
    }

    // Local cover/screenshot images: strictly validated against allowed dirs & image extensions
    if (pathname.startsWith('/gh-asset/local/')) {
      let rawPath = '';
      try {
        rawPath = decodeURIComponent(pathname.slice('/gh-asset/local/'.length));
      } catch {
        res.writeHead(404); res.end('Not found'); return;
      }
      const allowedFile = resolveAllowedMediaFile(rawPath, {
        appRoot: this.appRoot,
        store: this.store,
        getCurrentLibrary: this.getCurrentLibrary
      });
      if (!allowedFile) {
        logger.warn('preview-server', `Accesso media negato: ${rawPath.slice(0, 120)}`);
        res.writeHead(404); res.end('Not found'); return;
      }
      this._serveFile(res, allowedFile);
      return;
    }

    if (pathname.startsWith('/assets/')) {
      let rel = '';
      try { rel = decodeURIComponent(pathname.slice('/assets/'.length)); } catch { res.writeHead(400); res.end(); return; }
      const full = path.resolve(this.assetsDir, rel);
      const base = this.assetsDir.endsWith(path.sep) ? this.assetsDir : this.assetsDir + path.sep;
      if (!full.toLowerCase().startsWith(base.toLowerCase())) { res.writeHead(403); res.end(); return; }
      this._serveFile(res, full);
      return;
    }

    let rel = '';
    try {
      rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.replace(/^\/+/, ''));
    } catch {
      res.writeHead(400); res.end(); return;
    }
    const full = path.resolve(this.rendererDir, rel);
    const rBase = this.rendererDir.endsWith(path.sep) ? this.rendererDir : this.rendererDir + path.sep;
    if (!full.toLowerCase().startsWith(rBase.toLowerCase())) { res.writeHead(403); res.end(); return; }
    this._serveFile(res, full);
  }

  stop() {
    for (const res of this.sseClients) { try { res.end(); } catch {} }
    this.sseClients.clear();
    if (this.server) {
      try { if (typeof this.server.closeAllConnections === 'function') this.server.closeAllConnections(); } catch {}
      try { this.server.close(); } catch {}
      this.server = null;
    }
  }
}

PreviewServer.ALLOWED_NATIVE_ORIGINS = ALLOWED_NATIVE_ORIGINS;
PreviewServer.REMOTE_ALLOWED_METHODS = REMOTE_ALLOWED_METHODS;
PreviewServer.getOrCreateToken = getOrCreateToken;
PreviewServer.regenerateTokenFile = regenerateTokenFile;
PreviewServer.tokensMatch = tokensMatch;

module.exports = PreviewServer;
