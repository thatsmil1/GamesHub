const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

function resolveHelperExe() {
  try {
    const { app } = require('electron');
    if (app && app.isPackaged && process.resourcesPath) {
      return path.join(process.resourcesPath, 'bridge', 'bin', 'GamesHubAudioHelper.exe');
    }
  } catch {}
  return path.resolve(__dirname, '..', '..', 'bridge', 'bin', 'GamesHubAudioHelper.exe');
}
const HELPER_EXE = resolveHelperExe();

class AudioClient {
  constructor() {
    this.proc = null;
    this.buf = '';
    this.seq = 1;
    this.pending = new Map();
    this.shuttingDown = false;
  }

  _ensureProcess() {
    if (this.shuttingDown) return false;
    if (this.proc && !this.proc.killed) return true;
    if (!fs.existsSync(HELPER_EXE)) return false;
    try {
      const child = spawn(HELPER_EXE, [], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore']
      });
      this.proc = child;
      this.buf = '';

      child.stdout.on('data', chunk => {
        this.buf += chunk.toString('utf8');
        let idx;
        while ((idx = this.buf.indexOf('\n')) >= 0) {
          const line = this.buf.slice(0, idx).trim();
          this.buf = this.buf.slice(idx + 1);
          if (!line) continue;
          try {
            const msg = JSON.parse(line);
            const entry = this.pending.get(msg.id);
            if (entry) {
              clearTimeout(entry.timer);
              this.pending.delete(msg.id);
              entry.resolve(msg);
            }
          } catch {}
        }
      });

      child.on('exit', () => {
        this.proc = null;
        for (const [, entry] of this.pending) {
          clearTimeout(entry.timer);
          entry.resolve({ ok: false, error: 'helper_exited' });
        }
        this.pending.clear();
      });
      child.on('error', () => {
        this.proc = null;
      });
      return true;
    } catch {
      this.proc = null;
      return false;
    }
  }

  _send(cmd, payload = {}, timeoutMs = 1200) {
    if (!this._ensureProcess() || !this.proc || !this.proc.stdin.writable) {
      return Promise.resolve({ ok: false, error: 'helper_unavailable' });
    }
    const id = this.seq++;
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({ ok: false, error: 'timeout' });
      }, timeoutMs);
      this.pending.set(id, { resolve, timer });
      try {
        this.proc.stdin.write(JSON.stringify({ id, cmd, ...payload }) + '\n');
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({ ok: false, error: err.message });
      }
    });
  }

  async getState() {
    const res = await this._send('state');
    if (res && res.ok) return res;
    return { ok: false, outputs: [], inputs: [], defaultOutput: null, defaultInput: null, sessions: [] };
  }

  setVolume(flow, volumePct, deviceId) {
    return this._send('setEndpointVolume', { flow, volumePct, deviceId: deviceId || '' });
  }

  setMute(flow, muted, deviceId) {
    return this._send('setEndpointMute', { flow, muted: Boolean(muted), deviceId: deviceId || '' });
  }

  setDefaultDevice(deviceId) {
    return this._send('setDefaultDevice', { deviceId });
  }

  setSessionVolume(pid, volumePct) {
    return this._send('setSessionVolume', { pid: Number(pid), volumePct });
  }

  setSessionMute(pid, muted) {
    return this._send('setSessionMute', { pid: Number(pid), muted: Boolean(muted) });
  }

  sendMediaKey(key) {
    return this._send('mediaKey', { key });
  }

  shutdown() {
    this.shuttingDown = true;
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.stdin.write(JSON.stringify({ id: this.seq++, cmd: 'quit' }) + '\n');
      } catch {}
      const p = this.proc;
      setTimeout(() => {
        try { if (!p.killed) p.kill(); } catch {}
      }, 250);
    }
    this.proc = null;
  }
}

module.exports = new AudioClient();
