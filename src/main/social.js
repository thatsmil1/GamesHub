const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');
const audioClient = require('./audio-client');
const storeAccounts = require('./store-accounts');
const spotifyConnect = require('./spotify-connect');

const STEAM_LOGINUSERS = 'C:\\Program Files (x86)\\Steam\\config\\loginusers.vdf';
let cachedProcs = new Set();
let cachedProcsAt = 0;

let cachedNowPlaying = { available: true, active: false, status: 'Closed', updatedAt: 0 };
let cachedNowPlayingAt = 0;
let cachedThumbKey = '';
let cachedThumbData = null;

let cachedFriends = { at: 0, configured: { steam: false, xbox: false }, steam: [], xbox: [], error: null };

// Persistent warm PowerShell 5.1 WinRT GSMTC worker (zero cold-start delay + MethodInfo AsStreamForRead for real album covers)
const GSMTC_WORKER_SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGen = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
$asStreamM = ([System.IO.WindowsRuntimeStreamExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsStreamForRead' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IInputStream' })[0]
function Wait-WinRt($op, $t) {
  $m = $asTaskGen.MakeGenericMethod($t)
  $net = $m.Invoke($null, @($op))
  if (-not $net.Wait(2200)) { return $null }
  return $net.Result
}
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime] | Out-Null
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties,Windows.Media.Control,ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.Streams.IRandomAccessStreamWithContentType,Windows.Storage.Streams,ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.Streams.IInputStream,Windows.Storage.Streams,ContentType=WindowsRuntime] | Out-Null

$mgr = $null
function Ensure-Mgr {
  if (-not $script:mgr) {
    $script:mgr = Wait-WinRt ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
  }
  return $script:mgr
}
function Pick-Session($m) {
  if (-not $m) { return $null }
  $sessions = @($m.GetSessions())
  foreach ($s in $sessions) {
    try { if ($s -and $s.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing') { return $s } } catch {}
  }
  $cur = $m.GetCurrentSession()
  if ($cur) { return $cur }
  if ($sessions.Count -gt 0) { return $sessions[0] }
  return $null
}
function Read-NowPlaying($m, $lastKey) {
  $chosen = Pick-Session $m
  if (-not $chosen) { return @{ available = $true; active = $false; status = 'Closed'; thumbKey = ''; thumbUnchanged = $false; thumbnail = $null } }
  $info = Wait-WinRt ($chosen.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
  $pb = $chosen.GetPlaybackInfo()
  $app = [string]$chosen.SourceAppUserModelId
  $title = [string]($info.Title)
  $artist = [string]($info.Artist)
  $album = [string]($info.AlbumTitle)
  $status = [string]($pb.PlaybackStatus)
  $key = "$app|$title|$artist|$album"
  $thumbB64 = $null
  $thumbMime = 'image/jpeg'
  $unchanged = ($key -eq $lastKey -and $lastKey -ne '')
  if (-not $unchanged -and $info -and $info.Thumbnail) {
    try {
      $stream = Wait-WinRt ($info.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
      if ($stream) {
        $netStream = $asStreamM.Invoke($null, @($stream))
        if ($netStream) {
          $ms = New-Object System.IO.MemoryStream
          $netStream.CopyTo($ms)
          $bytes = $ms.ToArray()
          if ($bytes.Length -gt 0 -and $bytes.Length -le 524288) {
            if ($bytes.Length -ge 4 -and $bytes[0] -eq 0x89 -and $bytes[1] -eq 0x50) { $thumbMime = 'image/png' }
            elseif ($bytes.Length -ge 4 -and $bytes[0] -eq 0x52 -and $bytes[1] -eq 0x49) { $thumbMime = 'image/webp' }
            elseif ($bytes.Length -ge 3 -and $bytes[0] -eq 0xFF -and $bytes[1] -eq 0xD8) { $thumbMime = 'image/jpeg' }
            $thumbB64 = [Convert]::ToBase64String($bytes)
          }
          $ms.Dispose()
          $netStream.Dispose()
        }
      }
    } catch {}
  }
  return @{
    available = $true
    active = [bool]($info -and ($title -or $artist))
    app = $app
    title = $title
    artist = $artist
    album = $album
    status = $status
    thumbKey = $key
    thumbUnchanged = $unchanged
    thumbnail = if ($thumbB64) { "data:$thumbMime;base64,$thumbB64" } else { $null }
  }
}

$null = Ensure-Mgr
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $parts = $line.Trim().Split('|')
  $id = $parts[0]
  $op = if ($parts.Length -ge 2) { $parts[1] } else { 'GET' }
  $arg = if ($parts.Length -ge 3) { $parts[2] } else { '' }
  if ($op -eq 'QUIT') { break }
  try {
    $m = Ensure-Mgr
    $cmdOk = $true
    if ($op -eq 'CMD') {
      $s = Pick-Session $m
      $cmdOk = $false
      if ($s) {
        if ($arg -eq 'play_pause') { $cmdOk = [bool](Wait-WinRt ($s.TryTogglePlayPauseAsync()) ([bool])) }
        elseif ($arg -eq 'next') { $cmdOk = [bool](Wait-WinRt ($s.TrySkipNextAsync()) ([bool])) }
        elseif ($arg -eq 'prev') { $cmdOk = [bool](Wait-WinRt ($s.TrySkipPreviousAsync()) ([bool])) }
        elseif ($arg -eq 'play') { $cmdOk = [bool](Wait-WinRt ($s.TryPlayAsync()) ([bool])) }
        elseif ($arg -eq 'pause') { $cmdOk = [bool](Wait-WinRt ($s.TryPauseAsync()) ([bool])) }
        Start-Sleep -Milliseconds $(if ($arg -eq 'next' -or $arg -eq 'prev') { 120 } else { 40 })
      }
      $arg = ''
    }
    $res = Read-NowPlaying $m $arg
    $res.id = $id
    $res.cmdOk = $cmdOk
    [Console]::Out.WriteLine(($res | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
  } catch {
    [Console]::Out.WriteLine(('{"id":"' + $id + '","available":false,"active":false,"cmdOk":false,"status":"Error"}'))
    [Console]::Out.Flush()
  }
}
`;

class GsmtcWorker {
  constructor() {
    this.proc = null;
    this.buf = '';
    this.seq = 1;
    this.pending = new Map();
    this.shuttingDown = false;
  }

  _ensure() {
    if (this.shuttingDown) return false;
    if (this.proc && !this.proc.killed) return true;
    try {
      const encoded = Buffer.from(GSMTC_WORKER_SCRIPT, 'utf16le').toString('base64');
      const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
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
          if (!line || !line.startsWith('{')) continue;
          try {
            const msg = JSON.parse(line);
            const entry = this.pending.get(String(msg.id));
            if (entry) {
              clearTimeout(entry.timer);
              this.pending.delete(String(msg.id));
              entry.resolve(msg);
            }
          } catch {}
        }
      });
      child.on('exit', () => {
        this.proc = null;
        for (const [, entry] of this.pending) {
          clearTimeout(entry.timer);
          entry.resolve(null);
        }
        this.pending.clear();
      });
      child.on('error', () => { this.proc = null; });
      return true;
    } catch {
      this.proc = null;
      return false;
    }
  }

  send(op, arg = '', timeoutMs = 4000) {
    if (!this._ensure() || !this.proc || !this.proc.stdin.writable) {
      return Promise.resolve(null);
    }
    const id = String(this.seq++);
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve(null);
      }, timeoutMs);
      this.pending.set(id, { resolve, timer });
      try {
        const cleanArg = String(arg || '').replace(/[\r\n|]/g, ' ');
        this.proc.stdin.write(`${id}|${op}|${cleanArg}\n`);
      } catch {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve(null);
      }
    });
  }

  shutdown() {
    this.shuttingDown = true;
    if (this.proc && !this.proc.killed) {
      try { this.proc.stdin.write('0|QUIT|\n'); } catch {}
      const p = this.proc;
      setTimeout(() => { try { if (!p.killed) p.kill(); } catch {} }, 200);
    }
    this.proc = null;
  }
}

const gsmtcWorker = new GsmtcWorker();

function readSteamPersona() {
  try {
    if (!fs.existsSync(STEAM_LOGINUSERS)) return 'Steam';
    const raw = fs.readFileSync(STEAM_LOGINUSERS, 'utf8');
    const blocks = raw.split(/\n\s*"\d{15,}"\s*\r?\n\s*\{/);
    for (const blk of blocks.slice(1)) {
      const mName = blk.match(/"PersonaName"\s+"([^"]+)"/i);
      const mRecent = blk.match(/"MostRecent"\s+"1"/i);
      if (mName && mRecent) return mName[1];
    }
    const first = raw.match(/"PersonaName"\s+"([^"]+)"/i);
    return first ? first[1] : 'Steam';
  } catch {
    return 'Steam';
  }
}

function getRunningProcessNames() {
  const now = Date.now();
  if (now - cachedProcsAt < 3000) return Promise.resolve(cachedProcs);
  return new Promise(resolve => {
    execFile('tasklist.exe', ['/FO', 'CSV', '/NH'], { timeout: 2500, windowsHide: true }, (_err, stdout) => {
      const s = new Set();
      if (stdout) {
        for (const line of stdout.split(/\r?\n/)) {
          const m = line.match(/^"([^"]+)"/);
          if (m) s.add(m[1].toLowerCase());
        }
      }
      cachedProcs = s;
      cachedProcsAt = Date.now();
      resolve(s);
    });
  });
}

function prettifyMediaApp(aumid) {
  const s = String(aumid || '').trim();
  if (!s) return 'Media';
  if (/spotify/i.test(s)) return 'Spotify';
  if (/chrome/i.test(s)) return 'Chrome';
  if (/msedge|edge/i.test(s)) return 'Edge';
  if (/firefox/i.test(s)) return 'Firefox';
  if (/brave/i.test(s)) return 'Brave';
  if (/opera/i.test(s)) return 'Opera';
  if (/vlc/i.test(s)) return 'VLC';
  if (/zune|mediaplayer/i.test(s)) return 'Media Player';
  if (/tidal/i.test(s)) return 'TIDAL';
  if (/applemusic|itunes/i.test(s)) return 'Apple Music';
  return s.replace(/\.exe$/i, '').split('!')[0].split('.').pop().slice(0, 18);
}

function applyWorkerNowPlaying(raw) {
  cachedNowPlayingAt = Date.now();
  if (!raw) return cachedNowPlaying;
  const thumbKey = String(raw.thumbKey || '');
  let thumb = cachedThumbData;
  if (!raw.thumbUnchanged) {
    thumb = raw.thumbnail || null;
    cachedThumbKey = thumbKey;
    cachedThumbData = thumb;
  } else if (thumbKey !== cachedThumbKey) {
    thumb = raw.thumbnail || null;
    cachedThumbKey = thumbKey;
    cachedThumbData = thumb;
  }
  cachedNowPlaying = {
    available: Boolean(raw.available),
    active: Boolean(raw.active),
    app: prettifyMediaApp(raw.app),
    rawApp: raw.app || '',
    title: String(raw.title || '').trim(),
    artist: String(raw.artist || '').trim(),
    album: String(raw.album || '').trim(),
    status: String(raw.status || 'Closed'),
    playing: String(raw.status || '') === 'Playing',
    thumbnail: thumb,
    updatedAt: Date.now()
  };
  return cachedNowPlaying;
}

async function getNowPlaying(force = false) {
  const now = Date.now();
  if (!force && now - cachedNowPlayingAt < 400) return cachedNowPlaying;
  const raw = await gsmtcWorker.send('GET', force ? '' : cachedThumbKey, 4000);
  if (raw) return applyWorkerNowPlaying(raw);
  cachedNowPlayingAt = Date.now();
  return cachedNowPlaying;
}

async function sendMediaCommand(key, deps = {}) {
  const clean = ['play_pause', 'next', 'prev', 'play', 'pause'].includes(key) ? key : 'play_pause';
  // If Spotify Connect is actively playing on a remote device (TV, phone, speaker), control it directly!
  try {
    if (deps.store && spotifyConnect.getPublicStatus(deps.store).connected) {
      const spDev = spotifyConnect.getPublicStatus(deps.store).devices.find(d => d.isActive);
      if (spDev && !spotifyConnect.isLocalPcDevice(spDev)) {
        const sc = await spotifyConnect.controlPlayback(clean, deps, spDev.id);
        if (sc && sc.ok && sc.playback && sc.playback.active) {
          cachedNowPlaying = {
            available: true,
            active: true,
            app: sc.playback.app || `Spotify · ${spDev.name}`,
            title: sc.playback.title,
            artist: sc.playback.artist,
            album: sc.playback.album,
            status: sc.playback.isPlaying ? 'Playing' : 'Paused',
            playing: sc.playback.isPlaying,
            thumbnail: sc.playback.thumbnail || null,
            remoteDevice: spDev.name,
            updatedAt: Date.now()
          };
          cachedNowPlayingAt = Date.now();
          if (typeof deps.broadcast === 'function') deps.broadcast('media:updated', cachedNowPlaying);
          return { ok: true, nowPlaying: cachedNowPlaying, remote: true };
        }
      }
    }
  } catch {}
  const raw = await gsmtcWorker.send('CMD', clean, 4000);
  if (raw && !raw.cmdOk) {
    await audioClient.sendMediaKey(clean === 'play' || clean === 'pause' ? 'play_pause' : clean);
    const retry = await gsmtcWorker.send('GET', '', 2500);
    if (retry) applyWorkerNowPlaying(retry);
  } else if (raw) {
    applyWorkerNowPlaying(raw);
  } else {
    await audioClient.sendMediaKey(clean === 'play' || clean === 'pause' ? 'play_pause' : clean);
  }
  if (typeof deps.broadcast === 'function') {
    deps.broadcast('media:updated', cachedNowPlaying);
  }
  return { ok: true, nowPlaying: cachedNowPlaying };
}

function shutdown() {
  gsmtcWorker.shutdown();
}

async function fetchJson(url, opts = {}, timeoutMs = 12000) {
  const res = await fetch(url, {
    ...opts,
    headers: { 'User-Agent': 'GamesHub/1.0 (Windows Desktop App)', ...(opts.headers || {}) },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

async function getFriendsOverview(deps = {}, force = false) {
  const store = deps.store;
  const cfg = store ? store.getAccountsConfig() : { apiKeys: {} };
  const steamKey = String(cfg.apiKeys?.steam || '').trim();
  const xblKey = String(cfg.apiKeys?.openxbl || '').trim();
  const localSteam = storeAccounts.detectLocalSteamUser();
  const steamReady = Boolean(steamKey && localSteam?.steamId64);
  const xboxReady = Boolean(xblKey);
  const now = Date.now();

  if (!force && now - cachedFriends.at < 60000 && cachedFriends.configured.steam === steamReady && cachedFriends.configured.xbox === xboxReady) {
    return buildFriendsResponse(cachedFriends);
  }

  const steamFriends = [];
  const xboxFriends = [];
  let lastError = null;

  const steamJob = steamReady ? (async () => {
    const fl = await fetchJson(`https://api.steampowered.com/ISteamUser/GetFriendList/v1/?key=${encodeURIComponent(steamKey)}&steamid=${encodeURIComponent(localSteam.steamId64)}&relationship=friend`);
    const ids = (fl?.friendslist?.friends || []).map(f => f.steamid).slice(0, 100);
    if (!ids.length) return;
    const sum = await fetchJson(`https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${encodeURIComponent(steamKey)}&steamids=${ids.join(',')}`);
    for (const p of (sum?.response?.players || [])) {
      const pState = Number(p.personastate || 0);
      const inGame = Boolean(p.gameid || p.gameextrainfo);
      const online = inGame || pState > 0;
      steamFriends.push({
        id: String(p.steamid),
        name: p.personaname || 'Amico Steam',
        avatar: p.avatarmedium || p.avatar || null,
        platform: 'Steam',
        online,
        inGame,
        statusLabel: inGame ? 'In gioco' : (pState === 1 ? 'Online' : (pState === 2 ? 'Occupato' : (pState === 3 || pState === 4 ? 'Assente' : 'Offline'))),
        gameId: p.gameid ? String(p.gameid) : null,
        gameName: p.gameextrainfo || null,
        lastSeen: p.lastlogoff ? new Date(p.lastlogoff * 1000).toISOString() : null
      });
    }
  })() : Promise.resolve();

  const xboxJob = xboxReady ? (async () => {
    const data = await fetchJson('https://api.xbl.io/v2/friends', {
      headers: { 'X-Authorization': xblKey, Accept: 'application/json' }
    }, 15000);
    const people = Array.isArray(data?.people) ? data.people : (Array.isArray(data?.content?.people) ? data.content.people : []);
    for (const p of people) {
      const stateStr = String(p.presenceState || 'Offline');
      const online = /online/i.test(stateStr);
      const pText = String(p.presenceText || '').trim().replace(/:\s*$/, '');
      const hasGame = online && pText && !/^(online|offline|home|away|sconnesso|menu principale)$/i.test(pText);
      const name = p.modernGamertag || p.gamertag || p.displayName || 'Amico Xbox';
      xboxFriends.push({
        id: String(p.xuid || name),
        name,
        avatar: p.displayPicRaw || null,
        platform: 'Xbox',
        online,
        inGame: Boolean(hasGame),
        statusLabel: hasGame ? 'In gioco' : (online ? 'Online' : (pText || 'Offline')),
        gameId: null,
        gameName: hasGame ? pText : null,
        gamerscore: p.gamerScore ? Number(p.gamerScore) : null,
        lastSeen: p.lastSeenDateTimeUtc || null
      });
    }
  })() : Promise.resolve();

  const results = await Promise.allSettled([steamJob, xboxJob]);
  if (results[0].status === 'rejected') lastError = `Steam: ${results[0].reason?.message || 'errore'}`;
  if (results[1].status === 'rejected') lastError = `Xbox: ${results[1].reason?.message || 'errore'}`;

  cachedFriends = {
    at: now,
    configured: { steam: steamReady, xbox: xboxReady },
    steam: steamFriends,
    xbox: xboxFriends,
    error: lastError
  };

  return buildFriendsResponse(cachedFriends);
}

function buildFriendsResponse(cache) {
  const rank = f => (f.inGame ? 0 : (f.online ? 1 : 2));
  const sortFn = (a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'it');
  const all = [...cache.steam, ...cache.xbox].sort(sortFn);
  const online = all.filter(f => f.online);
  const inGame = all.filter(f => f.inGame);
  const offline = all.filter(f => !f.online).slice(0, 24);
  return {
    configured: cache.configured,
    totalCount: all.length,
    onlineCount: online.length,
    inGameCount: inGame.length,
    friends: [...online, ...offline].slice(0, 48),
    updatedAt: cache.at ? new Date(cache.at).toISOString() : null,
    error: cache.error || null
  };
}

async function getSocialSnapshot(activeGame) {
  const [procs, audio, nowPlaying] = await Promise.all([
    getRunningProcessNames(),
    audioClient.getState(),
    getNowPlaying(false)
  ]);

  const discordRunning = procs.has('discord.exe');
  const steamRunning = procs.has('steam.exe');
  const xboxRunning = procs.has('xboxpcapp.exe') || procs.has('xboxpctray.exe');
  const spotifyRunning = procs.has('spotify.exe');
  const discordInstalled = fs.existsSync(path.join(process.env.LOCALAPPDATA || '', 'Discord', 'Update.exe'));

  const sessions = Array.isArray(audio.sessions) ? audio.sessions : [];
  const discordSession = sessions.find(s => /discord/i.test(s.name)) || null;
  const spotifySession = sessions.find(s => /spotify/i.test(s.name)) || null;

  return {
    activeGame: activeGame || null,
    mic: audio.defaultInput || null,
    output: audio.defaultOutput || null,
    outputs: Array.isArray(audio.outputs) ? audio.outputs : [],
    sessions,
    nowPlaying,
    discord: {
      installed: discordInstalled,
      running: discordRunning,
      session: discordSession
    },
    steam: {
      running: steamRunning,
      persona: readSteamPersona()
    },
    xbox: {
      running: xboxRunning
    },
    spotify: {
      running: spotifyRunning,
      session: spotifySession
    }
  };
}

async function getSocialOverview(deps = {}, forceFriends = false) {
  const activeGame = typeof deps.getActiveGame === 'function' ? deps.getActiveGame() : null;
  const [snapshot, friends] = await Promise.all([
    getSocialSnapshot(activeGame),
    getFriendsOverview(deps, forceFriends)
  ]);
  const acc = deps.store ? deps.store.getAccountsConfig().platforms : {};
  return {
    ...snapshot,
    xboxLabel: acc?.xbox?.label || null,
    friends
  };
}

async function setVoiceDeafen(deafened) {
  const on = Boolean(deafened);
  const audio = await audioClient.getState();
  if (audio.defaultInput) {
    await audioClient.setMute('capture', on, audio.defaultInput.id);
  }
  const disc = (audio.sessions || []).find(s => /discord/i.test(s.name));
  if (disc) {
    await audioClient.setSessionMute(disc.pid, on);
  }
  return { ok: true, deafened: on };
}

module.exports = {
  getSocialSnapshot,
  getSocialOverview,
  getFriendsOverview,
  getNowPlaying,
  sendMediaCommand,
  setVoiceDeafen,
  shutdown
};
