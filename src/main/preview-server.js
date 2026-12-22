const http = require('http');
const fs = require('fs');
const path = require('path');

const HOST = '127.0.0.1';
const PORT = 8430;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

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

class PreviewServer {
  constructor(appRoot) {
    this.appRoot = appRoot;
    this.rendererDir = path.join(appRoot, 'src', 'renderer');
    this.assetsDir = path.join(appRoot, 'assets');
    this.server = null;
    this.sseClients = new Set();
    this.handlers = {};
    this.onSpotifyCallback = null;
  }

  start(handlers = {}) {
    this.handlers = handlers;
    if (this.server) return;
    try {
      this.server = http.createServer((req, res) => this._handle(req, res));
      this.server.on('error', () => { /* Ignore EADDRINUSE safely */ });
      this.server.listen(PORT, '0.0.0.0');
    } catch {}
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

  _serveFile(res, filePath) {
    try {
      if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404); res.end('Not found'); return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(filePath).pipe(res);
    } catch {
      res.writeHead(500); res.end('Error');
    }
  }

  _handle(req, res) {
    if (!isAllowedClientIp(req.socket && req.socket.remoteAddress)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden: LAN/Tailscale only');
      return;
    }
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    let u;
    try { u = new URL(req.url, `http://${HOST}:${PORT}`); } catch { res.writeHead(400); res.end(); return; }
    const pathname = u.pathname;

    if (pathname === '/api/spotify/callback' && req.method === 'GET') {
      const code = u.searchParams.get('code') || '';
      const state = u.searchParams.get('state') || '';
      const error = u.searchParams.get('error') || '';
      if (typeof this.onSpotifyCallback === 'function') {
        Promise.resolve(this.onSpotifyCallback(code, state, error))
          .then(html => {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(html);
          })
          .catch(() => {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Spotify callback error');
          });
      } else {
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Spotify callback handler non pronto');
      }
      return;
    }

    if (pathname === '/api/events' && req.method === 'GET') {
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

    if (pathname === '/api/rpc' && req.method === 'POST') {
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', async () => {
        try {
          const { method, args = [] } = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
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
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: err.message }));
        }
      });
      return;
    }

    if (pathname.startsWith('/gh-asset/local/')) {
      const rawPath = decodeURIComponent(pathname.slice('/gh-asset/local/'.length));
      this._serveFile(res, rawPath);
      return;
    }

    if (pathname.startsWith('/assets/')) {
      const rel = decodeURIComponent(pathname.slice('/assets/'.length));
      const full = path.resolve(this.assetsDir, rel);
      if (!full.startsWith(this.assetsDir)) { res.writeHead(403); res.end(); return; }
      this._serveFile(res, full);
      return;
    }

    const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.replace(/^\/+/, ''));
    const full = path.resolve(this.rendererDir, rel);
    if (!full.startsWith(this.rendererDir)) { res.writeHead(403); res.end(); return; }
    this._serveFile(res, full);
  }

  stop() {
    for (const res of this.sseClients) { try { res.end(); } catch {} }
    this.sseClients.clear();
    if (this.server) { try { this.server.close(); } catch {} this.server = null; }
  }
}

module.exports = PreviewServer;
