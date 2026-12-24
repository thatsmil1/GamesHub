const path = require('path');
const fs = require('fs');
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  dialog,
  globalShortcut,
  protocol,
  screen,
  shell,
  session,
  clipboard,
  Notification
} = require('electron');

const store = require('./store');
const logger = require('./logger');
const { resolveAllowedMediaFile } = require('./safe-media');
const gamebar = require('./gamebar');
const telemetry = require('./telemetry');
const audioClient = require('./audio-client');
const peripherals = require('./peripherals');
const social = require('./social');
const driverUpdater = require('./driver-updater');
const gameProfiles = require('./game-profiles');
const PreviewServer = require('./preview-server');
const cmdHandlers = require('./cmd-handlers');
const storeInsights = require('./store-insights');
const libraryExtra = require('./library-extra');
const spotifyConnect = require('./spotify-connect');
const smartNotifier = require('./smart-notifier');
const { XInputGuideMonitor } = require('./xinput-guide');
const { scanAllPlatforms } = require('./scanners');
const { attachLocalCovers, resolveMissingCoversInBackground } = require('./covers');
const { launchGame, getActiveGame, clearActiveGame, stopWatcher } = require('./launcher');

// Lightweight Win32 foreground & taskbar-fullscreen COM helper (prevents Windows taskbar popping)
const win32 = (() => {
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const kernel32 = koffi.load('kernel32.dll');
    const ole32 = koffi.load('ole32.dll');
    const GetForegroundWindow = user32.func('uint64 GetForegroundWindow()');
    const SetForegroundWindow = user32.func('int SetForegroundWindow(uint64 hWnd)');
    const IsWindow = user32.func('int IsWindow(uint64 hWnd)');
    const IsWindowVisible = user32.func('int IsWindowVisible(uint64 hWnd)');
    const AllowSetForegroundWindow = user32.func('int AllowSetForegroundWindow(uint32 dwProcessId)');
    const GetClassNameA = user32.func('int GetClassNameA(uint64 hWnd, _Out_ uint8* lpClassName, int nMaxCount)');
    const GetWindowThreadProcessId = user32.func('uint32 GetWindowThreadProcessId(uint64 hWnd, void* lpdwProcessId)');
    const AttachThreadInput = user32.func('int AttachThreadInput(uint32 idAttach, uint32 idAttachTo, int fAttach)');
    const BringWindowToTop = user32.func('int BringWindowToTop(uint64 hWnd)');
    const ShowWindow = user32.func('int ShowWindow(uint64 hWnd, int nCmdShow)');
    const GetCurrentThreadId = kernel32.func('uint32 GetCurrentThreadId()');
    const CoInitializeEx = ole32.func('long CoInitializeEx(void* pvReserved, uint32 dwCoInit)');
    const CoCreateInstance = ole32.func('long CoCreateInstance(uint8* rclsid, void* pUnkOuter, uint32 dwClsContext, uint8* riid, _Out_ void** ppv)');

    const pTblRelease = koffi.proto('tbl_release', 'uint32', ['void*']);
    const pTblHrInit = koffi.proto('tbl_hrinit', 'long', ['void*']);
    const pTblMarkFs = koffi.proto('tbl_markfs', 'long', ['void*', 'uint64', 'int']);

    const guidBytes = str => {
      const p = str.replace(/[{}]/g, '').split('-');
      const b = Buffer.alloc(16);
      b.writeUInt32LE(parseInt(p[0], 16), 0);
      b.writeUInt16LE(parseInt(p[1], 16), 4);
      b.writeUInt16LE(parseInt(p[2], 16), 6);
      Buffer.from(p[3] + p[4], 'hex').copy(b, 8);
      return b;
    };
    const CLSID_TaskbarList = guidBytes('56FDF344-FD6D-11d0-958A-006097C9A090');
    const IID_ITaskbarList2 = guidBytes('602D4995-B13A-429b-A66E-1935E44F4317');
    let taskbarListPtr = null;

    const getTaskbarList = () => {
      if (taskbarListPtr) return taskbarListPtr;
      try {
        CoInitializeEx(null, 2); // COINIT_APARTMENTTHREADED
        const out = [null];
        const hr = CoCreateInstance(CLSID_TaskbarList, null, 1, IID_ITaskbarList2, out);
        if (hr === 0 && out[0]) {
          const vtbl = koffi.decode(out[0], 'void*');
          const fns = koffi.decode(vtbl, koffi.array('void*', 9));
          koffi.decode(fns[3], pTblHrInit)(out[0]);
          taskbarListPtr = out[0];
        }
      } catch {}
      return taskbarListPtr;
    };

    const SHELL_CLASSES = new Set([
      'Shell_TrayWnd',
      'Shell_SecondaryTrayWnd',
      'Progman',
      'WorkerW',
      'NotifyIconOverflowWindow',
      'TopLevelWindowForOverflowXamlIsland'
    ]);
    return {
      getForegroundWindow: () => { try { return BigInt(GetForegroundWindow() || 0); } catch { return 0n; } },
      isValidVisible: hwnd => { try { return hwnd !== 0n && Boolean(IsWindow(hwnd)) && Boolean(IsWindowVisible(hwnd)); } catch { return false; } },
      isShellWindow: hwnd => {
        if (!hwnd || hwnd === 0n) return true;
        try {
          const buf = Buffer.alloc(128);
          const len = GetClassNameA(hwnd, buf, 128);
          if (len <= 0) return false;
          const cls = buf.toString('ascii', 0, len);
          return SHELL_CLASSES.has(cls);
        } catch {
          return false;
        }
      },
      restoreForeground: hwnd => {
        if (!hwnd || hwnd === 0n) return false;
        try {
          AllowSetForegroundWindow(0xFFFFFFFF);
          return Boolean(SetForegroundWindow(hwnd));
        } catch {
          return false;
        }
      },
      forceForeground: hwnd => {
        if (!hwnd || hwnd === 0n) return false;
        let attached = false;
        let fgTid = 0;
        let curTid = 0;
        try {
          AllowSetForegroundWindow(0xFFFFFFFF);
          const fg = GetForegroundWindow();
          fgTid = fg ? GetWindowThreadProcessId(fg, null) : 0;
          curTid = GetCurrentThreadId();
          if (fgTid && curTid && fgTid !== curTid) {
            attached = Boolean(AttachThreadInput(curTid, fgTid, 1));
          }
          ShowWindow(hwnd, 5); // SW_SHOW
          BringWindowToTop(hwnd);
          return Boolean(SetForegroundWindow(hwnd));
        } catch {
          return false;
        } finally {
          if (attached) {
            try { AttachThreadInput(curTid, fgTid, 0); } catch {}
          }
        }
      },
      markFullscreenWindow: (hwnd, isFs) => {
        if (!hwnd || hwnd === 0n) return false;
        try {
          const tbl = getTaskbarList();
          if (!tbl) return false;
          const vtbl = koffi.decode(tbl, 'void*');
          const fns = koffi.decode(vtbl, koffi.array('void*', 9));
          koffi.decode(fns[8], pTblMarkFs)(tbl, hwnd, isFs ? 1 : 0);
          return true;
        } catch {
          return false;
        }
      },
      dispose: () => {
        if (!taskbarListPtr) return;
        try {
          const vtbl = koffi.decode(taskbarListPtr, 'void*');
          const fns = koffi.decode(vtbl, koffi.array('void*', 9));
          koffi.decode(fns[2], pTblRelease)(taskbarListPtr);
        } catch {}
        taskbarListPtr = null;
      }
    };
  } catch {
    return {
      getForegroundWindow: () => 0n,
      isValidVisible: () => false,
      isShellWindow: () => true,
      restoreForeground: () => false,
      forceForeground: () => false,
      markFullscreenWindow: () => false,
      dispose: () => {}
    };
  }
})();

function getWindowHwnd(win) {
  try {
    if (!win || win.isDestroyed()) return 0n;
    const buf = win.getNativeWindowHandle();
    return buf && buf.length >= 8 ? buf.readBigUInt64LE(0) : 0n;
  } catch {
    return 0n;
  }
}

const APP_ROOT = path.resolve(__dirname, '..', '..');
const ICON_PATH = path.join(APP_ROOT, 'assets', 'icon.png');
const RENDERER_DIR = path.join(APP_ROOT, 'src', 'renderer');
const previewServer = new PreviewServer(APP_ROOT, {
  dataDir: store.DATA_DIR,
  store,
  getCurrentLibrary: () => currentLibrary
});

process.on('uncaughtException', err => {
  logger.error('main', 'Uncaught exception', err);
});
process.on('unhandledRejection', reason => {
  logger.error('main', 'Unhandled rejection', reason instanceof Error ? reason : String(reason));
});

// Register custom asset scheme before app ready
protocol.registerSchemesAsPrivileged([
  { scheme: 'gh-asset', privileges: { standard: true, secure: true, supportFetchAPI: true } }
]);

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
  process.exit(0);
}

const START_IN_TRAY = process.argv.includes('--tray');
let mainWindow = null;
let overlayWindow = null;
let hudWindow = null;
let tray = null;
let isQuitting = false;
let isInstallingBridge = false;
let isHidingOverlay = false;
let embeddedOverlayOpen = false;
let wantFullscreen = true;
let overlayOpenedAt = 0;
let previousForegroundHwnd = 0n;
let didShutdownCleanup = false;
let xinputMonitor = null;
let telemetryTimer = null;
let priceWatchBootTimer = null;
let priceWatchInterval = null;
let telemetryBusy = false;
let currentLibrary = { games: [], platformSummary: [] };

function getPrimaryDisplayInfo() {
  try {
    const d = screen.getPrimaryDisplay();
    return {
      width: Math.round(d.size.width * d.scaleFactor),
      height: Math.round(d.size.height * d.scaleFactor),
      refreshRate: d.displayFrequency || 160
    };
  } catch {
    return { width: 3840, height: 2160, refreshRate: 160 };
  }
}

function broadcast(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send(channel, payload);
  }
  if (hudWindow && !hudWindow.isDestroyed()) {
    hudWindow.webContents.send(channel, payload);
  }
  previewServer.broadcast(channel, payload);
}

function getHudState() {
  const cfg = store.getConfig();
  return {
    mode: ['off', 'compact', 'full'].includes(cfg.hudMode) ? cfg.hudMode : 'off',
    position: ['top-left', 'top-right', 'bottom-left', 'bottom-right'].includes(cfg.hudPosition) ? cfg.hudPosition : 'top-left'
  };
}

function positionHudWindow(win, mode, position) {
  if (!win || win.isDestroyed()) return;
  const d = screen.getPrimaryDisplay().workArea;
  const w = mode === 'compact' ? 460 : 230;
  const h = mode === 'compact' ? 56 : 190;
  const margin = 16;
  const x = position.includes('right') ? d.x + d.width - w - margin : d.x + margin;
  const y = position.includes('bottom') ? d.y + d.height - h - margin : d.y + margin;
  win.setBounds({ x: Math.round(x), y: Math.round(y), width: w, height: h });
}

function createHudWindow() {
  if (hudWindow && !hudWindow.isDestroyed()) return hudWindow;
  hudWindow = new BrowserWindow({
    width: 460,
    height: 56,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  hudWindow.setIgnoreMouseEvents(true, { forward: true });
  hudWindow.setAlwaysOnTop(true, 'screen-saver');
  hudWindow.loadFile(path.join(RENDERER_DIR, 'hud.html'));
  hudWindow.webContents.once('did-finish-load', () => {
    if (hudWindow && !hudWindow.isDestroyed()) {
      hudWindow.webContents.send('hud:mode', getHudState());
      pushTelemetryTick();
    }
  });
  hudWindow.on('closed', () => { hudWindow = null; });
  return hudWindow;
}

function applyHudState({ mode, position } = {}) {
  const prev = getHudState();
  const nextMode = mode && ['off', 'compact', 'full'].includes(mode) ? mode : prev.mode;
  const nextPos = position && ['top-left', 'top-right', 'bottom-left', 'bottom-right'].includes(position) ? position : prev.position;
  store.saveConfig({ hudMode: nextMode, hudPosition: nextPos });

  if (nextMode === 'off') {
    if (hudWindow && !hudWindow.isDestroyed()) hudWindow.hide();
  } else {
    const win = createHudWindow();
    positionHudWindow(win, nextMode, nextPos);
    win.setIgnoreMouseEvents(true, { forward: true });
    win.setAlwaysOnTop(true, 'screen-saver');
    if (!win.isVisible()) win.showInactive();
    pushTelemetryTick();
  }
  const state = { mode: nextMode, position: nextPos };
  broadcast('hud:mode', state);
  return state;
}

function refreshLibrary({ fetchRemoteCovers = true } = {}) {
  const scanned = scanAllPlatforms(store);
  const withLocalCovers = libraryExtra.applyCustomCovers(attachLocalCovers(scanned.games, store), store);
  currentLibrary = {
    games: withLocalCovers,
    platformSummary: scanned.platformSummary,
    activeGame: getActiveGame()
  };

  if (fetchRemoteCovers) {
    resolveMissingCoversInBackground(scanned.games, store, updates => {
      for (const upd of updates) {
        const idx = currentLibrary.games.findIndex(g => g.id === upd.id);
        if (idx >= 0) {
          currentLibrary.games[idx] = {
            ...currentLibrary.games[idx],
            posterUrl: upd.posterUrl || currentLibrary.games[idx].posterUrl,
            heroUrl: upd.heroUrl || currentLibrary.games[idx].heroUrl
          };
        }
      }
      broadcast('covers:updated', updates);
    }).catch(() => {});
  }

  return currentLibrary;
}

function enforceMainFullscreen() {
  if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible()) return;
  if (!wantFullscreen) {
    win32.markFullscreenWindow(getWindowHwnd(mainWindow), false);
    return;
  }
  if (!mainWindow.isFullScreen()) mainWindow.setFullScreen(true);
  win32.markFullscreenWindow(getWindowHwnd(mainWindow), true);
}

function createMainWindow() {
  const cfg = store.getConfig();
  wantFullscreen = Boolean(cfg.startFullscreen !== false);
  const d = screen.getPrimaryDisplay();
  mainWindow = new BrowserWindow({
    x: d.bounds.x,
    y: d.bounds.y,
    width: d.bounds.width,
    height: d.bounds.height,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#040407',
    frame: false,
    autoHideMenuBar: true,
    fullscreen: !START_IN_TRAY && wantFullscreen,
    show: false,
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.loadFile(path.join(RENDERER_DIR, 'index.html'));

  mainWindow.once('ready-to-show', () => {
    if (!START_IN_TRAY) {
      showMainWindow();
    }
  });

  mainWindow.on('focus', () => {
    if (wantFullscreen && mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
      enforceMainFullscreen();
    }
  });

  mainWindow.on('enter-full-screen', () => {
    win32.markFullscreenWindow(getWindowHwnd(mainWindow), true);
  });

  mainWindow.on('leave-full-screen', () => {
    win32.markFullscreenWindow(getWindowHwnd(mainWindow), false);
  });

  mainWindow.on('hide', () => {
    embeddedOverlayOpen = false;
    win32.markFullscreenWindow(getWindowHwnd(mainWindow), false);
  });

  mainWindow.on('close', e => {
    embeddedOverlayOpen = false;
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function createOverlayWindow() {
  const d = screen.getPrimaryDisplay();
  overlayWindow = new BrowserWindow({
    x: d.bounds.x,
    y: d.bounds.y,
    width: d.bounds.width,
    height: d.bounds.height,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.loadFile(path.join(RENDERER_DIR, 'overlay.html'));

  overlayWindow.on('blur', () => {
    if (isInstallingBridge || isHidingOverlay) return;
    if (Date.now() - overlayOpenedAt < 350) return;
    if (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()) {
      overlayWindow.hide();
    }
  });
}

function isMainActive() {
  return Boolean(
    mainWindow &&
    !mainWindow.isDestroyed() &&
    mainWindow.isVisible() &&
    (mainWindow.isFocused() || embeddedOverlayOpen)
  );
}

function toggleOverlay(force, tab) {
  // Inside fullscreen GamesHub: use zero-flicker embedded iframe (no OS window switch!)
  if (isMainActive() || (force === false && embeddedOverlayOpen)) {
    const shouldShow = typeof force === 'boolean' ? force : !embeddedOverlayOpen;
    embeddedOverlayOpen = shouldShow;
    if (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()) {
      overlayWindow.hide();
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('main:embeddedOverlay', { open: shouldShow, tab: tab || null });
    }
    if (shouldShow) pushTelemetryTick();
    return embeddedOverlayOpen;
  }

  // External fullscreen game / desktop: use transparent OS overlay with showInactive()
  if (!overlayWindow || overlayWindow.isDestroyed()) createOverlayWindow();
  const wasVisible = overlayWindow.isVisible();
  const shouldShow = typeof force === 'boolean' ? force : !wasVisible;
  if (shouldShow) {
    if (!wasVisible) {
      const fg = win32.getForegroundWindow();
      const ovHwnd = getWindowHwnd(overlayWindow);
      if (fg !== 0n && fg !== ovHwnd && !win32.isShellWindow(fg)) {
        previousForegroundHwnd = fg;
      } else {
        previousForegroundHwnd = 0n;
      }
    }
    overlayOpenedAt = Date.now();
    const d = screen.getPrimaryDisplay();
    const cur = overlayWindow.getBounds();
    if (cur.x !== d.bounds.x || cur.y !== d.bounds.y || cur.width !== d.bounds.width || cur.height !== d.bounds.height) {
      overlayWindow.setBounds(d.bounds);
    }
    overlayWindow.setAlwaysOnTop(true, 'screen-saver');
    overlayWindow.showInactive();
    if (tab) {
      overlayWindow.webContents.send('overlay:tab', tab);
    }
    pushTelemetryTick();
  } else {
    const targetHwnd = previousForegroundHwnd;
    previousForegroundHwnd = 0n;
    isHidingOverlay = true;
    if (overlayWindow.isFocused() && targetHwnd !== 0n && win32.isValidVisible(targetHwnd)) {
      win32.restoreForeground(targetHwnd);
    }
    overlayWindow.hide();
    isHidingOverlay = false;
  }
  return overlayWindow.isVisible();
}

async function pushTelemetryTick() {
  if (telemetryBusy) return;
  telemetryBusy = true;
  try {
    const snap = await telemetry.getTelemetrySnapshot({
      display: getPrimaryDisplayInfo(),
      padStatus: xinputMonitor ? xinputMonitor.getStatus() : undefined
    });
    broadcast('telemetry:tick', snap);
  } catch {} finally {
    telemetryBusy = false;
  }
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) createMainWindow();
  previousForegroundHwnd = 0n;
  embeddedOverlayOpen = false;
  isHidingOverlay = true;
  if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.hide();
  isHidingOverlay = false;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('main:embeddedOverlay', { open: false, tab: null });
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (wantFullscreen) {
    mainWindow.setBounds(screen.getPrimaryDisplay().bounds);
  }
  mainWindow.show();
  if (wantFullscreen && !mainWindow.isFullScreen()) {
    mainWindow.setFullScreen(true);
  }
  const hwnd = getWindowHwnd(mainWindow);
  win32.forceForeground(hwnd);
  mainWindow.focus();
  try {
    app.focus({ steal: true });
  } catch {}
  if (wantFullscreen) {
    win32.markFullscreenWindow(hwnd, true);
    setTimeout(() => {
      if (wantFullscreen && mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()) {
        win32.markFullscreenWindow(getWindowHwnd(mainWindow), true);
      }
    }, 100);
  }
}

function createTray() {
  if (!fs.existsSync(ICON_PATH)) return;
  tray = new Tray(ICON_PATH);
  tray.setToolTip('GamesHub — Console & Gaming Cockpit');
  const menu = Menu.buildFromTemplate([
    { label: 'Apri GamesHub', click: () => showMainWindow() },
    { label: 'Command Center Overlay (Alt+G)', click: () => toggleOverlay() },
    { label: 'Riscansiona Libreria', click: () => { refreshLibrary(); showMainWindow(); } },
    { type: 'separator' },
    { label: 'Esci da GamesHub', click: () => { isQuitting = true; app.quit(); } }
  ]);
  tray.setContextMenu(menu);
  tray.on('double-click', () => showMainWindow());
}

async function launchGameUnified(gameId, hideMain = false) {
  const game = currentLibrary.games.find(g => g.id === gameId);
  if (!game) return { ok: false, error: 'Gioco non trovato.' };
  const profileRes = await gameProfiles.applyProfileOnLaunch(game, store).catch(() => ({ applied: false }));
  const res = await launchGame(game, store, async info => {
    await gameProfiles.restoreDesktopAfterGame().catch(() => {});
    broadcast('game:active', null);
    refreshLibrary({ fetchRemoteCovers: false });
    if (info && info.sawRunning) {
      if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.hide();
      showMainWindow();
    }
  });
  if (res.ok) {
    broadcast('game:active', { ...res.activeGame, appliedProfile: profileRes.summary || null });
    refreshLibrary({ fetchRemoteCovers: false });
    if (hideMain) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
      }, 450);
    }
  } else if (profileRes.applied) {
    await gameProfiles.restoreDesktopAfterGame().catch(() => {});
  }
  return { ...res, appliedProfile: profileRes.summary || null };
}

function registerIpc() {
  ipcMain.handle('library:get', () => {
    if (!currentLibrary.games.length) refreshLibrary();
    return { ...currentLibrary, activeGame: getActiveGame() };
  });

  ipcMain.handle('library:rescan', () => refreshLibrary({ fetchRemoteCovers: true }));

  ipcMain.handle('game:launch', async (_e, gameId) => await launchGameUnified(gameId, true));

  ipcMain.handle('game:clearActive', async () => {
    clearActiveGame(store);
    await gameProfiles.restoreDesktopAfterGame().catch(() => {});
    broadcast('game:active', null);
    return { ok: true };
  });

  ipcMain.handle('dialog:pickExe', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Seleziona eseguibile del gioco (.exe)',
      properties: ['openFile'],
      filters: [{ name: 'Eseguibili Windows', extensions: ['exe', 'bat', 'cmd'] }]
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('dialog:pickImage', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Seleziona copertina (opzionale)',
      properties: ['openFile'],
      filters: [{ name: 'Immagini', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('custom:add', (_e, payload) => {
    if (!payload || !payload.title || !payload.exe) {
      return { ok: false, error: 'Titolo ed eseguibile obbligatori.' };
    }
    const list = store.getCustomGames();
    const entry = {
      id: `custom:${Date.now()}`,
      title: String(payload.title).trim(),
      exe: String(payload.exe).trim(),
      platform: payload.platform || 'Local',
      genre: payload.genre || 'Gioco Manuale',
      posterPath: payload.posterPath || null
    };
    list.push(entry);
    store.saveCustomGames(list);
    return { ok: true, library: refreshLibrary({ fetchRemoteCovers: true }) };
  });

  ipcMain.handle('custom:remove', (_e, gameId) => {
    const list = store.getCustomGames().filter(g => g.id !== gameId);
    store.saveCustomGames(list);
    return { ok: true, library: refreshLibrary({ fetchRemoteCovers: false }) };
  });

  ipcMain.handle('telemetry:get', async () =>
    await telemetry.getTelemetrySnapshot({
      display: getPrimaryDisplayInfo(),
      padStatus: xinputMonitor ? xinputMonitor.getStatus() : undefined
    })
  );

  ipcMain.handle('fans:setGpu', async (_e, opts) => {
    const res = telemetry.setGpuFan(opts || {});
    pushTelemetryTick();
    return res;
  });

  ipcMain.handle('fans:setCase', async (_e, opts) => {
    const res = await telemetry.setCaseFan(opts || {});
    pushTelemetryTick();
    return res;
  });

  ipcMain.handle('fans:applyGlobal', async (_e, preset) => {
    const res = await telemetry.applyGlobalFanPreset(preset);
    pushTelemetryTick();
    return res;
  });

  ipcMain.handle('fans:resetAll', async () => {
    const res = await telemetry.resetAllFans();
    pushTelemetryTick();
    return res;
  });

  ipcMain.handle('bridge:status', async () => await telemetry.getBridgeStatus());

  ipcMain.handle('bridge:install', async () => {
    isInstallingBridge = true;
    try {
      const res = await telemetry.installBridge(APP_ROOT);
      pushTelemetryTick();
      return res;
    } finally {
      setTimeout(() => { isInstallingBridge = false; }, 600);
    }
  });

  ipcMain.handle('bridge:uninstall', async () => {
    isInstallingBridge = true;
    try {
      const res = await telemetry.uninstallBridge(APP_ROOT);
      pushTelemetryTick();
      return res;
    } finally {
      setTimeout(() => { isInstallingBridge = false; }, 600);
    }
  });

  ipcMain.handle('settings:get', () => ({
    ...store.getConfig(),
    gameBarStatus: gamebar.getGameBarStatus(),
    steamOverlayStatus: gamebar.getSteamOverlayStatus(),
    autoStartActive: gamebar.getAutoStartStatus(),
    xinputAvailable: xinputMonitor ? xinputMonitor.available : false,
    xinputError: xinputMonitor ? xinputMonitor.error : null
  }));

  ipcMain.handle('steam:setOverlayDisabled', async (_e, disabled) => {
    return await gamebar.setSteamOverlayDisabled(Boolean(disabled));
  });

  ipcMain.handle('settings:update', async (_e, patch) => {
    if (typeof patch.replaceGameBar === 'boolean') {
      gamebar.setReplaceGameBar(patch.replaceGameBar, store);
    }
    if (typeof patch.autoStart === 'boolean') {
      gamebar.setAutoStart(patch.autoStart, APP_ROOT);
      store.saveConfig({ autoStart: patch.autoStart });
    }
    const safePatch = {};
    for (const key of ['inputMode', 'hwProfile', 'startFullscreen', 'uiSounds', 'casaHubLightSync', 'companionLanEnabled']) {
      if (patch[key] !== undefined) safePatch[key] = patch[key];
    }
    if (Object.keys(safePatch).length) store.saveConfig(safePatch);
    if (typeof patch.companionLanEnabled === 'boolean') {
      await previewServer.restartAsync(undefined, { lanEnabled: patch.companionLanEnabled });
    }

    return {
      ...store.getConfig(),
      gameBarStatus: gamebar.getGameBarStatus(),
      autoStartActive: gamebar.getAutoStartStatus(),
      xinputAvailable: xinputMonitor ? xinputMonitor.available : false,
      companionStatus: previewServer.getStatus()
    };
  });

  ipcMain.handle('overlay:toggle', (_e, force, tab) => toggleOverlay(force, tab));
  ipcMain.handle('main:show', () => { showMainWindow(); return true; });
  ipcMain.handle('main:hide', () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide(); return true; });
  ipcMain.handle('main:toggleFullscreen', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    const next = !mainWindow.isFullScreen();
    wantFullscreen = next;
    mainWindow.setFullScreen(next);
    win32.markFullscreenWindow(getWindowHwnd(mainWindow), next);
    return next;
  });
  ipcMain.handle('shell:openExternal', (_e, url) => {
    if (typeof url === 'string' && /^(https?:\/\/|steam:\/\/|discord:\/\/|xbox:\/\/|ms-xbox-app:\/\/|ms-windows-store:\/\/|com\.epicgames\.launcher:\/\/|goggalaxy:\/\/|uplay:\/\/|origin2:\/\/|battlenet:\/\/|amazon-games:\/\/)/i.test(url)) {
      shell.openExternal(url);
    }
    return true;
  });
  ipcMain.handle('system:suspend', () => telemetry.suspendPc());
  ipcMain.handle('system:launchTool', (_e, name) => {
    const tools = {
      adrenalin: { exe: 'C:\\Program Files\\AMD\\CNext\\CNext\\RadeonSoftware.exe', args: [] },
      openrgb: { exe: 'C:\\Program Files\\OpenRGB\\OpenRGB.exe', args: [] },
      jbl: { exe: 'C:\\Program Files\\JBL\\QuantumENGINE\\QuantumEngine.exe', args: [] },
      discord: { exe: path.join(process.env.LOCALAPPDATA || '', 'Discord', 'Update.exe'), args: ['--processStart', 'Discord.exe'] }
    };
    const spec = tools[name];
    if (!spec || !fs.existsSync(spec.exe)) return { ok: false, error: 'Strumento non trovato.' };
    try {
      const { spawn } = require('child_process');
      const child = spawn(spec.exe, spec.args, { detached: true, stdio: 'ignore' });
      child.unref();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  // Peripherals, Core Audio, Monitor DDC/CI, RGB & Mouse IPC
  ipcMain.handle('peripherals:get', async () =>
    await peripherals.getPeripheralsSnapshot(xinputMonitor ? xinputMonitor.getStatus() : undefined)
  );
  ipcMain.handle('audio:setVolume', (_e, { flow, volumePct, deviceId } = {}) => audioClient.setVolume(flow || 'render', volumePct, deviceId));
  ipcMain.handle('audio:setMute', (_e, { flow, muted, deviceId } = {}) => audioClient.setMute(flow || 'render', muted, deviceId));
  ipcMain.handle('audio:setDefault', (_e, { deviceId } = {}) => audioClient.setDefaultDevice(deviceId));
  ipcMain.handle('audio:setSessionVolume', (_e, { pid, volumePct } = {}) => audioClient.setSessionVolume(pid, volumePct));
  ipcMain.handle('audio:setSessionMute', (_e, { pid, muted } = {}) => audioClient.setSessionMute(pid, muted));
  ipcMain.handle('audio:mediaKey', (_e, { key } = {}) => audioClient.sendMediaKey(key));
  ipcMain.handle('monitor:setBrightness', (_e, value) => peripherals.setMonitorBrightness(value));
  ipcMain.handle('rgb:control', (_e, patch) => peripherals.controlRgb(patch || {}));
  ipcMain.handle('mouse:setSpeed', (_e, speed) => peripherals.setMouseSpeed(speed));
  ipcMain.handle('mouse:setAccel', (_e, enabled) => peripherals.setMouseAcceleration(enabled));
  ipcMain.handle('pad:rumble', () => (xinputMonitor ? xinputMonitor.pulseRumble(320, 38000) : { ok: false }));

  // Social IPC
  ipcMain.handle('social:get', async () => await social.getSocialSnapshot(getActiveGame()));

  // Phase 2: ADLX 3D Settings, Driver Update Checker & Per-Game Profiles
  ipcMain.handle('gpu:get3D', () => telemetry.get3DSettings());
  ipcMain.handle('gpu:set3D', (_e, patch) => telemetry.update3DSettings(patch || {}));
  ipcMain.handle('gpu:applyPreset', (_e, presetId) => telemetry.apply3DPreset(presetId));
  ipcMain.handle('gpu:resetShaderCache', () => telemetry.resetShaderCache());
  ipcMain.handle('driver:check', async (_e, force) => await driverUpdater.checkDriverUpdate(Boolean(force)));
  ipcMain.handle('profiles:getAll', () => store.getGameProfiles());
  ipcMain.handle('profiles:save', (_e, gameId, profile) => store.saveGameProfile(gameId, profile));
  ipcMain.handle('profiles:delete', (_e, gameId) => store.deleteGameProfile(gameId));
  ipcMain.handle('social:setDeafen', (_e, deafened) => social.setVoiceDeafen(deafened));
  ipcMain.handle('social:steamStatus', (_e, status) => {
    const allowed = ['online', 'invisible', 'busy', 'away'];
    if (allowed.includes(status)) {
      shell.openExternal(`steam://friends/status/${status}`);
      return { ok: true, status };
    }
    return { ok: false };
  });
  ipcMain.handle('social:open', (_e, target) => {
    if (target === 'steam-friends') { shell.openExternal('steam://open/friends'); return { ok: true }; }
    if (target === 'xbox') { shell.openExternal('xbox://'); return { ok: true }; }
    if (target === 'discord') {
      const exe = path.join(process.env.LOCALAPPDATA || '', 'Discord', 'Update.exe');
      if (fs.existsSync(exe)) {
        const { spawn } = require('child_process');
        const c = spawn(exe, ['--processStart', 'Discord.exe'], { detached: true, stdio: 'ignore' });
        c.unref();
        return { ok: true };
      }
      shell.openExternal('discord://');
      return { ok: true };
    }
    return { ok: false };
  });
  ipcMain.handle('app:quit', () => { isQuitting = true; app.quit(); });
}

app.on('second-instance', () => showMainWindow());

app.whenReady().then(() => {
  // Secure gh-asset:// protocol for local/cached cover images (validated roots + image extensions)
  protocol.handle('gh-asset', request => {
    try {
      const u = new URL(request.url);
      if (u.hostname !== 'local') return new Response('Forbidden', { status: 403 });
      let rawPath = '';
      try {
        rawPath = decodeURIComponent(u.pathname.replace(/^\/+/, ''));
      } catch {
        return new Response('Not found', { status: 404 });
      }
      const allowedFile = resolveAllowedMediaFile(rawPath, {
        appRoot: APP_ROOT,
        store,
        getCurrentLibrary: () => currentLibrary
      });
      if (!allowedFile) {
        logger.warn('gh-asset', `Accesso media bloccato: ${rawPath.slice(0, 120)}`);
        return new Response('Not found', { status: 404 });
      }
      const ext = path.extname(allowedFile).toLowerCase();
      const mimeMap = {
        '.png': 'image/png',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
        '.avif': 'image/avif',
        '.bmp': 'image/bmp'
      };
      const mime = mimeMap[ext] || 'image/jpeg';
      const data = fs.readFileSync(allowedFile);
      return new Response(data, { headers: { 'Content-Type': mime } });
    } catch (err) {
      logger.error('gh-asset', 'Errore caricamento risorsa locale', err);
      return new Response('Error', { status: 500 });
    }
  });

  // Apply reversible Game Bar & GameDVR block on startup when enabled
  const cfg = store.getConfig();
  if (cfg.replaceGameBar) {
    try {
      gamebar.setReplaceGameBar(true, store);
    } catch {}
  }

  registerIpc();
  const previewHandlers = {
    getLibrary: () => {
      if (!currentLibrary.games.length) refreshLibrary();
      return { ...currentLibrary, activeGame: getActiveGame() };
    },
    rescanLibrary: () => refreshLibrary({ fetchRemoteCovers: true }),
    launchGame: async id => await launchGameUnified(id, false),
    clearActiveGame: async () => {
      clearActiveGame(store);
      await gameProfiles.restoreDesktopAfterGame().catch(() => {});
      broadcast('game:active', null);
      return { ok: true };
    },
    getTelemetry: () => telemetry.getTelemetrySnapshot({ display: getPrimaryDisplayInfo(), padStatus: xinputMonitor ? xinputMonitor.getStatus() : undefined }),
    getSettings: () => ({
      ...store.getConfig(),
      gameBarStatus: gamebar.getGameBarStatus(),
      steamOverlayStatus: gamebar.getSteamOverlayStatus(),
      autoStartActive: gamebar.getAutoStartStatus(),
      xinputAvailable: xinputMonitor ? xinputMonitor.available : false
    }),
    updateSettings: patch => {
      if (typeof patch?.replaceGameBar === 'boolean') gamebar.setReplaceGameBar(patch.replaceGameBar, store);
      if (typeof patch?.autoStart === 'boolean') { gamebar.setAutoStart(patch.autoStart, APP_ROOT); store.saveConfig({ autoStart: patch.autoStart }); }
      const safe = {};
      for (const k of ['inputMode', 'hwProfile', 'startFullscreen', 'uiSounds', 'casaHubLightSync']) if (patch && patch[k] !== undefined) safe[k] = patch[k];
      if (Object.keys(safe).length) store.saveConfig(safe);
      return { ...store.getConfig(), gameBarStatus: gamebar.getGameBarStatus(), autoStartActive: gamebar.getAutoStartStatus() };
    },
    setSteamOverlayDisabled: d => gamebar.setSteamOverlayDisabled(Boolean(d)),
    getPeripherals: () => peripherals.getPeripheralsSnapshot(xinputMonitor ? xinputMonitor.getStatus() : undefined),
    setAudioVolume: (flow, volumePct, deviceId) => audioClient.setVolume(flow || 'render', volumePct, deviceId),
    setAudioMute: (flow, muted, deviceId) => audioClient.setMute(flow || 'render', muted, deviceId),
    setDefaultAudio: deviceId => audioClient.setDefaultDevice(deviceId),
    setSessionVolume: (pid, volumePct) => audioClient.setSessionVolume(pid, volumePct),
    setSessionMute: (pid, muted) => audioClient.setSessionMute(pid, muted),
    sendMediaKey: key => audioClient.sendMediaKey(key),
    setMonitorBrightness: value => peripherals.setMonitorBrightness(value),
    controlRgb: patch => peripherals.controlRgb(patch || {}),
    setMouseSpeed: speed => peripherals.setMouseSpeed(speed),
    setMouseAccel: enabled => peripherals.setMouseAcceleration(enabled),
    pulseRumble: () => (xinputMonitor ? xinputMonitor.pulseRumble(320, 38000) : { ok: false }),
    getSocial: () => social.getSocialSnapshot(getActiveGame()),
    setVoiceDeafen: d => social.setVoiceDeafen(d),
    setSteamStatus: s => { if (['online', 'invisible', 'busy', 'away'].includes(s)) shell.openExternal(`steam://friends/status/${s}`); return { ok: true }; },
    openSocialApp: t => {
      if (t === 'steam-friends') shell.openExternal('steam://open/friends');
      else if (t === 'xbox') shell.openExternal('xbox://');
      return { ok: true };
    },
    setGpuFan: opts => { const r = telemetry.setGpuFan(opts || {}); pushTelemetryTick(); return r; },
    setCaseFan: async opts => { const r = await telemetry.setCaseFan(opts || {}); pushTelemetryTick(); return r; },
    applyGlobalFanPreset: async p => { const r = await telemetry.applyGlobalFanPreset(p); pushTelemetryTick(); return r; },
    resetAllFans: async () => { const r = await telemetry.resetAllFans(); pushTelemetryTick(); return r; },
    getBridgeStatus: () => telemetry.getBridgeStatus(),
    installBridge: () => telemetry.installBridge(APP_ROOT),
    uninstallBridge: () => telemetry.uninstallBridge(APP_ROOT),
    getGpu3D: () => telemetry.get3DSettings(),
    setGpu3D: patch => telemetry.update3DSettings(patch || {}),
    applyGpuPreset: presetId => telemetry.apply3DPreset(presetId),
    resetShaderCache: () => telemetry.resetShaderCache(),
    checkDriverUpdate: force => driverUpdater.checkDriverUpdate(Boolean(force)),
    getGameProfiles: () => store.getGameProfiles(),
    saveGameProfile: (gameId, profile) => store.saveGameProfile(gameId, profile),
    deleteGameProfile: gameId => store.deleteGameProfile(gameId),
    launchTool: name => {
      const exe = name === 'adrenalin' ? 'C:\\Program Files\\AMD\\CNext\\CNext\\RadeonSoftware.exe'
        : name === 'openrgb' ? 'C:\\Program Files\\OpenRGB\\OpenRGB.exe'
        : name === 'jbl' ? 'C:\\Program Files\\JBL\\QuantumENGINE\\QuantumEngine.exe' : null;
      if (!exe || !fs.existsSync(exe)) return { ok: false };
      try { const { spawn } = require('child_process'); spawn(exe, [], { detached: true, stdio: 'ignore' }).unref(); return { ok: true }; } catch { return { ok: false }; }
    },
    openExternal: url => { if (typeof url === 'string' && /^(https?:\/\/|steam:\/\/|discord:\/\/|xbox:\/\/|ms-xbox-app:\/\/|ms-windows-store:\/\/|com\.epicgames\.launcher:\/\/|goggalaxy:\/\/|uplay:\/\/|origin2:\/\/|battlenet:\/\/|amazon-games:\/\/)/i.test(url)) shell.openExternal(url); return true; },
    suspendPc: () => telemetry.suspendPc()
  };
  const sharedDeps = {
    store,
    telemetry,
    audioClient,
    peripherals,
    social,
    driverUpdater,
    gameProfiles,
    getActiveGame,
    refreshLibrary,
    broadcast,
    getMainWindow: () => mainWindow,
    getCurrentLibrary: () => currentLibrary,
    BrowserWindow,
    session,
    shell,
    clipboard,
    Notification,
    dialog,
    getHudState,
    applyHudState,
    getCompanionStatus: opts => previewServer.getStatus(opts),
    getCompanionToken: () => previewServer.getToken(),
    regenerateCompanionToken: () => previewServer.regenerateToken(),
    ensureCompanionFirewall: () => previewServer.ensureFirewallRule()
  };
  cmdHandlers.registerCommands(ipcMain, previewHandlers, sharedDeps);
  previewServer.onSpotifyCallback = (code, state, error) => spotifyConnect.handleCallback(code, state, error, sharedDeps);
  previewServer.start(previewHandlers, { lanEnabled: Boolean(cfg.companionLanEnabled) });
  createMainWindow();
  createOverlayWindow();
  createTray();
  refreshLibrary({ fetchRemoteCovers: true });
  const initialHud = getHudState();
  if (initialHud.mode !== 'off') applyHudState(initialHud);

  // Global keyboard fallback shortcut
  globalShortcut.register('Alt+G', () => toggleOverlay());

  // Native XInput Guide & full navigation monitor (60Hz, ordinal 100)
  xinputMonitor = new XInputGuideMonitor();
  xinputMonitor.on('guide-pressed', info => {
    broadcast('guide:pressed', info);
    if (embeddedOverlayOpen) {
      toggleOverlay(false);
      return;
    }
    if (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()) {
      toggleOverlay(false);
      return;
    }
    const mainFocused = mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused();
    if (getActiveGame() || mainFocused) {
      toggleOverlay(true);
    } else {
      showMainWindow();
    }
  });
  xinputMonitor.on('gamepad-action', payload => {
    if (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()) {
      overlayWindow.webContents.send('gamepad:action', payload);
    } else if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && (mainWindow.isFocused() || embeddedOverlayOpen)) {
      mainWindow.webContents.send('gamepad:action', payload);
    }
  });
  xinputMonitor.start(16);

  let tickCount = 0;
  telemetryTimer = setInterval(() => {
    tickCount++;
    const ovVisible = embeddedOverlayOpen || (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible());
    const hudVisible = hudWindow && !hudWindow.isDestroyed() && hudWindow.isVisible();
    const mainVisible = mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible();
    if (ovVisible || hudVisible) {
      pushTelemetryTick();
    } else if ((mainVisible || previewServer.hasClients()) && tickCount % 2 === 0) {
      pushTelemetryTick();
    } else if (!ovVisible && !mainVisible && !previewServer.hasClients() && tickCount % 3 === 0 && telemetry.hasActiveCustomCaseFan()) {
      telemetry.sendCaseFanHeartbeat().catch(() => {});
    }
  }, 1000);

  // Background smart notifier (Epic freebies, Wishlist price drops, AMD driver updates)
  const runSmartWatch = () => {
    smartNotifier.checkAll(sharedDeps, { forceDriver: false }).catch(() => {});
  };
  priceWatchBootTimer = setTimeout(runSmartWatch, 120 * 1000);
  priceWatchInterval = setInterval(runSmartWatch, 30 * 60 * 1000);
});

app.on('will-quit', e => {
  globalShortcut.unregisterAll();
  stopWatcher();
  if (xinputMonitor) xinputMonitor.stop();
  if (telemetryTimer) clearInterval(telemetryTimer);
  if (priceWatchBootTimer) clearTimeout(priceWatchBootTimer);
  if (priceWatchInterval) clearInterval(priceWatchInterval);
  try { previewServer.stop(); } catch {}
  try { audioClient.shutdown(); } catch {}
  try { social.shutdown(); } catch {}
  clearActiveGame(store);

  if (!didShutdownCleanup) {
    e.preventDefault();
    didShutdownCleanup = true;
    win32.markFullscreenWindow(getWindowHwnd(mainWindow), false);
    win32.dispose();
    const timeout = new Promise(resolve => setTimeout(resolve, 1500));
    Promise.race([
      gameProfiles.restoreDesktopAfterGame().catch(() => {}).then(() => telemetry.shutdownTelemetry()),
      timeout
    ]).finally(() => {
      app.exit(0);
    });
  }
});
