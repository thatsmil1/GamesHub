const storeAccounts = require('./store-accounts');
const storeCatalog = require('./store-catalog');
const storeInsights = require('./store-insights');
const libraryExtra = require('./library-extra');
const musicAccounts = require('./music-accounts');
const spotifyConnect = require('./spotify-connect');
const cloudGaming = require('./cloud-gaming');
const smartNotifier = require('./smart-notifier');
const appUpdater = require('./app-updater');
const logger = require('./logger');

/*
 * Single extension point for new GamesHub backend commands.
 * Adding an entry here automatically wires BOTH:
 *   - Electron IPC: window.gameshub.cmd('<name>', ...args)
 *   - Live preview RPC: POST /api/rpc { method: '<name>', args }
 * No edits to main.js, preload.js, or preview-shim.js needed.
 */
function registerCommands(ipcMain, previewHandlers, deps) {
  const commands = {
    ping: () => ({ ok: true, ts: Date.now() }),
    accountsGet: () => storeAccounts.getAccountsSnapshot(deps),
    accountsOpenStore: opts => storeAccounts.openStoreWindow(opts || {}, deps),
    accountsUnlink: platformId => storeAccounts.unlinkPlatform(platformId, deps),
    accountsSaveKey: opts => storeAccounts.saveAndVerifyApiKey(opts || {}, deps),
    accountsClearKey: provider => storeAccounts.clearApiKey(provider, deps),
    accountsSyncSteamOwned: () => storeAccounts.syncSteamOwnedGames(deps),
    storeGetFeed: opts => storeCatalog.getStoreFeed(opts || {}, deps),
    storeSearch: opts => storeCatalog.searchStoreCatalog(opts || {}, deps),
    storeRedeemCode: opts => storeAccounts.redeemCode(opts || {}, deps),
    storeReadClipboard: () => ({
      ok: true,
      text: deps && deps.clipboard ? String(deps.clipboard.readText() || '').trim().slice(0, 64) : ''
    }),
    storeInstallGame: opts => storeAccounts.installOwnedGame(opts || {}, deps),
    storeGameDetails: opts => storeInsights.getGameDetails(opts || {}, deps),
    storeGameReviews: opts => storeInsights.getGameReviews(opts || {}, deps),
    wishlistGet: () => storeInsights.getWishlistSnapshot(deps),
    wishlistToggle: item => storeInsights.toggleWishlistItem(item || {}, deps),
    wishlistUpdate: opts => storeInsights.updateWishlistItem(opts || {}, deps),
    wishlistRemove: id => storeInsights.removeWishlistItem(id, deps),
    wishlistCheckPrices: () => storeInsights.checkWishlistPrices(deps),
    wishlistMarkAlertsRead: () => storeInsights.markAlertsRead(deps),
    storeOpenModManager: tool => storeInsights.openModManager(tool, deps),
    storeGetPlatformCatalog: opts => storeCatalog.getPlatformCatalog(opts || {}, deps),
    storeGetCatalogMeta: () => storeCatalog.getCatalogMeta(),
    socialGetOverview: opts => deps.social.getSocialOverview(deps, Boolean(opts && opts.forceFriends)),
    socialRefreshFriends: () => deps.social.getFriendsOverview(deps, true),
    mediaGetNowPlaying: force => deps.social.getNowPlaying(Boolean(force)),
    mediaCommand: key => deps.social.sendMediaCommand(key, deps),
    musicGetAccounts: () => musicAccounts.getMusicSnapshot(deps),
    musicOpen: opts => musicAccounts.openMusicPlatform(opts || {}, deps),
    musicSearch: opts => musicAccounts.searchMusic(opts || {}, deps),
    musicUnlink: platformId => musicAccounts.unlinkMusicPlatform(platformId, deps),
    spotifyGetStatus: () => spotifyConnect.getPublicStatus(deps.store),
    spotifySaveClientId: clientId => spotifyConnect.saveClientId(clientId, deps),
    spotifyStartAuth: () => spotifyConnect.startAuthFlow(deps),
    spotifyDisconnect: clearClientId => spotifyConnect.disconnect(deps, Boolean(clearClientId)),
    spotifyGetDevices: force => spotifyConnect.getDevices(deps, Boolean(force)),
    spotifyGetPlayback: force => spotifyConnect.getPlaybackState(deps, Boolean(force)),
    spotifyControl: ({ action, deviceId } = {}) => spotifyConnect.controlPlayback(action, deps, deviceId),
    spotifyTransferDevice: ({ deviceId, play = true } = {}) => spotifyConnect.transferDevice(deviceId, play, deps),
    spotifySetVolume: ({ deviceId, volumePct } = {}) => spotifyConnect.setDeviceVolume(deviceId, volumePct, deps),
    cloudGetStatus: () => cloudGaming.getCloudStatus(),
    cloudLaunch: opts => cloudGaming.launchCloudService(opts || {}, deps),
    alertsGetState: () => smartNotifier.getPublicState(deps.store),
    alertsUpdateSettings: patch => smartNotifier.updateSettings(patch || {}, deps),
    alertsMarkRead: () => smartNotifier.markAllRead(deps),
    alertsCheckNow: () => smartNotifier.checkAll(deps, { forceDriver: true }),
    alertsTest: () => smartNotifier.sendTest(deps),
    appCheckUpdate: force => appUpdater.checkForUpdates(Boolean(force)),
    appDownloadUpdate: () => appUpdater.downloadAndInstallWindows(deps),
    appGetUpdateProgress: () => appUpdater.getUpdateProgress(),
    appOpenLogDir: () => logger.openLogDir(deps.shell),
    companionRegenerateToken: () => {
      if (typeof deps.regenerateCompanionToken === 'function') {
        const token = deps.regenerateCompanionToken();
        return { ok: Boolean(token), token };
      }
      return { ok: false, error: 'Companion server non disponibile' };
    },
    companionEnsureFirewall: async () => {
      if (typeof deps.ensureCompanionFirewall === 'function') {
        return await deps.ensureCompanionFirewall();
      }
      return { ok: false, error: 'Gestione firewall non disponibile' };
    },
    libMetaGet: () => {
      const lib = typeof deps.getCurrentLibrary === 'function' ? deps.getCurrentLibrary() : { games: [] };
      const meta = deps.store.getLibraryMeta();
      return {
        ...meta,
        allowedTags: deps.store.ALLOWED_GAME_TAGS,
        diary: libraryExtra.getGamerDiary(deps.store, lib.games || [])
      };
    },
    libToggleTag: ({ gameId, tag } = {}) => {
      const meta = deps.store.toggleGameTag(gameId, tag);
      return { ok: true, meta };
    },
    libToggleHidden: gameId => {
      const meta = deps.store.toggleHiddenGame(gameId);
      return { ok: true, meta };
    },
    libPickCustomCover: async gameId => {
      if (!deps.dialog || !gameId) return { ok: false, error: 'Dialog non disponibile' };
      const res = await deps.dialog.showOpenDialog(deps.getMainWindow ? deps.getMainWindow() : undefined, {
        title: 'Scegli nuova copertina gioco',
        properties: ['openFile'],
        filters: [{ name: 'Immagini', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
      });
      if (res.canceled || !res.filePaths[0]) return { ok: false, canceled: true };
      deps.store.setCustomCover(gameId, res.filePaths[0]);
      const lib = deps.refreshLibrary ? deps.refreshLibrary({ fetchRemoteCovers: false }) : null;
      return { ok: true, library: lib, meta: deps.store.getLibraryMeta() };
    },
    libClearCustomCover: gameId => {
      deps.store.setCustomCover(gameId, null);
      const lib = deps.refreshLibrary ? deps.refreshLibrary({ fetchRemoteCovers: false }) : null;
      return { ok: true, library: lib, meta: deps.store.getLibraryMeta() };
    },
    libGetScreenshots: gameId => {
      const lib = typeof deps.getCurrentLibrary === 'function' ? deps.getCurrentLibrary() : { games: [] };
      const g = (lib.games || []).find(x => x.id === gameId);
      return libraryExtra.getLocalScreenshots(g);
    },
    libOpenScreenshotsFolder: gameId => {
      const lib = typeof deps.getCurrentLibrary === 'function' ? deps.getCurrentLibrary() : { games: [] };
      const g = (lib.games || []).find(x => x.id === gameId);
      return libraryExtra.openScreenshotsFolder(g, deps);
    },
    casaHubGetState: () => deps.peripherals.getCasaHubState(),
    casaHubControlLights: opts => deps.peripherals.controlCasaHubLights(opts || {}),
    libPickSaveDir: async gameId => {
      if (!deps.dialog || !gameId) return { ok: false, error: 'Dialog non disponibile' };
      const res = await deps.dialog.showOpenDialog(deps.getMainWindow ? deps.getMainWindow() : undefined, {
        title: 'Seleziona cartella salvataggi del gioco',
        properties: ['openDirectory']
      });
      if (res.canceled || !res.filePaths[0]) return { ok: false, canceled: true };
      const meta = deps.store.setGameSaveDir(gameId, res.filePaths[0]);
      return { ok: true, dir: res.filePaths[0], meta };
    },
    libBackupSaves: ({ gameId, title } = {}) => libraryExtra.backupGameSaves(gameId, title, deps),
    libOpenBackupFolder: gameId => libraryExtra.openBackupFolder(gameId, deps),
    hudGetState: () => (typeof deps.getHudState === 'function' ? deps.getHudState() : { mode: 'off', position: 'top-left' }),
    hudSetState: opts => (typeof deps.applyHudState === 'function' ? deps.applyHudState(opts || {}) : { mode: 'off', position: 'top-left' }),
    getCompanionInfo: () => {
      const host = cloudGaming.getHostIps();
      const tailscaleHost = host.tailscaleDns || host.tailscaleIp || null;
      const srv = typeof deps.getCompanionStatus === 'function'
        ? deps.getCompanionStatus({ checkFirewall: true })
        : { port: 8430, lanEnabled: false, listenHost: '127.0.0.1', running: false, listenError: '', firewallOk: null, firewallCmd: '' };
      const token = typeof deps.getCompanionToken === 'function' ? deps.getCompanionToken() : '';
      const q = token ? `?token=${encodeURIComponent(token)}` : '';
      return {
        port: srv.port || 8430,
        lanEnabled: Boolean(srv.lanEnabled),
        listenHost: srv.listenHost || (srv.lanEnabled ? '0.0.0.0' : '127.0.0.1'),
        running: Boolean(srv.running),
        listenError: srv.listenError || '',
        firewallOk: srv.firewallOk,
        firewallCmd: srv.firewallCmd || '',
        lanIp: host.lanIp || null,
        tailscaleIp: host.tailscaleIp || null,
        tailscaleDns: host.tailscaleDns || null,
        token,
        localUrl: `http://127.0.0.1:${srv.port || 8430}/mobile.html${q}`,
        lanUrl: host.lanIp ? `http://${host.lanIp}:${srv.port || 8430}/mobile.html${q}` : null,
        tailscaleUrl: host.tailscaleIp ? `http://${host.tailscaleIp}:${srv.port || 8430}/mobile.html${q}` : null,
        httpsTailscaleUrl: host.tailscaleDns ? `https://${host.tailscaleDns}:8443/mobile.html${q}` : (tailscaleHost ? `http://${tailscaleHost}:${srv.port || 8430}/mobile.html${q}` : null)
      };
    }
  };

  for (const [name, fn] of Object.entries(commands)) {
    ipcMain.handle(`cmd:${name}`, (_e, ...args) => fn(...args));
    previewHandlers[name] = (...args) => fn(...args);
  }
}

module.exports = { registerCommands };
