(function () {
  const {
    PLATFORM_BRAND,
    PLATFORM_FILTER_SET,
    platformLogoSvg,
    platformBadge,
    platformFilterBtn,
    fallbackCoverSvg
  } = window.GH_PLATFORMS;

  const state = {
    activeTab: 'library',
    games: [],
    platformSummary: [],
    activeGame: null,
    selectedGameId: null,
    detailGameId: null,
    showGameDetail: false,
    libraryFilter: 'Tutti',
    libraryQuery: '',
    showHiddenGames: false,
    libZone: 'hero',
    heroBtnIdx: 0,
    recentIdx: 0,
    focusedIndex: 0,
    settings: {
      replaceGameBar: true,
      autoStartActive: false,
      inputMode: 'xbox',
      hwProfile: 'Turbo',
      uiSounds: true,
      casaHubLightSync: false,
      companionLanEnabled: false,
      hudMode: 'off',
      hudPosition: 'top-left',
      gameBarStatus: { replacedByGamesHub: true }
    },
    companionInfo: null,
    companionQrMode: 'lan',
    telemetry: null,
    gpu3D: null,
    driverInfo: null,
    gameProfiles: {},
    libMeta: { tags: {}, customCovers: {}, saveDirs: {}, backups: {}, allowedTags: ['Preferiti', 'Da finire', 'In corso', 'Completati', 'Co-op', '4K Showcase'], diary: { totalHours: 0, weekHours: 0, totalSessions: 0, topGames: [], recentSessions: [] } },
    hudState: { mode: 'off', position: 'top-left' },
    appUpdate: null,
    appUpdateNotesOpen: false,
    appUpdatePoll: null,
    diaryModalOpen: false,
    detailShots: { gameId: null, items: [], loading: false },
    shotModalIdx: null,
    shaderResetArmed: false
  };

  function uiSnd(kind) {
    if (window.GH_UI_SOUNDS && typeof window.GH_UI_SOUNDS[kind] === 'function') {
      window.GH_UI_SOUNDS[kind]();
    }
  }

  // Default 2D spatial D-Pad navigator for ALL current & future non-Library tabs/screens
  const screenNav = window.GH_SPATIAL_NAV.createNavigator({
    getContainer: () => document.getElementById('screenRoot'),
    rowTolerance: 20,
    scrollBehavior: 'smooth'
  });

  const modalNav = window.GH_SPATIAL_NAV.createNavigator({
    getContainer: () => document.getElementById('customModal'),
    rowTolerance: 20,
    scrollBehavior: 'auto'
  });

  // Library toolbar + filter chips (reachable between the "recent" strip and the grid)
  const libToolsNav = window.GH_SPATIAL_NAV.createNavigator({
    getContainer: () => document.getElementById('libTools'),
    rowTolerance: 14,
    scrollBehavior: 'smooth',
    wrapVertical: false,
    wrapHorizontal: false
  });

  // ---- Input mode: D-Pad (focus only) vs mouse (hover) -------------------
  // While the D-Pad drives the UI the body carries .gh-pad-mode and CSS drops
  // :hover effects, so only the D-Pad focus is highlighted. A real mouse move
  // (not the synthetic mousemove Chromium fires after a scroll under a still
  // pointer) or a click/wheel switches hover back on.
  let padModeActive = false;
  let mouseAnchorX = null;
  let mouseAnchorY = null;
  function setPadMode(on) {
    if (on === padModeActive) return;
    padModeActive = on;
    document.body.classList.toggle('gh-pad-mode', on);
  }
  document.addEventListener('mousemove', e => {
    if (!e.isTrusted) return;
    if (!padModeActive || mouseAnchorX === null) {
      mouseAnchorX = e.clientX;
      mouseAnchorY = e.clientY;
      return;
    }
    const dist = Math.hypot(e.clientX - mouseAnchorX, e.clientY - mouseAnchorY);
    if (dist >= 4) {
      mouseAnchorX = e.clientX;
      mouseAnchorY = e.clientY;
      setPadMode(false);
    }
  }, { passive: true });
  ['mousedown', 'wheel'].forEach(evName => {
    document.addEventListener(evName, e => {
      if (!e.isTrusted) return;
      if (typeof e.clientX === 'number') { mouseAnchorX = e.clientX; mouseAnchorY = e.clientY; }
      setPadMode(false);
    }, { passive: true });
  });

  // ---- Side rail (Overlay button lives outside #screenRoot) --------------
  let railFocused = false;
  let railPrevLibZone = 'hero';
  function isLibraryGridView() { return state.activeTab === 'library' && !state.showGameDetail; }
  function railButtonEl() { return document.getElementById('openOverlayBtn'); }
  function applyRailFocus() {
    document.querySelectorAll('.gh-pad-focus, .gh-kbd-focus').forEach(el => el.classList.remove('gh-pad-focus', 'gh-kbd-focus'));
    const b = railButtonEl();
    if (b) b.classList.add('gh-pad-focus');
  }
  function enterRail() {
    if (railFocused) return;
    railFocused = true;
    if (isLibraryGridView()) {
      railPrevLibZone = state.libZone;
      state.libZone = 'rail';
      render();
    } else {
      applyRailFocus();
    }
  }
  function resetRail() {
    if (!railFocused) return;
    railFocused = false;
    if (state.libZone === 'rail') state.libZone = railPrevLibZone || 'hero';
    const b = railButtonEl();
    if (b) b.classList.remove('gh-pad-focus');
  }
  function leaveRail() {
    if (!railFocused) return;
    resetRail();
    if (isLibraryGridView()) render();
    else screenNav.syncFocus(null, { scroll: false });
  }
  function handleRailAction(action) {
    if (action === 'a') { window.gameshub.toggleOverlay(true); return; }
    if (action === 'right' || action === 'down' || action === 'up' || action === 'b') leaveRail();
  }

  window.GH_TABS = window.GH_TABS || {};

  function getTabContext() {
    return {
      state,
      render,
      showToast,
      escapeHtml,
      navigateToView,
      api: window.gameshub,
      platforms: window.GH_PLATFORMS
    };
  }

  function navigateToView(tab, opts = {}) {
    if (tab !== state.activeTab) uiSnd('tab');
    resetRail();
    state.activeTab = tab;
    state.showGameDetail = Boolean(opts.showDetail);
    if (opts.detailGameId !== undefined) state.detailGameId = opts.detailGameId;
    if (state.showGameDetail && state.detailGameId && state.detailShots.gameId !== state.detailGameId) {
      loadDetailShots(state.detailGameId);
    }
    screenNav.reset();
    const root = document.getElementById('screenRoot');
    if (root) root.scrollTop = 0;
    render();
    if (!state.showGameDetail && window.GH_TABS[tab] && typeof window.GH_TABS[tab].onEnter === 'function') {
      window.GH_TABS[tab].onEnter(getTabContext());
    }
  }

  async function loadDetailShots(gameId) {
    state.detailShots = { gameId, items: [], loading: true };
    try {
      const r = await window.gameshub.cmd('libGetScreenshots', gameId);
      if (state.detailGameId === gameId) {
        state.detailShots = { gameId, items: (r && Array.isArray(r.items)) ? r.items : [], loading: false };
        if (state.showGameDetail && state.activeTab === 'library') render();
      }
    } catch {
      state.detailShots = { gameId, items: [], loading: false };
    }
  }

  async function refreshLibMeta() {
    try {
      const m = await window.gameshub.cmd('libMetaGet');
      if (m) state.libMeta = m;
    } catch {}
  }

  function getGameTags(gameId) {
    return (state.libMeta && state.libMeta.tags && Array.isArray(state.libMeta.tags[gameId])) ? state.libMeta.tags[gameId] : [];
  }

  function getGame(id) {
    return state.games.find(g => g.id === id) || state.games[0] || null;
  }

  function isGameHidden(gameId) {
    const list = (state.libMeta && Array.isArray(state.libMeta.hiddenGames)) ? state.libMeta.hiddenGames : [];
    return list.includes(gameId);
  }

  function getVisibleGames() {
    return state.showHiddenGames ? state.games : state.games.filter(g => !isGameHidden(g.id));
  }

  function getHeroGame() {
    const v = getVisibleGames();
    return v.find(g => g.id === state.selectedGameId) || v[0] || getGame(state.selectedGameId);
  }

  function getFilteredGames() {
    const allowedTags = (state.libMeta && state.libMeta.allowedTags) || ['Preferiti', 'Da finire', 'In corso', 'Completati', 'Co-op', '4K Showcase'];
    return state.games.filter(g => {
      const hidden = isGameHidden(g.id);
      if (state.libraryFilter === 'Nascosti') {
        if (!hidden) return false;
      } else if (hidden && !state.showHiddenGames) {
        return false;
      }
      const gTags = getGameTags(g.id);
      const okFilter =
        state.libraryFilter === 'Tutti' ||
        state.libraryFilter === 'Nascosti' ||
        (state.libraryFilter === 'Installati' && g.installed) ||
        (allowedTags.includes(state.libraryFilter) && gTags.includes(state.libraryFilter)) ||
        g.platform === state.libraryFilter;
      const q = state.libraryQuery.trim().toLowerCase();
      const okQuery = !q || g.title.toLowerCase().includes(q) || (g.platform || '').toLowerCase().includes(q);
      return okFilter && okQuery;
    });
  }

  function applyDynamicTheme(game) {
    if (!game) return;
    const root = document.getElementById('app');
    root.style.setProperty('--gh-accent', game.accent || '#A78BFA');
    root.style.setProperty('--gh-accent-2', game.accent2 || '#6366F1');
    root.style.setProperty('--gh-whisper', game.whisper || 'rgba(88, 28, 135, 0.18)');
    root.style.setProperty('--gh-glow', game.glow || 'rgba(124, 58, 237, 0.30)');
    root.style.setProperty('--gh-glow-2', game.glow2 || 'rgba(76, 29, 149, 0.24)');
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = '/// ' + msg;
    el.classList.remove('hidden');
    clearTimeout(window.__ghToastTimer);
    window.__ghToastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  const escapeHtml = window.GH_ESC || (str => String(str ?? '').replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m])));

  function coverMediaHtml(game, type) {
    const url = type === 'poster' ? game.posterUrl : (game.heroUrl || game.posterUrl);
    if (url) {
      return `<img src="${url}" alt="${escapeHtml(game.title)}" class="gh-cover-img w-full h-full object-cover block" loading="lazy" />`;
    }
    return fallbackCoverSvg(game.title, game.platform, type !== 'poster');
  }

  function formatLastPlayed(iso) {
    if (!iso) return 'Pronto';
    const diffMs = Date.now() - Date.parse(iso);
    const days = Math.floor(diffMs / 86400000);
    if (days <= 0) return 'Oggi';
    if (days === 1) return 'Ieri';
    if (days < 30) return `${days}g fa`;
    return new Date(iso).toLocaleDateString('it-IT');
  }

  function updateTopBar() {
    document.querySelectorAll('.gh-nav-btn').forEach(btn => {
      const active = btn.dataset.tab === state.activeTab;
      btn.classList.toggle('gh-tab-active', active);
      btn.classList.toggle('text-white', active);
      btn.classList.toggle('text-white/60', !active);
    });

    if (state.telemetry) {
      const pad = state.telemetry.pad || {};
      const badge = document.getElementById('padBadge');
      const icon = document.getElementById('padIcon');
      const lbl = document.getElementById('padLabel');
      if (badge && icon && lbl) {
        if (pad.connected) {
          const name = pad.controllerName || pad.batteryLabel || 'Controller';
          badge.className = 'hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 gh-cut-sm bg-emerald-950/45 border border-emerald-400/55 text-xs font-mono text-emerald-100';
          badge.title = `${name} collegato${pad.batteryLabel ? ' (' + pad.batteryLabel + ')' : ''}`;
          icon.textContent = '✓';
          icon.className = 'font-black text-emerald-400';
          lbl.textContent = name;
        } else {
          badge.className = 'hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 gh-cut-sm bg-violet-950/30 border border-violet-500/25 text-xs font-mono text-white/60';
          badge.title = 'Nessun controller collegato';
          icon.textContent = '✕';
          icon.className = 'font-black text-rose-400';
          lbl.textContent = 'Pad';
        }
      }
    }
    const updBadge = document.getElementById('topUpdateBadge');
    if (updBadge) {
      const u = state.appUpdate;
      if (u && u.updateAvailable) {
        updBadge.textContent = `↑ v${u.latestVersion}`;
        updBadge.classList.remove('hidden');
      } else {
        updBadge.classList.add('hidden');
      }
    }
  }

  function renderBottomPrompts() {
    const container = document.getElementById('bottomPrompts');
    const mode = state.settings.inputMode || 'xbox';
    const isMkb = mode === 'mkb';
    const key = (k, label, cls) => {
      if (isMkb) return `<span class="inline-flex items-center gap-1.5 text-white/80"><span class="gh-pill-key">${k}</span><span class="uppercase font-semibold">${label}</span></span>`;
      const lbl = mode === 'steam' && k === 'G' ? 'STEAM' : k;
      return `<span class="inline-flex items-center gap-1.5 text-white/85"><span class="gh-pill-key ${cls || ''}">${lbl}</span><span class="uppercase font-semibold">${label}</span></span>`;
    };
    if (state.showGameDetail && state.activeTab === 'library') {
      container.innerHTML = isMkb
        ? key('Enter', 'Gioca') + key('Esc', 'Libreria') + key('Alt+G', 'Overlay')
        : key('A', 'Gioca', 'gh-key-a') + key('B', 'Indietro', 'gh-key-b') + key('Guide', 'Overlay');
    } else {
      container.innerHTML = isMkb
        ? key('Click', 'Apri') + key('Q/E', 'Schede') + key('Alt+G', 'Overlay') + key('F11', 'Fullscreen')
        : key('A', 'Avvia', 'gh-key-a') + key('X', 'Scheda', 'gh-key-x') + key('Y', 'Filtro', 'gh-key-y') + key('LB/RB', 'Schede') + key('Guide', 'Overlay');
    }
    document.querySelectorAll('.input-mode-btn').forEach(btn => {
      const active = btn.dataset.input === mode;
      btn.className = `input-mode-btn gh-cut-sm px-2.5 py-1 border text-xs font-bold uppercase cursor-pointer ${active ? 'border-violet-400/80 bg-violet-500/25 text-white' : 'border-violet-500/20 bg-violet-950/30 text-white/55 hover:text-white'}`;
    });
  }

  function renderLibrary() {
    const visibleGames = getVisibleGames();
    const hiddenCount = state.games.filter(g => isGameHidden(g.id)).length;
    const hero = getHeroGame();
    if (hero) applyDynamicTheme(hero);

    const recent = visibleGames.slice(0, 4);
    const activePlatforms = [...new Set(visibleGames.map(g => g.platform))];
    const allowedTags = (state.libMeta && state.libMeta.allowedTags) || ['Preferiti', 'Da finire', 'In corso', 'Completati', 'Co-op', '4K Showcase'];
    const filters = ['Tutti', 'Installati', ...allowedTags, ...activePlatforms, ...(hiddenCount > 0 ? ['Nascosti'] : [])];
    const filtered = getFilteredGames();

    if (!hero) {
      return `
        <div class="max-w-3xl mx-auto mt-16 gh-panel gh-cut-lg gh-corners p-8 text-center space-y-4">
          <h1 class="text-2xl font-black uppercase">Nessun gioco trovato</h1>
          <p class="text-sm text-white/70">Aggiungi un eseguibile manuale o riscansiona le piattaforme.</p>
          <div class="flex justify-center gap-3">
            <button data-action="open-add" class="gh-btn-primary px-6 py-2.5 text-xs cursor-pointer">+ Aggiungi .exe</button>
            <button data-action="rescan" class="gh-btn-tactical px-5 py-2.5 text-xs font-bold uppercase cursor-pointer">Riscansiona</button>
          </div>
        </div>
      `;
    }

    return `
      <div class="max-w-7xl mx-auto space-y-6">
        <!-- HERO BANNER -->
        <section class="relative gh-cut-lg gh-corners border border-violet-500/25 gh-card-active min-h-[250px] sm:min-h-[290px] flex flex-col justify-end overflow-hidden">
          <div class="absolute inset-0">${coverMediaHtml(hero, 'hero')}</div>
          <div class="absolute inset-0 bg-gradient-to-t from-[#06040B] via-[#090614]/55 to-transparent"></div>
          <div class="absolute inset-0 bg-gradient-to-r from-[#06040B]/92 via-[#090614]/45 to-transparent"></div>

          <div class="relative z-1 p-5 sm:p-8 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
            <div class="space-y-3 max-w-2xl">
              <div class="flex flex-wrap items-center gap-2 text-xs">
                ${platformBadge(hero.platform, 'w-9 h-9', 20)}
                <span class="gh-cut-sm px-2.5 py-1 bg-black/60 border border-violet-500/25 font-mono text-white/90">${escapeHtml(hero.genre)}</span>
                ${state.activeGame && state.activeGame.id === hero.id ? `<span class="gh-cut-sm px-2.5 py-1 bg-emerald-950/80 border border-emerald-400/50 font-mono text-emerald-300 font-bold">IN ESECUZIONE</span>` : ''}
              </div>
              <h1 class="text-3xl sm:text-5xl font-black uppercase tracking-tight text-white leading-none drop-shadow-lg">${escapeHtml(hero.title)}</h1>
              <div class="flex flex-wrap items-center gap-3 text-xs font-mono text-white/75">
                <span>Ultima sessione: <strong class="text-white">${formatLastPlayed(hero.lastPlayedAt)}</strong></span>
                ${hero.sizeGb ? `<span>•</span><span><strong class="gh-accent-text">${hero.sizeGb} GB</strong></span>` : ''}
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-3 shrink-0">
              <button data-action="launch" data-id="${hero.id}" class="gh-btn-primary px-8 py-3.5 text-sm cursor-pointer inline-flex items-center gap-2 ${state.libZone === 'hero' && state.heroBtnIdx === 0 ? 'gh-pad-focus' : ''}">
                <span class="inline-flex items-center justify-center w-5 h-5 rounded-full bg-black/25 text-xs font-black">A</span>
                <span>Gioca Ora</span>
              </button>
              <button data-action="detail" data-id="${hero.id}" class="gh-btn-tactical px-5 py-3.5 text-sm font-black uppercase text-white cursor-pointer ${state.libZone === 'hero' && state.heroBtnIdx === 1 ? 'gh-pad-focus' : ''}">
                Scheda Gioco
              </button>
            </div>
          </div>
        </section>

        <!-- RIPRENDI A GIOCARE -->
        <section class="space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-black uppercase tracking-wider text-white"><span class="gh-slash">///</span>Riprendi a giocare</h2>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 py-1" id="recentGrid">
            ${recent.map((g, rIdx) => {
              const selected = g.id === state.selectedGameId;
              const isRecentFocus = state.libZone === 'recent' && rIdx === state.recentIdx;
              return `
                <button data-action="select-game" data-id="${g.id}" class="gh-recent-card text-left gh-panel gh-cut-md gh-cover-card cursor-pointer ${selected ? 'gh-card-active is-on' : ''} ${isRecentFocus ? 'gh-kbd-focus' : ''}">
                  <div class="gh-cover-media h-28 gh-cut-sm">
                    ${coverMediaHtml(g, 'hero')}
                    <div class="gh-cover-sweep"></div>
                    <div class="absolute inset-0 bg-gradient-to-t from-[#080510] via-transparent to-transparent"></div>
                    ${platformBadge(g.platform, 'absolute top-2 left-2 z-5 w-7 h-7', 15)}
                    <span class="absolute bottom-2 right-2.5 z-5 text-xs font-mono font-bold text-white drop-shadow">${formatLastPlayed(g.lastPlayedAt)}</span>
                  </div>
                  <div class="p-3 flex items-center justify-between gap-2">
                    <div class="min-w-0">
                      <div class="text-sm font-black uppercase text-white truncate">${escapeHtml(g.title)}</div>
                      <div class="text-xs font-mono text-white/55">${g.sizeGb ? g.sizeGb + ' GB' : escapeHtml(g.genre)}</div>
                    </div>
                    <span class="w-2.5 h-2.5 rotate-45 shrink-0 ${selected ? '' : 'opacity-30'}" style="background:${g.accent}; box-shadow:${selected ? '0 0 10px ' + g.accent : 'none'};"></span>
                  </div>
                  <div class="gh-cover-led"></div>
                </button>
              `;
            }).join('')}
          </div>
        </section>

        <!-- ARSENALE LIBRERIA -->
        <section class="space-y-3.5">
          <div id="libTools" class="space-y-3.5">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 class="text-sm font-black uppercase tracking-wider text-white"><span class="gh-slash">///</span>Arsenale Libreria <span class="text-violet-300/55 font-mono">[${filtered.length}]</span></h2>
            <div class="flex items-center gap-2">
              <input id="librarySearchInput" type="text" value="${escapeHtml(state.libraryQuery)}" placeholder="Cerca titolo..." class="w-full sm:w-52 px-3 py-1.5 gh-cut-sm bg-violet-950/25 border border-violet-500/25 text-xs font-mono text-white placeholder:text-white/40 focus:outline-none focus:border-violet-400" />
              <button data-action="open-diary" class="gh-btn-tactical px-3 py-1.5 text-xs font-black uppercase whitespace-nowrap cursor-pointer text-amber-200" title="Diario del Gamer">Diario</button>
              ${hiddenCount > 0 ? `<button data-action="toggle-hidden-games" class="gh-btn-tactical px-3 py-1.5 text-xs font-black uppercase whitespace-nowrap cursor-pointer ${state.showHiddenGames ? 'border-amber-400/70 bg-amber-950/50 text-amber-200' : 'text-white/70'}" title="Mostra o nascondi giochi nascosti">${state.showHiddenGames ? 'Nascondi (' + hiddenCount + ')' : 'Mostra nascosti (' + hiddenCount + ')'}</button>` : ''}
              <button data-action="open-add" class="gh-btn-tactical px-3 py-1.5 text-xs font-black uppercase whitespace-nowrap cursor-pointer" title="Aggiungi un eseguibile (.exe) manuale alla libreria">+ .exe</button>
              <button data-action="rescan" class="gh-btn-tactical px-3 py-1.5 text-xs font-black uppercase whitespace-nowrap cursor-pointer" title="Riscansiona piattaforme">↻</button>
            </div>
          </div>

          <div class="flex items-center gap-2 overflow-x-auto gh-scrollbar pb-1">
            ${filters.map(f => {
              const active = state.libraryFilter === f;
              if (PLATFORM_FILTER_SET.has(f)) return platformFilterBtn('lib-filter', f, active);
              const lbl = f === 'Nascosti' ? `Nascosti (${hiddenCount})` : f;
              return `<button data-action="lib-filter" data-filter="${f}" class="gh-cut-sm px-3 py-1.5 text-xs font-black uppercase border whitespace-nowrap cursor-pointer ${active ? 'border-violet-400/80 bg-violet-500/25 text-white' : 'border-violet-500/18 bg-violet-950/25 text-white/60 hover:text-white'}">${lbl}</button>`;
            }).join('')}
          </div>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4 py-2 px-1">
            ${filtered.map((g, idx) => `
              <div class="gh-lib-card gh-panel gh-cut-md gh-cover-card flex flex-col ${state.libZone === 'grid' && idx === state.focusedIndex ? 'gh-kbd-focus' : ''}">
                <button data-action="detail" data-id="${g.id}" class="gh-cover-media relative aspect-[2/3] w-full cursor-pointer text-left block">
                  ${coverMediaHtml(g, 'poster')}
                  <div class="gh-cover-sweep"></div>
                  <div class="absolute inset-0 bg-gradient-to-t from-[#05040A] via-transparent to-transparent opacity-90"></div>
                  ${platformBadge(g.platform, 'absolute top-2 left-2 z-5 w-7 h-7', 15)}
                  <div class="absolute bottom-2 left-2.5 right-2.5 z-5">
                    <div class="text-xs font-black uppercase text-white leading-tight drop-shadow">${escapeHtml(g.title)}</div>
                    <div class="text-xs font-mono text-white/65 truncate">${escapeHtml(g.genre)}</div>
                  </div>
                </button>
                <div class="px-2.5 py-2 flex items-center justify-between gap-2 text-xs bg-black/55 border-t border-violet-500/15">
                  <span class="text-white/55 font-mono">${g.hours > 0 ? g.hours + 'h' : (g.sizeGb ? g.sizeGb + 'G' : 'OK')}</span>
                  <button data-action="launch" data-id="${g.id}" class="font-black uppercase gh-accent-text hover:underline cursor-pointer">Avvia</button>
                </div>
                <div class="gh-cover-led"></div>
              </div>
            `).join('')}
          </div>
        </section>
      </div>
    `;
  }

  function renderGameDetail() {
    const g = getGame(state.detailGameId);
    if (!g) { state.showGameDetail = false; return renderLibrary(); }
    applyDynamicTheme(g);
    const t = state.telemetry || {};

    return `
      <div class="max-w-7xl mx-auto space-y-5">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <button data-action="back-library" class="gh-btn-tactical px-3.5 py-1.5 text-xs font-black uppercase text-white/85 hover:text-white cursor-pointer">← Torna alla Libreria</button>
          <div class="flex flex-wrap gap-2">
            <button data-action="lib-toggle-hidden" data-id="${g.id}" class="gh-cut-sm px-3.5 py-1.5 text-xs font-black uppercase border cursor-pointer ${isGameHidden(g.id) ? 'border-emerald-400/55 bg-emerald-950/55 text-emerald-200' : 'border-amber-400/45 bg-amber-950/45 text-amber-200'}">${isGameHidden(g.id) ? 'Mostra in libreria' : 'Nascondi dalla libreria'}</button>
            ${g.isCustom ? `<button data-action="remove-custom" data-id="${g.id}" class="gh-cut-sm px-3.5 py-1.5 text-xs font-black uppercase bg-rose-950/60 border border-rose-400/40 text-rose-200 cursor-pointer">Rimuovi gioco</button>` : ''}
          </div>
        </div>

        <section class="relative gh-cut-lg gh-corners border border-violet-500/25 gh-card-active p-6 sm:p-8 min-h-[240px] flex flex-col justify-end overflow-hidden">
          <div class="absolute inset-0">${coverMediaHtml(g, 'hero')}</div>
          <div class="absolute inset-0 bg-gradient-to-t from-[#05040A] via-[#090614]/60 to-transparent"></div>
          <div class="relative z-1 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
            <div class="space-y-2.5">
              <div class="flex flex-wrap items-center gap-2 text-xs">
                ${platformBadge(g.platform, 'w-9 h-9', 20)}
                <span class="gh-cut-sm px-2.5 py-1 bg-black/60 border border-violet-500/25 font-mono text-white/85">${escapeHtml(g.genre)}</span>
                ${g.sizeGb ? `<span class="gh-cut-sm px-2.5 py-1 bg-black/60 border border-violet-500/25 font-mono gh-accent-text">${g.sizeGb} GB</span>` : ''}
              </div>
              <h1 class="text-3xl sm:text-5xl font-black uppercase tracking-tight">${escapeHtml(g.title)}</h1>
            </div>
            <button data-action="launch" data-id="${g.id}" data-default-focus="1" class="gh-btn-primary px-8 py-3.5 text-sm cursor-pointer">A • Gioca Ora</button>
          </div>
        </section>

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div class="gh-panel gh-cut-md gh-corners p-5 space-y-3 text-xs">
            <div class="text-xs font-black uppercase tracking-wider text-white"><span class="gh-slash">///</span>Dettagli Installazione</div>
            <div class="space-y-2 font-mono">
              <div class="flex justify-between"><span class="text-white/55">Piattaforma</span><span class="text-white font-bold">${escapeHtml(g.platform)}</span></div>
              <div class="flex justify-between"><span class="text-white/55">Ultima sessione</span><span class="text-white">${formatLastPlayed(g.lastPlayedAt)}</span></div>
              <div class="flex justify-between"><span class="text-white/55">Avvii registrati</span><span class="gh-accent-text font-bold">${g.launches || 0}</span></div>
              <div class="flex justify-between"><span class="text-white/55">Dimensione</span><span class="text-white">${g.sizeGb ? g.sizeGb + ' GB' : 'N/D'}</span></div>
            </div>
            <div class="pt-2 border-t border-violet-500/15 space-y-2">
              <div class="text-[11px] font-mono text-white/60">Overlay In-Game: <strong class="text-white">Tasto Guida</strong> o <span class="gh-pill-key">Alt+G</span></div>
              <button data-action="toggle-overlay" class="gh-btn-tactical w-full py-2 font-black uppercase cursor-pointer">Testa Overlay Ora</button>
              <button data-action="open-store-detail" data-id="${g.id}" class="gh-btn-primary w-full py-2 text-[11px] cursor-pointer">Prezzi, Recensioni &amp; Community →</button>
              <div class="flex gap-1.5 pt-1">
                <button data-action="lib-pick-cover" data-id="${g.id}" class="gh-btn-tactical flex-1 py-1.5 text-[10px] font-black uppercase cursor-pointer">Cambia Copertina</button>
                ${g.hasCustomCover ? `<button data-action="lib-clear-cover" data-id="${g.id}" class="gh-cut-sm px-2.5 py-1.5 border border-rose-400/40 bg-rose-950/45 text-rose-200 text-[10px] font-black uppercase cursor-pointer">Reset</button>` : ''}
              </div>
            </div>
          </div>

          <div class="lg:col-span-2 gh-panel gh-cut-md gh-corners p-5 space-y-4 text-xs">
            ${(() => {
              const p = state.gameProfiles[g.id] || {};
              const curPreset = p.preset || 'global';
              const curFan = p.fanPreset || 'keep';
              const curRgb = p.rgbMode || 'keep';
              const curLights = p.lightsMode || 'keep';
              const capSteps = [0, 60, 90, 120, 144, 157, 160];
              const curCap = p.frtc ? (p.frtcFps || 60) : 0;
              const nextCap = capSteps[(capSteps.indexOf(curCap) + 1) % capSteps.length];
              const btnCls = act => act ? 'border-violet-400 bg-violet-500/25 text-white' : 'border-violet-500/20 bg-violet-950/30 text-white/65';
              const togBtn = (key, label, val) => `
                <button data-action="profile-toggle" data-id="${g.id}" data-key="${key}" class="gh-cut-sm px-2.5 py-2 border font-black uppercase cursor-pointer ${val === true ? 'border-emerald-400/70 bg-emerald-950/55 text-emerald-200' : (val === false ? 'border-rose-400/50 bg-rose-950/40 text-rose-200' : 'border-violet-500/20 bg-violet-950/25 text-white/60')}">
                  ${label}: ${val === true ? 'ON' : (val === false ? 'OFF' : 'AUTO')}
                </button>`;
              return `
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="text-xs font-black uppercase tracking-wider text-white"><span class="gh-slash">///</span>Profilo Gioco ${escapeHtml(String((state.telemetry && state.telemetry.gpuName) || 'GPU').replace(/^AMD\s+Radeon\s+/i, ''))} &amp; Automazioni</div>
                  <span class="gh-cut-sm px-2 py-0.5 bg-emerald-950/60 border border-emerald-400/40 text-emerald-200 font-mono text-[10px]">Auto-applica &amp; ripristina</span>
                </div>
                <div class="space-y-1.5">
                  <div class="text-[10px] font-mono uppercase text-white/55">Preset Grafico ADLX</div>
                  <div class="flex flex-wrap gap-1.5">
                    ${[['global','Globale'],['quality-4k','Qualità 4K'],['hypr-rx','HYPR-RX'],['competitive','Competitivo 160Hz'],['eco-silent','Eco 60-90']].map(([id, lbl]) => `
                      <button data-action="profile-set" data-id="${g.id}" data-key="preset" data-val="${id}" class="gh-cut-sm px-3 py-1.5 border font-black uppercase cursor-pointer ${btnCls(curPreset === id)}">${lbl}</button>
                    `).join('')}
                  </div>
                </div>
                <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  ${togBtn('fsr4', 'FSR 4', p.fsr4)}
                  ${togBtn('fsrFg', 'FSR FG', p.fsrFg)}
                  ${togBtn('afmf2', 'AFMF 2', p.afmf2)}
                  ${togBtn('antiLag', 'Anti-Lag', p.antiLag)}
                  ${togBtn('ris', 'RIS Sharp', p.ris)}
                  <button data-action="profile-cap" data-id="${g.id}" data-fps="${nextCap}" class="gh-cut-sm px-2.5 py-2 border font-black uppercase cursor-pointer ${curCap ? 'border-sky-400/70 bg-sky-950/55 text-sky-200' : 'border-violet-500/20 bg-violet-950/25 text-white/60'}">
                    Cap FPS: ${curCap ? curCap : 'OFF'}
                  </button>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-violet-500/15">
                  <div class="space-y-1.5">
                    <div class="text-[10px] font-mono uppercase text-white/55">Ventole al lancio</div>
                    <div class="flex flex-wrap gap-1">
                      ${[['keep','Keep'],['auto','Auto'],['silent','Silenzio'],['balanced','Bilanc.'],['turbo','Turbo']].map(([id, lbl]) => `
                        <button data-action="profile-set" data-id="${g.id}" data-key="fanPreset" data-val="${id}" class="gh-cut-sm px-2.5 py-1 border font-bold uppercase cursor-pointer ${btnCls(curFan === id)}">${lbl}</button>
                      `).join('')}
                    </div>
                  </div>
                  <div class="space-y-1.5">
                    <div class="text-[10px] font-mono uppercase text-white/55">RGB PC &amp; Tastiera al lancio</div>
                    <div class="flex flex-wrap gap-1">
                      ${[['keep','Keep'],['game-accent','Gioco'],['off','OFF'],['violet','Viola'],['red','Rosso'],['cyan','Ciano']].map(([id, lbl]) => `
                        <button data-action="profile-set" data-id="${g.id}" data-key="rgbMode" data-val="${id}" class="gh-cut-sm px-2.5 py-1 border font-bold uppercase cursor-pointer ${btnCls(curRgb === id)}">${lbl}</button>
                      `).join('')}
                    </div>
                  </div>
                </div>
                <div class="space-y-1.5 pt-1 border-t border-violet-500/15">
                  <div class="text-[10px] font-mono uppercase text-amber-300/80">Luci Stanza Matter (CasaHub) al lancio</div>
                  <div class="flex flex-wrap gap-1">
                    ${[['keep','Keep'],['game-accent','Sync Gioco'],['dim','Soffusa 20%'],['off','Spente']].map(([id, lbl]) => `
                      <button data-action="profile-set" data-id="${g.id}" data-key="lightsMode" data-val="${id}" class="gh-cut-sm px-2.5 py-1 border font-bold uppercase cursor-pointer ${curLights === id ? 'border-amber-400/75 bg-amber-950/50 text-amber-200' : 'border-violet-500/20 bg-violet-950/30 text-white/65'}">${lbl}</button>
                    `).join('')}
                  </div>
                </div>
              `;
            })()}
          </div>
        </div>

        <!-- Collezioni / Tag + Backup Salvataggi + Screenshot Locali -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div class="gh-panel gh-cut-md gh-corners p-5 space-y-3">
            <div class="text-xs font-black uppercase tracking-wider text-white"><span class="gh-slash">///</span>Collezioni &amp; Backlog</div>
            <div class="flex flex-wrap gap-1.5">
              ${((state.libMeta && state.libMeta.allowedTags) || ['Preferiti', 'Da finire', 'In corso', 'Completati', 'Co-op', '4K Showcase']).map(tag => {
                const active = getGameTags(g.id).includes(tag);
                return `<button data-action="lib-toggle-tag" data-id="${g.id}" data-tag="${escapeHtml(tag)}" class="gh-cut-sm px-3 py-1.5 border text-[11px] font-black uppercase cursor-pointer ${active ? 'border-amber-400/75 bg-amber-950/55 text-amber-200' : 'border-violet-500/20 bg-violet-950/25 text-white/60 hover:text-white'}">${active ? '★ ' : ''}${escapeHtml(tag)}</button>`;
              }).join('')}
            </div>

            <div class="pt-3 border-t border-violet-500/15 space-y-2">
              <div class="flex items-center justify-between">
                <span class="font-black uppercase text-white"><span class="gh-slash">///</span>Backup Salvataggi Locali</span>
                <button data-action="lib-open-backup-dir" data-id="${g.id}" class="gh-btn-tactical px-2.5 py-1 text-[10px] font-bold uppercase cursor-pointer">Apri Cartella</button>
              </div>
              ${(() => {
                const saveDir = (state.libMeta && state.libMeta.saveDirs && state.libMeta.saveDirs[g.id]) || '';
                const bks = (state.libMeta && state.libMeta.backups && state.libMeta.backups[g.id]) || [];
                return `
                  <div class="text-[10px] font-mono text-white/60 truncate">${saveDir ? escapeHtml(saveDir) : 'Nessuna cartella salvataggi selezionata.'}</div>
                  <div class="flex flex-wrap gap-1.5">
                    <button data-action="lib-pick-save-dir" data-id="${g.id}" class="gh-btn-tactical px-3 py-1.5 text-[10px] font-black uppercase cursor-pointer">Scegli Cartella Save</button>
                    <button data-action="lib-backup-now" data-id="${g.id}" class="gh-btn-primary px-3.5 py-1.5 text-[10px] cursor-pointer">Backup Ora</button>
                  </div>
                  ${bks.length ? `<div class="space-y-1 pt-1">${bks.slice(0, 3).map(b => `<div class="gh-cut-sm px-2.5 py-1.5 bg-black/40 border border-violet-500/15 flex justify-between font-mono text-[10px]"><span class="text-emerald-300">${new Date(b.createdAt).toLocaleString('it-IT', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' })}</span><span class="text-white/60">${b.files} file · ${b.sizeKb} KB</span></div>`).join('')}</div>` : ''}
                `;
              })()}
            </div>
          </div>

          <div class="gh-panel gh-cut-md gh-corners p-5 space-y-3">
            <div class="flex items-center justify-between gap-2">
              <div class="text-xs font-black uppercase tracking-wider text-white"><span class="gh-slash">///</span>Screenshot Locali</div>
              <div class="flex items-center gap-2">
                <span class="text-[10px] font-mono text-violet-300 font-bold">Immagini: ${state.detailShots.gameId === g.id ? state.detailShots.items.length : 0}</span>
                <button data-action="lib-open-shots-dir" data-id="${g.id}" class="gh-btn-tactical px-2 py-1 text-[9px] font-bold uppercase cursor-pointer">Apri Cartella</button>
              </div>
            </div>
            ${state.detailShots.gameId === g.id && state.detailShots.loading
              ? `<div class="text-[11px] font-mono text-white/55 animate-pulse">Scansione screenshot Steam / Windows...</div>`
              : (state.detailShots.gameId === g.id && state.detailShots.items.length
                ? `<div class="grid grid-cols-3 gap-2 max-h-[240px] overflow-y-auto gh-scrollbar pr-1">
                    ${state.detailShots.items.map((s, idx) => `
                      <button data-action="lib-shot-open" data-idx="${idx}" class="gh-cut-sm overflow-hidden aspect-video bg-black/50 border border-violet-500/20 hover:border-violet-400 cursor-pointer block">
                        <img src="${s.url}" loading="lazy" class="w-full h-full object-cover block" />
                      </button>
                    `).join('')}
                   </div>`
                : `<div class="text-[11px] font-mono text-white/50">Nessuno screenshot locale trovato per questo gioco. Scatta con F12 (Steam) o Win+Stamp.</div>`)}
          </div>
        </div>
      </div>

      ${state.shotModalIdx !== null && state.detailShots.items[state.shotModalIdx] ? `
        <div id="libShotModal" class="fixed inset-0 z-50 bg-black/92 backdrop-blur-md flex flex-col items-center justify-center p-4 gap-3">
          <div class="w-full max-w-5xl flex items-center justify-between font-mono text-xs text-violet-200">
            <span>${escapeHtml(g.title)} · Screenshot ${state.shotModalIdx + 1} / ${state.detailShots.items.length}</span>
            <button data-action="lib-shot-close" class="gh-cut-sm w-9 h-8 inline-flex items-center justify-center border border-rose-400/55 bg-rose-950/55 text-rose-200 font-black cursor-pointer">✕</button>
          </div>
          <div class="flex items-center gap-3 max-w-5xl w-full">
            <button data-action="lib-shot-step" data-delta="-1" class="gh-btn-tactical w-11 h-12 text-lg font-black cursor-pointer">←</button>
            <img src="${state.detailShots.items[state.shotModalIdx].url}" class="flex-1 max-h-[72vh] w-auto object-contain gh-cut-md border border-violet-500/25 bg-black/60" />
            <button data-action="lib-shot-step" data-delta="1" class="gh-btn-tactical w-11 h-12 text-lg font-black cursor-pointer">→</button>
          </div>
        </div>
      ` : ''}
    `;
  }

  function renderGpuCenter() {
    const t = state.telemetry || {};
    const gpu = t.gpu || {};
    const cpu = t.cpu || {};
    const bridge = t.bridge || {};
    const drv = state.driverInfo || {};
    const inst = drv.installed || {};
    const d3 = state.gpu3D || {};
    const capSteps = [0, 60, 90, 120, 144, 157, 160];
    const curCap = d3.frtc && d3.frtc.enabled ? (d3.frtc.fps || 60) : 0;
    const nextCap = capSteps[(capSteps.indexOf(curCap) + 1) % capSteps.length];

    const adlxTile = (key, title, desc, item) => {
      const sup = item && item.supported;
      const en = item && item.enabled;
      return `
        <button data-action="gpu-toggle-3d" data-key="${key}" data-val="${en ? '0' : '1'}" ${sup ? '' : 'disabled'}
          class="gh-panel gh-cut-md p-3.5 text-left border transition cursor-pointer ${en ? 'border-emerald-400/70 bg-emerald-950/30' : 'border-violet-500/20'} ${sup ? '' : 'opacity-45 cursor-default'}">
          <div class="flex items-center justify-between gap-2">
            <span class="font-black uppercase text-xs text-white">${title}</span>
            <span class="px-2 py-0.5 rounded text-[10px] font-mono font-bold ${en ? 'bg-emerald-500/25 text-emerald-300' : 'bg-white/10 text-white/55'}">${sup ? (en ? 'ON' : 'OFF') : 'N/D'}</span>
          </div>
          <div class="text-[10px] font-mono text-white/55 mt-1">${desc}</div>
        </button>
      `;
    };

    return `
      <div class="max-w-5xl mx-auto space-y-5">
        <div class="gh-panel gh-cut-lg gh-corners gh-card-active p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div class="space-y-1">
            <div class="flex flex-wrap items-center gap-2 text-xs font-mono uppercase">
              <span class="gh-accent-text font-bold">AMD ADLX v${d3.version || 3} LIVE</span>
              ${drv.updateAvailable
                ? `<span class="px-2 py-0.5 rounded bg-amber-950/80 border border-amber-400/60 text-amber-200 font-bold">NUOVO DRIVER: ${escapeHtml(drv.latestVersion)}</span>`
                : `<span class="px-2 py-0.5 rounded bg-emerald-950/70 border border-emerald-400/50 text-emerald-300 font-bold">${drv.ok ? 'AGGIORNATO' : 'VERIFICA DRIVER'}</span>`}
            </div>
            <h1 class="text-2xl sm:text-3xl font-black uppercase">${escapeHtml(t.gpuName || 'GPU')}</h1>
            <p class="text-xs font-mono text-white/65">
              Adrenalin <strong class="text-white">${escapeHtml(inst.adrenalinVersion || '26.12.1')}</strong>
              ${inst.driverDate ? `(${escapeHtml(inst.driverDate)})` : ''}
              • ${escapeHtml(t.cpuName || 'CPU')} • RAM ${t.ramUsedGb ?? '--'}/${t.ramTotalGb ?? '--'} GB
            </p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button data-action="check-driver" class="gh-btn-tactical px-3.5 py-2 text-xs font-black uppercase cursor-pointer">Controlla Driver</button>
            ${drv.releaseNotesUrl ? `<button data-action="open-url" data-url="${escapeHtml(drv.releaseNotesUrl)}" class="gh-btn-tactical px-3.5 py-2 text-xs font-bold uppercase cursor-pointer">Note</button>` : ''}
            <button data-action="open-overlay-fans" class="gh-btn-primary px-4 py-2 text-xs cursor-pointer">Ventole →</button>
          </div>
        </div>

        <div class="gh-panel gh-cut-md p-4 space-y-2.5 text-xs">
          <div class="text-xs font-black uppercase"><span class="gh-slash">///</span>Preset Grafici ADLX (1 clic)</div>
          <div class="flex flex-wrap gap-2">
            ${[['default','Standard'],['hypr-rx','HYPR-RX'],['quality-4k','Qualità 4K'],['competitive','Competitivo 160Hz'],['eco-silent','Eco 60-90']].map(([id, lbl]) => `
              <button data-action="gpu-preset" data-preset="${id}" class="gh-btn-tactical px-4 py-2 font-black uppercase cursor-pointer">${lbl}</button>
            `).join('')}
          </div>
        </div>

        <div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
          ${adlxTile('fsr4', 'FSR 4', 'Upscaling ML RDNA 4', d3.fsr4)}
          ${adlxTile('fsrFg', 'FSR FG', 'Upgrade Frame Gen', d3.fsrFg)}
          ${adlxTile('afmf2', 'AFMF 2', 'Fluid Motion Frames', d3.afmf2)}
          ${adlxTile('antiLag', 'Anti-Lag', 'Latenza ridotta', d3.antiLag)}
          ${adlxTile('rsr', 'RSR', 'Super Resolution', d3.rsr)}
          ${adlxTile('boost', 'Boost', 'Scala risoluzione dyn.', d3.boost)}
          ${adlxTile('enhancedSync', 'Enh. Sync', 'Sync senza tearing', d3.enhancedSync)}
          <div class="gh-panel gh-cut-md p-3.5 border ${d3.ris && d3.ris.enabled ? 'border-emerald-400/70 bg-emerald-950/30' : 'border-violet-500/20'} space-y-1.5">
            <button data-action="gpu-ris-cycle" class="w-full flex items-center justify-between text-left cursor-pointer">
              <span class="font-black uppercase text-xs text-white">RIS</span>
              <span class="px-2 py-0.5 rounded text-[10px] font-mono font-bold ${d3.ris && d3.ris.enabled ? 'bg-emerald-500/25 text-emerald-300' : 'bg-white/10 text-white/55'}">${d3.ris && d3.ris.enabled ? 'ON · ' + (d3.ris.sharpness || 50) + '%' : 'OFF'}</span>
            </button>
            <div class="flex items-center justify-between text-[10px] font-mono">
              <button data-action="gpu-ris-step" data-delta="-10" data-nav-ignore="1" class="px-1.5 py-0.5 bg-violet-950/70 border border-violet-400/30 rounded font-black cursor-pointer">−</button>
              <span class="text-white/80">${d3.ris ? d3.ris.sharpness : 50}%</span>
              <button data-action="gpu-ris-step" data-delta="10" data-nav-ignore="1" class="px-1.5 py-0.5 bg-violet-950/70 border border-violet-400/30 rounded font-black cursor-pointer">+</button>
            </div>
          </div>
          <button data-action="gpu-frtc-cycle" data-fps="${nextCap}" class="gh-panel gh-cut-md p-3.5 text-left border ${curCap ? 'border-sky-400/70 bg-sky-950/30' : 'border-violet-500/20'} cursor-pointer">
            <div class="flex items-center justify-between gap-2">
              <span class="font-black uppercase text-xs text-white">Cap FPS</span>
              <span class="px-2 py-0.5 rounded text-[10px] font-mono font-bold ${curCap ? 'bg-sky-500/25 text-sky-200' : 'bg-white/10 text-white/55'}">${curCap ? curCap : 'OFF'}</span>
            </div>
            <div class="text-[10px] font-mono text-white/55 mt-1">FRTC · 157 FreeSync</div>
          </button>
          <button data-action="gpu-reset-shader" class="gh-panel gh-cut-md p-3.5 text-left border ${state.shaderResetArmed ? 'border-rose-400 bg-rose-950/50' : 'border-violet-500/20'} cursor-pointer">
            <div class="font-black uppercase text-xs ${state.shaderResetArmed ? 'text-rose-200' : 'text-white'}">${state.shaderResetArmed ? 'Conferma?' : 'Shader Cache'}</div>
            <div class="text-[10px] font-mono text-white/55 mt-1">Pulizia cache AMD</div>
          </button>
        </div>

        <div class="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono">
          <div class="gh-panel gh-cut-md p-4">
            <div class="text-white/50">GPU Carico / Temp</div>
            <div class="text-xl font-black gh-accent-text mt-1">${gpu.usagePct ?? '--'}% · ${gpu.tempEdgeC ?? '--'}°C</div>
            <div class="text-white/55 text-[11px]">Hot ${gpu.tempHotspotC ?? '--'}°C · VRAM ${gpu.tempVramC ?? '--'}°C</div>
          </div>
          <div class="gh-panel gh-cut-md p-4">
            <div class="text-white/50">GPU Clock / TBP</div>
            <div class="text-xl font-black text-white mt-1">${gpu.gpuClockMHz ?? '--'} MHz</div>
            <div class="text-white/55 text-[11px]">${gpu.tbpW ?? '--'}W · ${gpu.fanRpm ?? 0} RPM</div>
          </div>
          <div class="gh-panel gh-cut-md p-4">
            <div class="text-white/50">CPU Carico / Temp</div>
            <div class="text-xl font-black text-sky-300 mt-1">${cpu.loadPct ?? t.cpuUsage ?? 0}% · ${cpu.tempC !== null && cpu.tempC !== undefined ? Math.round(cpu.tempC) + '°C' : '--°C'}</div>
            <div class="text-white/55 text-[11px]">${cpu.coreClockMHz ? cpu.coreClockMHz + ' MHz' : 'Bridge ' + (bridge.online ? 'ON' : 'OFF')}</div>
          </div>
          <div class="gh-panel gh-cut-md p-4">
            <div class="text-white/50">Bridge Case/CPU</div>
            <div class="text-xl font-black ${bridge.online ? 'text-emerald-300' : 'text-amber-300'} mt-1">${bridge.online ? 'ATTIVO' : 'OFF'}</div>
            <div class="text-white/55 text-[11px]">${bridge.online ? bridge.fanControlCount + ' canali PWM' : '1 clic per attivare'}</div>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs font-mono">
          <div class="gh-panel gh-cut-md gh-corners p-4 flex items-center justify-between gap-2">
            <span>AMD Adrenalin</span>
            ${t.adrenalinInstalled
              ? `<button data-action="launch-tool" data-tool="adrenalin" class="gh-btn-tactical px-3 py-1.5 text-emerald-300 font-black uppercase cursor-pointer">Apri</button>`
              : `<span class="text-white/45">NO</span>`}
          </div>
          <div class="gh-panel gh-cut-md gh-corners p-4 flex items-center justify-between gap-2">
            <span>OpenRGB</span>
            ${t.openRgbInstalled
              ? `<button data-action="launch-tool" data-tool="openrgb" class="gh-btn-tactical px-3 py-1.5 text-emerald-300 font-black uppercase cursor-pointer">Apri</button>`
              : `<span class="text-white/45">NO</span>`}
          </div>
          <div class="gh-panel gh-cut-md gh-corners p-4 flex items-center justify-between gap-2">
            <span>Sensori Case &amp; CPU</span>
            ${bridge.online
              ? `<button data-action="bridge-uninstall" class="gh-btn-tactical px-3 py-1.5 text-rose-200 font-black uppercase cursor-pointer">Rimuovi</button>`
              : `<button data-action="bridge-install" class="gh-btn-tactical px-3 py-1.5 text-amber-200 font-black uppercase cursor-pointer">Attiva (Admin)</button>`}
          </div>
        </div>
        <div class="flex flex-wrap gap-3">
          <button data-action="back-home" class="gh-btn-tactical px-5 py-2.5 text-xs font-black uppercase cursor-pointer">← Torna alla Libreria</button>
        </div>
      </div>
    `;
  }

  function renderComingSoon(title, phase, desc) {
    return `
      <div class="max-w-3xl mx-auto mt-8 gh-panel gh-cut-lg gh-corners p-8 space-y-4">
        <div class="flex items-center justify-between">
          <h1 class="text-2xl font-black uppercase"><span class="gh-slash">///</span>${title}</h1>
          <span class="gh-cut-sm px-3 py-1 bg-violet-950/70 border border-violet-400/40 text-xs font-mono text-violet-200">${phase}</span>
        </div>
        <p class="text-sm text-white/75">${desc}</p>
        <div class="flex flex-wrap gap-2 pt-2">
          <button data-action="open-url" data-url="https://store.steampowered.com/specials" class="gh-btn-tactical px-4 py-2 text-xs font-bold uppercase cursor-pointer">Apri Offerte Steam</button>
          <button data-action="open-url" data-url="https://www.gog.com/en/games?discounted=true" class="gh-btn-tactical px-4 py-2 text-xs font-bold uppercase cursor-pointer">Apri Offerte GOG</button>
          <button data-action="open-url" data-url="https://store.epicgames.com/it/free-games" class="gh-btn-tactical px-4 py-2 text-xs font-bold uppercase cursor-pointer">Giochi Gratis Epic</button>
        </div>
      </div>
    `;
  }

  function renderSettings() {
    const s = state.settings;
    const gbOn = s.gameBarStatus && s.gameBarStatus.replacedByGamesHub;
    const steamOff = s.steamOverlayStatus && s.steamOverlayStatus.disabled;

    return `
      <div class="max-w-5xl mx-auto space-y-5">
        <div class="gh-panel gh-cut-md gh-corners p-5 space-y-4 text-xs">
          <div class="text-sm font-black uppercase"><span class="gh-slash">///</span>Conflitti Overlay Piattaforme</div>

          <div class="flex items-center justify-between gap-4 py-2 border-b border-violet-500/15">
            <div>
              <div class="font-bold text-white uppercase">Xbox Game Bar + GameDVR (Windows 11)</div>
              <div class="text-white/55 font-mono">Blocca completamente la Game Bar sul tasto centrale (100% reversibile)</div>
            </div>
            <button data-action="toggle-gamebar" class="gh-cut-sm px-4 py-2 border font-black uppercase cursor-pointer shrink-0 ${gbOn ? 'border-emerald-400/70 bg-emerald-950/60 text-emerald-300' : 'border-violet-500/25 bg-violet-950/30 text-white/70'}">
              ${gbOn ? 'Bloccata (GamesHub)' : 'Game Bar Attiva'}
            </button>
          </div>

          <div class="space-y-3 py-2 border-b border-violet-500/15">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div class="font-bold text-white uppercase">Steam Overlay &amp; Tasto Guida</div>
                <div class="text-white/55 font-mono">Spegne l'overlay di Steam e ti apre le impostazioni rapide del controller (una tantum)</div>
              </div>
              <button data-action="toggle-steam-overlay" class="gh-cut-sm px-4 py-2 border font-black uppercase cursor-pointer shrink-0 ${steamOff ? 'border-emerald-400/70 bg-emerald-950/60 text-emerald-300' : 'border-sky-400/50 bg-sky-950/60 text-sky-200'}">
                ${steamOff ? 'Overlay Steam OFF' : 'Disattiva Overlay Steam'}
              </button>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <button data-action="open-url" data-url="steam://open/settings/controller" class="gh-btn-tactical px-3.5 py-1.5 font-bold uppercase cursor-pointer">Steam → Controller</button>
              <button data-action="open-url" data-url="steam://open/settings/ingame" class="gh-btn-tactical px-3.5 py-1.5 font-bold uppercase cursor-pointer">Steam → In Gioco</button>
              <span class="text-white/50 font-mono">In Controller disattiva "Il pulsante guida mette a fuoco Steam".</span>
            </div>
          </div>

          <div class="flex items-center justify-between gap-4 py-2 border-b border-violet-500/15">
            <div>
              <div class="font-bold text-white uppercase">Avvia GamesHub con Windows</div>
              <div class="text-white/55 font-mono">Si avvia in background nella tray pronto per il controller</div>
            </div>
            <button data-action="toggle-autostart" class="gh-cut-sm px-4 py-2 border font-black uppercase cursor-pointer ${s.autoStartActive ? 'border-emerald-400/70 bg-emerald-950/60 text-emerald-300' : 'border-violet-500/25 bg-violet-950/30 text-white/70'}">
              ${s.autoStartActive ? 'ON' : 'OFF'}
            </button>
          </div>

          <div class="flex items-center justify-between gap-4 py-2 border-b border-violet-500/15">
            <div>
              <div class="font-bold text-white uppercase">Sensori CPU &amp; Ventole Case (PawnIO / Admin)</div>
              <div class="text-white/55 font-mono">Temperatura ${escapeHtml((state.telemetry && state.telemetry.cpuName ? String(state.telemetry.cpuName).replace(/\s+\d+-Core\s+Processor$/i, '') : 'CPU'))} e controllo PWM ventole ${escapeHtml((state.telemetry && state.telemetry.moboName) || 'scheda madre')} (100% rimovibile)</div>
            </div>
            ${state.telemetry && state.telemetry.bridge && state.telemetry.bridge.online
              ? `<button data-action="bridge-uninstall" class="gh-cut-sm px-4 py-2 border border-rose-400/50 bg-rose-950/50 text-rose-200 font-black uppercase cursor-pointer shrink-0">Attivo · Rimuovi</button>`
              : `<button data-action="bridge-install" class="gh-cut-sm px-4 py-2 border border-amber-400/60 bg-amber-950/50 text-amber-200 font-black uppercase cursor-pointer shrink-0">Attiva (1 Admin)</button>`}
          </div>

          <div class="flex items-center justify-between gap-4 py-2 border-b border-violet-500/15">
            <div>
              <div class="font-bold text-white uppercase">HUD Performance In-Game (Click-Through)</div>
              <div class="text-white/55 font-mono">Mostra FPS, GPU/CPU °C, Watt e RAM in un angolo senza disturbare i clic nei giochi</div>
            </div>
            <div class="flex flex-wrap gap-1.5 shrink-0">
              ${[['off','OFF'],['compact','Compatto'],['full','Completo']].map(([m, lbl]) => `
                <button data-action="hud-set-mode" data-mode="${m}" class="gh-cut-sm px-3 py-1.5 border font-black uppercase cursor-pointer ${state.hudState.mode === m ? 'border-emerald-400/75 bg-emerald-950/55 text-emerald-200' : 'border-violet-500/20 bg-violet-950/30 text-white/60'}">${lbl}</button>
              `).join('')}
            </div>
          </div>

          <div class="flex items-center justify-between gap-4 py-2 border-b border-violet-500/15">
            <div>
              <div class="font-bold text-white uppercase">Posizione HUD Performance</div>
              <div class="text-white/55 font-mono">Angolo dello schermo dove mostrare le statistiche live</div>
            </div>
            <div class="flex flex-wrap gap-1.5 shrink-0">
              ${[['top-left','Alto SX'],['top-right','Alto DX'],['bottom-left','Basso SX'],['bottom-right','Basso DX']].map(([pos, lbl]) => `
                <button data-action="hud-set-pos" data-pos="${pos}" class="gh-cut-sm px-2.5 py-1.5 border font-bold uppercase cursor-pointer ${state.hudState.position === pos ? 'border-violet-400 bg-violet-500/25 text-white' : 'border-violet-500/20 bg-violet-950/30 text-white/60'}">${lbl}</button>
              `).join('')}
            </div>
          </div>

          <div class="flex items-center justify-between gap-4 py-2 border-b border-violet-500/15">
            <div>
              <div class="font-bold text-white uppercase">Suoni UI Console</div>
              <div class="text-white/55 font-mono">Effetti sonori leggeri mentre navighi con controller o tastiera</div>
            </div>
            <button data-action="toggle-ui-sounds" class="gh-cut-sm px-4 py-2 border font-black uppercase cursor-pointer ${s.uiSounds !== false ? 'border-emerald-400/70 bg-emerald-950/60 text-emerald-300' : 'border-violet-500/25 bg-violet-950/30 text-white/70'}">
              ${s.uiSounds !== false ? 'ON' : 'OFF'}
            </button>
          </div>

          <div class="flex items-center justify-between gap-4 py-2 border-b border-violet-500/15">
            <div>
              <div class="font-bold text-white uppercase">Sync Luci Matter &amp; OpenRGB (CasaHub)</div>
              <div class="text-white/55 font-mono">All'avvio di un gioco imposta automaticamente luci stanza e RGB PC sul colore del gioco e li ripristina alla chiusura</div>
            </div>
            <button data-action="toggle-casahub-sync" class="gh-cut-sm px-4 py-2 border font-black uppercase cursor-pointer ${s.casaHubLightSync ? 'border-amber-400/75 bg-amber-950/55 text-amber-200' : 'border-violet-500/25 bg-violet-950/30 text-white/70'}">
              ${s.casaHubLightSync ? 'ON' : 'OFF'}
            </button>
          </div>

          <div class="flex items-center justify-between gap-4 py-2">
            <div>
              <div class="font-bold text-white uppercase">Stile icone tasti</div>
              <div class="text-white/55 font-mono">Xbox, futuro Steam Controller o Mouse+Tastiera</div>
            </div>
            <div class="flex gap-1.5">
              ${['xbox', 'steam', 'mkb'].map(m => `
                <button data-action="set-input" data-mode="${m}" class="gh-cut-sm px-3 py-1.5 border font-black uppercase cursor-pointer ${s.inputMode === m ? 'border-violet-400 bg-violet-500/25 text-white' : 'border-violet-500/20 bg-violet-950/30 text-white/60'}">${m === 'mkb' ? 'M+KB' : m}</button>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="gh-panel gh-cut-md gh-corners p-5 space-y-3 text-xs">
          ${(() => {
            const ci = state.companionInfo || {};
            const lanOn = Boolean(s.companionLanEnabled);
            const hasLan = Boolean(ci.lanUrl);
            const hasTs = Boolean(ci.httpsTailscaleUrl);
            const qrMode = (state.companionQrMode === 'tailscale' && hasTs) ? 'tailscale' : (hasLan ? 'lan' : (hasTs ? 'tailscale' : 'local'));
            const activePairUrl = qrMode === 'tailscale' ? ci.httpsTailscaleUrl : (qrMode === 'lan' ? ci.lanUrl : (ci.localUrl || ''));
            const activeBaseUrl = activePairUrl ? activePairUrl.split('?')[0].replace(/\/mobile\.html$/i, '') : '';
            const bindOk = lanOn && ci.running && ci.listenHost === '0.0.0.0';
            let qrSvg = '';
            if (lanOn && activePairUrl && window.GH_QR && typeof window.GH_QR.toSvg === 'function') {
              try { qrSvg = window.GH_QR.toSvg(activePairUrl, { size: 176, margin: 3 }); } catch { qrSvg = ''; }
            }
            return `
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div class="flex flex-wrap items-center gap-2">
                    <div class="text-sm font-black uppercase"><span class="gh-slash">///</span>Companion LAN &amp; Pairing</div>
                    <span class="px-2 py-0.5 rounded font-mono text-[10px] font-bold border ${bindOk ? 'bg-emerald-950/70 border-emerald-400/55 text-emerald-200' : (lanOn ? 'bg-amber-950/70 border-amber-400/55 text-amber-200' : 'bg-white/5 border-white/15 text-white/55')}">
                      ${bindOk ? `IN ASCOLTO ${escapeHtml(ci.listenHost)}:${ci.port || 8430}` : (lanOn ? 'AVVIO / VERIFICA BIND' : `SOLO PC (127.0.0.1:${ci.port || 8430})`)}
                    </span>
                    ${lanOn && ci.firewallOk === true ? `<span class="px-2 py-0.5 rounded font-mono text-[10px] font-bold border bg-emerald-950/60 border-emerald-400/45 text-emerald-300">FIREWALL TCP ${ci.port || 8430} OK</span>` : ''}
                    ${lanOn && ci.firewallOk === false ? `<span class="px-2 py-0.5 rounded font-mono text-[10px] font-bold border bg-amber-950/70 border-amber-400/60 text-amber-200">FIREWALL DA APRIRE</span>` : ''}
                  </div>
                  <div class="text-white/60 font-mono mt-0.5">Accesso da smartphone protetto da token (32 byte), allowlist remota e CORS ristretto alla sola app nativa. Dopo un cambio token dovrai riaccoppiare il telefono.</div>
                </div>
                <div class="flex flex-wrap gap-2">
                  <button data-action="toggle-companion-lan" class="gh-cut-sm px-4 py-2 border font-black uppercase cursor-pointer ${lanOn ? 'border-emerald-400/70 bg-emerald-950/55 text-emerald-200' : 'border-violet-500/20 bg-violet-950/30 text-white/65'}">
                    LAN: ${lanOn ? 'ON' : 'OFF'}
                  </button>
                  <button data-action="companion-regen-token" class="gh-btn-tactical px-3 py-2 font-black uppercase cursor-pointer">Rigenera token</button>
                </div>
              </div>
              ${ci.listenError ? `<div class="gh-cut-sm p-2.5 bg-rose-950/65 border border-rose-400/55 text-rose-100 font-mono text-[11px]">${escapeHtml(ci.listenError)}</div>` : ''}
              ${lanOn && ci.firewallOk === false ? `
                <div class="gh-cut-sm p-3 bg-amber-950/45 border border-amber-400/50 space-y-2 font-mono text-[11px] text-amber-100">
                  <div><strong>Firewall Windows:</strong> nessuna regola in ingresso trovata per TCP ${ci.port || 8430}. Senza questa regola il telefono sulla stessa Wi-Fi non riesce a raggiungere il PC.</div>
                  <div class="flex flex-wrap items-center gap-2">
                    <button data-action="companion-ensure-fw" class="gh-btn-primary px-3 py-1.5 text-[10px] uppercase cursor-pointer">Apri porta Firewall (Admin)</button>
                    ${ci.firewallCmd ? `<button data-action="companion-copy-fw" data-cmd="${escapeHtml(ci.firewallCmd)}" class="gh-btn-tactical px-3 py-1.5 text-[10px] uppercase cursor-pointer">Copia comando manuale</button>` : ''}
                  </div>
                </div>
              ` : ''}
              ${lanOn && activePairUrl ? `
                <div class="gh-cut-md p-4 bg-black/45 border border-violet-500/25 flex flex-col md:flex-row items-center md:items-start gap-4">
                  ${qrSvg ? `
                    <div class="shrink-0 flex flex-col items-center gap-1.5">
                      <div class="p-2 rounded-lg bg-white border-2 border-violet-400/60 shadow-lg">${qrSvg}</div>
                      <span class="text-[10px] font-mono text-white/55 uppercase">QR offline · ${qrMode === 'tailscale' ? 'Tailscale' : 'Wi-Fi Casa'}</span>
                    </div>
                  ` : ''}
                  <div class="flex-1 min-w-0 w-full space-y-2.5 font-mono text-[11px]">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <span class="text-white/75 font-bold uppercase text-[10px]">Scansiona il QR dal telefono o copia link/token</span>
                      ${hasLan && hasTs ? `
                        <div class="flex gap-1.5">
                          <button data-action="companion-qr-mode" data-mode="lan" class="gh-cut-sm px-2.5 py-1 border text-[10px] font-black uppercase cursor-pointer ${qrMode === 'lan' ? 'border-sky-400 bg-sky-950/60 text-sky-200' : 'border-violet-500/25 bg-black/40 text-white/60'}">Wi-Fi Casa</button>
                          <button data-action="companion-qr-mode" data-mode="tailscale" class="gh-cut-sm px-2.5 py-1 border text-[10px] font-black uppercase cursor-pointer ${qrMode === 'tailscale' ? 'border-emerald-400 bg-emerald-950/60 text-emerald-200' : 'border-violet-500/25 bg-black/40 text-white/60'}">Tailscale</button>
                        </div>
                      ` : ''}
                    </div>
                    <div class="gh-cut-sm px-3 py-2 bg-violet-950/30 border border-violet-500/20 text-violet-200 break-all">
                      <span class="text-white/50">Indirizzo:</span> <strong>${escapeHtml(activeBaseUrl)}</strong>
                      <span class="text-white/45 ml-2">(token incluso nel QR e nel link)</span>
                    </div>
                    <div class="flex flex-wrap gap-2">
                      ${hasLan ? `<button data-action="companion-copy-pair" data-url="${escapeHtml(ci.lanUrl)}" class="${qrMode === 'lan' ? 'gh-btn-primary' : 'gh-btn-tactical'} px-3 py-1.5 text-[10px] font-black uppercase cursor-pointer">Copia link Wi-Fi</button>` : ''}
                      ${hasTs ? `<button data-action="companion-copy-pair" data-url="${escapeHtml(ci.httpsTailscaleUrl)}" class="${qrMode === 'tailscale' ? 'gh-btn-primary' : 'gh-btn-tactical'} px-3 py-1.5 text-[10px] font-black uppercase cursor-pointer">Copia link Tailscale</button>` : ''}
                      ${ci.token ? `<button data-action="companion-copy-token" data-token="${escapeHtml(ci.token)}" class="gh-btn-tactical px-3 py-1.5 text-[10px] font-black uppercase cursor-pointer">Copia solo token</button>` : ''}
                    </div>
                    <div class="text-[10px] text-white/50 leading-relaxed">
                      Inquadra il QR con la fotocamera del telefono (apre la PWA già autenticata) oppure premi <strong>Scansiona QR</strong> dentro l'app Android GamesHub.
                    </div>
                  </div>
                </div>
              ` : `<div class="text-[11px] font-mono text-white/50">Attualmente in ascolto solo su questo PC (127.0.0.1:${ci.port || 8430}). Attiva <strong>LAN: ON</strong> per mostrare il QR di pairing e collegare il telefono.</div>`}
            `;
          })()}
        </div>

        <div class="gh-panel gh-cut-md gh-corners p-5 space-y-3 text-xs">
          ${(() => {
            const u = state.appUpdate || {};
            const dl = u.download || { state: 'idle', pct: 0, downloadedMb: 0, totalMb: 0 };
            const isDl = dl.state === 'downloading' || dl.state === 'launching';
            const formatNotes = raw => String(raw || 'Nessun dettaglio disponibile per questa versione.')
              .split(/\r?\n/)
              .map(line => line.trim())
              .filter(Boolean)
              .map(line => {
                const safe = escapeHtml(line).replace(/\*\*([^*]+)\*\*/g, '<strong class="text-white">$1</strong>');
                if (/^#{1,3}\s+/.test(line)) {
                  return `<div class="text-violet-200 font-black uppercase text-[10px] pt-1.5">${safe.replace(/^#{1,3}\s+/, '')}</div>`;
                }
                if (/^[-*•]\s+/.test(line)) {
                  return `<div class="pl-2 text-white/80">• ${safe.replace(/^[-*•]\s+/, '')}</div>`;
                }
                return `<div class="text-white/75">${safe}</div>`;
              }).join('');
            return `
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-2">
                  <div class="text-sm font-black uppercase"><span class="gh-slash">///</span>Aggiornamenti GamesHub</div>
                  <span class="px-2 py-0.5 rounded bg-violet-950/70 border border-violet-400/35 text-violet-200 font-mono text-[10px] font-bold">v${escapeHtml(u.currentVersion || '0.7.0')}</span>
                  ${u.updateAvailable
                    ? `<span class="px-2 py-0.5 rounded bg-amber-950/80 border border-amber-400/70 text-amber-200 font-mono text-[10px] font-bold animate-pulse">Nuova versione disponibile: v${escapeHtml(u.latestVersion)}</span>`
                    : (u.ok ? `<span class="px-2 py-0.5 rounded bg-emerald-950/70 border border-emerald-400/50 text-emerald-300 font-mono text-[10px] font-bold">Aggiornato</span>` : '')}
                </div>
                <div class="flex flex-wrap gap-1.5">
                  <button data-action="app-update-check" class="gh-btn-tactical px-3 py-1.5 font-black uppercase cursor-pointer">Controlla Ora</button>
                  ${u.notes ? `<button data-action="app-update-toggle-notes" class="gh-btn-tactical px-3 py-1.5 font-black uppercase cursor-pointer">${state.appUpdateNotesOpen ? 'Chiudi novità ▴' : 'Novità e bug fix ▾'}</button>` : ''}
                  ${u.updateAvailable && u.windowsAsset ? `<button data-action="app-update-download" ${isDl ? 'disabled' : ''} class="gh-btn-primary px-3.5 py-1.5 text-[11px] cursor-pointer">${dl.state === 'launching' ? 'Avvio installer...' : (dl.state === 'downloading' ? `Download ${dl.pct}%` : 'Aggiorna Ora')}</button>` : ''}
                  ${u.releaseUrl ? `<button data-action="open-url" data-url="${escapeHtml(u.releaseUrl)}" class="gh-btn-tactical px-2.5 py-1.5 font-bold uppercase cursor-pointer">GitHub ↗</button>` : ''}
                </div>
              </div>
              ${isDl ? `
                <div class="space-y-1 font-mono text-[11px]">
                  <div class="flex justify-between text-violet-200">
                    <span>${dl.state === 'launching' ? 'Avvio installer Windows e chiusura automatica di GamesHub...' : `Download ${escapeHtml(dl.fileName || '')}`}</span>
                    <span>${dl.downloadedMb} / ${dl.totalMb || '?'} MB (${dl.pct}%)</span>
                  </div>
                  <div class="h-2 rounded-full bg-black/60 border border-violet-400/30 overflow-hidden">
                    <div class="h-full bg-gradient-to-r from-violet-500 to-emerald-400 transition-all" style="width:${dl.pct}%;"></div>
                  </div>
                </div>
              ` : ''}
              ${dl.state === 'error' && dl.error ? `<div class="gh-cut-sm p-2.5 bg-rose-950/60 border border-rose-400/50 text-rose-200 font-mono text-[11px]">${escapeHtml(dl.error)}</div>` : ''}
              ${state.appUpdateNotesOpen && u.notes ? `
                <div class="gh-cut-sm p-3.5 bg-violet-950/30 border border-violet-400/30 space-y-1 font-mono text-[11px] leading-relaxed">
                  <div class="text-xs font-black text-white uppercase">${escapeHtml(u.releaseName || ('v' + u.latestVersion))}${u.publishedAt ? ` <span class="text-white/45 font-normal">· ${new Date(u.publishedAt).toLocaleDateString('it-IT')}</span>` : ''}</div>
                  ${formatNotes(u.notes)}
                </div>
              ` : ''}
              ${!u.ok && u.error ? `<div class="text-[11px] font-mono text-white/50">Controllo non riuscito: ${escapeHtml(u.error)}</div>` : ''}
            `;
          })()}
        </div>

        <div class="gh-panel gh-cut-md gh-corners p-5 space-y-3 text-xs">
          <div class="flex items-center justify-between">
            <div class="text-sm font-black uppercase"><span class="gh-slash">///</span>Piattaforme Rilevate</div>
            <button data-action="rescan" class="gh-btn-tactical px-3 py-1.5 font-black uppercase cursor-pointer">Riscansiona Libreria</button>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5 font-mono">
            ${state.platformSummary.map(p => {
              const b = PLATFORM_BRAND[p.platform] || PLATFORM_BRAND.Local;
              return `
                <div class="gh-cut-sm p-3 bg-violet-950/25 border border-violet-500/18 flex items-center justify-between gap-2" title="${p.platform}">
                  <span class="gh-cut-sm w-8 h-8 inline-flex items-center justify-center border shrink-0" style="color:${b.color}; background:${b.bg}; border-color:${b.border};">${platformLogoSvg(p.platform, 16)}</span>
                  <div class="text-right">
                    <div class="font-black text-white">${p.count}</div>
                    <div class="${p.installed ? 'text-emerald-400' : 'text-white/40'} text-xs">${p.installed ? 'OK' : 'OFF'}</div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <div class="flex flex-wrap justify-between gap-3">
          <div class="flex flex-wrap gap-2">
            <button data-action="open-add" class="gh-btn-tactical px-5 py-2.5 text-xs font-black uppercase cursor-pointer">+ Aggiungi gioco .exe</button>
            <button data-action="open-onboarding" class="gh-btn-tactical px-4 py-2.5 text-xs font-black uppercase cursor-pointer">Procedura Guidata</button>
            <button data-action="open-log-dir" class="gh-btn-tactical px-4 py-2.5 text-xs font-black uppercase cursor-pointer">Apri cartella log</button>
          </div>
          <button data-action="quit-app" class="gh-cut-sm px-5 py-2.5 text-xs font-black uppercase bg-rose-950/60 border border-rose-400/40 text-rose-200 cursor-pointer">Esci completamente da GamesHub</button>
        </div>
      </div>
    `;
  }

  function renderDiaryModal() {
    if (!state.diaryModalOpen) return '';
    const diary = (state.libMeta && state.libMeta.diary) || { totalHours: 0, weekHours: 0, totalSessions: 0, topGames: [], recentSessions: [] };
    return `
      <div id="diaryModal" class="fixed inset-0 z-50 bg-black/82 backdrop-blur-sm flex items-center justify-center p-4">
        <div class="gh-panel gh-cut-lg gh-corners w-full max-w-3xl max-h-[82vh] flex flex-col p-6 space-y-4 text-xs">
          <div class="flex items-center justify-between">
            <h2 class="text-lg font-black uppercase text-white"><span class="gh-slash">///</span>Diario del Gamer</h2>
            <button data-action="close-diary" class="gh-cut-sm w-9 h-8 inline-flex items-center justify-center border border-rose-400/55 bg-rose-950/55 text-rose-200 font-black cursor-pointer">✕</button>
          </div>
          <div class="grid grid-cols-3 gap-3 font-mono">
            <div class="gh-cut-sm p-3 bg-violet-950/35 border border-violet-500/25">
              <div class="text-white/50 text-[10px]">ORE TOTALI</div>
              <div class="text-2xl font-black gh-accent-text mt-0.5">${diary.totalHours}h</div>
            </div>
            <div class="gh-cut-sm p-3 bg-emerald-950/30 border border-emerald-400/30">
              <div class="text-emerald-200/70 text-[10px]">ULTIMI 7 GIORNI</div>
              <div class="text-2xl font-black text-emerald-300 mt-0.5">${diary.weekHours}h</div>
            </div>
            <div class="gh-cut-sm p-3 bg-sky-950/30 border border-sky-400/30">
              <div class="text-sky-200/70 text-[10px]">SESSIONI</div>
              <div class="text-2xl font-black text-sky-300 mt-0.5">${diary.totalSessions}</div>
            </div>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4 overflow-y-auto gh-scrollbar pr-1">
            <div class="space-y-2">
              <div class="text-[11px] font-black uppercase text-white/75">Top Giochi</div>
              ${diary.topGames.length ? diary.topGames.map((g, i) => `
                <div class="gh-cut-sm px-3 py-2 bg-black/40 border border-violet-500/20 flex items-center justify-between font-mono">
                  <span class="truncate text-white"><strong>#${i + 1}</strong> ${escapeHtml(g.title)}</span>
                  <span class="text-violet-300 font-bold shrink-0">${g.hours}h</span>
                </div>
              `).join('') : `<div class="text-white/50 font-mono">Nessuna ora registrata ancora.</div>`}
            </div>
            <div class="space-y-2">
              <div class="text-[11px] font-black uppercase text-white/75">Sessioni Recenti</div>
              ${diary.recentSessions.length ? diary.recentSessions.slice(0, 8).map(s => `
                <div class="gh-cut-sm px-3 py-2 bg-black/40 border border-violet-500/15 flex items-center justify-between font-mono">
                  <div class="min-w-0">
                    <div class="text-white font-bold truncate">${escapeHtml(s.title)}</div>
                    <div class="text-[10px] text-white/45">${new Date(s.endedAt).toLocaleString('it-IT', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' })}</div>
                  </div>
                  <span class="text-emerald-300 font-bold shrink-0">${Math.max(1, Math.round((s.durationSec || 0) / 60))}m</span>
                </div>
              `).join('') : `<div class="text-white/50 font-mono">Avvia un gioco da GamesHub per popolare il diario automatico.</div>`}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function render() {
    updateTopBar();
    const root = document.getElementById('screenRoot');
    if (!state.showGameDetail && window.GH_TABS[state.activeTab] && typeof window.GH_TABS[state.activeTab].render === 'function') {
      root.innerHTML = window.GH_TABS[state.activeTab].render(getTabContext());
    } else if (state.activeTab === 'library') root.innerHTML = state.showGameDetail ? renderGameDetail() : renderLibrary();
    else if (state.activeTab === 'store') root.innerHTML = renderComingSoon('Negozi & Offerte', 'Fase 3', 'Qui arriverà la vetrina offerte multi-store navigabile col controller.');
    else if (state.activeTab === 'social') root.innerHTML = renderComingSoon('Social & Discord', 'Fase 3', 'Qui integreremo lo stato amici supportati e i controlli vocali Discord rapidi.');
    else if (state.activeTab === 'gpu') root.innerHTML = renderGpuCenter();
    else root.innerHTML = renderSettings();
    if (state.diaryModalOpen) root.insertAdjacentHTML('beforeend', renderDiaryModal());
    renderBottomPrompts();

    if (!state.showGameDetail && window.GH_TABS[state.activeTab] && typeof window.GH_TABS[state.activeTab].onAfterRender === 'function') {
      window.GH_TABS[state.activeTab].onAfterRender(getTabContext());
    }

    const search = document.getElementById('librarySearchInput');
    if (search) {
      search.addEventListener('input', e => {
        state.libraryQuery = e.target.value;
        const pos = e.target.selectionStart;
        render();
        const s2 = document.getElementById('librarySearchInput');
        if (s2) { s2.focus(); s2.setSelectionRange(pos, pos); }
      });
    }
    if (state.activeTab !== 'library' || state.showGameDetail) {
      screenNav.syncFocus(null, { scroll: false });
    } else if (state.libZone === 'tools') {
      libToolsNav.syncFocus(null, { scroll: false });
    } else if (!state.games.length) {
      screenNav.syncFocus(null, { scroll: false });
    }
    if (railFocused) applyRailFocus();
  }

  async function launchById(id) {
    const res = await window.gameshub.launchGame(id);
    if (res && res.ok) {
      state.activeGame = res.activeGame;
      showToast(`Avvio di ${res.activeGame.title}...`);
      render();
    } else {
      showToast((res && res.error) || 'Errore durante avvio');
    }
  }

  function openAddModal() {
    document.getElementById('cmTitle').value = '';
    document.getElementById('cmExe').value = '';
    document.getElementById('cmPoster').value = '';
    document.getElementById('customModal').classList.remove('hidden');
    modalNav.reset();
    modalNav.syncFocus(null, { scroll: false });
  }
  function closeAddModal() {
    document.getElementById('customModal').classList.add('hidden');
    if (state.activeTab === 'library' && !state.showGameDetail && state.libZone === 'tools') {
      libToolsNav.syncFocus(null, { scroll: false });
    }
  }

  document.addEventListener('click', async e => {
    if (railFocused && !e.target.closest('#openOverlayBtn')) resetRail();
    const navBtn = e.target.closest('.gh-nav-btn');
    if (navBtn) { navigateToView(navBtn.dataset.tab); return; }
    const modeBtn = e.target.closest('.input-mode-btn');
    if (modeBtn) {
      state.settings = await window.gameshub.updateSettings({ inputMode: modeBtn.dataset.mode });
      render();
      return;
    }
    const el = e.target.closest('[data-action]');
    if (!el) return;
    if ((state.activeTab !== 'library' || state.showGameDetail) && el.closest('#screenRoot')) {
      screenNav.syncFocus(el, { scroll: false, updatePreferredX: true });
    }
    const act = el.dataset.action;

    if (act === 'select-game') { state.selectedGameId = el.dataset.id; render(); }
    else if (act === 'detail') { state.selectedGameId = el.dataset.id; navigateToView('library', { showDetail: true, detailGameId: el.dataset.id }); }
    else if (act === 'back-library') { navigateToView('library'); }
    else if (act === 'launch') { await launchById(el.dataset.id); }
    else if (act === 'lib-filter') { state.libraryFilter = el.dataset.filter; state.focusedIndex = -1; render(); }
    else if (act === 'rescan') {
      const lib = await window.gameshub.rescanLibrary();
      state.games = lib.games;
      state.platformSummary = lib.platformSummary;
      showToast(`Libreria aggiornata: ${lib.games.length} titoli`);
      render();
    } else if (act === 'open-add') { openAddModal(); }
    else if (act === 'remove-custom') {
      const res = await window.gameshub.removeCustomGame(el.dataset.id);
      if (res && res.ok) {
        state.games = res.library.games;
        state.platformSummary = res.library.platformSummary;
        state.showGameDetail = false;
        showToast('Gioco manuale rimosso');
        render();
      }
    } else if (act === 'toggle-overlay') { window.gameshub.toggleOverlay(true); }
    else if (act === 'open-store-detail') {
      const gameObj = getGame(el.dataset.id);
      if (gameObj && window.GH_TABS.store && typeof window.GH_TABS.store.openGameDetailFromLibrary === 'function') {
        navigateToView('store');
        window.GH_TABS.store.openGameDetailFromLibrary(gameObj, getTabContext());
      }
    }
    else if (act === 'open-overlay-fans') { window.gameshub.toggleOverlay(true, 'fans'); }
    else if (act === 'check-driver') {
      showToast('Controllo aggiornamenti driver AMD...');
      state.driverInfo = await window.gameshub.checkDriverUpdate(true);
      showToast(state.driverInfo.updateAvailable ? `Nuovo driver ${state.driverInfo.latestVersion}!` : `Driver aggiornato (${state.driverInfo.latestVersion})`);
      render();
    } else if (act === 'gpu-preset') {
      const r = await window.gameshub.applyGpuPreset(el.dataset.preset);
      if (r && r.settings) state.gpu3D = r.settings;
      showToast(`Preset ADLX applicato: ${el.dataset.preset}`);
      render();
    } else if (act === 'gpu-toggle-3d') {
      const patch = { [el.dataset.key]: el.dataset.val === '1' };
      const r = await window.gameshub.setGpu3D(patch);
      if (r && r.settings) state.gpu3D = r.settings;
      showToast(`${el.dataset.key.toUpperCase()}: ${el.dataset.val === '1' ? 'ON' : 'OFF'}`);
      render();
    } else if (act === 'gpu-ris-cycle') {
      const steps = [0, 30, 50, 70, 90];
      const cur = (state.gpu3D && state.gpu3D.ris && state.gpu3D.ris.enabled) ? (state.gpu3D.ris.sharpness || 50) : 0;
      const curIdx = steps.findIndex(v => v >= cur);
      const next = steps[(curIdx + 1) % steps.length];
      const r = await window.gameshub.setGpu3D(next ? { ris: true, risSharpness: next } : { ris: false });
      if (r && r.settings) state.gpu3D = r.settings;
      showToast(next ? `RIS: ${next}%` : 'RIS: OFF');
      render();
    } else if (act === 'gpu-ris-step') {
      const cur = (state.gpu3D && state.gpu3D.ris && state.gpu3D.ris.sharpness) || 50;
      const next = Math.max(10, Math.min(100, cur + Number(el.dataset.delta || 0)));
      const r = await window.gameshub.setGpu3D({ ris: true, risSharpness: next });
      if (r && r.settings) state.gpu3D = r.settings;
      render();
    } else if (act === 'gpu-frtc-cycle') {
      const fps = Number(el.dataset.fps || 0);
      const r = await window.gameshub.setGpu3D(fps ? { frtc: true, frtcFps: fps } : { frtc: false });
      if (r && r.settings) state.gpu3D = r.settings;
      showToast(fps ? `Cap FPS: ${fps}` : 'Cap FPS disattivato');
      render();
    } else if (act === 'gpu-reset-shader') {
      if (!state.shaderResetArmed) {
        state.shaderResetArmed = true;
        render();
        setTimeout(() => { state.shaderResetArmed = false; if (state.activeTab === 'gpu') render(); }, 4000);
        return;
      }
      state.shaderResetArmed = false;
      const r = await window.gameshub.resetShaderCache();
      showToast(r && r.ok ? 'Shader cache AMD azzerata!' : 'Errore pulizia shader cache');
      render();
    } else if (act === 'profile-set') {
      const saved = await window.gameshub.saveGameProfile(el.dataset.id, { [el.dataset.key]: el.dataset.val });
      if (saved) state.gameProfiles[el.dataset.id] = saved;
      showToast('Profilo gioco salvato');
      render();
    } else if (act === 'profile-toggle') {
      const cur = (state.gameProfiles[el.dataset.id] || {})[el.dataset.key];
      const next = cur === undefined ? true : (cur === true ? false : null);
      const saved = await window.gameshub.saveGameProfile(el.dataset.id, { [el.dataset.key]: next });
      if (saved) state.gameProfiles[el.dataset.id] = saved;
      showToast('Profilo gioco salvato');
      render();
    } else if (act === 'profile-cap') {
      const fps = Number(el.dataset.fps || 0);
      const saved = await window.gameshub.saveGameProfile(el.dataset.id, { frtc: fps > 0, frtcFps: fps || 0 });
      if (saved) state.gameProfiles[el.dataset.id] = saved;
      showToast(fps ? `Cap FPS profilo: ${fps}` : 'Cap FPS profilo: OFF');
      render();
    }
    else if (act === 'bridge-install') {
      showToast('Conferma il prompt Admin di Windows per attivare i sensori CPU/Case...');
      const r = await window.gameshub.installBridge();
      showToast(r && r.ok ? 'Sensori CPU & Ventole Case attivi!' : ((r && r.error) || 'Errore attivazione'));
      state.telemetry = await window.gameshub.getTelemetry();
      render();
    } else if (act === 'bridge-uninstall') {
      showToast('Rimozione servizio sensori in corso...');
      const r = await window.gameshub.uninstallBridge();
      showToast(r && r.ok ? 'Servizio sensori rimosso.' : ((r && r.error) || 'Errore rimozione'));
      state.telemetry = await window.gameshub.getTelemetry();
      render();
    }
    else if (act === 'open-url') { window.gameshub.openExternal(el.dataset.url); }
    else if (act === 'back-home') { navigateToView('library'); }
    else if (act === 'launch-tool') {
      const r = await window.gameshub.launchTool(el.dataset.tool);
      showToast(r && r.ok ? `Avvio di ${el.dataset.tool}...` : ((r && r.error) || 'Errore'));
    }
    else if (act === 'toggle-gamebar') {
      const next = !(state.settings.gameBarStatus && state.settings.gameBarStatus.replacedByGamesHub);
      state.settings = await window.gameshub.updateSettings({ replaceGameBar: next });
      showToast(next ? 'Game Bar bloccata — priorità a GamesHub' : 'Xbox Game Bar ripristinata');
      render();
    } else if (act === 'toggle-steam-overlay') {
      const currentlyOff = state.settings.steamOverlayStatus && state.settings.steamOverlayStatus.disabled;
      showToast(currentlyOff ? 'Riattivazione Overlay Steam...' : 'Disattivazione Overlay Steam (riavvio Steam)...');
      const res = await window.gameshub.setSteamOverlayDisabled(!currentlyOff);
      state.settings = await window.gameshub.getSettings();
      showToast(res && res.ok ? (!currentlyOff ? 'Overlay Steam disattivato!' : 'Overlay Steam riattivato') : ((res && res.error) || 'Errore Steam'));
      render();
    } else if (act === 'toggle-autostart') {
      state.settings = await window.gameshub.updateSettings({ autoStart: !state.settings.autoStartActive });
      showToast(state.settings.autoStartActive ? 'Avvio automatico attivo' : 'Avvio automatico disattivato');
      render();
    } else if (act === 'set-input') {
      state.settings = await window.gameshub.updateSettings({ inputMode: el.dataset.mode });
      render();
    } else if (act === 'toggle-ui-sounds') {
      const next = state.settings.uiSounds === false;
      state.settings = await window.gameshub.updateSettings({ uiSounds: next });
      if (window.GH_UI_SOUNDS) window.GH_UI_SOUNDS.setEnabled(next);
      if (next) uiSnd('confirm');
      showToast(next ? 'Suoni UI console attivi' : 'Suoni UI console disattivati');
      render();
    } else if (act === 'toggle-casahub-sync') {
      const next = !state.settings.casaHubLightSync;
      state.settings = await window.gameshub.updateSettings({ casaHubLightSync: next });
      showToast(next ? 'Sync luci Matter & OpenRGB attivato' : 'Sync luci Matter & OpenRGB disattivato');
      render();
    } else if (act === 'toggle-companion-lan') {
      const next = !state.settings.companionLanEnabled;
      state.settings = await window.gameshub.updateSettings({ companionLanEnabled: next });
      state.companionInfo = await window.gameshub.cmd('getCompanionInfo').catch(() => state.companionInfo);
      showToast(next ? 'Companion LAN attivato (token richiesto)' : 'Companion LAN disattivato (solo localhost)');
      render();
    } else if (act === 'companion-regen-token') {
      const r = await window.gameshub.cmd('companionRegenerateToken').catch(() => null);
      state.companionInfo = await window.gameshub.cmd('getCompanionInfo').catch(() => state.companionInfo);
      showToast(r && r.ok ? 'Nuovo token generato: riaccoppia il telefono' : 'Errore rigenerazione token');
      render();
    } else if (act === 'companion-copy-pair') {
      const url = el.dataset.url || '';
      if (url && navigator.clipboard) {
        navigator.clipboard.writeText(url).then(() => showToast('Link di pairing copiato!')).catch(() => showToast('Copia non riuscita'));
      }
    } else if (act === 'companion-copy-token') {
      const tok = el.dataset.token || '';
      if (tok && navigator.clipboard) {
        navigator.clipboard.writeText(tok).then(() => showToast('Token di pairing copiato!')).catch(() => showToast('Copia non riuscita'));
      }
    } else if (act === 'companion-qr-mode') {
      state.companionQrMode = el.dataset.mode === 'tailscale' ? 'tailscale' : 'lan';
      render();
    } else if (act === 'companion-ensure-fw') {
      showToast('Richiesta apertura porta Firewall TCP 8430...');
      const r = await window.gameshub.cmd('companionEnsureFirewall').catch(() => null);
      state.companionInfo = await window.gameshub.cmd('getCompanionInfo').catch(() => state.companionInfo);
      showToast(r && r.ok ? 'Regola Firewall TCP 8430 creata!' : ((r && r.error) || 'Regola Firewall non creata'));
      render();
    } else if (act === 'companion-copy-fw') {
      const cmd = el.dataset.cmd || '';
      if (cmd && navigator.clipboard) {
        navigator.clipboard.writeText(cmd).then(() => showToast('Comando Firewall copiato! Eseguilo in PowerShell Admin.')).catch(() => showToast('Copia non riuscita'));
      }
    } else if (act === 'open-log-dir') {
      await window.gameshub.cmd('appOpenLogDir').catch(() => null);
      showToast('Cartella log aperta');
    } else if (act === 'open-onboarding') {
      if (window.GH_ONBOARDING) window.GH_ONBOARDING.open(getTabContext());
    } else if (act === 'app-update-check') {
      showToast('Controllo aggiornamenti su GitHub...');
      const u = await window.gameshub.cmd('appCheckUpdate', true).catch(() => null);
      if (u) {
        state.appUpdate = u;
        if (u.updateAvailable) state.appUpdateNotesOpen = true;
        showToast(u.updateAvailable ? `Nuova versione disponibile: v${u.latestVersion}!` : (u.ok ? 'GamesHub è aggiornato!' : (u.error || 'Errore controllo')));
      }
      render();
    } else if (act === 'app-update-toggle-notes') {
      state.appUpdateNotesOpen = !state.appUpdateNotesOpen;
      render();
    } else if (act === 'app-update-download') {
      const r = await window.gameshub.cmd('appDownloadUpdate').catch(() => null);
      if (!r || !r.ok) { showToast((r && r.error) || 'Errore avvio download'); return; }
      if (state.appUpdate) state.appUpdate.download = r.download;
      showToast('Download aggiornamento avviato...');
      render();
      if (state.appUpdatePoll) clearInterval(state.appUpdatePoll);
      state.appUpdatePoll = setInterval(async () => {
        const pr = await window.gameshub.cmd('appGetUpdateProgress').catch(() => null);
        if (pr && state.appUpdate) {
          state.appUpdate.download = pr;
          if (state.activeTab === 'settings') render();
          if (pr.state === 'error' || pr.state === 'launching' || pr.state === 'idle') {
            clearInterval(state.appUpdatePoll);
            state.appUpdatePoll = null;
          }
        }
      }, 400);
    } else if (act === 'hud-set-mode') {
      state.hudState = await window.gameshub.cmd('hudSetState', { mode: el.dataset.mode });
      showToast(`HUD Performance: ${el.dataset.mode.toUpperCase()}`);
      render();
    } else if (act === 'hud-set-pos') {
      state.hudState = await window.gameshub.cmd('hudSetState', { position: el.dataset.pos });
      showToast(`Posizione HUD aggiornata`);
      render();
    } else if (act === 'open-diary') {
      await refreshLibMeta();
      state.diaryModalOpen = true;
      uiSnd('confirm');
      render();
    } else if (act === 'close-diary') {
      state.diaryModalOpen = false;
      uiSnd('back');
      render();
    } else if (act === 'toggle-hidden-games') {
      state.showHiddenGames = !state.showHiddenGames;
      if (!state.showHiddenGames && state.libraryFilter === 'Nascosti') state.libraryFilter = 'Tutti';
      render();
    } else if (act === 'lib-toggle-hidden') {
      const gid = el.dataset.id;
      const r = await window.gameshub.cmd('libToggleHidden', gid);
      if (r && r.meta) state.libMeta = { ...state.libMeta, ...r.meta };
      const nowHidden = isGameHidden(gid);
      showToast(nowHidden ? 'Gioco nascosto dalla libreria' : 'Gioco ripristinato in libreria');
      uiSnd('confirm');
      render();
    } else if (act === 'lib-toggle-tag') {
      const r = await window.gameshub.cmd('libToggleTag', { gameId: el.dataset.id, tag: el.dataset.tag });
      if (r && r.meta) state.libMeta = { ...state.libMeta, ...r.meta };
      uiSnd('confirm');
      render();
    } else if (act === 'lib-pick-cover') {
      const r = await window.gameshub.cmd('libPickCustomCover', el.dataset.id);
      if (r && r.ok && r.library) {
        state.games = r.library.games || state.games;
        state.platformSummary = r.library.platformSummary || state.platformSummary;
        await refreshLibMeta();
        showToast('Copertina personalizzata applicata!');
        render();
      } else if (r && !r.canceled && r.error) {
        showToast(r.error);
      }
    } else if (act === 'lib-open-shots-dir') {
      await window.gameshub.cmd('libOpenScreenshotsFolder', el.dataset.id);
    } else if (act === 'lib-clear-cover') {
      const r = await window.gameshub.cmd('libClearCustomCover', el.dataset.id);
      if (r && r.ok && r.library) {
        state.games = r.library.games || state.games;
        await refreshLibMeta();
        showToast('Copertina originale ripristinata');
        render();
      }
    } else if (act === 'lib-pick-save-dir') {
      const r = await window.gameshub.cmd('libPickSaveDir', el.dataset.id);
      if (r && r.ok && r.meta) {
        state.libMeta = { ...state.libMeta, ...r.meta };
        showToast('Cartella salvataggi collegata!');
        render();
      }
    } else if (act === 'lib-backup-now') {
      const g = getGame(el.dataset.id);
      const r = await window.gameshub.cmd('libBackupSaves', { gameId: el.dataset.id, title: g ? g.title : el.dataset.id });
      if (r && r.ok) {
        state.libMeta = { ...state.libMeta, ...r.meta };
        showToast(`Backup creato (${r.backup.files} file, ${r.backup.sizeKb} KB)!`);
        render();
      } else {
        showToast((r && r.error) || 'Errore backup');
      }
    } else if (act === 'lib-open-backup-dir') {
      await window.gameshub.cmd('libOpenBackupFolder', el.dataset.id);
    } else if (act === 'lib-shot-open') {
      state.shotModalIdx = Number(el.dataset.idx || 0);
      render();
    } else if (act === 'lib-shot-step') {
      const len = state.detailShots.items.length;
      if (len > 0 && state.shotModalIdx !== null) {
        state.shotModalIdx = (state.shotModalIdx + Number(el.dataset.delta || 1) + len) % len;
        render();
      }
    } else if (act === 'lib-shot-close') {
      state.shotModalIdx = null;
      render();
    } else if (act === 'quit-app') {
      window.gameshub.quitApp();
    } else if (!state.showGameDetail && window.GH_TABS[state.activeTab] && typeof window.GH_TABS[state.activeTab].onAction === 'function') {
      await window.GH_TABS[state.activeTab].onAction(act, el, getTabContext());
    }
  });

  // Top bar & modal bindings
  document.getElementById('logoHomeBtn').onclick = () => navigateToView('library');
  document.getElementById('openOverlayBtn').onclick = () => window.gameshub.toggleOverlay(true);
  document.getElementById('fullscreenBtn').onclick = () => window.gameshub.toggleFullscreen();
  const openSearchBtn = document.getElementById('openSearchBtn');
  if (openSearchBtn) openSearchBtn.onclick = () => { if (window.GH_GLOBAL_SEARCH) window.GH_GLOBAL_SEARCH.show(getTabContext()); };
  const topUpdateBadge = document.getElementById('topUpdateBadge');
  if (topUpdateBadge) topUpdateBadge.onclick = () => { state.appUpdateNotesOpen = true; navigateToView('settings'); };
  document.getElementById('hideTrayBtn').onclick = () => window.gameshub.hideMain();
  document.getElementById('closeModalBtn').onclick = closeAddModal;
  document.getElementById('cmCancelBtn').onclick = closeAddModal;
  document.getElementById('cmPickExe').onclick = async () => {
    const p = await window.gameshub.pickExeFile();
    if (p) {
      document.getElementById('cmExe').value = p;
      const t = document.getElementById('cmTitle');
      if (!t.value.trim()) t.value = p.split(/[\\/]/).pop().replace(/\.(exe|bat|cmd)$/i, '');
    }
  };
  document.getElementById('cmPickPoster').onclick = async () => {
    const p = await window.gameshub.pickImageFile();
    if (p) document.getElementById('cmPoster').value = p;
  };
  document.getElementById('cmSaveBtn').onclick = async () => {
    const title = document.getElementById('cmTitle').value.trim();
    const exe = document.getElementById('cmExe').value.trim();
    const posterPath = document.getElementById('cmPoster').value.trim() || null;
    const platform = document.getElementById('cmPlatform').value;
    if (!title || !exe) { showToast('Inserisci titolo ed eseguibile'); return; }
    const res = await window.gameshub.addCustomGame({ title, exe, posterPath, platform });
    if (res && res.ok) {
      state.games = res.library.games;
      state.platformSummary = res.library.platformSummary;
      closeAddModal();
      showToast(`${title} aggiunto alla libreria`);
      render();
    } else {
      showToast((res && res.error) || 'Errore salvataggio');
    }
  };

  // Embedded zero-flicker overlay host
  let embeddedOverlayOpen = false;
  function postToOverlay(msg) {
    const f = document.getElementById('embeddedOverlayFrame');
    if (f && f.contentWindow) f.contentWindow.postMessage(msg, '*');
  }

  window.gameshub.onEmbeddedOverlay(({ open, tab }) => {
    embeddedOverlayOpen = Boolean(open);
    const wrap = document.getElementById('embeddedOverlayWrap');
    if (wrap) {
      wrap.classList.toggle('opacity-100', embeddedOverlayOpen);
      wrap.classList.toggle('pointer-events-auto', embeddedOverlayOpen);
      wrap.classList.toggle('opacity-0', !embeddedOverlayOpen);
      wrap.classList.toggle('pointer-events-none', !embeddedOverlayOpen);
    }
    if (embeddedOverlayOpen) {
      if (tab) postToOverlay({ type: 'gh-tab', tab });
      if (state.telemetry) postToOverlay({ type: 'gh-telemetry', data: state.telemetry });
      postToOverlay({ type: 'gh-active-game', data: state.activeGame });
      postToOverlay({ type: 'gh-opened' });
    }
  });

  window.addEventListener('message', e => {
    if (e.data && e.data.type === 'gh-go-home') {
      navigateToView('library');
    }
  });

  // Keyboard navigation
  const TABS = ['library', 'store', 'cloud', 'social', 'gpu', 'settings'];
  document.addEventListener('keydown', e => {
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) {
      if (e.key === 'Escape') { e.target.blur(); closeAddModal(); }
      return;
    }
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'k') {
      e.preventDefault();
      if (window.GH_GLOBAL_SEARCH) window.GH_GLOBAL_SEARCH.show(getTabContext());
      return;
    }
    if (window.GH_GLOBAL_SEARCH && window.GH_GLOBAL_SEARCH.isOpen()) return;
    if (embeddedOverlayOpen) {
      if (k === 'escape') { e.preventDefault(); postToOverlay({ type: 'gh-gamepad', action: 'b' }); return; }
      if (k === 'g') { e.preventDefault(); window.gameshub.toggleOverlay(false); return; }
      if (k === 'q' || k === 'tab') { e.preventDefault(); postToOverlay({ type: 'gh-gamepad', action: 'lb' }); return; }
      if (k === 'e') { e.preventDefault(); postToOverlay({ type: 'gh-gamepad', action: 'rb' }); return; }
      const omap = { arrowright: 'right', arrowleft: 'left', arrowup: 'up', arrowdown: 'down', enter: 'a' };
      if (omap[k]) { e.preventDefault(); postToOverlay({ type: 'gh-gamepad', action: omap[k] }); return; }
      return;
    }
    if (k === 'f11') { e.preventDefault(); window.gameshub.toggleFullscreen(); }
    else if (k === 'g') { window.gameshub.toggleOverlay(); }
    else if (k === 'escape') {
      if (!document.getElementById('customModal').classList.contains('hidden')) closeAddModal();
      else if (state.showGameDetail) navigateToView('library');
      else if (window.GH_TABS[state.activeTab] && typeof window.GH_TABS[state.activeTab].onBack === 'function') {
        window.GH_TABS[state.activeTab].onBack(getTabContext());
      }
    } else if (k === 'q') {
      navigateToView(TABS[(TABS.indexOf(state.activeTab) - 1 + TABS.length) % TABS.length]);
    } else if (k === 'e') {
      navigateToView(TABS[(TABS.indexOf(state.activeTab) + 1) % TABS.length]);
    } else if (['arrowright', 'arrowleft', 'arrowup', 'arrowdown', 'enter'].includes(k)) {
      e.preventDefault();
      const map = { arrowright: 'right', arrowleft: 'left', arrowup: 'up', arrowdown: 'down', enter: 'a' };
      handleGamepadAction(map[k]);
    }
  });

  // Live IPC listeners
  window.gameshub.onCoversUpdated(updates => {
    for (const u of updates) {
      const idx = state.games.findIndex(g => g.id === u.id);
      if (idx >= 0) {
        state.games[idx] = {
          ...state.games[idx],
          posterUrl: u.posterUrl || state.games[idx].posterUrl,
          heroUrl: u.heroUrl || state.games[idx].heroUrl
        };
      }
    }
    render();
  });

  window.gameshub.onTelemetry(data => {
    state.telemetry = data;
    updateTopBar();
    if (embeddedOverlayOpen) postToOverlay({ type: 'gh-telemetry', data });
  });

  window.gameshub.onActiveGame(game => {
    state.activeGame = game;
    if (embeddedOverlayOpen) postToOverlay({ type: 'gh-active-game', data: game });
    if (state.activeTab === 'library') render();
  });

  function getGridColumnCount() {
    const cards = Array.from(document.querySelectorAll('.gh-lib-card'));
    if (cards.length < 2) return 1;
    const firstTop = cards[0].offsetTop;
    let cols = 1;
    for (let i = 1; i < cards.length; i++) {
      if (Math.abs(cards[i].offsetTop - firstTop) <= 8) cols++;
      else break;
    }
    return cols;
  }

  function handleGamepadAction(action) {
    if (embeddedOverlayOpen) {
      postToOverlay({ type: 'gh-gamepad', action });
      return;
    }
    if (['left', 'right', 'up', 'down', 'a', 'b', 'x', 'y', 'lb', 'rb'].includes(action)) setPadMode(true);
    if (['left', 'right', 'up', 'down'].includes(action)) uiSnd('tick');
    else if (action === 'a') uiSnd('confirm');
    else if (action === 'b') uiSnd('back');

    if (state.shotModalIdx !== null) {
      if (action === 'b') { state.shotModalIdx = null; render(); return; }
      if (action === 'left' || action === 'right') {
        const len = state.detailShots.items.length;
        if (len > 0) state.shotModalIdx = (state.shotModalIdx + (action === 'right' ? 1 : -1) + len) % len;
        render();
        return;
      }
      return;
    }
    if (state.diaryModalOpen && action === 'b') {
      state.diaryModalOpen = false;
      render();
      return;
    }

    const modal = document.getElementById('customModal');
    const modalOpen = modal && !modal.classList.contains('hidden');

    if (modalOpen) {
      if (action === 'b') { closeAddModal(); return; }
      modalNav.handleAction(action);
      return;
    }

    if (action === 'lb') {
      navigateToView(TABS[(TABS.indexOf(state.activeTab) - 1 + TABS.length) % TABS.length]);
      return;
    }
    if (action === 'rb') {
      navigateToView(TABS[(TABS.indexOf(state.activeTab) + 1) % TABS.length]);
      return;
    }

    // Focus on the side rail (Overlay button)
    if (railFocused) { handleRailAction(action); return; }

    // Library zones: hero <-> recent <-> tools (toolbar + filters) <-> grid
    if (state.activeTab === 'library' && !state.showGameDetail) {
      const list = getFilteredGames();
      const recent = getVisibleGames().slice(0, 4);
      const screenEl = document.getElementById('screenRoot');

      const enterLibTools = fromGrid => {
        const card = document.querySelector('.gh-lib-card.gh-kbd-focus');
        const refX = card ? card.getBoundingClientRect().left + card.offsetWidth / 2 : null;
        state.libZone = 'tools';
        libToolsNav.reset();
        render();
        if (fromGrid) libToolsNav.focusRow(-1, refX);
        else libToolsNav.focusRow(0, null);
      };

      if (!list.length && !recent.length) {
        if (action === 'b') { state.libraryFilter = 'Tutti'; state.libZone = 'hero'; render(); }
        else if (action === 'left' && screenNav.isAtRowStart()) enterRail();
        else if (['left', 'right', 'up', 'down', 'a'].includes(action)) screenNav.handleAction(action);
        return;
      }

      if (action === 'y') {
        const activePlatforms = [...new Set(getVisibleGames().map(g => g.platform))];
        const cycle = ['Tutti', 'Installati', ...activePlatforms];
        const nextIdx = (cycle.indexOf(state.libraryFilter) + 1) % cycle.length;
        state.libraryFilter = cycle[nextIdx];
        state.focusedIndex = 0;
        state.libZone = 'grid';
        showToast('Filtro: ' + state.libraryFilter);
        render();
        return;
      }

      if (state.libZone === 'hero') {
        const hero = getHeroGame();
        if (action === 'left' || action === 'right') {
          if (action === 'left' && state.heroBtnIdx === 0) { enterRail(); return; }
          state.heroBtnIdx = state.heroBtnIdx === 0 ? 1 : 0;
          render();
        } else if (action === 'down') {
          if (recent.length) {
            state.libZone = 'recent';
            state.recentIdx = Math.max(0, Math.min(recent.length - 1, state.recentIdx));
            state.selectedGameId = recent[state.recentIdx].id;
            render();
            const rEl = document.querySelectorAll('.gh-recent-card')[state.recentIdx];
            if (rEl) rEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          } else {
            enterLibTools(false);
          }
        } else if (action === 'a' && hero) {
          if (state.heroBtnIdx === 0) launchById(hero.id);
          else navigateToView('library', { showDetail: true, detailGameId: hero.id });
        } else if (action === 'x' && hero) {
          navigateToView('library', { showDetail: true, detailGameId: hero.id });
        } else if (action === 'b') {
          window.gameshub.hideMain();
        }
        return;
      }

      if (state.libZone === 'recent') {
        if (!recent.length) { state.libZone = 'hero'; render(); return; }
        state.recentIdx = Math.max(0, Math.min(recent.length - 1, state.recentIdx));
        if (action === 'left') {
          if (state.recentIdx === 0) { enterRail(); return; }
          state.recentIdx = Math.max(0, state.recentIdx - 1);
          state.selectedGameId = recent[state.recentIdx].id;
          render();
        } else if (action === 'right') {
          state.recentIdx = Math.min(recent.length - 1, state.recentIdx + 1);
          state.selectedGameId = recent[state.recentIdx].id;
          render();
        } else if (action === 'up') {
          state.libZone = 'hero';
          state.heroBtnIdx = 0;
          render();
          if (screenEl) screenEl.scrollTo({ top: 0, behavior: 'smooth' });
        } else if (action === 'down') {
          enterLibTools(false);
        } else if (action === 'a') {
          launchById(recent[state.recentIdx].id);
        } else if (action === 'x') {
          const g = recent[state.recentIdx];
          navigateToView('library', { showDetail: true, detailGameId: g.id });
        } else if (action === 'b') {
          state.libZone = 'hero';
          render();
          if (screenEl) screenEl.scrollTo({ top: 0, behavior: 'smooth' });
        }
        return;
      }

      if (state.libZone === 'tools') {
        const info = libToolsNav.getRowInfo();
        if (action === 'up') {
          if (info.row > 0) {
            libToolsNav.moveVertical(-1);
          } else if (recent.length) {
            state.libZone = 'recent';
            state.recentIdx = Math.max(0, Math.min(recent.length - 1, state.recentIdx));
            state.selectedGameId = recent[state.recentIdx].id;
            render();
            const rEl = document.querySelectorAll('.gh-recent-card')[state.recentIdx];
            if (rEl) rEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          } else {
            state.libZone = 'hero';
            state.heroBtnIdx = 0;
            render();
            if (screenEl) screenEl.scrollTo({ top: 0, behavior: 'smooth' });
          }
        } else if (action === 'down') {
          if (info.row >= 0 && info.row < info.rowCount - 1) {
            libToolsNav.moveVertical(1);
          } else if (list.length) {
            state.libZone = 'grid';
            state.focusedIndex = 0;
            state.selectedGameId = list[0].id;
            render();
            const fEl = document.querySelector('.gh-lib-card.gh-kbd-focus');
            if (fEl) fEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        } else if (action === 'left') {
          if (libToolsNav.isAtRowStart()) enterRail();
          else libToolsNav.moveHorizontal(-1);
        } else if (action === 'right') {
          libToolsNav.moveHorizontal(1);
        } else if (action === 'a') {
          libToolsNav.activate();
        } else if (action === 'b') {
          state.libZone = 'hero';
          render();
          if (screenEl) screenEl.scrollTo({ top: 0, behavior: 'smooth' });
        }
        return;
      }

      // grid zone
      if (!list.length) { enterLibTools(false); return; }
      if (state.focusedIndex < 0 || state.focusedIndex >= list.length) state.focusedIndex = 0;
      const cols = getGridColumnCount();

      if (action === 'right') {
        state.focusedIndex = Math.min(list.length - 1, state.focusedIndex + 1);
      } else if (action === 'left') {
        if (state.focusedIndex % cols === 0) { enterRail(); return; }
        state.focusedIndex = Math.max(0, state.focusedIndex - 1);
      } else if (action === 'down') {
        state.focusedIndex = Math.min(list.length - 1, state.focusedIndex + cols);
      } else if (action === 'up') {
        if (state.focusedIndex >= cols) {
          state.focusedIndex = Math.max(0, state.focusedIndex - cols);
        } else {
          enterLibTools(true);
          return;
        }
      } else if (action === 'a') {
        launchById(list[state.focusedIndex].id);
        return;
      } else if (action === 'x') {
        const g = list[state.focusedIndex];
        state.selectedGameId = g.id;
        navigateToView('library', { showDetail: true, detailGameId: g.id });
        return;
      } else if (action === 'b') {
        if (state.libraryFilter !== 'Tutti') {
          state.libraryFilter = 'Tutti';
          state.focusedIndex = 0;
          render();
        } else {
          state.libZone = 'hero';
          render();
          if (screenEl) screenEl.scrollTo({ top: 0, behavior: 'smooth' });
        }
        return;
      }

      state.selectedGameId = list[state.focusedIndex].id;
      render();
      const focusedEl = document.querySelector('.gh-lib-card.gh-kbd-focus');
      if (focusedEl) focusedEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    // Detail, Settings, GPU, Store, Social, and ALL future tabs (2D spatial row nav)
    if (action === 'b') {
      if (!state.showGameDetail && window.GH_TABS[state.activeTab] && typeof window.GH_TABS[state.activeTab].onBack === 'function') {
        if (window.GH_TABS[state.activeTab].onBack(getTabContext()) === true) return;
      }
      navigateToView('library');
      return;
    }
    if (action === 'left' && screenNav.isAtRowStart()) {
      enterRail();
      return;
    }
    screenNav.handleAction(action);
  }

  window.gameshub.onGamepadAction(({ action }) => handleGamepadAction(action));

  function updateClock() {
    document.getElementById('liveClock').textContent = new Date().toTimeString().slice(0, 5);
  }
  updateClock();
  setInterval(updateClock, 15000);

  // Boot
  async function boot() {
    const [lib, settings, tel, d3, drv, profs, meta, hud, companionInfo] = await Promise.all([
      window.gameshub.getLibrary(),
      window.gameshub.getSettings(),
      window.gameshub.getTelemetry(),
      window.gameshub.getGpu3D().catch(() => null),
      window.gameshub.checkDriverUpdate(false).catch(() => null),
      window.gameshub.getGameProfiles().catch(() => ({})),
      window.gameshub.cmd('libMetaGet').catch(() => null),
      window.gameshub.cmd('hudGetState').catch(() => null),
      window.gameshub.cmd('getCompanionInfo').catch(() => null)
    ]);
    state.games = lib.games || [];
    state.platformSummary = lib.platformSummary || [];
    state.activeGame = lib.activeGame || null;
    state.selectedGameId = state.games[0] ? state.games[0].id : null;
    state.settings = settings || state.settings;
    if (window.GH_UI_SOUNDS) window.GH_UI_SOUNDS.setEnabled(state.settings.uiSounds !== false);
    state.telemetry = tel || null;
    state.gpu3D = d3 || null;
    state.driverInfo = drv || null;
    state.gameProfiles = profs || {};
    if (meta) state.libMeta = meta;
    if (hud) state.hudState = hud;
    if (companionInfo) state.companionInfo = companionInfo;
    if (window.gameshub.onHudMode) window.gameshub.onHudMode(h => { if (h) { state.hudState = h; if (state.activeTab === 'settings') render(); } });
    render();
    if (state.settings && state.settings.onboardingDone === false && window.GH_ONBOARDING) {
      window.GH_ONBOARDING.open(getTabContext());
    }
    window.gameshub.cmd('appCheckUpdate', false).then(u => {
      if (u) {
        state.appUpdate = u;
        updateTopBar();
        if (state.activeTab === 'settings') render();
      }
    }).catch(() => {});
  }
  boot();
})();
