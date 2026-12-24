const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');

let xboxCache = { at: 0, installed: false };
let tsHostCache = { at: 0, host: null };

function detectXboxAppInstalled() {
  const now = Date.now();
  if (now - xboxCache.at < 60000) return xboxCache.installed;
  let installed = false;
  try {
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-Command', "(Get-AppxPackage -Name '*Microsoft.GamingApp*' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Name)"],
      { encoding: 'utf8', timeout: 3500, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    installed = Boolean(out && out.trim());
  } catch {}
  xboxCache = { at: now, installed };
  return installed;
}

function getTailscaleMagicDns() {
  const now = Date.now();
  if (now - tsHostCache.at < 60000) return tsHostCache.host;
  let host = null;
  try {
    const out = execFileSync('tailscale', ['status', '--json'], {
      encoding: 'utf8',
      timeout: 2500,
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const parsed = JSON.parse(out);
    const dns = String(parsed?.Self?.DNSName || '').replace(/\.$/, '').trim();
    if (dns) host = dns;
  } catch {}
  tsHostCache = { at: now, host };
  return host;
}

function getHostIps() {
  const nets = os.networkInterfaces();
  let lanIp = null;
  let fallbackLanIp = null;
  let tailscaleIp = null;
  const virtualRe = /vEthernet|WSL|VirtualBox|VMware|Docker|Hyper-V|Loopback|Npcap|Bluetooth|Tailscale/i;
  for (const [iface, list] of Object.entries(nets)) {
    const isVirtual = virtualRe.test(iface);
    for (const info of (list || [])) {
      if (!info || info.internal || info.family !== 'IPv4') continue;
      const ip = info.address;
      const m = ip.match(/^100\.(\d+)\./);
      if (m && Number(m[1]) >= 64 && Number(m[1]) <= 127 && !tailscaleIp) {
        tailscaleIp = ip;
      } else if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(ip)) {
        if (!isVirtual && !lanIp) lanIp = ip;
        else if (!fallbackLanIp) fallbackLanIp = ip;
      }
    }
  }
  return {
    hostname: os.hostname(),
    lanIp: lanIp || fallbackLanIp,
    tailscaleIp,
    tailscaleDns: getTailscaleMagicDns()
  };
}

function findFirstExisting(paths) {
  return (paths || []).find(p => p && fs.existsSync(p)) || null;
}

function getCloudStatus() {
  const localApp = process.env.LOCALAPPDATA || '';
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';

  const gfnExe = findFirstExisting([
    path.join(localApp, 'NVIDIA Corporation', 'GeForceNOW', 'CEF', 'GeForceNOW.exe'),
    path.join(pf, 'NVIDIA Corporation', 'GeForceNOW', 'CEF', 'GeForceNOW.exe')
  ]);
  const steamLinkExe = findFirstExisting([
    path.join(pf86, 'SteamLink', 'SteamLink.exe'),
    path.join(localApp, 'SteamLink', 'SteamLink.exe')
  ]);
  const steamExe = findFirstExisting([path.join(pf86, 'Steam', 'steam.exe')]);
  const psRemoteExe = findFirstExisting([
    path.join(pf86, 'Sony', 'PS Remote Play', 'RemotePlay.exe'),
    path.join(pf, 'Sony', 'PS Remote Play', 'RemotePlay.exe')
  ]);
  const xboxInstalled = detectXboxAppInstalled();
  const host = getHostIps();

  const services = [
    {
      id: 'geforcenow',
      name: 'NVIDIA GeForce NOW',
      short: 'GFN',
      desc: 'Gioca in streaming cloud ai tuoi titoli Steam, Epic, Ubisoft e Xbox senza occupare GPU o disco.',
      accent: '#76B900',
      bg: 'rgba(118,185,0,0.14)',
      border: 'rgba(118,185,0,0.45)',
      webUrl: 'https://play.geforcenow.com/',
      downloadUrl: 'https://www.nvidia.com/it-it/geforce-now/download/',
      mobileUrl: 'https://play.geforcenow.com/',
      appInstalled: Boolean(gfnExe),
      appPath: gfnExe,
      statusLabel: gfnExe ? 'APP INSTALLATA' : 'PRONTO WEB'
    },
    {
      id: 'steamlink',
      name: 'Steam Link & Remote Play',
      short: 'SL',
      desc: 'Trasmetti la tua libreria Steam dal PC a telefono, TV o tablet in Wi-Fi locale o Tailscale.',
      accent: '#66C0F4',
      bg: 'rgba(102,192,244,0.14)',
      border: 'rgba(102,192,244,0.45)',
      webUrl: 'https://store.steampowered.com/app/353380/Steam_Link/',
      downloadUrl: 'https://store.steampowered.com/app/353380/Steam_Link/',
      mobileUrl: 'https://play.google.com/store/apps/details?id=com.valvesoftware.steamlink',
      settingsUri: 'steam://open/settings/remoteplay',
      hostSteamInstalled: Boolean(steamExe),
      appInstalled: Boolean(steamLinkExe),
      appPath: steamLinkExe,
      statusLabel: steamLinkExe ? 'APP + HOST OK' : (steamExe ? 'HOST STEAM OK' : 'PRONTO WEB')
    },
    {
      id: 'xcloud',
      name: 'Xbox Cloud Gaming',
      short: 'XCL',
      desc: 'Avvia subito i giochi Xbox Game Pass Ultimate direttamente dal browser o dall’app Xbox.',
      accent: '#22C55E',
      bg: 'rgba(34,197,94,0.14)',
      border: 'rgba(34,197,94,0.45)',
      webUrl: 'https://www.xbox.com/it-IT/play',
      downloadUrl: 'https://www.xbox.com/it-IT/apps/xbox-app-for-pc',
      mobileUrl: 'https://www.xbox.com/it-IT/play',
      appUri: 'xbox://',
      appInstalled: xboxInstalled,
      statusLabel: xboxInstalled ? 'APP INSTALLATA' : 'PRONTO WEB'
    },
    {
      id: 'psremote',
      name: 'PlayStation Remote Play',
      short: 'PS',
      desc: 'App ufficiale Sony per giocare alla tua PS5 / PS4 in streaming su PC, tablet e smartphone.',
      accent: '#3B82F6',
      bg: 'rgba(59,130,246,0.14)',
      border: 'rgba(59,130,246,0.45)',
      webUrl: 'https://remoteplay.dl.playstation.net/remoteplay/lang/it/',
      downloadUrl: 'https://remoteplay.dl.playstation.net/remoteplay/lang/it/',
      mobileUrl: 'https://play.google.com/store/apps/details?id=com.playstation.remoteplay',
      appInstalled: Boolean(psRemoteExe),
      appPath: psRemoteExe,
      statusLabel: psRemoteExe ? 'APP INSTALLATA' : 'APP UFFICIALE'
    }
  ];

  return { host, services };
}

async function launchCloudService({ id, mode = 'web' } = {}, deps = {}) {
  const { shell } = deps || {};
  const snap = getCloudStatus();
  const svc = snap.services.find(s => s.id === id);
  if (!svc) return { ok: false, error: 'Servizio cloud non valido.' };

  if (mode === 'settings' && svc.settingsUri && shell) {
    await shell.openExternal(svc.settingsUri);
    return { ok: true, mode: 'settings', name: svc.name };
  }

  if (mode === 'download' && svc.downloadUrl && shell) {
    await shell.openExternal(svc.downloadUrl);
    return { ok: true, mode: 'download', name: svc.name };
  }

  if (mode === 'app') {
    if (svc.appPath && fs.existsSync(svc.appPath)) {
      try {
        const child = spawn(svc.appPath, [], {
          cwd: path.dirname(svc.appPath),
          detached: true,
          stdio: 'ignore'
        });
        child.unref();
        return { ok: true, mode: 'app', name: svc.name };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }
    if (svc.appUri && shell) {
      await shell.openExternal(svc.appUri);
      return { ok: true, mode: 'app', name: svc.name };
    }
    if (svc.settingsUri && shell) {
      await shell.openExternal(svc.settingsUri);
      return { ok: true, mode: 'settings', name: svc.name };
    }
  }

  if (svc.webUrl && shell) {
    await shell.openExternal(svc.webUrl);
    return { ok: true, mode: 'browser', name: svc.name };
  }
  return { ok: false, error: 'Nessun URL disponibile per questo servizio.' };
}

module.exports = {
  getHostIps,
  getCloudStatus,
  launchCloudService
};
