(function () {
  const api = window.gameshub;
  const P = window.GH_PLATFORMS;
  const TAB_ORDER = ['library', 'store', 'social', 'wishlist', 'cockpit', 'system'];
  const MOBILE_APP_VERSION = '0.7.0';
  const GITHUB_RELEASES_API = 'https://api.github.com/repos/thatsmil1/GamesHub/releases/latest';

  function cmpVer(a, b) {
    const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
      if ((pa[i] || 0) > (pb[i] || 0)) return 1;
      if ((pa[i] || 0) < (pb[i] || 0)) return -1;
    }
    return 0;
  }

  async function checkMobileUpdate(force = false) {
    try {
      if (!force && st.appUpdate && Date.now() - (st.appUpdateCheckedAt || 0) < 30 * 60 * 1000) return st.appUpdate;
      const r = await fetch(GITHUB_RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const rel = await r.json();
      const latestVersion = String(rel.tag_name || '').replace(/^v/i, '').trim() || MOBILE_APP_VERSION;
      const apk = (Array.isArray(rel.assets) ? rel.assets : []).find(x => x && /\.apk$/i.test(String(x.name || '')));
      st.appUpdate = {
        ok: true,
        currentVersion: MOBILE_APP_VERSION,
        latestVersion,
        updateAvailable: cmpVer(latestVersion, MOBILE_APP_VERSION) > 0,
        releaseName: String(rel.name || `v${latestVersion}`),
        releaseUrl: String(rel.html_url || 'https://github.com/thatsmil1/GamesHub/releases'),
        publishedAt: rel.published_at || null,
        notes: String(rel.body || '').trim(),
        apkUrl: apk ? String(apk.browser_download_url || '') : '',
        apkSizeMb: apk ? Math.round(((Number(apk.size) || 0) / (1024 * 1024)) * 10) / 10 : 0
      };
      st.appUpdateCheckedAt = Date.now();
      return st.appUpdate;
    } catch {
      const fallback = await api.cmd('appCheckUpdate', force).catch(() => null);
      if (fallback && fallback.ok) {
        st.appUpdate = {
          ...fallback,
          currentVersion: MOBILE_APP_VERSION,
          updateAvailable: cmpVer(fallback.latestVersion, MOBILE_APP_VERSION) > 0,
          apkUrl: fallback.androidAsset ? fallback.androidAsset.downloadUrl : '',
          apkSizeMb: fallback.androidAsset ? fallback.androidAsset.sizeMb : 0
        };
        st.appUpdateCheckedAt = Date.now();
      }
      return st.appUpdate;
    }
  }

  const st = {
    tab: 'library',
    lastTabDir: 'up', // right | left | up
    games: [],
    platformSummary: [],
    telemetry: null,
    peripherals: null,
    companion: null,
    gameProfiles: {},
    cloudStatus: null,
    libQuery: '',
    libFilter: 'Tutti',
    libDetail: null,
    hiddenGames: [],
    showHidden: false,
    storeSub: 'deals',
    storePlat: 'all',
    priceMin: '',
    priceMax: '',
    storeQuery: '',
    searchResults: null,
    feed: null,
    catalog: { platformId: null, items: [], page: 0, hasMore: false, loading: false, sort: 'popular', storeOnly: false },
    accounts: null,
    wishlist: { items: [], alerts: [], unreadCount: 0 },
    socialOverview: null,
    musicAccounts: null,
    spotifyStatus: null,
    spotifyDevices: [],
    spotifyPlayback: null,
    spotifySetupOpen: false,
    spotifyDraftId: '',
    spotifyBusy: false,
    musicSearchQuery: '',
    musicSearchPlat: 'spotify',
    socialFilter: 'all',
    socialRefreshing: false,
    detailItem: null,
    detailData: null,
    loadingDetail: false,
    chartTf: 'MAX',
    galleryIdx: null,
    redeemPlatform: 'steam',
    redeemCode: '',
    sleepArmed: false,
    offline: false,
    offlineAt: null,
    itemMap: new Map(),
    chartCtrl: null
  };

  const CACHE_KEY = 'gh_mobile_cache_v1';
  const rootEl = document.getElementById('mRoot');
  const tabBarEl = document.getElementById('mTabBar');
  const tabIndEl = document.getElementById('mTabIndicator');
  const headerEl = document.getElementById('mHeader');
  const toastEl = document.getElementById('mToast');

  let lastScrollTop = 0;
  let barHidden = false;
  let socialPollTimer = null;
  let draggingRange = false;
  let mediaCmdSeq = 0;
  let mediaIgnorePollUntil = 0;
  let lastNpThumbSrc = '';

  const esc = window.GH_ESC || (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const fmtPrice = (v, cur) => {
    const n = Number(v || 0);
    if (n <= 0) return 'GRATIS';
    return cur === 'USD' ? `$${n.toFixed(2)}` : `${n.toFixed(2).replace('.', ',')} €`;
  };
  const spDevIcon = type => {
    const t = String(type || '').toLowerCase();
    if (t.includes('phone') || t.includes('smartphone')) return '📱';
    if (t.includes('tv')) return '📺';
    if (t.includes('computer')) return '💻';
    if (t.includes('console') || t.includes('game')) return '🎮';
    return '🔊';
  };

  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('is-open');
    clearTimeout(window.__mToastTimer);
    window.__mToastTimer = setTimeout(() => toastEl.classList.remove('is-open'), 2600);
  }

  function setDockHidden(hidden) {
    barHidden = Boolean(hidden);
    if (tabBarEl) tabBarEl.classList.toggle('is-hidden', barHidden);
  }

  function resetScrollHard() {
    if (!rootEl) return;
    rootEl.classList.add('m-stop-scroll');
    rootEl.scrollTop = 0;
    lastScrollTop = 0;
    if (headerEl) headerEl.classList.remove('is-scrolled');
    setDockHidden(false);
    requestAnimationFrame(() => {
      rootEl.scrollTop = 0;
      requestAnimationFrame(() => {
        rootEl.classList.remove('m-stop-scroll');
      });
    });
  }

  // Dynamic floating bottom dock hide/show + header elevation
  if (rootEl) {
    rootEl.addEventListener('scroll', () => {
      if (rootEl.classList.contains('m-stop-scroll')) return;
      const stTop = rootEl.scrollTop;
      const maxScroll = Math.max(0, rootEl.scrollHeight - rootEl.clientHeight);
      if (headerEl) headerEl.classList.toggle('is-scrolled', stTop > 12);

      const delta = stTop - lastScrollTop;
      if (stTop <= 42 || stTop >= maxScroll - 24) {
        setDockHidden(false);
      } else if (delta > 10 && !draggingRange) {
        setDockHidden(true);
      } else if (delta < -6) {
        setDockHidden(false);
      }
      lastScrollTop = stTop;
    }, { passive: true });

    // Smooth horizontal swipe between the 6 tabs (guards against carousels, sliders, inputs & charts)
    let swX = 0, swY = 0, swValid = false;
    rootEl.addEventListener('touchstart', e => {
      if (e.touches.length !== 1 || st.galleryIdx !== null) { swValid = false; return; }
      const tgt = e.target;
      if (tgt.closest('input, select, textarea, canvas, .overflow-x-auto')) { swValid = false; return; }
      swX = e.touches[0].clientX;
      swY = e.touches[0].clientY;
      swValid = true;
    }, { passive: true });
    rootEl.addEventListener('touchend', e => {
      if (!swValid || !e.changedTouches.length) return;
      swValid = false;
      const dx = e.changedTouches[0].clientX - swX;
      const dy = e.changedTouches[0].clientY - swY;
      if (Math.abs(dx) >= 68 && Math.abs(dx) > Math.abs(dy) * 1.65) {
        const curIdx = TAB_ORDER.indexOf(st.tab);
        const nextIdx = dx < 0 ? curIdx + 1 : curIdx - 1;
        if (nextIdx >= 0 && nextIdx < TAB_ORDER.length) {
          switchTab(TAB_ORDER[nextIdx]);
        }
      }
    }, { passive: true });
  }

  function saveOfflineCache() {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({
        updatedAt: new Date().toISOString(),
        games: st.games,
        platformSummary: st.platformSummary,
        feed: st.feed,
        wishlist: st.wishlist,
        accounts: st.accounts,
        companion: st.companion,
        gameProfiles: st.gameProfiles,
        socialOverview: st.socialOverview,
        musicAccounts: st.musicAccounts,
        cloudStatus: st.cloudStatus
      }));
    } catch {}
  }

  function loadOfflineCache() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }

  function destroyChart() {
    if (st.chartCtrl) { try { st.chartCtrl.destroy(); } catch {} st.chartCtrl = null; }
  }

  function updatePadHeader(pad) {
    const box = document.getElementById('mTopPad');
    const ic = document.getElementById('mTopPadIcon');
    const lbl = document.getElementById('mTopPadLbl');
    if (!box || !ic || !lbl) return;
    if (pad && pad.connected) {
      box.className = 'flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-950/65 border border-emerald-400/55 text-xs font-mono text-emerald-100 max-w-[175px]';
      ic.textContent = '✓';
      ic.className = 'font-black text-emerald-400 shrink-0';
      lbl.textContent = pad.controllerName || pad.batteryLabel || 'Controller';
    } else {
      box.className = 'flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-950/60 border border-violet-400/25 text-xs font-mono text-white/65 max-w-[175px]';
      ic.textContent = '✕';
      ic.className = 'font-black text-rose-400 shrink-0';
      lbl.textContent = 'Pad';
    }
  }

  function updateHeader() {
    const idx = Math.max(0, TAB_ORDER.indexOf(st.tab));
    if (tabIndEl) tabIndEl.style.transform = `translate3d(${idx * 100}%, 0, 0)`;
    document.querySelectorAll('.m-nav-btn').forEach(b => {
      b.classList.toggle('is-active', b.dataset.mtab === st.tab);
    });
    updatePadHeader(st.telemetry && st.telemetry.pad);
    if (st.companion?.httpsTailscaleUrl || st.companion?.tailscaleUrl) {
      const dEl = document.getElementById('mDeskUrl');
      if (dEl) dEl.textContent = st.companion.httpsTailscaleUrl || st.companion.tailscaleUrl;
    }
  }

  // Zero-jank telemetry patch (updates numbers directly without replacing DOM!)
  function patchLiveTelemetry(t) {
    if (!t) return;
    st.telemetry = t;
    const gpu = t.gpu || {};
    const cpu = t.cpu || {};
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    updatePadHeader(t.pad);
    set('mGpuTemp', `${gpu.tempEdgeC ?? '--'}°C`);
    set('mGpuSub', `${gpu.usagePct ?? 0}% · ${gpu.tbpW ?? '--'}W`);
    set('mCpuTemp', cpu.tempC !== null && cpu.tempC !== undefined ? `${Math.round(cpu.tempC)}°C` : '--°C');
    set('mCpuSub', `${cpu.loadPct ?? t.cpuUsage ?? 0}% · RAM ${t.ramPercent ?? '--'}%`);
  }

  function getDisplayNowPlaying() {
    const spActive = st.spotifyDevices.find(d => d.isActive);
    if (spActive && !spActive.isLocalPc && st.spotifyPlayback?.active) {
      return {
        active: true,
        title: st.spotifyPlayback.title,
        artist: st.spotifyPlayback.artist,
        album: st.spotifyPlayback.album,
        app: st.spotifyPlayback.app || `Spotify · ${spActive.name}`,
        playing: Boolean(st.spotifyPlayback.isPlaying),
        thumbnail: st.spotifyPlayback.thumbnail || null,
        isRemote: true
      };
    }
    return st.socialOverview?.nowPlaying || { active: false };
  }

  function renderLibrary() {
    if (st.libDetail) {
      const g = st.libDetail;
      const p = st.gameProfiles[g.id] || {};
      const tBtn = (key, lbl, val) => `<button data-act="m-prof-tog" data-id="${esc(g.id)}" data-key="${key}" class="m-tap-btn py-2.5 px-3 border text-xs uppercase ${val === true ? 'border-emerald-400/70 bg-emerald-950/55 text-emerald-200' : (val === false ? 'border-rose-400/55 bg-rose-950/45 text-rose-200' : 'border-violet-400/25 bg-violet-950/35 text-white/80')}">${lbl}: ${val === true ? 'ON' : (val === false ? 'OFF' : 'AUTO')}</button>`;
      return `
        <div class="space-y-4">
          <button data-act="m-lib-back" class="gh-btn-tactical m-tap-btn px-4 text-sm uppercase">← Libreria</button>
          <div class="m-card overflow-hidden">
            <div class="relative aspect-video bg-black">
              ${g.heroUrl || g.posterUrl ? `<img src="${esc(g.heroUrl || g.posterUrl)}" class="w-full h-full object-cover" />` : ''}
              <div class="absolute inset-0 bg-gradient-to-t from-[#090612] via-transparent to-transparent"></div>
              <div class="absolute bottom-3 left-4 right-4">
                <div class="text-xl font-black uppercase leading-tight">${esc(g.title)}</div>
                <div class="text-xs font-mono m-sub mt-0.5">${esc(g.platform)} ${g.sizeGb ? '· ' + g.sizeGb + ' GB' : ''}</div>
              </div>
            </div>
            <div class="p-4 space-y-2.5">
              <button data-act="m-launch" data-id="${esc(g.id)}" class="gh-btn-primary m-tap-btn w-full text-sm">▶ Gioca sul PC</button>
              <button data-act="m-lib-to-store" data-id="${esc(g.id)}" class="gh-btn-tactical m-tap-btn w-full text-xs uppercase text-violet-100">Prezzi, Recensioni &amp; Galleria →</button>
              <button data-act="m-lib-toggle-hidden" data-id="${esc(g.id)}" class="gh-btn-tactical m-tap-btn w-full text-xs uppercase ${st.hiddenGames.includes(g.id) ? 'border-emerald-400/60 text-emerald-200' : 'border-amber-400/45 text-amber-200'}">${st.hiddenGames.includes(g.id) ? 'Mostra in libreria' : 'Nascondi dalla libreria'}</button>
            </div>
          </div>
          <div class="m-card p-4 space-y-3">
            <div class="text-sm font-black uppercase"><span class="gh-slash">///</span>Profilo GPU</div>
            <div class="grid grid-cols-2 gap-2.5">
              ${tBtn('fsr4', 'FSR 4', p.fsr4)}
              ${tBtn('fsrFg', 'FSR FG', p.fsrFg)}
              ${tBtn('afmf2', 'AFMF 2', p.afmf2)}
              ${tBtn('antiLag', 'Anti-Lag', p.antiLag)}
            </div>
          </div>
        </div>
      `;
    }

    const hiddenSet = new Set(st.hiddenGames || []);
    const visibleGames = st.showHidden ? st.games : st.games.filter(g => !hiddenSet.has(g.id));
    const hiddenCount = st.games.filter(g => hiddenSet.has(g.id)).length;
    const hero = visibleGames[0];
    const recent = visibleGames.slice(0, 4);
    const filtered = visibleGames.filter(g => {
      const okF = st.libFilter === 'Tutti' || g.platform === st.libFilter;
      const q = st.libQuery.trim().toLowerCase();
      return okF && (!q || g.title.toLowerCase().includes(q));
    });

    return `
      <div class="space-y-4">
        ${hero ? `
          <div class="relative rounded-2xl overflow-hidden border border-violet-400/35 min-h-[188px] flex flex-col justify-end p-4 shadow-xl">
            ${hero.heroUrl || hero.posterUrl ? `<img src="${esc(hero.heroUrl || hero.posterUrl)}" class="absolute inset-0 w-full h-full object-cover opacity-80" />` : ''}
            <div class="absolute inset-0 bg-gradient-to-t from-[#06040b] via-[#090614]/55 to-transparent"></div>
            <div class="relative z-10 space-y-3">
              <div class="text-2xl font-black uppercase leading-none drop-shadow">${esc(hero.title)}</div>
              <div class="flex gap-2.5">
                <button data-act="m-launch" data-id="${esc(hero.id)}" class="gh-btn-primary m-tap-btn px-6 text-sm">▶ Gioca</button>
                <button data-act="m-lib-open" data-id="${esc(hero.id)}" class="gh-btn-tactical m-tap-btn px-5 text-sm uppercase">Scheda</button>
              </div>
            </div>
          </div>
        ` : ''}

        <div class="space-y-2.5">
          <div class="text-sm font-black uppercase tracking-wide"><span class="gh-slash">///</span>Recenti</div>
          <div class="flex gap-3 overflow-x-auto gh-scrollbar pb-1">
            ${recent.map(g => `
              <button data-act="m-lib-open" data-id="${esc(g.id)}" class="w-40 shrink-0 m-card overflow-hidden text-left">
                <div class="h-24 bg-black/50">${g.heroUrl || g.posterUrl ? `<img src="${esc(g.heroUrl || g.posterUrl)}" class="w-full h-full object-cover" />` : ''}</div>
                <div class="p-2.5 text-xs font-black uppercase truncate">${esc(g.title)}</div>
              </button>
            `).join('')}
          </div>
        </div>

        <section class="m-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div class="text-sm font-black uppercase tracking-wide"><span class="gh-slash">///</span>Cloud &amp; Streaming</div>
            <span class="text-xs font-mono text-emerald-300 font-bold">MOBILE</span>
          </div>
          <div class="space-y-2.5">
            ${(() => {
              const svcs = (st.cloudStatus && Array.isArray(st.cloudStatus.services) && st.cloudStatus.services.length)
                ? st.cloudStatus.services
                : [
                    { id: 'geforcenow', name: 'NVIDIA GeForce NOW', short: 'GFN', accent: '#76B900', bg: 'rgba(118,185,0,0.14)', border: 'rgba(118,185,0,0.45)', mobileUrl: 'https://play.geforcenow.com/', statusLabel: 'CLOUD' },
                    { id: 'steamlink', name: 'Steam Link', short: 'SL', accent: '#66C0F4', bg: 'rgba(102,192,244,0.14)', border: 'rgba(102,192,244,0.45)', mobileUrl: 'https://play.google.com/store/apps/details?id=com.valvesoftware.steamlink', statusLabel: 'REMOTE' },
                    { id: 'xcloud', name: 'Xbox Cloud Gaming', short: 'XCL', accent: '#22C55E', bg: 'rgba(34,197,94,0.14)', border: 'rgba(34,197,94,0.45)', mobileUrl: 'https://www.xbox.com/it-IT/play', statusLabel: 'CLOUD' },
                    { id: 'psremote', name: 'PlayStation Remote Play', short: 'PS', accent: '#3B82F6', bg: 'rgba(59,130,246,0.14)', border: 'rgba(59,130,246,0.45)', mobileUrl: 'https://play.google.com/store/apps/details?id=com.playstation.remoteplay', statusLabel: 'REMOTE' }
                  ];
              return svcs.map(s => {
                const subLbl = s.id === 'steamlink'
                  ? 'App Android / Remote Play'
                  : (s.id === 'psremote' ? 'App ufficiale Sony PS5 / PS4' : 'Apri subito sul telefono');
                return `<a href="${esc(s.mobileUrl || s.webUrl)}" target="_blank" rel="noopener" class="w-full min-h-[54px] px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-3 text-left no-underline" style="border-color:${s.border}; background:${s.bg};">
                  <span class="flex items-center gap-3 min-w-0">
                    <span class="w-10 h-10 rounded-xl flex items-center justify-center font-black text-xs border shrink-0" style="color:${s.accent}; border-color:${s.border}; background:rgba(8,5,16,0.65);">${esc(s.short)}</span>
                    <span class="min-w-0"><span class="block text-sm font-black uppercase text-white truncate">${esc(s.name)}</span><span class="block text-xs font-mono m-sub">${esc(subLbl)}</span></span>
                  </span>
                  <span class="text-xs font-mono font-bold shrink-0" style="color:${s.accent};">APRI ↗</span>
                </a>`;
              }).join('');
            })()}
          </div>
          ${st.cloudStatus?.host?.lanIp || st.cloudStatus?.host?.tailscaleIp ? `
            <div class="flex flex-wrap gap-2 pt-1 text-xs font-mono">
              ${st.cloudStatus.host.lanIp ? `<button data-act="m-copy-url" data-url="${esc(st.cloudStatus.host.lanIp)}" class="px-3 py-1.5 rounded-xl border border-sky-400/40 bg-sky-950/35 text-sky-200 font-bold">LAN: ${esc(st.cloudStatus.host.lanIp)}</button>` : ''}
              ${st.cloudStatus.host.tailscaleIp ? `<button data-act="m-copy-url" data-url="${esc(st.cloudStatus.host.tailscaleIp)}" class="px-3 py-1.5 rounded-xl border border-violet-400/40 bg-violet-950/35 text-violet-200 font-bold">Tailscale: ${esc(st.cloudStatus.host.tailscaleIp)}</button>` : ''}
            </div>
          ` : ''}
        </section>

        <div class="space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div class="text-sm font-black uppercase tracking-wide"><span class="gh-slash">///</span>Libreria [${filtered.length}]</div>
            ${hiddenCount > 0 ? `<button data-act="m-toggle-hidden" class="px-3 py-1 rounded-xl border text-xs font-mono font-bold ${st.showHidden ? 'border-amber-400/70 bg-amber-950/55 text-amber-200' : 'border-violet-400/30 bg-black/45 text-white/75'}">${st.showHidden ? 'Nascondi (' + hiddenCount + ')' : 'Nascosti (' + hiddenCount + ')'}</button>` : ''}
          </div>
          <input id="mLibSearch" type="text" value="${esc(st.libQuery)}" placeholder="Cerca gioco..." class="m-input w-full px-3.5 bg-violet-950/40 border border-violet-400/30 font-mono text-white placeholder:text-white/55" />
          <div class="grid grid-cols-2 gap-3">
            ${filtered.map(g => `
              <button data-act="m-lib-open" data-id="${esc(g.id)}" class="m-card overflow-hidden text-left flex flex-col">
                <div class="aspect-[2/3] w-full bg-black/50 relative">
                  ${g.posterUrl || g.heroUrl ? `<img src="${esc(g.posterUrl || g.heroUrl)}" class="w-full h-full object-cover" loading="lazy" />` : ''}
                  ${P.platformBadge(g.platform, 'absolute top-2 left-2 w-7 h-7', 14)}
                </div>
                <div class="p-3">
                  <div class="text-xs font-black uppercase leading-snug line-clamp-2">${esc(g.title)}</div>
                  <div class="text-xs font-mono m-sub mt-0.5">${g.hours > 0 ? g.hours + 'h' : (g.sizeGb ? g.sizeGb + ' GB' : 'OK')}</div>
                </div>
              </button>
            `).join('')}
          </div>
        </div>
      </div>
    `;
  }

  function mCard(item) {
    st.itemMap.set(item.id, item);
    const wl = st.wishlist.items.some(w => w.id === (item.steamAppId ? 'steam:' + item.steamAppId : item.id));
    return `
      <div class="m-card overflow-hidden flex flex-col">
        <button data-act="m-store-detail" data-id="${esc(item.id)}" class="relative aspect-video bg-black/60 w-full block">
          ${item.imageUrl ? `<img src="${esc(item.imageUrl)}" class="w-full h-full object-cover" loading="lazy" />` : ''}
          ${P.platformBadge(item.platform, 'absolute top-2 left-2 w-7 h-7', 13)}
          ${item.discountPct > 0 ? `<span class="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-violet-500 text-xs font-mono font-black">-${item.discountPct}%</span>` : (item.isFree ? `<span class="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-emerald-500 text-black text-xs font-black">GRATIS</span>` : '')}
        </button>
        <div class="p-3 flex-1 flex flex-col justify-between gap-2.5">
          <button data-act="m-store-detail" data-id="${esc(item.id)}" class="text-left">
            <div class="text-xs font-black uppercase leading-snug line-clamp-2">${esc(item.title)}</div>
            <div class="text-xs font-mono m-sub mt-0.5">${esc(item.storeName || item.platform)}</div>
          </button>
          <div class="flex items-center justify-between gap-2">
            <span class="text-base font-mono font-black ${item.isFree ? 'text-emerald-300' : 'text-white'}">${fmtPrice(item.price, item.currency)}</span>
            <button data-act="m-wl-tog" data-id="${esc(item.id)}" class="w-10 h-10 rounded-xl border text-base font-black ${wl ? 'border-rose-400 bg-rose-950/60 text-rose-300' : 'border-violet-400/30 text-white/75'}">${wl ? '♥' : '♡'}</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderStoreDetail() {
    const item = st.detailItem;
    const d = st.detailData;
    const sd = d?.steamDetails;
    const ph = d?.priceHistory;
    const rev = d?.reviews || { summary: null, reviews: [] };
    const imgs = sd?.screenshots || [];
    const news = d?.news || [];

    return `
      <div class="space-y-4">
        <button data-act="m-detail-back" class="gh-btn-tactical m-tap-btn px-4 text-sm uppercase">← Torna</button>
        <div class="m-card overflow-hidden">
          <div class="relative aspect-video bg-black">
            ${sd?.heroUrl || item.imageUrl ? `<img src="${esc(sd?.heroUrl || item.imageUrl)}" class="w-full h-full object-cover" />` : ''}
            <div class="absolute inset-0 bg-gradient-to-t from-[#080510] via-transparent to-transparent"></div>
            <div class="absolute bottom-3 left-3.5 right-3.5">
              <div class="text-xl font-black uppercase leading-tight">${esc(sd?.name || item.title)}</div>
              <div class="flex flex-wrap gap-1.5 mt-1.5 text-xs font-mono">
                ${rev.summary ? `<span class="px-2 py-0.5 rounded-md bg-emerald-950/85 border border-emerald-400/55 text-emerald-200 font-bold">★ ${rev.summary.percentPositive}%</span>` : ''}
                ${sd?.metacriticScore ? `<span class="px-2 py-0.5 rounded-md bg-amber-950/85 border border-amber-400/55 text-amber-200 font-bold">MC ${sd.metacriticScore}</span>` : ''}
                ${d?.currentPlayers > 0 ? `<span class="px-2 py-0.5 rounded-md bg-black/75 text-emerald-200">● ${d.currentPlayers.toLocaleString('it-IT')}</span>` : ''}
              </div>
            </div>
          </div>
          <div class="p-3.5 flex gap-2.5">
            <button data-act="m-buy" data-url="${esc(item.url || '')}" class="gh-btn-primary m-tap-btn flex-1 text-sm">${fmtPrice(ph ? ph.currentPrice : item.price, ph ? ph.currency : item.currency)} · Apri</button>
            <button data-act="m-wl-tog-det" class="gh-btn-tactical m-tap-btn px-4 text-base">♥</button>
          </div>
        </div>

        ${st.loadingDetail ? `<div class="m-card p-6 text-center text-sm font-mono text-violet-200 animate-pulse">Caricamento...</div>` : `
          <div class="m-card p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <div class="text-sm font-black uppercase"><span class="gh-slash">///</span>Prezzi</div>
                ${ph?.isPartialHistory
                  ? `<span class="px-1.5 py-0.5 rounded bg-amber-950/65 border border-amber-400/55 text-amber-200 text-[10px] font-mono font-black uppercase">Parziale</span>`
                  : (ph?.hasItadHistory ? `<span class="px-1.5 py-0.5 rounded bg-emerald-950/65 border border-emerald-400/55 text-emerald-200 text-[10px] font-mono font-black uppercase">ITAD</span>` : '')}
              </div>
              <div class="flex gap-1">${['1D','1W','1M','YTD','MAX'].map(tf => `<button data-act="m-tf" data-tf="${tf}" class="px-2 py-1 rounded-lg text-xs font-mono font-bold border ${st.chartTf === tf ? 'border-violet-400 bg-violet-500/35 text-white' : 'border-white/20 text-white/70'}">${tf}</button>`).join('')}</div>
            </div>
            <div id="mChartReadout" class="text-xs font-mono text-violet-200/90">${ph ? esc(ph.sourceLabel) : 'In attesa dati'}</div>
            <div id="mPriceChart" class="w-full h-52 rounded-xl overflow-hidden border border-violet-400/25"></div>
            ${ph ? `
              <div class="grid grid-cols-3 gap-2 text-xs font-mono">
                <div class="rounded-lg p-2 bg-black/45 border border-white/10">
                  <div class="text-[10px] m-sub">ATTUALE</div>
                  <div class="text-emerald-300 font-black">${fmtPrice(ph.currentPrice, ph.currency)}</div>
                </div>
                <div class="rounded-lg p-2 bg-black/45 border border-white/10">
                  <div class="text-[10px] m-sub">LISTINO</div>
                  <div class="text-white font-black">${fmtPrice(ph.regularPrice, ph.currency)}</div>
                </div>
                ${ph.currency === 'EUR' && !ph.hasItadHistory && ph.cheapSharkLowUsd ? `
                  <div class="rounded-lg p-2 bg-black/45 border border-amber-400/35">
                    <div class="text-[10px] text-amber-300">MIN (USD RIF.)</div>
                    <div class="text-amber-200 font-black">${fmtPrice(ph.cheapSharkLowUsd.price, 'USD')}</div>
                  </div>
                ` : `
                  <div class="rounded-lg p-2 bg-black/45 border border-amber-400/30">
                    <div class="text-[10px] text-amber-300">${ph.hasItadHistory ? 'MIN. STORICO' : 'MIN. LOCALE'}</div>
                    <div class="text-amber-200 font-black">${fmtPrice(ph.allTimeLow, ph.currency)}</div>
                  </div>
                `}
              </div>
              ${ph.isPartialHistory ? `<div class="rounded-lg px-2.5 py-2 bg-amber-950/35 border border-amber-400/35 text-[11px] font-mono text-amber-100/90">${ph.hasItadKey ? 'Storico parziale: nessun dato ITAD nella valuta corrente (tratti tratteggiati = dati mancanti).' : 'Storico parziale: configura la chiave gratuita IsThereAnyDeal in Negozi → Account & API sul PC per lo storico completo.'}${ph.currency === 'EUR' && ph.cheapSharkLowUsd ? ` Rif. CheapShark: ${fmtPrice(ph.cheapSharkLowUsd.price, 'USD')} USD (fuori serie €).` : ''}</div>` : ''}
            ` : ''}
          </div>

          ${imgs.length ? `
            <div class="m-card p-4 space-y-2.5">
              <div class="flex items-center justify-between text-sm"><span class="font-black uppercase"><span class="gh-slash">///</span>Galleria</span><span class="font-mono text-violet-200">Immagini: ${imgs.length}</span></div>
              <div class="flex gap-2.5 overflow-x-auto gh-scrollbar pb-1">
                ${imgs.map((s, i) => `<button data-act="m-gal-open" data-idx="${i}" class="w-48 aspect-video shrink-0 rounded-xl overflow-hidden border border-violet-400/30"><img src="${esc(s.thumb)}" class="w-full h-full object-cover" /></button>`).join('')}
              </div>
            </div>
          ` : ''}

          <div class="m-card p-4 space-y-2.5 text-sm">
            <div class="font-black uppercase"><span class="gh-slash">///</span>Recensioni</div>
            ${rev.reviews.slice(0, 4).map(r => `
              <div class="rounded-xl p-3 bg-black/45 border ${r.votedUp ? 'border-emerald-400/35' : 'border-rose-400/35'} space-y-1">
                <div class="text-xs font-mono ${r.votedUp ? 'text-emerald-300' : 'text-rose-300'} font-bold">${r.votedUp ? '👍' : '👎'} ${esc(r.sourceName)}</div>
                <div class="text-xs text-white/85 leading-relaxed line-clamp-4">${esc(r.text)}</div>
              </div>
            `).join('') || `<div class="text-xs font-mono m-sub">Nessuna recensione disponibile.</div>`}
          </div>

          ${news.length ? `
            <div class="m-card p-4 space-y-2.5 text-sm">
              <div class="font-black uppercase"><span class="gh-slash">///</span>Community &amp; News</div>
              ${news.slice(0, 4).map(n => `<div class="rounded-xl p-3 bg-black/45 border border-violet-400/25"><div class="text-sm font-bold text-white">${esc(n.title)}</div><div class="text-xs m-sub line-clamp-3 mt-1">${esc(n.excerpt)}</div></div>`).join('')}
            </div>
          ` : ''}
        `}

        ${st.galleryIdx !== null && imgs[st.galleryIdx] ? `
          <div class="fixed inset-0 z-50 bg-black/95 flex flex-col items-center justify-center p-4 gap-4">
            <div class="w-full flex justify-between items-center text-sm font-mono text-violet-100">
              <span>Immagine ${st.galleryIdx + 1} / ${imgs.length}</span>
              <button data-act="m-gal-close" class="w-11 h-11 rounded-xl border border-rose-400/70 bg-rose-950/70 text-rose-100 font-black text-lg">✕</button>
            </div>
            <img src="${esc(imgs[st.galleryIdx].full)}" class="max-h-[70vh] w-auto max-w-full object-contain rounded-xl" />
            <div class="flex gap-4">
              <button data-act="m-gal-step" data-d="-1" class="gh-btn-tactical m-tap-btn px-7 text-lg">←</button>
              <button data-act="m-gal-step" data-d="1" class="gh-btn-tactical m-tap-btn px-7 text-lg">→</button>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderStore() {
    if (st.detailItem) return renderStoreDetail();
    const sBtn = (id, lbl) => `<button data-act="m-store-sub" data-sub="${id}" class="m-tap-btn px-3.5 border text-xs uppercase shrink-0 ${st.storeSub === id ? 'border-violet-400 bg-violet-500/35 text-white' : 'border-violet-400/25 text-white/75'}">${lbl}</button>`;
    const subNav = `<div class="flex gap-2 overflow-x-auto gh-scrollbar pb-0.5">${sBtn('deals', 'Offerte')}${sBtn('upcoming', 'Uscite')}${sBtn('accounts', 'Account')}${sBtn('redeem', 'Riscatta')}</div>`;

    if (st.storeSub === 'accounts') {
      const plats = st.accounts?.platforms || [];
      return `<div class="space-y-3.5">${subNav}<div class="space-y-2.5">${plats.map(p => `
        <div class="m-card p-3.5 flex items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            ${P.platformBadge(p.brandKey, 'w-10 h-10', 18)}
            <div class="min-w-0"><div class="text-sm font-black uppercase truncate">${esc(p.name)}</div><div class="text-xs font-mono m-sub truncate">${esc(p.label || (p.linked ? 'Collegato' : 'Non collegato'))}</div></div>
          </div>
          ${p.linked ? `<button data-act="m-unlink" data-plat="${p.id}" class="w-10 h-10 rounded-xl border border-rose-400/60 bg-rose-950/60 text-rose-200 font-black">✕</button>` : `<span class="text-xs font-mono m-sub">OFF</span>`}
        </div>
      `).join('')}</div></div>`;
    }

    if (st.storeSub === 'redeem') {
      return `<div class="space-y-3.5">${subNav}<div class="m-card p-4 space-y-3.5 text-sm">
        <div class="font-black uppercase"><span class="gh-slash">///</span>Riscatta Codice</div>
        <select id="mRedeemPlat" class="m-input w-full px-3 bg-[#0E091A] border border-violet-400/35 text-white">
          ${(st.accounts?.platforms || []).map(p => `<option value="${p.id}" ${st.redeemPlatform === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
        </select>
        <input id="mRedeemCode" type="text" value="${esc(st.redeemCode)}" placeholder="XXXXX-XXXXX-XXXXX" class="m-input w-full px-3.5 bg-black/55 border border-violet-400/45 font-mono text-white uppercase" />
        <button data-act="m-redeem-go" class="gh-btn-primary m-tap-btn w-full text-sm">Riscatta nel Browser PC</button>
      </div></div>`;
    }

    if (st.storeSub === 'upcoming') {
      const up = (st.feed?.upcoming || []).filter(i => st.storePlat === 'all' || i.platformId === st.storePlat);
      return `<div class="space-y-3.5">${subNav}<div class="grid grid-cols-2 gap-3">${up.map(mCard).join('')}</div></div>`;
    }

    const freebies = st.feed?.freebies || [];
    const base = st.searchResults !== null ? st.searchResults : (st.feed?.deals || []);
    const deals = base.filter(item => {
      if (st.storePlat !== 'all' && item.platformId !== st.storePlat) return false;
      const p = Number(item.price || 0);
      if (st.priceMin !== '' && p < Number(st.priceMin)) return false;
      if (st.priceMax !== '' && p > Number(st.priceMax)) return false;
      return true;
    });

    return `
      <div class="space-y-3.5">
        ${subNav}
        <div class="flex gap-2 overflow-x-auto gh-scrollbar py-0.5">
          <button data-act="m-plat" data-plat="all" class="m-tap-btn px-3.5 border text-xs uppercase shrink-0 ${st.storePlat === 'all' ? 'border-violet-400 bg-violet-500/30 text-white' : 'border-violet-400/25 text-white/75'}">Tutti</button>
          ${(st.accounts?.platforms || []).map(p => `<button data-act="m-plat" data-plat="${p.id}" class="w-11 h-11 rounded-xl border inline-flex items-center justify-center shrink-0 ${st.storePlat === p.id ? 'border-violet-400 bg-violet-500/35' : 'border-violet-400/25 bg-black/45'}">${P.platformLogoSvg(p.brandKey, 18)}</button>`).join('')}
        </div>
        <div class="flex gap-2">
          <input id="mStoreSearch" type="text" value="${esc(st.storeQuery)}" placeholder="Cerca nei negozi..." class="m-input flex-1 px-3.5 bg-violet-950/40 border border-violet-400/30 font-mono text-white placeholder:text-white/55" />
          <button data-act="m-store-search" class="gh-btn-tactical m-tap-btn px-4 text-sm">Cerca</button>
        </div>
        <div class="m-card p-3 flex items-center gap-2.5 text-xs font-mono">
          <span class="text-violet-200 font-bold text-sm">€</span>
          <input id="mPriceMin" type="number" placeholder="Min" value="${esc(st.priceMin)}" class="w-16 h-10 px-2 rounded-lg bg-black/55 border border-violet-400/30 text-white text-center text-sm" />
          <input id="mPriceMaxR" type="range" min="0" max="100" value="${st.priceMax !== '' ? Math.min(100, Number(st.priceMax)) : 100}" class="flex-1 accent-violet-400" />
          <input id="mPriceMax" type="number" placeholder="Max" value="${esc(st.priceMax)}" class="w-16 h-10 px-2 rounded-lg bg-black/55 border border-violet-400/30 text-white text-center text-sm" />
        </div>
        ${freebies.length && st.searchResults === null ? `<div class="space-y-2"><div class="text-sm font-black uppercase text-emerald-300"><span class="gh-slash">///</span>Gratis Epic</div><div class="grid grid-cols-1 gap-2.5">${freebies.map(mCard).join('')}</div></div>` : ''}
        <div class="space-y-2">
          <div class="text-sm font-black uppercase"><span class="gh-slash">///</span>Offerte [${deals.length}]</div>
          <div class="grid grid-cols-2 gap-3">${deals.slice(0, 24).map(mCard).join('')}</div>
        </div>
        ${st.storePlat !== 'all' ? (st.catalog.storeOnly ? `
          <div class="m-card p-3.5 space-y-1.5 border border-sky-400/35">
            <div class="text-sm font-black uppercase text-white"><span class="gh-slash">///</span>Catalogo ${esc(st.storePlat)}</div>
            <div class="text-xs font-mono text-white/70">${esc(st.catalog.capability?.sourceNote || 'Catalogo interno non disponibile via API pubblica: apri direttamente lo store ufficiale.')}</div>
          </div>
        ` : `
          <div class="space-y-2 pt-3 border-t border-violet-400/20">
            <div class="flex items-center justify-between gap-2">
              <div class="text-sm font-black uppercase"><span class="gh-slash">///</span>Catalogo ${esc(st.catalog.totalHint || 'Completo')}</div>
              ${st.catalog.capability?.mode === 'partial' ? `<span class="px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-400/45 text-amber-200 text-[10px] font-mono">Parziale USD</span>` : ''}
            </div>
            ${st.catalog.capability?.mode === 'partial' && st.catalog.capability?.sourceNote ? `<div class="text-[11px] font-mono text-amber-100/80">${esc(st.catalog.capability.sourceNote)}</div>` : ''}
            <div class="grid grid-cols-2 gap-3">${st.catalog.items.slice(0, 24).map(mCard).join('')}</div>
          </div>
        `) : ''}
      </div>
    `;
  }

  const SVG_PREV = '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h2v14H6V5zm3.5 7 9.5 6V6l-9.5 6z"/></svg>';
  const SVG_NEXT = '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 5h2v14h-2V5zM5 6v12l9.5-6L5 6z"/></svg>';
  const SVG_PLAY = '<svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72c0 .79.87 1.27 1.54.84l10.64-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z"/></svg>';
  const SVG_PAUSE = '<svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4.5" height="15" rx="1.2"/><rect x="13.5" y="4.5" width="4.5" height="15" rx="1.2"/></svg>';

  function patchNowPlayingInPlace(np) {
    if (!np) return;
    const badge = document.getElementById('mNpBadge');
    const titleEl = document.getElementById('mNpTitle');
    const subEl = document.getElementById('mNpSub');
    const playBtn = document.getElementById('mNpPlayBtn');
    const thumbWrap = document.getElementById('mNpThumbWrap');
    if (badge) {
      badge.textContent = np.active ? (np.playing ? 'PLAY' : 'PAUSA') : 'IDLE';
      badge.className = `px-2.5 py-1 rounded-lg border text-xs font-mono font-bold ${np.active ? (np.playing ? 'border-emerald-400/65 bg-emerald-950/60 text-emerald-200' : 'border-amber-400/60 bg-amber-950/50 text-amber-200') : 'border-white/20 text-white/70'}`;
    }
    if (titleEl) titleEl.textContent = np.active ? (np.title || 'Media attivo') : 'Nessun brano attivo';
    if (subEl) subEl.textContent = np.active ? ([np.artist, np.app].filter(Boolean).join(' · ') || 'Windows GSMTC') : 'Apri Spotify o YouTube sul PC';
    if (playBtn) playBtn.innerHTML = np.playing ? SVG_PAUSE : SVG_PLAY;
    if (thumbWrap) {
      const nextSrc = np.thumbnail || '';
      if (nextSrc !== lastNpThumbSrc) {
        lastNpThumbSrc = nextSrc;
        thumbWrap.innerHTML = nextSrc
          ? `<img src="${esc(nextSrc)}" class="w-16 h-16 rounded-xl object-cover shrink-0 shadow-lg" />`
          : `<div class="w-16 h-16 rounded-xl bg-violet-950/75 flex items-center justify-center text-2xl text-violet-200 shrink-0">♪</div>`;
      }
    }
  }

  function renderSocial() {
    const ov = st.socialOverview || {};
    const outputs = Array.isArray(ov.outputs) ? ov.outputs : (st.peripherals?.audio?.outputs || []);
    const spConn = st.spotifyStatus || { connected: false };
    const np = getDisplayNowPlaying();
    const activeSp = st.spotifyDevices.find(d => d.isActive) || null;
    const mic = ov.mic || null;
    const micMuted = mic ? Boolean(mic.muted) : false;
    const disc = ov.discord || {};
    const xbx = ov.xbox || {};
    const deafened = Boolean(micMuted && (!disc.session || disc.session.muted));
    const fr = ov.friends || { configured: { steam: false, xbox: false }, friends: [], onlineCount: 0, inGameCount: 0 };
    const list = (fr.friends || []).filter(f => {
      if (st.socialFilter === 'ingame') return Boolean(f.inGame);
      if (st.socialFilter === 'online') return Boolean(f.online);
      if (st.socialFilter === 'xbox') return f.platform === 'Xbox';
      if (st.socialFilter === 'steam') return f.platform === 'Steam';
      return true;
    });
    const fBtn = (id, lbl) => `<button data-act="m-soc-filter" data-filter="${id}" class="h-10 px-3.5 rounded-xl border text-xs font-black uppercase shrink-0 ${st.socialFilter === id ? 'border-violet-400 bg-violet-500/35 text-white' : 'border-violet-400/25 text-white/75'}">${lbl}</button>`;

    return `
      <div class="space-y-4">
        <!-- NOW PLAYING -->
        <section class="m-card p-4 space-y-3.5">
          <div class="flex items-center justify-between gap-2">
            <div class="text-sm font-black uppercase tracking-wide"><span class="gh-slash">///</span>Now Playing</div>
            <span id="mNpBadge" class="px-2.5 py-1 rounded-lg border text-xs font-mono font-bold ${np.active ? (np.playing ? 'border-emerald-400/65 bg-emerald-950/60 text-emerald-200' : 'border-amber-400/60 bg-amber-950/50 text-amber-200') : 'border-white/20 text-white/70'}">${np.active ? (np.playing ? 'PLAY' : 'PAUSA') : 'IDLE'}</span>
          </div>

          <div class="flex items-center gap-3.5 rounded-2xl p-3 bg-black/50 border border-violet-400/25">
            <div id="mNpThumbWrap" class="shrink-0">
              ${np.thumbnail
                ? `<img src="${esc(np.thumbnail)}" class="w-16 h-16 rounded-xl object-cover shrink-0 shadow-lg" />`
                : `<div class="w-16 h-16 rounded-xl bg-violet-950/75 flex items-center justify-center text-2xl text-violet-200 shrink-0">♪</div>`}
            </div>
            <div class="min-w-0 flex-1">
              <div id="mNpTitle" class="text-sm font-black text-white leading-snug line-clamp-2">${esc(np.active ? (np.title || 'Media attivo') : 'Nessun brano attivo')}</div>
              <div id="mNpSub" class="text-xs font-mono m-sub truncate mt-0.5">${esc(np.active ? ([np.artist, np.app].filter(Boolean).join(' · ') || 'Windows GSMTC') : 'Apri Spotify o YouTube sul PC')}</div>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-2.5">
            <button data-act="m-soc-media" data-key="prev" class="gh-btn-tactical m-tap-btn h-14 flex items-center justify-center" aria-label="Precedente">${SVG_PREV}</button>
            <button id="mNpPlayBtn" data-act="m-soc-media" data-key="play_pause" class="gh-btn-primary m-tap-btn h-14 flex items-center justify-center" aria-label="Play o Pausa">${np.playing ? SVG_PAUSE : SVG_PLAY}</button>
            <button data-act="m-soc-media" data-key="next" class="gh-btn-tactical m-tap-btn h-14 flex items-center justify-center" aria-label="Successivo">${SVG_NEXT}</button>
          </div>

          ${outputs.length ? `
            <div class="space-y-2 pt-3 border-t border-violet-400/20">
              <div class="text-xs font-mono uppercase m-sub font-bold">Uscita Audio PC</div>
              <div class="flex flex-wrap gap-2">
                ${outputs.map(d => {
                  const short = d.name.replace(/\s*\([^)]*High Definition Audio[^)]*\)/gi, '').replace(/^Altoparlanti\s*\((.+)\)$/i, '$1').trim();
                  return `<button data-act="m-set-output" data-id="${esc(d.id)}" class="min-h-[42px] px-3 py-2 rounded-xl border text-xs font-bold truncate max-w-full ${d.isDefault ? 'border-emerald-400/80 bg-emerald-950/60 text-emerald-100' : 'border-violet-400/25 bg-black/45 text-white/80'}">🔊 ${esc(short)}</button>`;
                }).join('')}
              </div>
            </div>
          ` : ''}

          <!-- SPOTIFY CONNECT -->
          <div class="space-y-2.5 pt-3 border-t border-violet-400/20">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-mono uppercase text-emerald-300 font-bold">Spotify Connect${spConn.connected && spConn.displayName ? ' · ' + esc(spConn.displayName) : ''}</span>
              ${spConn.connected
                ? `<div class="flex items-center gap-1.5">
                    <button data-act="m-sp-refresh" class="w-9 h-9 rounded-xl font-mono text-emerald-200 border border-emerald-400/45 bg-emerald-950/40 font-black">↻</button>
                    <button data-act="m-sp-disconnect" class="w-9 h-9 rounded-xl font-mono text-rose-200 border border-rose-400/50 bg-rose-950/45 font-black">✕</button>
                  </div>`
                : `<button data-act="m-sp-toggle-setup" class="h-9 px-3 rounded-xl border border-emerald-400/60 bg-emerald-950/50 text-emerald-200 text-xs font-black uppercase">${st.spotifySetupOpen ? 'Chiudi' : (spConn.configured ? 'Collega' : 'Configura')}</button>`}
            </div>

            ${spConn.connected
              ? `
                ${st.spotifyDevices.length
                  ? `<div class="grid grid-cols-1 gap-2">
                      ${st.spotifyDevices.map(d => {
                        const volTxt = d.volumePct !== null ? `${d.volumePct}%` : '';
                        const mutedWarn = d.volumePct === 0;
                        return `<button data-act="m-sp-transfer" data-id="${esc(d.id)}" ${st.spotifyBusy ? 'disabled' : ''} class="min-h-[46px] px-3.5 py-2 rounded-xl border flex items-center justify-between gap-2 text-left ${d.isActive ? 'border-emerald-400/85 bg-emerald-950/60 text-emerald-100' : 'border-violet-400/25 bg-black/45 text-white/85'}">
                          <span class="text-sm font-bold truncate">${spDevIcon(d.type)} ${esc(d.name)}</span>
                          <span class="text-xs font-mono shrink-0 ${mutedWarn ? 'text-amber-300 font-bold' : (d.isActive ? 'text-emerald-200 font-bold' : 'm-sub')}">${d.isActive ? 'ATTIVO · ' : ''}${mutedWarn ? '0% MUTO' : volTxt}</span>
                        </button>`;
                      }).join('')}
                    </div>`
                  : `<div class="text-xs font-mono m-sub">Apri Spotify su PC, telefono o TV e premi ↻</div>`}

                ${activeSp && activeSp.volumePct !== null ? `
                  <div class="pt-1 space-y-1">
                    <div class="flex justify-between text-xs font-mono m-sub">
                      <span>Volume ${esc(activeSp.name)}</span>
                      <span id="mSpVolLbl" class="font-bold ${activeSp.volumePct === 0 ? 'text-amber-300' : 'text-emerald-200'}">${activeSp.volumePct}%</span>
                    </div>
                    <input id="mSpVolRange" type="range" min="0" max="100" value="${activeSp.volumePct}" data-dev-id="${esc(activeSp.id)}" class="w-full h-7 accent-emerald-400" />
                  </div>
                ` : ''}
              `
              : (st.spotifySetupOpen ? `
                  <div class="rounded-xl p-3 bg-black/50 border border-emerald-400/35 space-y-2.5 text-xs font-mono">
                    <div class="text-white/85 leading-snug">Incolla questo <strong>Redirect URI</strong> su <em>Dashboard → Create app</em> (non aprirlo a mano):</div>
                    <div class="flex items-center gap-2 bg-black/60 px-2.5 py-2 rounded-lg border border-white/15">
                      <span class="text-emerald-300 truncate flex-1">${esc(spConn.redirectUri || 'http://127.0.0.1:8430/api/spotify/callback')}</span>
                      <button data-act="m-sp-copy-uri" data-uri="${esc(spConn.redirectUri || 'http://127.0.0.1:8430/api/spotify/callback')}" class="px-2.5 py-1.5 rounded-lg bg-emerald-950/85 border border-emerald-400/50 text-emerald-200 font-bold shrink-0">COPIA</button>
                    </div>
                    <input id="mSpClientId" type="text" value="${esc(st.spotifyDraftId)}" placeholder="${spConn.configured ? 'Client ID salvato (' + esc(spConn.clientIdMasked || '') + ')' : 'Incolla Client ID (32 caratteri)'}" class="m-input w-full px-3 bg-violet-950/40 border border-violet-400/35 text-white placeholder:text-white/55" />
                    <div class="flex gap-2">
                      <button data-act="m-sp-save-connect" class="gh-btn-primary m-tap-btn flex-1 text-xs">${spConn.configured && !st.spotifyDraftId ? 'Collega Spotify' : 'Salva & Collega'}</button>
                      <button data-act="m-sp-open-dash" class="gh-btn-tactical m-tap-btn px-3.5 text-xs uppercase">Dashboard</button>
                    </div>
                  </div>
                ` : `<button data-act="m-sp-quick" class="gh-btn-primary m-tap-btn w-full text-sm">${spConn.configured ? '▶ Collega Spotify Connect' : '⚙ Configura Spotify Connect'}</button>`)}
          </div>
        </section>

        <!-- VOCE & PIATTAFORME -->
        <section class="m-card p-4 space-y-3">
          <div class="text-sm font-black uppercase tracking-wide"><span class="gh-slash">///</span>Voce &amp; Piattaforme</div>
          <div class="grid grid-cols-2 gap-2.5 text-xs">
            <button data-act="m-soc-mic" data-muted="${micMuted ? '0' : '1'}" class="m-tap-btn border uppercase ${micMuted ? 'border-rose-400/75 bg-rose-950/60 text-rose-100' : 'border-emerald-400/65 bg-emerald-950/45 text-emerald-100'}">Mic: ${!mic ? 'N/D' : (micMuted ? 'MUTO' : 'ON')}</button>
            <button data-act="m-soc-deafen" data-val="${deafened ? '0' : '1'}" class="m-tap-btn border uppercase ${deafened ? 'border-rose-400/75 bg-rose-950/60 text-rose-100' : 'border-violet-400/30 bg-violet-950/35 text-violet-100'}">Deafen: ${deafened ? 'ON' : 'OFF'}</button>
          </div>
          <div class="grid grid-cols-2 gap-2.5 text-xs">
            <button data-act="m-soc-open" data-target="discord" class="gh-btn-tactical m-tap-btn uppercase ${disc.running ? 'text-indigo-200 border-indigo-400/55' : ''}">Discord (${disc.running ? 'ON' : 'OFF'})</button>
            <button data-act="m-soc-open" data-target="xbox" class="gh-btn-tactical m-tap-btn uppercase ${xbx.running ? 'text-emerald-200 border-emerald-400/55' : ''}">Xbox (${xbx.running ? 'ON' : 'OFF'})</button>
          </div>
          <div class="grid grid-cols-3 gap-2 text-xs">
            <button data-act="m-soc-steam" data-status="online" class="gh-btn-tactical m-tap-btn uppercase text-emerald-200">Online</button>
            <button data-act="m-soc-steam" data-status="invisible" class="gh-btn-tactical m-tap-btn uppercase text-white/85">Invis.</button>
            <button data-act="m-soc-steam" data-status="busy" class="gh-btn-tactical m-tap-btn uppercase text-rose-200">Occup.</button>
          </div>
        </section>

        <!-- MUSICA & ACCOUNT -->
        <section class="m-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div class="text-sm font-black uppercase tracking-wide"><span class="gh-slash">///</span>Musica &amp; Account</div>
            <span class="text-xs font-mono text-violet-200 font-bold">${st.musicAccounts ? `${st.musicAccounts.linkedCount || 0}/${st.musicAccounts.totalCount || 7}` : '0/7'}</span>
          </div>
          <div class="flex gap-2">
            <input id="mMusicSearch" type="text" value="${esc(st.musicSearchQuery)}" placeholder="Cerca sul PC..." class="m-input flex-1 px-3.5 bg-black/55 border border-violet-400/30 font-mono text-white placeholder:text-white/55" />
            <button data-act="m-music-search" class="gh-btn-primary m-tap-btn px-4 text-xs">Cerca</button>
          </div>
          <div class="grid grid-cols-2 gap-2 text-xs">
            ${((st.musicAccounts && st.musicAccounts.platforms) || []).map(p => `
              <button data-act="m-music-open" data-plat="${esc(p.id)}" class="min-h-[44px] px-3 py-2 rounded-xl border ${p.linked ? 'border-emerald-400/55 bg-emerald-950/30' : 'border-violet-400/25 bg-black/40'} flex items-center justify-between gap-2 text-left">
                <span class="font-black uppercase truncate" style="color:${p.color};">${esc(p.name)}</span>
                <span class="w-2.5 h-2.5 rounded-full shrink-0 ${p.linked ? 'bg-emerald-400' : (p.installed ? 'bg-sky-400' : 'bg-white/30')}"></span>
              </button>
            `).join('')}
          </div>
        </section>

        <!-- AMICI -->
        <section class="m-card p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div class="text-sm font-black uppercase tracking-wide"><span class="gh-slash">///</span>Amici [${list.length}]</div>
            <button data-act="m-soc-refresh" class="gh-btn-tactical h-10 px-3.5 rounded-xl text-xs font-black uppercase">${st.socialRefreshing ? '...' : '↻ Aggiorna'}</button>
          </div>
          <div class="flex gap-2 overflow-x-auto gh-scrollbar pb-0.5">
            ${fBtn('all', 'Tutti')}
            ${fBtn('ingame', `Gioco (${fr.inGameCount || 0})`)}
            ${fBtn('online', `Online (${fr.onlineCount || 0})`)}
            ${fBtn('xbox', 'Xbox')}
            ${fBtn('steam', 'Steam')}
          </div>
          ${list.length ? `<div class="space-y-2.5">${list.map(f => {
            const dotCls = f.inGame ? 'bg-emerald-400' : (f.online ? 'bg-sky-400' : 'bg-white/35');
            return `
              <div class="rounded-2xl p-3 border ${f.inGame ? 'border-emerald-400/45 bg-emerald-950/25' : (f.online ? 'border-sky-400/35 bg-violet-950/30' : 'border-violet-400/20 bg-black/40')} flex items-center gap-3">
                <div class="relative shrink-0">
                  ${f.avatar
                    ? `<img src="${esc(f.avatar)}" class="w-12 h-12 rounded-full object-cover bg-black/50" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" />
                       <div class="hidden w-12 h-12 rounded-full bg-violet-800/70 items-center justify-center font-black text-white text-sm">${esc((f.name || '?')[0])}</div>`
                    : `<div class="w-12 h-12 rounded-full bg-violet-800/70 flex items-center justify-center font-black text-white text-sm">${esc((f.name || '?')[0])}</div>`}
                  <span class="w-3.5 h-3.5 rounded-full ${dotCls} border-2 border-[#0b0714] absolute bottom-0 right-0"></span>
                </div>
                <div class="min-w-0 flex-1">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-sm font-black text-white truncate">${esc(f.name)}</span>
                    ${P.platformBadge(f.platform, 'w-5 h-5 shrink-0', 11)}
                  </div>
                  <div class="text-xs font-mono ${f.inGame ? 'text-emerald-300 font-bold' : (f.online ? 'text-sky-200' : 'm-sub')} truncate">${esc(f.gameName || f.statusLabel)}</div>
                  ${f.gamerscore ? `<div class="text-xs font-mono text-white/60">${f.gamerscore.toLocaleString('it-IT')} G</div>` : ''}
                </div>
              </div>
            `;
          }).join('')}</div>` : `<div class="text-sm font-mono m-sub text-center py-5">${fr.configured?.xbox || fr.configured?.steam ? 'Nessun amico in questo filtro.' : 'Configura OpenXBL o Steam Web API dal PC per vedere gli amici live.'}</div>`}
        </section>
      </div>
    `;
  }

  function renderWishlist() {
    const items = st.wishlist.items || [];
    return `
      <div class="space-y-4">
        <div class="flex items-center justify-between gap-2">
          <div class="text-base font-black uppercase"><span class="gh-slash">///</span>Wishlist [${items.length}]</div>
          <button data-act="m-wl-check" class="gh-btn-primary m-tap-btn px-4 text-xs">Controlla Prezzi</button>
        </div>
        ${items.length ? `<div class="space-y-2.5">${items.map(w => {
          st.itemMap.set(w.id, w);
          return `
            <div class="m-card p-3 flex items-center gap-3">
              <button data-act="m-store-detail" data-id="${esc(w.id)}" class="w-20 h-14 rounded-xl overflow-hidden bg-black/50 shrink-0">${w.imageUrl ? `<img src="${esc(w.imageUrl)}" class="w-full h-full object-cover" />` : ''}</button>
              <div class="flex-1 min-w-0">
                <div class="text-sm font-black uppercase truncate">${esc(w.title)}</div>
                <div class="text-sm font-mono text-emerald-300 font-bold">${fmtPrice(w.lastPrice, w.currency)}</div>
              </div>
              <button data-act="m-wl-rm" data-id="${esc(w.id)}" class="w-10 h-10 rounded-xl border border-rose-400/60 bg-rose-950/60 text-rose-200 font-black">✕</button>
            </div>
          `;
        }).join('')}</div>` : `<div class="m-card p-8 text-center text-sm font-mono m-sub">Wishlist vuota. Aggiungi giochi dalla scheda Negozi!</div>`}
      </div>
    `;
  }

  function renderCockpit() {
    const t = st.telemetry || {};
    const gpu = t.gpu || {};
    const cpu = t.cpu || {};
    const aud = st.peripherals?.audio?.defaultOutput;
    const rgb = st.peripherals?.rgb || {};
    const lights = st.peripherals?.lights || { online: false, all_on: false, bulbs: [] };
    return `
      <div class="space-y-4">
        <div class="grid grid-cols-2 gap-3 font-mono">
          <div class="m-card p-4">
            <div class="m-sub text-xs font-bold">RX 9070 XT</div>
            <div id="mGpuTemp" class="text-2xl font-black text-violet-200 mt-0.5">${gpu.tempEdgeC ?? '--'}°C</div>
            <div id="mGpuSub" class="text-xs m-sub">${gpu.usagePct ?? 0}% · ${gpu.tbpW ?? '--'}W</div>
          </div>
          <div class="m-card p-4">
            <div class="m-sub text-xs font-bold">RYZEN CPU</div>
            <div id="mCpuTemp" class="text-2xl font-black text-sky-200 mt-0.5">${cpu.tempC !== null && cpu.tempC !== undefined ? Math.round(cpu.tempC) + '°C' : '--°C'}</div>
            <div id="mCpuSub" class="text-xs m-sub">${cpu.loadPct ?? t.cpuUsage ?? 0}% · RAM ${t.ramPercent ?? '--'}%</div>
          </div>
        </div>
        <div class="m-card p-4 space-y-3">
          <div class="text-sm font-black uppercase"><span class="gh-slash">///</span>Ventole PC &amp; GPU</div>
          <div class="grid grid-cols-2 gap-2.5 text-xs">
            ${[['auto','Auto'],['silent','Silenzio'],['balanced','Bilanciato'],['turbo','Turbo']].map(([id, lbl]) => `<button data-act="m-fan" data-preset="${id}" class="gh-btn-tactical m-tap-btn uppercase">${lbl}</button>`).join('')}
          </div>
        </div>
        <div class="m-card p-4 space-y-3 text-sm">
          <div class="flex justify-between items-center"><span class="font-black uppercase"><span class="gh-slash">///</span>Audio Master</span><span id="mAudPct" class="font-mono text-violet-200 font-bold">${aud ? aud.volumePct + '%' : '--'}</span></div>
          <input id="mVolRange" type="range" min="0" max="100" value="${aud ? aud.volumePct : 50}" class="w-full h-8 accent-violet-400" />
          <div class="grid grid-cols-3 gap-2.5">
            <button data-act="m-media" data-key="prev" class="gh-btn-tactical m-tap-btn h-12 flex items-center justify-center" aria-label="Precedente">${SVG_PREV}</button>
            <button data-act="m-media" data-key="play_pause" class="gh-btn-primary m-tap-btn h-12 flex items-center justify-center" aria-label="Play o Pausa">${SVG_PLAY}</button>
            <button data-act="m-media" data-key="next" class="gh-btn-tactical m-tap-btn h-12 flex items-center justify-center" aria-label="Successivo">${SVG_NEXT}</button>
          </div>
        </div>
        <div class="m-card p-4 space-y-3 text-sm">
          <div class="flex justify-between items-center"><span class="font-black uppercase"><span class="gh-slash">///</span>RGB PC &amp; AULA F75</span><button data-act="m-rgb-tog" data-on="${rgb.on ? '0' : '1'}" class="gh-btn-tactical h-10 px-4 rounded-xl text-xs font-black uppercase">${rgb.on ? 'Spegni' : 'Accendi'}</button></div>
          <div class="grid grid-cols-4 gap-2 text-xs">
            <button data-act="m-rgb-col" data-col="#A78BFA" class="m-tap-btn bg-violet-600/75 font-bold">Viola</button>
            <button data-act="m-rgb-col" data-col="#FF0000" class="m-tap-btn bg-rose-600/75 font-bold">Rosso</button>
            <button data-act="m-rgb-col" data-col="#00D4FF" class="m-tap-btn bg-sky-600/75 font-bold">Ciano</button>
            <button data-act="m-rgb-col" data-col="#FFFFFF" class="m-tap-btn bg-white/30 font-bold">Bianco</button>
          </div>
        </div>
        <div class="m-card p-4 space-y-3 text-sm">
          <div class="flex justify-between items-center">
            <span class="font-black uppercase"><span class="gh-slash">///</span>Luci Stanza (Matter)</span>
            <span class="text-xs font-mono font-bold ${lights.online ? 'text-emerald-300' : 'm-sub'}">${lights.online ? (lights.demoMode ? 'DEMO' : 'ONLINE') : 'OFFLINE'}</span>
          </div>
          ${lights.online ? `
            <button data-act="m-lights-all" data-on="${lights.all_on ? '0' : '1'}" class="gh-btn-tactical m-tap-btn w-full text-xs uppercase ${lights.all_on ? 'border-amber-400/70 bg-amber-950/45 text-amber-100' : ''}">Tutte le Luci: ${lights.all_on ? 'ON (Spegni)' : 'OFF (Accendi)'}</button>
            ${lights.bulbs.length ? `<div class="grid grid-cols-1 gap-2 text-xs">${lights.bulbs.map(b => `<button data-act="m-bulb-tog" data-id="${b.id}" data-on="${b.on ? '0' : '1'}" class="m-tap-btn px-3.5 border flex items-center justify-between ${b.on ? 'border-amber-400/65 bg-amber-950/45 text-amber-100' : 'border-white/20 bg-black/45 text-white/70'}"><span class="truncate">${esc(b.name)}</span><span class="font-mono">${b.on ? 'ON' : 'OFF'}</span></button>`).join('')}</div>` : ''}
            <div class="grid grid-cols-3 gap-2 text-xs">
              <button data-act="m-lights-preset" data-color="#A78BFA" data-bri="45" class="m-tap-btn bg-violet-600/70 font-bold">Viola</button>
              <button data-act="m-lights-preset" data-temp="3000" data-bri="70" class="m-tap-btn bg-amber-600/65 font-bold">Caldo</button>
              <button data-act="m-lights-preset" data-temp="2700" data-bri="20" class="m-tap-btn bg-indigo-900/80 font-bold">Notte</button>
            </div>
          ` : `<div class="text-xs font-mono m-sub">CasaHub non raggiungibile (porta 8420).</div>`}
        </div>
        <button data-act="m-sleep" class="w-full m-tap-btn py-3.5 border ${st.sleepArmed ? 'border-rose-400 bg-rose-950/80 text-rose-100 animate-pulse' : 'border-amber-400/60 bg-amber-950/45 text-amber-100'} uppercase text-sm">${st.sleepArmed ? 'Conferma Sospensione S3?' : '🌙 Sospendi PC (S3)'}</button>
      </div>
    `;
  }

  function normalizeServerUrl(raw) {
    let s = String(raw || '').trim().replace(/\s+/g, '');
    if (!s) return '';
    s = s.replace(/\/mobile\.html$/i, '').replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(s)) {
      if (/^(\d{1,3}\.){3}\d{1,3}(:\d+)?$/i.test(s) || /^localhost(:\d+)?$/i.test(s)) {
        s = 'http://' + s;
      } else {
        s = 'https://' + s;
      }
    }
    return s;
  }

  function renderSystem() {
    const c = st.companion || {};
    const httpsUrl = c.httpsTailscaleUrl || c.lanUrl || c.localUrl || 'http://127.0.0.1:8430/mobile.html';
    const isNative = Boolean(window.GH_NATIVE_COMPANION || window.Capacitor);
    const savedServer = (() => { try { return localStorage.getItem('gh_server_url') || ''; } catch { return ''; } })();
    const savedToken = (() => { try { return localStorage.getItem('gh_companion_token') || ''; } catch { return ''; } })();
    const needsSetup = isNative && (!savedServer || !savedToken);
    return `
      <div class="space-y-4">
        ${isNative ? `
          <div class="m-card p-5 space-y-3.5 text-sm border border-violet-400/65 shadow-xl">
            <div class="space-y-1">
              <div class="text-xs font-mono uppercase text-violet-300 tracking-widest">${needsSetup ? 'Primo Avvio · Pairing Sicuro' : 'Connessione PC'}</div>
              <div class="text-lg font-black uppercase text-white"><span class="gh-slash">///</span>Collega il tuo PC GamesHub</div>
            </div>
            <p class="text-xs font-mono m-sub leading-relaxed">
              Scansiona il <strong>QR Code</strong> in GamesHub PC → Sistema → Companion LAN, oppure incolla il link completo (contiene già URL e token):
              <br>• <strong class="text-sky-300">Wi-Fi casa:</strong> <code>http://192.168.1.x:8430/mobile.html?token=...</code>
              <br>• <strong class="text-emerald-300">Tailscale:</strong> <code>https://nome-pc.ts.net:8443/mobile.html?token=...</code>
            </p>
            <input id="mServerUrlInput" type="url" autocapitalize="none" autocorrect="off" spellcheck="false" value="${esc(st.serverUrlDraft !== undefined ? st.serverUrlDraft : savedServer)}" placeholder="Link di pairing o URL del PC" class="w-full h-12 px-3.5 rounded-xl bg-black/65 border border-violet-400/45 text-sm font-mono text-white" />
            <input id="mServerTokenInput" type="password" autocapitalize="none" autocorrect="off" spellcheck="false" value="${esc(st.serverTokenDraft !== undefined ? st.serverTokenDraft : savedToken)}" placeholder="Token di pairing (automatico se incolli il link o usi il QR)" class="w-full h-12 px-3.5 rounded-xl bg-black/65 border border-violet-400/35 text-xs font-mono text-white" />
            ${st.connError ? `<div class="rounded-xl p-3 bg-rose-950/65 border border-rose-400/50 text-xs font-mono text-rose-100 break-words">${esc(st.connError)}</div>` : ''}
            ${st.connOkMsg ? `<div class="rounded-xl p-3 bg-emerald-950/65 border border-emerald-400/50 text-xs font-mono text-emerald-100">${esc(st.connOkMsg)}</div>` : ''}
            ${st.qrScanning ? `
              <div class="rounded-2xl overflow-hidden border border-violet-400/60 bg-black relative">
                <video id="mQrVideo" playsinline muted autoplay class="w-full aspect-square object-cover block"></video>
                <div class="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div class="w-48 h-48 border-2 border-emerald-400/85 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"></div>
                </div>
                <button data-act="m-qr-stop" class="absolute top-3 right-3 px-3 py-1.5 rounded-xl bg-black/80 border border-rose-400/60 text-rose-200 text-xs font-black uppercase">Chiudi</button>
              </div>
            ` : ''}
            <div class="flex gap-2">
              <button data-act="m-save-server-url" ${st.connTesting ? 'disabled' : ''} class="flex-1 gh-btn-primary py-3 text-sm uppercase font-black">${st.connTesting ? 'Verifica...' : 'Collega PC'}</button>
              <button data-act="m-qr-scan" class="px-3.5 py-3 rounded-xl border border-violet-400/45 bg-violet-950/55 text-violet-100 text-xs font-black uppercase">QR</button>
              ${savedServer ? `<button data-act="m-clear-server-url" class="px-3.5 py-3 rounded-xl border border-rose-400/50 bg-rose-950/50 text-rose-200 text-xs font-black">✕</button>` : ''}
            </div>
            <p class="text-[11px] font-mono text-white/50 leading-relaxed">
              🔒 Privacy: indirizzo e token restano salvati solo sul telefono. Chi non ha il token non può accedere al PC.
            </p>
          </div>
        ` : ''}
        ${needsSetup ? '' : `
          <div class="m-card p-4 space-y-3 text-sm">
            ${(() => {
              const u = st.appUpdate || {};
              const formatNotes = raw => String(raw || 'Nessun dettaglio disponibile.')
                .split(/\r?\n/)
                .map(line => line.trim())
                .filter(Boolean)
                .map(line => {
                  const safe = esc(line).replace(/\*\*([^*]+)\*\*/g, '<strong class="text-white">$1</strong>');
                  if (/^#{1,3}\s+/.test(line)) return `<div class="text-violet-200 font-black uppercase text-[11px] pt-1.5">${safe.replace(/^#{1,3}\s+/, '')}</div>`;
                  if (/^[-*•]\s+/.test(line)) return `<div class="pl-2 text-white/80">• ${safe.replace(/^[-*•]\s+/, '')}</div>`;
                  return `<div class="text-white/75">${safe}</div>`;
                }).join('');
              return `
                <div class="flex items-center justify-between gap-2">
                  <div class="font-black uppercase"><span class="gh-slash">///</span>Aggiornamenti App</div>
                  <span class="px-2 py-0.5 rounded-lg bg-violet-950/75 border border-violet-400/35 font-mono text-xs text-violet-200">v${esc(MOBILE_APP_VERSION)}</span>
                </div>
                ${u.updateAvailable
                  ? `<div class="rounded-xl p-3 bg-amber-950/60 border border-amber-400/60 text-xs font-mono text-amber-100 font-bold">Nuova versione disponibile: v${esc(u.latestVersion)}</div>`
                  : (u.ok ? `<div class="text-xs font-mono text-emerald-300">App aggiornata all'ultima versione.</div>` : `<div class="text-xs font-mono m-sub">Controlla se ci sono novità o bug fix su GitHub.</div>`)}
                <div class="flex flex-wrap gap-2">
                  <button data-act="m-update-check" class="flex-1 min-h-[42px] px-3 rounded-xl border border-violet-400/35 bg-black/50 text-xs font-black uppercase text-white">Controlla Ora</button>
                  ${u.notes ? `<button data-act="m-update-notes" class="flex-1 min-h-[42px] px-3 rounded-xl border border-violet-400/35 bg-black/50 text-xs font-black uppercase text-violet-200">${st.appUpdateNotesOpen ? 'Chiudi novità ▴' : 'Novità e bug fix ▾'}</button>` : ''}
                </div>
                ${u.updateAvailable && u.apkUrl
                  ? `<a href="${esc(u.apkUrl)}" target="_blank" rel="noopener" class="block w-full text-center gh-btn-primary py-3 text-xs font-black uppercase no-underline">Scarica APK v${esc(u.latestVersion)}${u.apkSizeMb ? ` (${u.apkSizeMb} MB)` : ''} ↗</a>`
                  : ''}
                ${st.appUpdateNotesOpen && u.notes ? `
                  <div class="rounded-xl p-3 bg-black/55 border border-violet-400/25 font-mono text-xs leading-relaxed space-y-1">
                    ${formatNotes(u.notes)}
                  </div>
                ` : ''}
              `;
            })()}
          </div>
          <div class="m-card p-4 space-y-3 text-sm">
            <div class="font-black uppercase"><span class="gh-slash">///</span>Collega Android / iPhone</div>
            <div class="space-y-2.5 font-mono text-xs">
              <div class="rounded-xl p-3 bg-black/55 border border-emerald-400/50 space-y-1.5">
                <div class="flex items-center justify-between gap-2"><span class="text-emerald-300 font-bold">TAILSCALE HTTPS (PWA)</span><button data-act="m-copy-url" data-url="${esc(httpsUrl)}" class="px-2.5 py-1 rounded-lg bg-emerald-950/80 border border-emerald-400/50 text-emerald-100 font-bold">COPIA</button></div>
                <div class="text-white break-all text-xs">${esc(httpsUrl)}</div>
              </div>
              ${c.lanUrl ? `<div class="rounded-xl p-3 bg-black/55 border border-violet-400/30"><div class="text-violet-200 font-bold">WI-FI CASA</div><div class="text-white break-all mt-1">${esc(c.lanUrl)}</div></div>` : ''}
            </div>
            <p class="text-xs font-mono m-sub leading-relaxed">Apri il link HTTPS su Chrome (Android) o Safari (iOS) e premi <strong>Installa app</strong>. Grazie alla cache offline vedi Libreria, Wishlist e Offerte anche col PC in Standby S3.</p>
          </div>
          <div class="m-card p-4 space-y-3 text-sm">
            <div class="font-black uppercase"><span class="gh-slash">///</span>Piattaforme Rilevate</div>
            <div class="grid grid-cols-3 gap-2.5 font-mono text-xs">
              ${st.platformSummary.map(p => `<div class="rounded-xl p-3 bg-violet-950/35 border border-violet-400/25 text-center"><div class="text-base font-black text-white">${p.count}</div><div class="m-sub truncate mt-0.5">${esc(p.platform)}</div></div>`).join('')}
            </div>
          </div>
        `}
      </div>
    `;
  }

  function render({ animate = false } = {}) {
    updateHeader();
    st.itemMap.clear();
    if (!rootEl) return;
    const isNative = Boolean(window.GH_NATIVE_COMPANION || window.Capacitor);
    const savedBase = (typeof window.GH_GET_API_BASE === 'function') ? window.GH_GET_API_BASE() : '';
    const savedTok = (typeof window.GH_GET_PAIRING_TOKEN === 'function') ? window.GH_GET_PAIRING_TOKEN() : '';
    const offlineBanner = (st.offline && !(isNative && (!savedBase || !savedTok)))
      ? (() => {
          const isAuthErr = st.offlineCode === 'UNAUTHORIZED';
          const isLanOff = st.offlineCode === 'LAN_DISABLED';
          const boxCls = isAuthErr ? 'bg-rose-950/75 border-rose-400/60 text-rose-100' : 'bg-amber-950/65 border-amber-400/50 text-amber-100';
          const title = isAuthErr
            ? 'Token rifiutato (401)'
            : (isLanOff ? 'LAN disattivata sul PC (403)' : 'Server non raggiungibile');
          const detail = isAuthErr
            ? 'Riaccoppia dal QR in PC → Sistema'
            : (isLanOff ? 'Attiva LAN: ON su GamesHub PC' : (`PC spento, S3 o Wi-Fi diversa${st.offlineAt ? ' · ' + new Date(st.offlineAt).toLocaleString('it-IT', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' }) : ''}`));
          return `<div class="rounded-xl mb-3 px-3.5 py-2.5 border text-xs font-mono flex items-center justify-between gap-2 ${boxCls}"><span><strong>${title}</strong> · ${detail}</span><button data-act="${isAuthErr ? 'm-goto-pairing' : 'm-retry-sync'}" class="px-3 py-1 rounded-lg bg-white/15 border border-white/30 font-bold shrink-0">${isAuthErr ? 'Pairing' : '↻'}</button></div>`;
        })()
      : '';

    let content = '';
    if (st.tab === 'library') content = renderLibrary();
    else if (st.tab === 'store') content = renderStore();
    else if (st.tab === 'social') content = renderSocial();
    else if (st.tab === 'wishlist') content = renderWishlist();
    else if (st.tab === 'cockpit') content = renderCockpit();
    else content = renderSystem();

    const animCls = animate ? (st.lastTabDir === 'right' ? 'm-pane-right' : (st.lastTabDir === 'left' ? 'm-pane-left' : 'm-pane-up')) : '';
    rootEl.innerHTML = offlineBanner + `<div class="${animCls}">${content}</div>`;
    if (st.tab === 'social') {
      const curNp = getDisplayNowPlaying();
      lastNpThumbSrc = curNp.thumbnail || '';
    }

    const bind = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    bind('mLibSearch', 'input', e => {
      st.libQuery = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const s2 = document.getElementById('mLibSearch');
      if (s2) { s2.focus(); try { s2.setSelectionRange(pos, pos); } catch {} }
    });
    bind('mStoreSearch', 'input', e => { st.storeQuery = e.target.value; });
    bind('mServerUrlInput', 'input', e => { st.serverUrlDraft = e.target.value; });
    bind('mServerTokenInput', 'input', e => { st.serverTokenDraft = e.target.value; });
    bind('mStoreSearch', 'keydown', async e => {
      if (e.key === 'Enter') {
        if (st.storeQuery.trim().length >= 2) {
          const r = await api.cmd('storeSearch', { query: st.storeQuery }).catch(() => null);
          st.searchResults = r?.results || []; render();
        } else { st.searchResults = null; render(); }
      }
    });
    bind('mMusicSearch', 'input', e => { st.musicSearchQuery = e.target.value; });
    bind('mMusicSearch', 'keydown', async e => {
      if (e.key === 'Enter' && st.musicSearchQuery.trim()) {
        const r = await api.cmd('musicSearch', { platformId: st.musicSearchPlat, query: st.musicSearchQuery, target: 'auto' });
        toast(r?.ok ? `Aperto ${r.name} sul PC` : 'Errore ricerca musica');
      }
    });
    bind('mSpClientId', 'input', e => { st.spotifyDraftId = e.target.value; });
    bind('mPriceMin', 'change', e => { st.priceMin = e.target.value; render(); });
    bind('mPriceMax', 'change', e => { st.priceMax = e.target.value; render(); });
    bind('mPriceMaxR', 'change', e => { st.priceMax = Number(e.target.value) < 100 ? e.target.value : ''; render(); });
    bind('mRedeemPlat', 'change', e => { st.redeemPlatform = e.target.value; });
    bind('mRedeemCode', 'input', e => { st.redeemCode = e.target.value; });

    const volEl = document.getElementById('mVolRange');
    if (volEl) {
      volEl.addEventListener('pointerdown', () => { draggingRange = true; });
      volEl.addEventListener('pointerup', () => { draggingRange = false; });
      volEl.addEventListener('input', e => { const l = document.getElementById('mAudPct'); if (l) l.textContent = `${e.target.value}%`; });
      volEl.addEventListener('change', e => { draggingRange = false; api.setAudioVolume('render', Number(e.target.value)); toast(`Volume ${e.target.value}%`); });
    }
    const spVolEl = document.getElementById('mSpVolRange');
    if (spVolEl) {
      spVolEl.addEventListener('pointerdown', () => { draggingRange = true; });
      spVolEl.addEventListener('pointerup', () => { draggingRange = false; });
      spVolEl.addEventListener('input', e => { const l = document.getElementById('mSpVolLbl'); if (l) l.textContent = `${e.target.value}%`; });
      spVolEl.addEventListener('change', async e => {
        draggingRange = false;
        const v = Number(e.target.value);
        const r = await api.cmd('spotifySetVolume', { deviceId: e.target.dataset.devId, volumePct: v }).catch(() => null);
        if (r?.ok) {
          if (r.devices) st.spotifyDevices = r.devices;
          toast(`Volume Spotify: ${v}%`);
        } else {
          toast(r?.error || 'Errore volume Spotify');
        }
      });
    }

    destroyChart();
    if (st.tab === 'store' && st.detailItem && st.detailData?.priceHistory && window.GH_PRICE_CHART) {
      const ph = st.detailData.priceHistory;
      const cEl = document.getElementById('mPriceChart');
      const rEl = document.getElementById('mChartReadout');
      if (cEl) {
        st.chartCtrl = window.GH_PRICE_CHART.mount(cEl, ph, {
          timeframe: st.chartTf,
          onReadout: pt => {
            if (rEl) rEl.textContent = window.GH_PRICE_CHART.formatReadout(pt, ph);
          }
        });
      }
    }
  }

  async function refreshSocialTab() {
    const [s, m, sp] = await Promise.all([
      api.cmd('socialGetOverview', { forceFriends: false }).catch(() => null),
      api.cmd('musicGetAccounts').catch(() => null),
      api.cmd('spotifyGetStatus').catch(() => null)
    ]);
    if (s) st.socialOverview = s;
    if (m) st.musicAccounts = m;
    if (sp) {
      st.spotifyStatus = sp;
      if (sp.connected) {
        const [dv, pb] = await Promise.all([
          api.cmd('spotifyGetDevices', true).catch(() => null),
          api.cmd('spotifyGetPlayback', false).catch(() => null)
        ]);
        if (dv?.devices) st.spotifyDevices = dv.devices;
        if (pb) st.spotifyPlayback = pb;
      }
    }
    saveOfflineCache();
    if (st.tab === 'social') render();
  }

  function syncSocialPoll() {
    if (socialPollTimer) { clearInterval(socialPollTimer); socialPollTimer = null; }
    if (st.tab === 'social' && !st.offline) {
      socialPollTimer = setInterval(async () => {
        if (st.tab !== 'social' || draggingRange || Date.now() < mediaIgnorePollUntil) return;
        const mySeq = mediaCmdSeq;
        const spActive = st.spotifyDevices.find(d => d.isActive);
        if (st.spotifyStatus?.connected && spActive && !spActive.isLocalPc) {
          const pb = await api.cmd('spotifyGetPlayback', false).catch(() => null);
          if (mySeq !== mediaCmdSeq || Date.now() < mediaIgnorePollUntil) return;
          if (pb) st.spotifyPlayback = pb;
        } else {
          const np = await api.cmd('mediaGetNowPlaying', false).catch(() => null);
          if (mySeq !== mediaCmdSeq || Date.now() < mediaIgnorePollUntil) return;
          if (np && st.socialOverview) st.socialOverview.nowPlaying = np;
        }
        if (st.tab === 'social' && !draggingRange) patchNowPlayingInPlace(getDisplayNowPlaying());
      }, 2200);
    }
  }

  function switchTab(nextTab) {
    const prevIdx = TAB_ORDER.indexOf(st.tab);
    const nextIdx = TAB_ORDER.indexOf(nextTab);
    if (nextIdx < 0) return;
    st.lastTabDir = nextIdx > prevIdx ? 'right' : (nextIdx < prevIdx ? 'left' : 'up');
    st.tab = nextTab;
    st.detailItem = null;
    st.libDetail = null;
    resetScrollHard();
    render({ animate: true });
    syncSocialPoll();
    if (st.tab === 'cockpit') api.getPeripherals().then(p => { if (p) { st.peripherals = p; if (st.tab === 'cockpit' && !draggingRange) render(); } }).catch(() => {});
    if (st.tab === 'social') refreshSocialTab();
    if (st.tab === 'store' && !st.feed) api.cmd('storeGetFeed', {}).then(f => { if (f) { st.feed = f; if (st.tab === 'store') render(); } }).catch(() => {});
  }

  tabBarEl.addEventListener('click', e => {
    const b = e.target.closest('.m-nav-btn');
    if (!b) return;
    switchTab(b.dataset.mtab);
  });

  rootEl.addEventListener('click', async e => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act === 'm-lib-open') { st.libDetail = st.games.find(g => g.id === el.dataset.id) || null; st.lastTabDir = 'right'; resetScrollHard(); render({ animate: true }); }
    else if (act === 'm-lib-back') { st.libDetail = null; st.lastTabDir = 'left'; resetScrollHard(); render({ animate: true }); }
    else if (act === 'm-launch') { const r = await api.launchGame(el.dataset.id); toast(r?.ok ? `Avvio ${r.activeGame.title}` : 'Errore avvio'); }
    else if (act === 'm-prof-tog') {
      const cur = (st.gameProfiles[el.dataset.id] || {})[el.dataset.key];
      const next = cur === undefined ? true : (cur === true ? false : null);
      st.gameProfiles[el.dataset.id] = await api.saveGameProfile(el.dataset.id, { [el.dataset.key]: next });
      toast('Profilo salvato'); render();
    } else if (act === 'm-lib-to-store') {
      const g = st.games.find(x => x.id === el.dataset.id);
      if (g) {
        st.tab = 'store'; st.lastTabDir = 'right';
        st.detailItem = { id: g.id, steamAppId: g.steamAppId, title: g.title, platform: g.platform, platformId: 'steam', imageUrl: g.heroUrl || g.posterUrl, price: 0, currency: 'EUR' };
        st.loadingDetail = true; resetScrollHard(); render({ animate: true });
        st.detailData = await api.cmd('storeGameDetails', st.detailItem).catch(() => null);
        st.loadingDetail = false; render();
      }
    } else if (act === 'm-store-sub') { st.storeSub = el.dataset.sub; st.lastTabDir = 'up'; resetScrollHard(); render({ animate: true }); }
    else if (act === 'm-plat') {
      st.storePlat = el.dataset.plat;
      if (st.storePlat !== 'all') {
        st.catalog = { ...st.catalog, loading: true, items: [] }; render();
        const c = await api.cmd('storeGetPlatformCatalog', { platformId: st.storePlat, page: 0, sort: 'popular' }).catch(() => null);
        st.catalog = c?.ok ? { ...st.catalog, ...c, loading: false } : { ...st.catalog, loading: false };
      }
      render();
    } else if (act === 'm-store-search') {
      if (st.storeQuery.trim().length >= 2) {
        const r = await api.cmd('storeSearch', { query: st.storeQuery }).catch(() => null);
        st.searchResults = r?.results || []; render();
      } else { st.searchResults = null; render(); }
    } else if (act === 'm-store-detail') {
      const item = st.itemMap.get(el.dataset.id);
      if (!item) return;
      st.tab = 'store'; st.lastTabDir = 'right'; st.detailItem = item; st.detailData = null; st.loadingDetail = true; st.galleryIdx = null;
      resetScrollHard(); render({ animate: true });
      st.detailData = await api.cmd('storeGameDetails', { ...item, price: item.price ?? item.lastPrice ?? 0 }).catch(() => null);
      st.loadingDetail = false; render();
    } else if (act === 'm-detail-back') { st.detailItem = null; st.galleryIdx = null; st.lastTabDir = 'left'; resetScrollHard(); render({ animate: true }); }
    else if (act === 'm-tf') { st.chartTf = el.dataset.tf; if (st.chartCtrl) st.chartCtrl.setTimeframe(st.chartTf); render(); }
    else if (act === 'm-gal-open') { st.galleryIdx = Number(el.dataset.idx); render(); }
    else if (act === 'm-gal-step') { const len = (st.detailData?.steamDetails?.screenshots || []).length; if (len) st.galleryIdx = (st.galleryIdx + Number(el.dataset.d) + len) % len; render(); }
    else if (act === 'm-gal-close') { st.galleryIdx = null; render(); }
    else if (act === 'm-buy') { if (el.dataset.url) api.openExternal(el.dataset.url); toast('Aperto sul PC'); }
    else if (act === 'm-wl-tog' || act === 'm-wl-tog-det') {
      const item = act === 'm-wl-tog-det' ? st.detailItem : st.itemMap.get(el.dataset.id);
      if (!item) return;
      const r = await api.cmd('wishlistToggle', { ...item, price: item.price ?? item.lastPrice ?? 0 });
      if (r?.ok) { st.wishlist = r.snapshot; toast(r.added ? 'Aggiunto a Wishlist' : 'Rimosso'); render(); }
    } else if (act === 'm-wl-rm') { const r = await api.cmd('wishlistRemove', el.dataset.id); if (r?.ok) { st.wishlist = r.snapshot; render(); } }
    else if (act === 'm-wl-check') { toast('Controllo prezzi...'); const r = await api.cmd('wishlistCheckPrices'); if (r?.ok) { st.wishlist = r.snapshot; toast(`${r.checkedCount} controllati`); render(); } }
    else if (act === 'm-unlink') { const r = await api.cmd('accountsUnlink', el.dataset.plat); if (r?.ok) { st.accounts = r.snapshot; toast('Scollegato'); render(); } }
    else if (act === 'm-redeem-go') { const r = await api.cmd('storeRedeemCode', { platformId: st.redeemPlatform, code: st.redeemCode, target: 'browser' }); toast(r?.message || 'Aperto nel browser sul PC'); }
    else if (act === 'm-fan') { await api.applyGlobalFanPreset(el.dataset.preset); toast(`Ventole: ${el.dataset.preset}`); }
    else if (act === 'm-media') { await api.cmd('mediaCommand', el.dataset.key); }
    else if (act === 'm-rgb-tog') { await api.controlRgb({ on: el.dataset.on === '1' }); st.peripherals = await api.getPeripherals(); render(); }
    else if (act === 'm-rgb-col') { await api.controlRgb({ on: true, color1: el.dataset.col }); toast('Colore RGB aggiornato'); }
    else if (act === 'm-lights-all') {
      const r = await api.cmd('casaHubControlLights', { on: el.dataset.on === '1' });
      toast(r?.ok ? (el.dataset.on === '1' ? 'Luci accese' : 'Luci spente') : 'CasaHub offline');
      st.peripherals = await api.getPeripherals().catch(() => st.peripherals); render();
    } else if (act === 'm-bulb-tog') {
      const r = await api.cmd('casaHubControlLights', { bulb_id: Number(el.dataset.id), on: el.dataset.on === '1' });
      toast(r?.ok ? 'Lampadina aggiornata' : 'CasaHub offline');
      st.peripherals = await api.getPeripherals().catch(() => st.peripherals); render();
    } else if (act === 'm-lights-preset') {
      const body = { on: true, brightness: Number(el.dataset.bri || 50) };
      if (el.dataset.color) body.color = el.dataset.color;
      if (el.dataset.temp) body.color_temp = Number(el.dataset.temp);
      const r = await api.cmd('casaHubControlLights', body);
      toast(r?.ok ? 'Scena luci applicata' : 'CasaHub offline');
      st.peripherals = await api.getPeripherals().catch(() => st.peripherals); render();
    } else if (act === 'm-soc-filter') { st.socialFilter = el.dataset.filter || 'all'; render(); }
    else if (act === 'm-soc-refresh') {
      st.socialRefreshing = true; render();
      const s = await api.cmd('socialGetOverview', { forceFriends: true }).catch(() => null);
      st.socialRefreshing = false;
      if (s) { st.socialOverview = s; saveOfflineCache(); toast('Amici aggiornati'); }
      render();
    } else if (act === 'm-soc-media') {
      const key = el.dataset.key;
      const mySeq = ++mediaCmdSeq;
      mediaIgnorePollUntil = Date.now() + 2000;
      const curNp = { ...getDisplayNowPlaying() };
      if (key === 'play_pause') {
        curNp.playing = !curNp.playing;
        if (curNp.isRemote && st.spotifyPlayback) st.spotifyPlayback.isPlaying = curNp.playing;
        else if (st.socialOverview?.nowPlaying) st.socialOverview.nowPlaying.playing = curNp.playing;
        patchNowPlayingInPlace(curNp);
      }
      const spActive = st.spotifyDevices.find(d => d.isActive);
      if (st.spotifyStatus?.connected && spActive && !spActive.isLocalPc) {
        const sc = await api.cmd('spotifyControl', { action: key, deviceId: spActive.id }).catch(() => null);
        if (mySeq !== mediaCmdSeq) return;
        if (sc?.ok && sc.playback) {
          st.spotifyPlayback = sc.playback;
          patchNowPlayingInPlace(getDisplayNowPlaying());
        } else if (sc?.error) {
          toast(sc.error);
        }
      } else {
        const r = await api.cmd('mediaCommand', key).catch(() => null);
        if (mySeq !== mediaCmdSeq) return;
        if (r?.nowPlaying && st.socialOverview) {
          st.socialOverview.nowPlaying = r.nowPlaying;
          patchNowPlayingInPlace(getDisplayNowPlaying());
        }
        if (key === 'next' || key === 'prev') {
          setTimeout(async () => {
            if (mySeq !== mediaCmdSeq) return;
            const np = await api.cmd('mediaGetNowPlaying', true).catch(() => null);
            if (mySeq !== mediaCmdSeq) return;
            if (np && st.socialOverview) {
              st.socialOverview.nowPlaying = np;
              if (st.tab === 'social') patchNowPlayingInPlace(getDisplayNowPlaying());
            }
          }, 340);
        }
      }
    } else if (act === 'm-soc-mic') {
      await api.setAudioMute('capture', el.dataset.muted === '1');
      const s = await api.cmd('socialGetOverview', { forceFriends: false }).catch(() => null);
      if (s) st.socialOverview = s;
      render();
    } else if (act === 'm-soc-deafen') {
      await api.setVoiceDeafen(el.dataset.val === '1');
      const s = await api.cmd('socialGetOverview', { forceFriends: false }).catch(() => null);
      if (s) st.socialOverview = s;
      render();
    } else if (act === 'm-soc-open') { await api.openSocialApp(el.dataset.target); toast(`Aperto ${el.dataset.target}`); }
    else if (act === 'm-soc-steam') { await api.setSteamStatus(el.dataset.status); toast(`Steam → ${el.dataset.status}`); }
    else if (act === 'm-music-open') {
      st.musicSearchPlat = el.dataset.plat;
      const r = await api.cmd('musicOpen', { platformId: el.dataset.plat, target: 'auto' });
      toast(r?.ok ? `Aperto ${r.name} sul PC` : 'Errore apertura');
    } else if (act === 'm-music-search') {
      const r = await api.cmd('musicSearch', { platformId: st.musicSearchPlat, query: st.musicSearchQuery, target: 'auto' });
      toast(r?.ok ? `Ricerca su ${r.name} sul PC` : 'Errore ricerca');
    } else if (act === 'm-set-output') {
      await api.setDefaultAudio(el.dataset.id);
      toast('Uscita audio PC cambiata!');
      const s = await api.cmd('socialGetOverview', { forceFriends: false }).catch(() => null);
      if (s) st.socialOverview = s;
      render();
    } else if (act === 'm-sp-refresh') {
      toast('Ricerca dispositivi...');
      const dv = await api.cmd('spotifyGetDevices', true).catch(() => null);
      if (dv) { st.spotifyDevices = dv.devices || []; toast(dv.ok ? `${st.spotifyDevices.length} dispositivi trovati` : (dv.error || 'Errore Spotify')); }
      render();
    } else if (act === 'm-sp-transfer') {
      st.spotifyBusy = true; render();
      const tr = await api.cmd('spotifyTransferDevice', { deviceId: el.dataset.id, play: true }).catch(() => null);
      st.spotifyBusy = false;
      if (tr?.ok) {
        st.spotifyDevices = tr.devices || [];
        if (tr.playback) st.spotifyPlayback = tr.playback;
        toast(tr.warning || 'Riproduzione spostata!');
      } else {
        toast(tr?.error || 'Errore trasferimento');
      }
      render();
    } else if (act === 'm-sp-toggle-setup') {
      st.spotifySetupOpen = !st.spotifySetupOpen; render();
    } else if (act === 'm-sp-quick') {
      if (st.spotifyStatus?.configured) {
        const au = await api.cmd('spotifyStartAuth');
        toast(au?.ok ? 'Autorizza GamesHub nel browser sul PC!' : (au?.error || 'Errore Spotify'));
      } else { st.spotifySetupOpen = true; render(); }
    } else if (act === 'm-sp-copy-uri') {
      const uri = el.dataset.uri || 'http://127.0.0.1:8430/api/spotify/callback';
      if (navigator.clipboard) navigator.clipboard.writeText(uri).then(() => toast('Redirect URI copiato!')).catch(() => toast(uri));
      else toast(uri);
    } else if (act === 'm-sp-open-dash') {
      api.openExternal('https://developer.spotify.com/dashboard');
      toast('Aperta Dashboard Spotify sul PC');
    } else if (act === 'm-sp-save-connect') {
      const draft = String(st.spotifyDraftId || '').trim();
      if (draft) {
        const sv = await api.cmd('spotifySaveClientId', draft);
        if (!sv?.ok) { toast(sv?.error || 'Client ID non valido'); return; }
        st.spotifyStatus = sv.status; st.spotifyDraftId = '';
      }
      const au = await api.cmd('spotifyStartAuth');
      toast(au?.ok ? 'Autorizza GamesHub nel browser sul PC!' : (au?.error || 'Errore login Spotify'));
      render();
    } else if (act === 'm-sp-disconnect') {
      const r = await api.cmd('spotifyDisconnect', false);
      if (r?.ok) { st.spotifyStatus = r.status; st.spotifyDevices = []; st.spotifyPlayback = null; toast('Spotify Connect scollegato'); render(); }
    } else if (act === 'm-copy-url') {
      if (navigator.clipboard && el.dataset.url) navigator.clipboard.writeText(el.dataset.url).then(() => toast('Copiato: ' + el.dataset.url)).catch(() => toast(el.dataset.url));
    } else if (act === 'm-cloud-pc') {
      const r = await api.cmd('cloudLaunch', { id: el.dataset.id, mode: 'app' }).catch(() => null);
      toast(r?.ok ? `Avvio ${r.name} sul PC...` : (r?.error || 'Errore avvio'));
    } else if (act === 'm-save-server-url') {
      const inp = document.getElementById('mServerUrlInput');
      const tokInp = document.getElementById('mServerTokenInput');
      const rawFull = String(inp ? inp.value : (st.serverUrlDraft || '')).trim();
      let extractedToken = String(tokInp ? tokInp.value : (st.serverTokenDraft || '')).trim();
      let rawBase = rawFull;
      try {
        const parsed = new URL(normalizeServerUrl(rawFull));
        const qTok = parsed.searchParams.get('token');
        if (qTok) extractedToken = qTok.trim();
        parsed.search = '';
        parsed.hash = '';
        rawBase = parsed.toString();
      } catch {}
      const raw = normalizeServerUrl(rawBase);
      st.serverUrlDraft = raw;
      st.serverTokenDraft = extractedToken;
      if (!raw || !/^https?:\/\/[^/]+/i.test(raw)) {
        st.connError = 'Indirizzo non valido. Incolla il link di pairing mostrato sul PC.';
        st.connOkMsg = '';
        render();
        return;
      }
      if (!extractedToken) {
        st.connError = 'Token di pairing mancante. Copia il link completo con ?token=... dal PC (Sistema → Companion LAN).';
        st.connOkMsg = '';
        render();
        return;
      }
      st.connTesting = true;
      st.connError = '';
      st.connOkMsg = '';
      render();
      const test = typeof window.GH_TEST_SERVER === 'function'
        ? await window.GH_TEST_SERVER(raw, extractedToken)
        : { ok: true, url: raw, token: extractedToken, latencyMs: 0 };
      st.connTesting = false;
      if (!test || !test.ok) {
        st.connError = (test && test.error) || `Server non raggiungibile (${raw}).`;
        render();
        return;
      }
      try { localStorage.setItem('gh_server_url', test.url || raw); } catch {}
      try {
        if (typeof window.GH_SET_PAIRING_TOKEN === 'function') window.GH_SET_PAIRING_TOKEN(test.token || extractedToken);
        else localStorage.setItem('gh_companion_token', test.token || extractedToken);
      } catch {}
      st.connOkMsg = `✓ Connesso al PC (${test.latencyMs}ms)! Caricamento...`;
      st.offline = false;
      st.offlineCode = '';
      if (typeof window.GH_RECONNECT_EVENTS === 'function') window.GH_RECONNECT_EVENTS();
      st.tab = 'library';
      render();
      boot();
    } else if (act === 'm-goto-pairing') {
      st.tab = 'system';
      render();
    } else if (act === 'm-qr-stop') {
      stopQrScanner();
      render();
    } else if (act === 'm-qr-scan') {
      startQrScanner();
    } else if (act === 'm-clear-server-url') {
      try { localStorage.removeItem('gh_server_url'); } catch {}
      try {
        if (typeof window.GH_SET_PAIRING_TOKEN === 'function') window.GH_SET_PAIRING_TOKEN('');
        else localStorage.removeItem('gh_companion_token');
      } catch {}
      st.serverUrlDraft = '';
      st.serverTokenDraft = '';
      st.connError = '';
      st.connOkMsg = '';
      toast('Indirizzo e token PC rimossi');
      render();
    } else if (act === 'm-update-check') {
      toast('Controllo aggiornamenti...');
      const u = await checkMobileUpdate(true);
      if (u?.updateAvailable) { st.appUpdateNotesOpen = true; toast(`Nuova versione v${u.latestVersion}!`); }
      else if (u?.ok) toast('App aggiornata!');
      else toast('Impossibile controllare ora');
      render();
    } else if (act === 'm-update-notes') {
      st.appUpdateNotesOpen = !st.appUpdateNotesOpen;
      render();
    } else if (act === 'm-toggle-hidden') {
      st.showHidden = !st.showHidden;
      render();
    } else if (act === 'm-lib-toggle-hidden') {
      const r = await api.cmd('libToggleHidden', el.dataset.id).catch(() => null);
      if (r && r.meta && Array.isArray(r.meta.hiddenGames)) st.hiddenGames = r.meta.hiddenGames;
      toast(st.hiddenGames.includes(el.dataset.id) ? 'Gioco nascosto' : 'Gioco ripristinato');
      render();
    } else if (act === 'm-retry-sync') {
      toast('Riconnessione al PC...'); boot();
    } else if (act === 'm-sleep') {
      if (!st.sleepArmed) { st.sleepArmed = true; render(); setTimeout(() => { st.sleepArmed = false; if (st.tab === 'cockpit') render(); }, 4000); return; }
      st.sleepArmed = false; toast('Sospensione S3...'); api.suspendPc();
    }
  });

  let qrStream = null;
  let qrRaf = null;
  function stopQrScanner() {
    st.qrScanning = false;
    if (qrRaf) { cancelAnimationFrame(qrRaf); qrRaf = null; }
    if (qrStream) {
      try { qrStream.getTracks().forEach(t => t.stop()); } catch {}
      qrStream = null;
    }
  }
  async function startQrScanner() {
    if (st.qrScanning) { stopQrScanner(); render(); return; }
    if (typeof window.BarcodeDetector !== 'function' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      st.connError = 'Scanner QR integrato non supportato in questo browser: inquadra il QR con la fotocamera del telefono oppure incolla il link di pairing qui sopra.';
      render();
      return;
    }
    try {
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      qrStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      st.qrScanning = true;
      st.connError = '';
      render();
      const video = document.getElementById('mQrVideo');
      if (!video) { stopQrScanner(); return; }
      video.srcObject = qrStream;
      await video.play().catch(() => {});
      const tick = async () => {
        if (!st.qrScanning || !video) return;
        try {
          const codes = await detector.detect(video);
          if (codes && codes.length && codes[0].rawValue) {
            const val = String(codes[0].rawValue).trim();
            stopQrScanner();
            st.serverUrlDraft = val;
            try {
              const p = new URL(normalizeServerUrl(val));
              const qTok = p.searchParams.get('token');
              if (qTok) st.serverTokenDraft = qTok.trim();
            } catch {}
            render();
            const btn = document.querySelector('[data-act="m-save-server-url"]');
            if (btn) btn.click();
            return;
          }
        } catch {}
        qrRaf = requestAnimationFrame(tick);
      };
      qrRaf = requestAnimationFrame(tick);
    } catch (err) {
      stopQrScanner();
      st.connError = `Accesso fotocamera negato o non disponibile (${String((err && err.message) || 'permesso negato')}). Puoi inquadrare il QR con la fotocamera del telefono o incollare il link.`;
      render();
    }
  }

  // Never rebuild DOM on telemetry tick — smooth 120Hz in-place patch!
  api.onTelemetry(t => patchLiveTelemetry(t));

  async function boot() {
    const isNative = Boolean(window.GH_NATIVE_COMPANION || window.Capacitor);
    const savedBase = (typeof window.GH_GET_API_BASE === 'function') ? window.GH_GET_API_BASE() : '';
    const savedTok = (typeof window.GH_GET_PAIRING_TOKEN === 'function') ? window.GH_GET_PAIRING_TOKEN() : '';
    if (isNative && (!savedBase || !savedTok)) {
      st.tab = 'system';
      st.offline = false;
      st.offlineCode = '';
      if (savedBase && !savedTok) {
        st.connError = 'Token di pairing mancante: scansiona il QR o incolla il link completo da GamesHub PC → Sistema → Companion LAN.';
      }
      render();
      return;
    }
    const cached = loadOfflineCache();
    if (cached && !st.games.length) {
      st.games = cached.games || [];
      st.platformSummary = cached.platformSummary || [];
      st.feed = cached.feed || null;
      st.wishlist = cached.wishlist || st.wishlist;
      st.accounts = cached.accounts || null;
      st.companion = cached.companion || null;
      st.gameProfiles = cached.gameProfiles || {};
      st.socialOverview = cached.socialOverview || null;
      st.musicAccounts = cached.musicAccounts || null;
      st.cloudStatus = cached.cloudStatus || null;
      st.offlineAt = cached.updatedAt || null;
      render();
    }

    // Diagnostic ping first so 401 (bad token) vs 403 (LAN disabled) vs unreachable are clearly distinguished
    try {
      await api.cmd('ping');
    } catch (pingErr) {
      const code = (pingErr && pingErr.code) || 'UNREACHABLE';
      st.offline = true;
      st.offlineCode = code;
      st.offlineAt = cached?.updatedAt || null;
      if (code === 'UNAUTHORIZED') {
        st.connError = pingErr.message || 'Token rifiutato (401): riaccoppia il telefono con il QR o il nuovo link dal PC.';
        if (isNative) st.tab = 'system';
      } else if (code === 'LAN_DISABLED') {
        st.connError = pingErr.message || 'Accesso LAN disattivato sul PC (403): attiva LAN: ON in GamesHub → Sistema.';
        if (isNative) st.tab = 'system';
      }
      render();
      return;
    }

    const [lib, tel, perif, acc, wl, feed, comp, profs, soc, mus, sp, cld, libMeta] = await Promise.all([
      api.getLibrary().catch(() => null),
      api.getTelemetry().catch(() => null),
      api.getPeripherals().catch(() => null),
      api.cmd('accountsGet').catch(() => null),
      api.cmd('wishlistGet').catch(() => null),
      api.cmd('storeGetFeed', {}).catch(() => null),
      api.cmd('getCompanionInfo').catch(() => null),
      api.getGameProfiles().catch(() => null),
      api.cmd('socialGetOverview', { forceFriends: false }).catch(() => null),
      api.cmd('musicGetAccounts').catch(() => null),
      api.cmd('spotifyGetStatus').catch(() => null),
      api.cmd('cloudGetStatus').catch(() => null),
      api.cmd('libMetaGet').catch(() => null)
    ]);

    if (!lib && !tel) {
      st.offline = true;
      st.offlineCode = 'UNREACHABLE';
      st.offlineAt = cached?.updatedAt || null;
      render();
      return;
    }

    st.offline = false;
    st.offlineCode = '';
    st.offlineAt = null;
    st.connError = '';
    if (lib) { st.games = lib.games || []; st.platformSummary = lib.platformSummary || []; }
    if (tel) st.telemetry = tel;
    if (perif) st.peripherals = perif;
    if (acc) st.accounts = acc;
    if (wl) st.wishlist = wl;
    if (feed) st.feed = feed;
    if (comp) st.companion = comp;
    if (profs) st.gameProfiles = profs;
    if (soc) st.socialOverview = soc;
    if (mus) st.musicAccounts = mus;
    if (cld) st.cloudStatus = cld;
    if (libMeta && Array.isArray(libMeta.hiddenGames)) st.hiddenGames = libMeta.hiddenGames;
    if (sp) {
      st.spotifyStatus = sp;
      if (sp.connected) {
        const dv = await api.cmd('spotifyGetDevices', false).catch(() => null);
        if (dv?.devices) st.spotifyDevices = dv.devices;
      }
    }
    saveOfflineCache();
    render();
    syncSocialPoll();
    checkMobileUpdate(false).then(u => {
      if (u && st.tab === 'system') render();
    }).catch(() => {});
  }
  boot();
})();
