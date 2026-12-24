window.GH_TABS = window.GH_TABS || {};

window.GH_TABS.store = (function () {
  const FALLBACK_PLATFORMS = [
    { id: 'steam', name: 'Steam', brandKey: 'Steam', storeUrl: 'https://store.steampowered.com/?l=italian', redeemUrl: 'https://store.steampowered.com/account/registerkey', hasPrefillRedeem: true, nativeStoreUri: 'steam://store/', nativeRedeemUri: 'steam://open/main', tip: 'Il codice viene precompilato automaticamente nella pagina ufficiale Steam.' },
    { id: 'xbox', name: 'Xbox', brandKey: 'Xbox', storeUrl: 'https://www.xbox.com/it-IT/games/all-games/pc', redeemUrl: 'https://redeem.microsoft.com/', hasPrefillRedeem: false, nativeStoreUri: 'xbox://', nativeRedeemUri: 'ms-windows-store://redeem', tip: 'Usa Apri App Ufficiale per il riscatto del Microsoft Store oppure riscatta nella sessione Xbox.' },
    { id: 'epic', name: 'Epic Games', brandKey: 'Epic', storeUrl: 'https://store.epicgames.com/it/', redeemUrl: 'https://store.epicgames.com/it/redeem', hasPrefillRedeem: false, nativeStoreUri: 'com.epicgames.launcher://store', nativeRedeemUri: 'com.epicgames.launcher://store', tip: 'Codice copiato negli appunti: incollalo nella pagina Epic Redeem.' },
    { id: 'gog', name: 'GOG', brandKey: 'GOG', storeUrl: 'https://www.gog.com/en/games?discounted=true', redeemUrl: 'https://www.gog.com/redeem', hasPrefillRedeem: true, nativeStoreUri: 'goggalaxy://', nativeRedeemUri: 'goggalaxy://', tip: 'Il codice viene precompilato automaticamente nella pagina GOG Redeem.' },
    { id: 'amazon', name: 'Amazon Gaming', brandKey: 'Amazon', storeUrl: 'https://gaming.amazon.com/home', redeemUrl: 'https://gaming.amazon.com/home', hasPrefillRedeem: false, nativeStoreUri: 'amazon-games://', nativeRedeemUri: null, tip: 'Apre Prime/Amazon Gaming con la tua sessione collegata.' },
    { id: 'ea', name: 'EA App', brandKey: 'EA', storeUrl: 'https://www.ea.com/it-it/games', redeemUrl: 'https://www.ea.com/redeem', hasPrefillRedeem: false, nativeStoreUri: 'origin2://', nativeRedeemUri: 'origin2://', tip: 'Codice copiato negli appunti: incollalo su EA Redeem o nella EA App.' },
    { id: 'ubisoft', name: 'Ubisoft', brandKey: 'Ubisoft', storeUrl: 'https://store.ubisoft.com/it/home', redeemUrl: 'https://redeem.ubisoft.com/', hasPrefillRedeem: false, nativeStoreUri: 'uplay://', nativeRedeemUri: 'uplay://', tip: 'Codice copiato negli appunti: incollalo su Ubisoft Redeem o Connect.' },
    { id: 'battlenet', name: 'Battle.net', brandKey: 'Battle.net', storeUrl: 'https://eu.shop.battle.net/it-it', redeemUrl: 'https://account.battle.net/overview', hasPrefillRedeem: false, nativeStoreUri: 'battlenet://', nativeRedeemUri: 'battlenet://', tip: 'Codice copiato negli appunti: incollalo nella sezione Riscatta un codice.' },
    { id: 'playstation', name: 'PlayStation', brandKey: 'PS5 Remote', storeUrl: 'https://store.playstation.com/it-it/pages/latest', redeemUrl: 'https://store.playstation.com/it-it/pages/latest', hasPrefillRedeem: false, nativeStoreUri: null, nativeRedeemUri: null, tip: 'Codice copiato negli appunti: menu profilo PlayStation Store → Riscatta codice.' }
  ];

  const API_PROVIDERS = [
    { id: 'itad', title: 'IsThereAnyDeal', badge: 'OPZIONALE', desc: 'Solo se hai già una chiave ITAD (le nuove registrazioni su ITAD sono temporaneamente in pausa; GamesHub funziona comunque senza chiave).', url: 'https://isthereanydeal.com/apps/my/', placeholder: 'Incolla chiave API ITAD...' },
    { id: 'steam', title: 'Steam Web API', badge: 'OPZIONALE', desc: 'Sincronizza tutti i giochi Steam posseduti non installati, Wishlist e Amici live.', url: 'https://steamcommunity.com/dev/apikey', placeholder: 'Incolla Steam Web API Key...' },
    { id: 'openxbl', title: 'OpenXBL', badge: 'OPZIONALE', desc: 'Stato amici Xbox Live e giochi in esecuzione (piano gratuito su xbl.io).', url: 'https://xbl.io/console', placeholder: 'Incolla chiave X-Authorization...' }
  ];

  const TARGET_PRICE_STEPS = [null, 30, 20, 15, 10, 5];

  const DEFAULT_CATALOG_ORDER = ['steam', 'epic', 'gog', 'xbox', 'ea', 'ubisoft', 'battlenet', 'amazon'];
  const DEFAULT_CATALOG_CATEGORIES = [
    { id: 'all', label: 'Tutti i generi' },
    { id: 'action', label: 'Azione' },
    { id: 'rpg', label: 'GDR / RPG' },
    { id: 'adventure', label: 'Avventura' },
    { id: 'shooter', label: 'Sparatutto' },
    { id: 'strategy', label: 'Strategia' },
    { id: 'simulation', label: 'Simulazione' },
    { id: 'racing', label: 'Corse' },
    { id: 'sports', label: 'Sport' },
    { id: 'indie', label: 'Indie' },
    { id: 'horror', label: 'Horror' },
    { id: 'coop', label: 'Co-op' },
    { id: 'fighting', label: 'Picchiaduro' },
    { id: 'platformer', label: 'Platform' },
    { id: 'free', label: 'Gratis / F2P' }
  ];
  const SORT_LABELS = {
    popular: 'Popolari',
    price_asc: 'Prezzo ↑',
    price_desc: 'Prezzo ↓',
    new: 'Novità',
    cut: 'Sconto %'
  };

  const st = {
    subView: 'deals',
    platformFilter: 'all',
    dealFilter: 'all',
    upcomingFilter: 'all',
    priceMin: '',
    priceMax: '',
    catalogMeta: null,
    catalog: {
      platformId: 'steam',
      sort: 'popular',
      category: 'all',
      onSaleOnly: false,
      pricePreset: 'all',
      priceMin: '',
      priceMax: '',
      page: 0,
      items: [],
      hasMore: false,
      loading: false,
      totalHint: '',
      storeOnly: false,
      capability: null,
      error: null
    },
    query: '',
    searchResults: null,
    searching: false,
    loadingFeed: false,
    feed: null,
    accounts: null,
    wishlist: { items: [], alerts: [], unreadCount: 0 },
    checkingPrices: false,
    redeemPlatform: 'steam',
    redeemCode: '',
    keyDrafts: { itad: '', steam: '', openxbl: '' },
    savingKey: null,
    syncingSteam: false,
    detailItem: null,
    detailData: null,
    loadingDetail: false,
    reviewFilter: 'all',
    reviewSource: 'all',
    loadingReviews: false,
    chartTf: 'MAX',
    chartModalOpen: false,
    galleryIdx: null,
    newsModalItem: null,
    chartCtrlInline: null,
    chartCtrlModal: null,
    focusListenerBound: false,
    lastCtx: null,
    itemMap: new Map()
  };

  function getPlatforms() {
    return (st.accounts && Array.isArray(st.accounts.platforms) && st.accounts.platforms.length)
      ? st.accounts.platforms
      : FALLBACK_PLATFORMS;
  }

  function findPlat(id) {
    return getPlatforms().find(p => p.id === id) || getPlatforms()[0];
  }

  function normKey(item) {
    if (!item) return '';
    if (item.steamAppId) return `steam:${item.steamAppId}`;
    if (item.id && String(item.id).startsWith('steam:')) return String(item.id);
    return `title:${String(item.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`;
  }

  function isWishlisted(item) {
    const k = normKey(item);
    return st.wishlist.items.find(w => w.id === k) || null;
  }

  function fmtPrice(amount, currency) {
    const n = Number(amount || 0);
    if (n <= 0) return 'GRATIS';
    return currency === 'USD' ? `$${n.toFixed(2)}` : `${n.toFixed(2).replace('.', ',')} €`;
  }

  function fmtShortDate(iso) {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return String(iso);
      return d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: '2-digit' });
    } catch {
      return String(iso);
    }
  }

  function destroyCharts() {
    if (st.chartCtrlInline) { try { st.chartCtrlInline.destroy(); } catch {} st.chartCtrlInline = null; }
    if (st.chartCtrlModal) { try { st.chartCtrlModal.destroy(); } catch {} st.chartCtrlModal = null; }
  }

  async function loadAccounts(ctx) {
    try {
      const snap = await ctx.api.cmd('accountsGet');
      if (snap && Array.isArray(snap.platforms)) {
        st.accounts = snap;
        if (ctx.state.activeTab === 'store' && !ctx.state.showGameDetail) ctx.render();
      }
    } catch {}
  }

  async function loadWishlist(ctx) {
    try {
      const snap = await ctx.api.cmd('wishlistGet');
      if (snap && Array.isArray(snap.items)) {
        st.wishlist = snap;
        if (ctx.state.activeTab === 'store' && !ctx.state.showGameDetail) ctx.render();
      }
    } catch {}
  }

  async function loadFeed(ctx, force = false) {
    if (st.loadingFeed) return;
    st.loadingFeed = true;
    if (ctx.state.activeTab === 'store' && !ctx.state.showGameDetail) ctx.render();
    try {
      const data = await ctx.api.cmd('storeGetFeed', { force });
      if (data) st.feed = data;
    } catch {
      ctx.showToast('Errore caricamento offerte store');
    } finally {
      st.loadingFeed = false;
      if (ctx.state.activeTab === 'store' && !ctx.state.showGameDetail) ctx.render();
    }
  }

  async function runSearch(ctx) {
    const q = String(st.query || '').trim();
    if (q.length < 2) { st.searchResults = null; ctx.render(); return; }
    st.searching = true;
    ctx.render();
    try {
      const res = await ctx.api.cmd('storeSearch', { query: q });
      st.searchResults = res && Array.isArray(res.results) ? res.results : [];
    } catch {
      st.searchResults = [];
      ctx.showToast('Errore ricerca negozi');
    } finally {
      st.searching = false;
      if (ctx.state.activeTab === 'store' && !ctx.state.showGameDetail) ctx.render();
    }
  }

  async function openDetail(item, ctx) {
    destroyCharts();
    st.detailItem = item;
    st.detailData = null;
    st.loadingDetail = true;
    st.reviewFilter = 'all';
    st.reviewSource = 'all';
    st.chartTf = 'MAX';
    st.chartModalOpen = false;
    st.galleryIdx = null;
    st.newsModalItem = null;
    ctx.render();
    try {
      const data = await ctx.api.cmd('storeGameDetails', {
        id: item.id,
        steamAppId: item.steamAppId || null,
        gogId: item.gogId || null,
        itadId: item.itadId || null,
        title: item.title,
        platformId: item.platformId || 'steam',
        platform: item.platform || 'Steam',
        storeName: item.storeName || item.platform || 'Steam',
        releaseDate: item.releaseDate || null,
        price: typeof item.price === 'number' ? item.price : (typeof item.lastPrice === 'number' ? item.lastPrice : 0),
        regularPrice: item.regularPrice ?? item.price ?? 0,
        currency: item.currency || 'EUR',
        url: item.url || ''
      });
      if (st.detailItem && st.detailItem.title === item.title) {
        st.detailData = data;
      }
    } catch {
      ctx.showToast('Errore caricamento scheda gioco');
    } finally {
      st.loadingDetail = false;
      if (ctx.state.activeTab === 'store' && !ctx.state.showGameDetail && st.detailItem) ctx.render();
    }
  }

  function coverImgHtml(item, escapeHtml) {
    if (!item.imageUrl) {
      return `<div class="w-full h-full flex items-center justify-center bg-[#0D0918] text-xs font-black uppercase text-white/60 p-3 text-center">${escapeHtml(item.title)}</div>`;
    }
    const fb = item.fallbackImageUrl || '';
    return `<img src="${escapeHtml(item.imageUrl)}" data-fallback="${escapeHtml(fb)}" alt="${escapeHtml(item.title)}" class="gh-cover-img w-full h-full object-cover block" loading="lazy" onerror="if(this.dataset.fallback && this.src !== this.dataset.fallback){this.src=this.dataset.fallback; this.dataset.fallback='';}else{this.style.display='none'; this.nextElementSibling.style.display='flex';}" />
            <div class="hidden w-full h-full items-center justify-center bg-[#0D0918] text-xs font-black uppercase text-white/60 p-3 text-center">${escapeHtml(item.title)}</div>`;
  }

  async function loadCatalogMeta(ctx) {
    if (st.catalogMeta) return st.catalogMeta;
    try {
      const meta = await ctx.api.cmd('storeGetCatalogMeta');
      if (meta && meta.ok) {
        st.catalogMeta = meta;
        if (ctx.state.activeTab === 'store' && !ctx.state.showGameDetail) ctx.render();
      }
    } catch {}
    return st.catalogMeta;
  }

  function getCatalogCapability(platformId) {
    if (st.catalog.platformId === platformId && st.catalog.capability) return st.catalog.capability;
    return (st.catalogMeta && st.catalogMeta.platforms && st.catalogMeta.platforms[platformId]) || null;
  }

  async function loadPlatformCatalog(ctx, platformId, opts = {}) {
    if (!platformId || platformId === 'all') return;
    const cap = (st.catalogMeta && st.catalogMeta.platforms && st.catalogMeta.platforms[platformId]) || null;
    const switchingPlat = st.catalog.platformId !== platformId;
    const append = Boolean(opts.append) && !switchingPlat;
    const rawSort = opts.sort !== undefined ? opts.sort : (switchingPlat ? 'popular' : st.catalog.sort);
    const sort = cap && Array.isArray(cap.supportedSorts) && cap.supportedSorts.length && !cap.supportedSorts.includes(rawSort)
      ? cap.supportedSorts[0]
      : rawSort;
    const rawCat = opts.category !== undefined ? opts.category : (switchingPlat ? 'all' : st.catalog.category);
    const category = cap && cap.supportsCategories && cap.supportedCategories.includes(rawCat)
      ? rawCat
      : (cap ? 'all' : rawCat);
    const onSaleOnly = opts.onSaleOnly !== undefined ? Boolean(opts.onSaleOnly) : (switchingPlat ? false : Boolean(st.catalog.onSaleOnly));
    const nextPage = append ? st.catalog.page + 1 : 0;

    st.catalog = {
      ...st.catalog,
      platformId,
      sort,
      category,
      onSaleOnly,
      loading: true,
      error: null,
      page: append ? st.catalog.page : 0,
      items: append ? st.catalog.items : [],
      capability: cap || (switchingPlat ? null : st.catalog.capability)
    };
    if (ctx.state.activeTab === 'store' && !ctx.state.showGameDetail) ctx.render();

    try {
      const res = await ctx.api.cmd('storeGetPlatformCatalog', { platformId, page: nextPage, sort, category, onSaleOnly });
      if (st.catalog.platformId !== platformId || st.catalog.category !== category || st.catalog.sort !== sort || st.catalog.onSaleOnly !== onSaleOnly) return;
      if (res && res.ok) {
        st.catalog = {
          ...st.catalog,
          platformId,
          sort,
          category: res.category || category,
          onSaleOnly,
          page: res.page || 0,
          items: append ? [...st.catalog.items, ...(res.items || [])] : (res.items || []),
          hasMore: Boolean(res.hasMore),
          totalHint: res.totalHint || '',
          storeOnly: Boolean(res.storeOnly),
          capability: res.capability || cap || null,
          error: null,
          loading: false
        };
      } else {
        st.catalog.loading = false;
        st.catalog.error = (res && res.error) || 'Errore caricamento catalogo';
      }
    } catch (err) {
      st.catalog.loading = false;
      st.catalog.error = err?.message || 'Errore di rete';
    } finally {
      if (ctx.state.activeTab === 'store' && !ctx.state.showGameDetail) ctx.render();
    }
  }

  function matchesCatalogPrice(item) {
    const p = Number(item.price || 0);
    if (st.catalog.pricePreset === 'free' && p > 0) return false;
    if (st.catalog.pricePreset === 'under10' && !(p > 0 && p <= 10)) return false;
    if (st.catalog.pricePreset === 'under20' && !(p > 0 && p <= 20)) return false;
    if (st.catalog.pricePreset === 'under40' && !(p > 0 && p <= 40)) return false;
    const minV = st.catalog.priceMin !== '' ? Number(st.catalog.priceMin) : null;
    const maxV = st.catalog.priceMax !== '' ? Number(st.catalog.priceMax) : null;
    if (minV !== null && !Number.isNaN(minV) && p < minV) return false;
    if (maxV !== null && !Number.isNaN(maxV) && p > maxV) return false;
    return true;
  }

  function matchesPriceRange(item) {
    const p = Number(item.price || 0);
    const minV = st.priceMin !== '' ? Number(st.priceMin) : null;
    const maxV = st.priceMax !== '' ? Number(st.priceMax) : null;
    if (minV !== null && !Number.isNaN(minV) && p < minV) return false;
    if (maxV !== null && !Number.isNaN(maxV) && p > maxV) return false;
    return true;
  }

  function filterItems(items) {
    return (items || []).filter(item => {
      if (st.platformFilter !== 'all' && item.platformId !== st.platformFilter) return false;
      if (st.dealFilter === 'free' && !item.isFree) return false;
      if (st.dealFilter === 'under10' && !(item.price > 0 && item.price <= 10)) return false;
      if (st.dealFilter === 'cut50' && Number(item.discountPct || 0) < 50) return false;
      if (st.dealFilter === 'low' && !item.isHistoricalLow) return false;
      if (!matchesPriceRange(item)) return false;
      return true;
    });
  }

  function renderHeader(ctx) {
    const linkedCount = st.accounts ? st.accounts.linkedCount : 0;
    const totalCount = st.accounts ? st.accounts.totalCount : 9;
    const wlCount = st.wishlist.items.length;
    const unread = st.wishlist.unreadCount || 0;
    const tabCls = id => st.subView === id && !st.detailItem
      ? 'border-violet-400/80 bg-violet-500/25 text-white'
      : 'border-violet-500/20 bg-violet-950/25 text-white/65 hover:text-white';

    return `
      <div class="gh-panel gh-cut-md gh-corners p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-3">
          <h1 class="text-xl sm:text-2xl font-black uppercase tracking-tight"><span class="gh-slash">///</span>Negozi &amp; Offerte</h1>
          <button data-action="store-sub" data-sub="accounts" class="gh-cut-sm px-2.5 py-1 border border-emerald-400/40 bg-emerald-950/45 text-emerald-200 text-[11px] font-mono font-bold cursor-pointer">
            Account: ${linkedCount}/${totalCount}
          </button>
        </div>
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <button data-action="store-sub" data-sub="deals" class="gh-cut-sm px-3.5 py-2 border font-black uppercase cursor-pointer ${tabCls('deals')}">Offerte &amp; Vetrina</button>
          <button data-action="store-sub" data-sub="catalog" class="gh-cut-sm px-3.5 py-2 border font-black uppercase cursor-pointer ${tabCls('catalog')}">Cataloghi Store</button>
          <button data-action="store-sub" data-sub="upcoming" class="gh-cut-sm px-3.5 py-2 border font-black uppercase cursor-pointer ${tabCls('upcoming')}">Prossime Uscite</button>
          <button data-action="store-sub" data-sub="wishlist" class="relative gh-cut-sm px-3.5 py-2 border font-black uppercase cursor-pointer ${tabCls('wishlist')}">
            Wishlist ${wlCount ? `[${wlCount}]` : ''}
            ${unread ? `<span class="w-2.5 h-2.5 rounded-full bg-rose-400 absolute -top-1 -right-1 border border-black"></span>` : ''}
          </button>
          <button data-action="store-sub" data-sub="accounts" class="gh-cut-sm px-3.5 py-2 border font-black uppercase cursor-pointer ${tabCls('accounts')}">Account &amp; API</button>
          <button data-action="store-sub" data-sub="redeem" class="gh-cut-sm px-3.5 py-2 border font-black uppercase cursor-pointer ${tabCls('redeem')}">Riscatta Codice</button>
        </div>
      </div>
    `;
  }

  function renderOfferCard(item, ctx) {
    const { escapeHtml, platforms } = ctx;
    st.itemMap.set(item.id, item);
    const isInstalled = item.ownershipState === 'installed';
    const isOwned = item.ownershipState === 'owned';
    const wl = isWishlisted(item);
    const brand = platforms.PLATFORM_BRAND[item.platform] || platforms.PLATFORM_BRAND.Local;

    const badgeRight = item.isUpcoming
      ? `<span class="absolute top-2 right-2 z-5 gh-cut-sm px-2 py-0.5 ${item.isPreorder ? 'bg-amber-500 text-black' : 'bg-sky-500 text-black'} text-[10px] font-black uppercase">${item.isPreorder ? 'PREORDER' : 'IN ARRIVO'}</span>`
      : (item.isFree
        ? `<span class="absolute top-2 right-2 z-5 gh-cut-sm px-2 py-0.5 bg-emerald-500 text-black text-[10px] font-black uppercase">GRATIS</span>`
        : (item.discountPct > 0
          ? `<span class="absolute top-2 right-2 z-5 gh-cut-sm px-2 py-0.5 bg-violet-500/90 text-white text-[10px] font-black font-mono">-${item.discountPct}%</span>`
          : ''));

    const primaryBtn = isInstalled
      ? `<button data-action="store-play" data-game-id="${escapeHtml(item.localGameId)}" class="gh-cut-sm flex-1 py-2 text-[11px] font-black uppercase bg-emerald-500/25 border border-emerald-400/70 text-emerald-200 hover:bg-emerald-500/35 cursor-pointer">▶ Gioca</button>`
      : (isOwned
        ? `<button data-action="store-install" data-platform="${escapeHtml(item.platformId)}" data-uri="${escapeHtml(item.installUri || '')}" data-url="${escapeHtml(item.url || '')}" data-appid="${escapeHtml(item.steamAppId || '')}" class="gh-cut-sm flex-1 py-2 text-[11px] font-black uppercase bg-sky-500/25 border border-sky-400/70 text-sky-200 hover:bg-sky-500/35 cursor-pointer">⬇ Installa</button>`
        : `<button data-action="store-buy" data-platform="${escapeHtml(item.platformId)}" data-url="${escapeHtml(item.url || '')}" class="gh-btn-primary flex-1 py-2 text-[11px] cursor-pointer">${item.isUpcoming ? (item.isPreorder ? 'Preordina' : 'Scopri') : (item.isFree ? 'Riscatta' : 'Acquista')}</button>`);

    return `
      <div class="gh-panel gh-cut-md gh-cover-card flex flex-col overflow-hidden">
        <button data-action="store-open-detail" data-item-id="${escapeHtml(item.id)}" class="gh-cover-media relative aspect-video w-full bg-[#090612] text-left cursor-pointer block">
          ${coverImgHtml(item, escapeHtml)}
          <div class="gh-cover-sweep"></div>
          <div class="absolute inset-0 bg-gradient-to-t from-[#080510] via-transparent to-transparent opacity-80"></div>
          ${platforms.platformBadge(item.platform, 'absolute top-2 left-2 z-5 w-7 h-7', 15)}
          ${badgeRight}
          <div class="absolute bottom-2 left-2 right-2 z-5 flex items-center justify-between gap-1">
            ${item.isHistoricalLow && !item.isUpcoming ? `<span class="gh-cut-sm px-1.5 py-0.5 bg-amber-500/90 text-black text-[9px] font-black uppercase">Minimo Storico</span>` : `<span></span>`}
            ${item.reviewLabel ? `<span class="gh-cut-sm px-1.5 py-0.5 bg-black/75 border border-white/20 text-[10px] font-mono text-emerald-300 font-bold">★ ${escapeHtml(item.reviewLabel)}</span>` : ''}
          </div>
        </button>
        <div class="p-3 flex-1 flex flex-col justify-between gap-2.5">
          <button data-action="store-open-detail" data-item-id="${escapeHtml(item.id)}" class="text-left cursor-pointer">
            <div class="text-sm font-black uppercase text-white leading-tight line-clamp-2 hover:text-violet-300">${escapeHtml(item.title)}</div>
            <div class="flex items-center justify-between gap-2 mt-1 text-[11px] font-mono">
              <span style="color:${brand.color}">${escapeHtml(item.storeName || item.platform)}</span>
              ${item.isUpcoming && item.releaseDate ? `<span class="text-amber-200/80">${escapeHtml(fmtShortDate(item.releaseDate))}</span>` : (item.endsAt ? `<span class="text-white/50">fino al ${fmtShortDate(item.endsAt)}</span>` : '')}
            </div>
          </button>
          <div class="space-y-2">
            <div class="flex items-baseline justify-end gap-2 font-mono">
              ${item.regularPrice > item.price && item.regularPrice > 0 ? `<span class="text-[11px] text-white/40 line-through">${fmtPrice(item.regularPrice, item.currency)}</span>` : ''}
              <span class="text-base font-black ${item.isFree ? 'text-emerald-300' : 'text-white'}">${item.isUpcoming && item.price <= 0 ? 'ANNUNCIATO' : fmtPrice(item.price, item.currency)}</span>
            </div>
            <div class="flex items-center gap-1.5">
              ${primaryBtn}
              <button data-action="wl-toggle" data-item-id="${escapeHtml(item.id)}" data-nav-ignore="1" title="${wl ? 'Rimuovi da Wishlist' : 'Aggiungi a Wishlist'}" class="gh-cut-sm w-9 py-2 border text-xs font-black cursor-pointer shrink-0 ${wl ? 'border-rose-400/75 bg-rose-950/60 text-rose-300' : 'border-violet-500/25 bg-violet-950/30 text-white/65 hover:text-white'}">${wl ? '♥' : '♡'}</button>
              <button data-action="store-buy-ext" data-url="${escapeHtml(item.url || '')}" data-nav-ignore="1" title="Apri nel browser" class="gh-btn-tactical w-9 py-2 text-xs font-bold text-white/75 hover:text-white cursor-pointer shrink-0">↗</button>
            </div>
          </div>
        </div>
        <div class="gh-cover-led"></div>
      </div>
    `;
  }

  function renderPlatformBar(ctx) {
    const { escapeHtml, platforms } = ctx;
    const plats = getPlatforms();
    const activePlat = st.platformFilter === 'all' ? null : findPlat(st.platformFilter);
    return `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 overflow-x-auto gh-scrollbar py-1">
          <button data-action="store-plat" data-plat="all" class="gh-cut-sm px-3 h-9 text-xs font-black uppercase border shrink-0 cursor-pointer ${st.platformFilter === 'all' ? 'border-violet-400 bg-violet-500/25 text-white' : 'border-violet-500/20 bg-violet-950/25 text-white/65 hover:text-white'}">Tutti</button>
          ${plats.map(p => {
            const b = platforms.PLATFORM_BRAND[p.brandKey] || platforms.PLATFORM_BRAND.Local;
            const act = st.platformFilter === p.id;
            const style = act
              ? `color:${b.color}; background:${b.bg}; border-color:${b.color}; box-shadow:0 0 14px -4px ${b.glow};`
              : `color:${b.color}; background:rgba(12,9,20,0.72); border-color:${b.border};`;
            return `
              <button data-action="store-plat" data-plat="${p.id}" title="${escapeHtml(p.name)}${p.linked ? ' (Collegato)' : ''}" style="${style}" class="relative gh-cut-sm w-10 h-9 inline-flex items-center justify-center border shrink-0 cursor-pointer">
                ${platforms.platformLogoSvg(p.brandKey, 16)}
                ${p.linked ? `<span class="w-2 h-2 rounded-full bg-emerald-400 border border-black absolute bottom-0.5 right-0.5"></span>` : ''}
              </button>
            `;
          }).join('')}
        </div>
        <div class="flex items-center gap-2 shrink-0">
          ${activePlat
            ? `<button data-action="acc-open" data-platform="${activePlat.id}" data-target="browser" class="gh-btn-primary px-3.5 py-2 text-xs cursor-pointer">Apri Negozio ${escapeHtml(activePlat.name)}</button>`
            : `<button data-action="store-sub" data-sub="redeem" class="gh-btn-tactical px-3.5 py-2 text-xs font-black uppercase cursor-pointer">Riscatta Codice</button>`}
          <button data-action="store-refresh" class="gh-btn-tactical px-3 py-2 text-xs font-black uppercase cursor-pointer" title="Aggiorna offerte">↻</button>
        </div>
      </div>
    `;
  }

  function renderCatalogLauncherGrid(ctx, { compact = false } = {}) {
    const { escapeHtml, platforms } = ctx;
    const order = (st.catalogMeta && st.catalogMeta.platformOrder) || DEFAULT_CATALOG_ORDER;
    const allPlats = getPlatforms();
    const platList = order.map(id => allPlats.find(p => p.id === id)).filter(Boolean);

    if (compact) {
      return `
        <section class="gh-panel gh-cut-md p-3.5 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="text-xs font-black uppercase tracking-wider text-white"><span class="gh-slash">///</span>Cataloghi Completi per Piattaforma</div>
            <span class="text-[10px] font-mono text-white/50">Scegli uno store per sfogliare il catalogo con filtri genere e prezzo</span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
            ${platList.map(p => {
              const b = platforms.PLATFORM_BRAND[p.brandKey] || platforms.PLATFORM_BRAND.Local;
              const cap = getCatalogCapability(p.id);
              const mode = cap ? cap.mode : (['steam', 'gog', 'xbox'].includes(p.id) ? 'full' : (['epic', 'ubisoft'].includes(p.id) ? 'partial' : 'store_only'));
              const subTxt = mode === 'full' ? 'Generi' : (mode === 'partial' ? 'Parziale' : 'Esterno');
              const subCls = mode === 'full' ? 'text-emerald-300' : (mode === 'partial' ? 'text-amber-200' : 'text-white/45');
              return `
                <button data-action="cat-open-plat" data-plat="${p.id}" style="border-color:${b.border}; background:rgba(12,9,20,0.78);" class="relative gh-cut-sm px-2.5 py-2 border flex items-center gap-2 text-left hover:border-violet-400 cursor-pointer min-w-0">
                  <span class="shrink-0" style="color:${b.color};">${platforms.platformLogoSvg(p.brandKey, 16)}</span>
                  <span class="min-w-0">
                    <span class="block text-[11px] font-black uppercase text-white truncate">${escapeHtml(p.name.replace(/\s+(Games|App|Gaming)$/i, ''))}</span>
                    <span class="block text-[9px] font-mono ${subCls} truncate">${subTxt}</span>
                  </span>
                  ${p.linked ? `<span class="w-1.5 h-1.5 rounded-full bg-emerald-400 absolute top-1.5 right-1.5"></span>` : ''}
                </button>
              `;
            }).join('')}
          </div>
        </section>
      `;
    }

    return `
      <section class="gh-panel gh-cut-md gh-corners p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-sm font-black uppercase tracking-wider text-white"><span class="gh-slash">///</span>Scegli Piattaforma Catalogo</h2>
            <p class="text-[11px] font-mono text-white/55 mt-0.5">Steam, GOG e Xbox offrono catalogo interno con filtri genere; Epic e Ubisoft indice parziale CheapShark; EA, Battle.net e Amazon aprono lo store ufficiale.</p>
          </div>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          ${platList.map(p => {
            const b = platforms.PLATFORM_BRAND[p.brandKey] || platforms.PLATFORM_BRAND.Local;
            const cap = getCatalogCapability(p.id);
            const active = st.catalog.platformId === p.id;
            const mode = cap ? cap.mode : (['steam', 'gog', 'xbox'].includes(p.id) ? 'full' : (['epic', 'ubisoft'].includes(p.id) ? 'partial' : 'store_only'));
            const badgeText = cap ? cap.badge : (mode === 'full' ? 'Catalogo + Generi' : (mode === 'partial' ? 'Parziale (USD)' : 'Solo Store esterno'));
            const badgeCls = mode === 'full'
              ? 'border-emerald-400/50 bg-emerald-950/50 text-emerald-200'
              : (mode === 'partial'
                ? 'border-amber-400/50 bg-amber-950/50 text-amber-200'
                : 'border-white/15 bg-white/5 text-white/60');
            const style = active
              ? `border-color:${b.color}; background:${b.bg}; box-shadow:0 0 18px -6px ${b.glow};`
              : `border-color:${b.border}; background:rgba(12,9,20,0.72);`;
            return `
              <button data-action="cat-open-plat" data-plat="${p.id}" style="${style}" class="relative gh-cut-sm p-3 border flex flex-col gap-2 text-left cursor-pointer transition-colors">
                <div class="flex items-center justify-between gap-2 w-full">
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="shrink-0" style="color:${b.color};">${platforms.platformLogoSvg(p.brandKey, 18)}</span>
                    <span class="text-xs font-black uppercase text-white truncate">${escapeHtml(p.name)}</span>
                  </div>
                  ${p.linked ? `<span class="w-2 h-2 rounded-full bg-emerald-400 shrink-0" title="Account collegato"></span>` : ''}
                </div>
                <span class="gh-cut-sm px-2 py-0.5 border text-[9px] font-mono font-bold uppercase w-fit ${badgeCls}">${escapeHtml(badgeText)}</span>
              </button>
            `;
          }).join('')}
        </div>
      </section>
    `;
  }

  function renderCatalogView(ctx) {
    const { escapeHtml, platforms } = ctx;
    const activePlat = findPlat(st.catalog.platformId || 'steam');
    const cap = getCatalogCapability(activePlat.id) || {
      id: activePlat.id,
      name: activePlat.name,
      mode: st.catalog.storeOnly ? 'store_only' : 'full',
      supportsCategories: false,
      supportedCategories: [],
      supportedSorts: ['popular', 'price_asc'],
      currency: 'EUR',
      sourceNote: ''
    };
    const isStoreOnly = Boolean(st.catalog.storeOnly || cap.mode === 'store_only');
    const isPartial = cap.mode === 'partial';
    const curSym = cap.currency === 'USD' ? '$' : '€';
    const allCats = (st.catalogMeta && st.catalogMeta.categories) || DEFAULT_CATALOG_CATEGORIES;
    const platformCats = cap.supportsCategories
      ? allCats.filter(c => cap.supportedCategories.includes(c.id))
      : [];
    const sorts = (cap.supportedSorts && cap.supportedSorts.length) ? cap.supportedSorts : ['popular', 'price_asc'];
    const filteredItems = (st.catalog.items || []).filter(matchesCatalogPrice);
    const b = platforms.PLATFORM_BRAND[activePlat.brandKey] || platforms.PLATFORM_BRAND.Local;

    const pillCls = active => active
      ? 'border-violet-400 bg-violet-500/30 text-white'
      : 'border-violet-500/20 bg-violet-950/25 text-white/65 hover:text-white';
    const hasCustomPrice = st.catalog.pricePreset !== 'all' || st.catalog.priceMin !== '' || st.catalog.priceMax !== '' || st.catalog.onSaleOnly || st.catalog.category !== 'all';

    return `
      ${renderCatalogLauncherGrid(ctx, { compact: false })}

      <section class="gh-panel gh-cut-md gh-corners p-4 space-y-4">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="flex items-start gap-3 min-w-0">
            <span class="gh-cut-sm w-11 h-11 inline-flex items-center justify-center border shrink-0" style="color:${b.color}; background:${b.bg}; border-color:${b.border};">${platforms.platformLogoSvg(activePlat.brandKey, 22)}</span>
            <div class="min-w-0 space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="text-base sm:text-lg font-black uppercase text-white"><span class="gh-slash">///</span>Catalogo ${escapeHtml(activePlat.name)}</h2>
                ${st.catalog.totalHint ? `<span class="gh-cut-sm px-2 py-0.5 bg-violet-950/55 border border-violet-400/30 text-[10px] font-mono text-violet-200">${escapeHtml(st.catalog.totalHint)}</span>` : ''}
                ${isPartial ? `<span class="gh-cut-sm px-2 py-0.5 bg-amber-950/55 border border-amber-400/50 text-[10px] font-mono font-bold text-amber-200 uppercase">Parziale · USD</span>` : ''}
                ${isStoreOnly ? `<span class="gh-cut-sm px-2 py-0.5 bg-sky-950/55 border border-sky-400/45 text-[10px] font-mono font-bold text-sky-200 uppercase">Solo Store Esterno</span>` : ''}
              </div>
              ${cap.sourceNote ? `<p class="text-[11px] font-mono text-white/65 leading-snug max-w-3xl">${escapeHtml(cap.sourceNote)}</p>` : ''}
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <button data-action="acc-open" data-platform="${activePlat.id}" data-target="browser" class="gh-btn-primary px-4 py-2 text-xs cursor-pointer">Apri ${escapeHtml(activePlat.name)} ↗</button>
            ${activePlat.nativeStoreUri ? `<button data-action="acc-open" data-platform="${activePlat.id}" data-target="native" class="gh-btn-tactical px-3.5 py-2 text-xs font-black uppercase cursor-pointer">App Ufficiale</button>` : ''}
          </div>
        </div>

        ${isStoreOnly ? `
          <div class="gh-cut-md p-6 bg-black/45 border border-sky-400/30 text-center space-y-3">
            <div class="text-sm font-black uppercase text-white">Catalogo interno non disponibile per ${escapeHtml(activePlat.name)}</div>
            <p class="text-xs font-mono text-white/70 max-w-2xl mx-auto leading-relaxed">${escapeHtml(cap.sourceNote || 'Questa piattaforma non mette a disposizione un’API catalogo pubblica aperta.')}</p>
            <div class="flex flex-wrap justify-center gap-2.5 pt-1">
              <button data-action="acc-open" data-platform="${activePlat.id}" data-target="browser" class="gh-btn-primary px-6 py-2.5 text-xs cursor-pointer">Apri Store ${escapeHtml(activePlat.name)} nel Browser</button>
              ${activePlat.nativeStoreUri ? `<button data-action="acc-open" data-platform="${activePlat.id}" data-target="native" class="gh-btn-tactical px-5 py-2.5 text-xs font-black uppercase cursor-pointer">Apri App ${escapeHtml(activePlat.name)}</button>` : ''}
            </div>
          </div>
        ` : `
          <!-- Category / Genre Filter Bar -->
          <div class="space-y-1.5 pt-2 border-t border-violet-500/15">
            <div class="flex items-center justify-between gap-2 text-[10px] font-mono uppercase">
              <span class="text-violet-300 font-bold">Categoria / Genere</span>
              ${!cap.supportsCategories ? `<span class="text-amber-200/85">Non esposto dall’API pubblica di ${escapeHtml(activePlat.name)}</span>` : ''}
            </div>
            ${cap.supportsCategories && platformCats.length ? `
              <div class="flex flex-wrap gap-1.5 text-xs">
                ${platformCats.map(c => `
                  <button data-action="cat-genre" data-cat="${c.id}" class="gh-cut-sm px-3 py-1.5 border font-black uppercase cursor-pointer ${pillCls(st.catalog.category === c.id)}">${escapeHtml(c.label)}</button>
                `).join('')}
              </div>
            ` : `
              <div class="gh-cut-sm px-3 py-2 bg-amber-950/25 border border-amber-400/30 text-[11px] font-mono text-amber-100/85">
                I filtri per genere non sono disponibili tramite l’indice pubblico CheapShark per <strong>${escapeHtml(activePlat.name)}</strong>. Puoi comunque filtrare per prezzo, solo saldi e ordinamento, oppure aprire lo store ufficiale sopra.
              </div>
            `}
          </div>

          <!-- Sort & Price Controls (100% D-Pad friendly + manual inputs) -->
          <div class="space-y-2.5 pt-2 border-t border-violet-500/15">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span class="text-[10px] font-mono uppercase text-white/50 mr-1">Ordina:</span>
                ${sorts.map(sId => `
                  <button data-action="cat-sort" data-sort="${sId}" class="gh-cut-sm px-2.5 py-1.5 border font-black uppercase cursor-pointer ${pillCls(st.catalog.sort === sId)}">${escapeHtml(SORT_LABELS[sId] || sId)}</button>
                `).join('')}
              </div>
              <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
                <button data-action="cat-sale-toggle" class="gh-cut-sm px-3 py-1.5 border font-black uppercase cursor-pointer ${st.catalog.onSaleOnly ? 'border-emerald-400/75 bg-emerald-950/55 text-emerald-200' : 'border-violet-500/20 bg-violet-950/25 text-white/65 hover:text-white'}">Solo Saldi: ${st.catalog.onSaleOnly ? 'ON' : 'OFF'}</button>
                ${hasCustomPrice ? `<button data-action="cat-reset-filters" class="gh-cut-sm px-2.5 py-1.5 border border-rose-400/45 bg-rose-950/45 text-rose-200 font-black uppercase cursor-pointer">Resetta filtri</button>` : ''}
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2.5 text-xs font-mono">
              <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span class="text-[10px] uppercase text-white/50 mr-1">Prezzo:</span>
                ${[
                  ['all', 'Tutti'],
                  ['free', 'Gratis'],
                  ['under10', `≤ 10 ${curSym}`],
                  ['under20', `≤ 20 ${curSym}`],
                  ['under40', `≤ 40 ${curSym}`]
                ].map(([id, lbl]) => `
                  <button data-action="cat-price-preset" data-preset="${id}" class="gh-cut-sm px-2.5 py-1 border font-black uppercase cursor-pointer ${pillCls(st.catalog.pricePreset === id)}">${lbl}</button>
                `).join('')}
              </div>
              <div class="flex items-center gap-1.5">
                <span class="text-white/45 text-[10px]">Min</span>
                <input id="catPriceMinInput" type="number" min="0" max="200" step="1" value="${escapeHtml(st.catalog.priceMin)}" placeholder="0" class="w-16 px-2 py-1 gh-cut-sm bg-black/50 border border-violet-500/25 text-white text-center focus:outline-none focus:border-violet-400" />
                <span class="text-white/45 text-[10px]">Max</span>
                <input id="catPriceMaxInput" type="number" min="0" max="200" step="1" value="${escapeHtml(st.catalog.priceMax)}" placeholder="Max" class="w-16 px-2 py-1 gh-cut-sm bg-black/50 border border-violet-500/25 text-white text-center focus:outline-none focus:border-violet-400" />
                <span class="text-white/50">${curSym}</span>
              </div>
            </div>
          </div>
        `}
      </section>

      ${!isStoreOnly ? `
        <section class="space-y-3">
          <div class="flex items-center justify-between">
            <div class="text-xs font-mono text-white/65">
              Mostrati <strong class="text-white">${filteredItems.length}</strong> giochi${filteredItems.length !== (st.catalog.items || []).length ? ` su ${(st.catalog.items || []).length} caricati (filtrati per prezzo)` : ''}
            </div>
            ${st.catalog.loading ? `<span class="text-xs font-mono text-violet-300 animate-pulse">Caricamento catalogo ${escapeHtml(activePlat.name)}...</span>` : ''}
          </div>

          ${st.catalog.loading && !filteredItems.length ? `
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              ${Array.from({ length: 8 }).map(() => `<div class="gh-panel gh-cut-md h-64 animate-pulse bg-violet-950/20"></div>`).join('')}
            </div>
          ` : (st.catalog.error && !filteredItems.length ? `
            <div class="gh-panel gh-cut-md p-8 text-center space-y-3 text-xs">
              <div class="text-sm font-black uppercase text-rose-200">Errore nel caricamento del catalogo ${escapeHtml(activePlat.name)}</div>
              <p class="font-mono text-white/60">${escapeHtml(st.catalog.error)}</p>
              <div class="flex justify-center gap-2">
                <button data-action="cat-retry" class="gh-btn-primary px-5 py-2 text-xs cursor-pointer">Riprova</button>
                <button data-action="acc-open" data-platform="${activePlat.id}" data-target="browser" class="gh-btn-tactical px-4 py-2 text-xs font-black uppercase cursor-pointer">Apri Store Esterno</button>
              </div>
            </div>
          ` : (filteredItems.length ? `
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              ${filteredItems.map(item => renderOfferCard(item, ctx)).join('')}
            </div>
            ${st.catalog.hasMore ? `
              <div class="flex justify-center pt-2">
                <button data-action="cat-more" ${st.catalog.loading ? 'disabled' : ''} class="gh-btn-tactical px-6 py-2.5 text-xs font-black uppercase cursor-pointer">${st.catalog.loading ? 'Caricamento...' : 'Carica altri giochi'}</button>
              </div>
            ` : ''}
          ` : `
            <div class="gh-panel gh-cut-md p-8 text-center space-y-3 text-xs">
              <div class="text-sm font-black uppercase text-white">Nessun titolo corrisponde ai filtri selezionati</div>
              <p class="font-mono text-white/60">Prova ad allargare il filtro prezzo o cambiare genere.</p>
              <div class="flex justify-center gap-2">
                <button data-action="cat-reset-filters" class="gh-btn-primary px-5 py-2 text-xs cursor-pointer">Resetta filtri</button>
                ${st.catalog.hasMore ? `<button data-action="cat-more" class="gh-btn-tactical px-4 py-2 text-xs font-black uppercase cursor-pointer">Carica pagina successiva</button>` : ''}
              </div>
            </div>
          `))}
        </section>
      ` : ''}
    `;
  }

  function renderDealsView(ctx) {
    const { escapeHtml } = ctx;
    const activePlat = st.platformFilter === 'all' ? null : findPlat(st.platformFilter);
    const showSearch = st.searchResults !== null;
    const rawItems = showSearch ? st.searchResults : (st.feed ? st.feed.deals : []);
    const filtered = filterItems(rawItems);
    const freebies = st.feed ? (st.feed.freebies || []) : [];
    const upcoming = st.feed ? (st.feed.upcoming || []) : [];
    const upcomingFreebies = st.feed ? (st.feed.upcomingFreebies || []) : [];
    const qBtnCls = id => st.dealFilter === id ? 'border-violet-400 bg-violet-500/25 text-white' : 'border-violet-500/20 bg-violet-950/25 text-white/60 hover:text-white';

    return `
      ${renderPlatformBar(ctx)}

      ${!showSearch ? renderCatalogLauncherGrid(ctx, { compact: true }) : ''}

      <div class="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
        <div class="flex items-center gap-2 flex-1 max-w-md">
          <input id="storeSearchInput" type="text" value="${escapeHtml(st.query)}" placeholder="Cerca gioco su tutti gli store..." class="flex-1 px-3 py-2 gh-cut-sm bg-violet-950/30 border border-violet-500/25 text-xs font-mono text-white placeholder:text-white/40 focus:outline-none focus:border-violet-400" />
          <button data-action="store-search" class="gh-btn-tactical px-3.5 py-2 text-xs font-black uppercase cursor-pointer">Cerca</button>
          ${showSearch ? `<button data-action="store-clear-search" class="gh-btn-tactical px-2.5 py-2 text-xs font-black text-white/75 cursor-pointer">✕</button>` : ''}
        </div>
        <div class="flex items-center gap-1.5 overflow-x-auto gh-scrollbar py-0.5 text-xs">
          ${[['all','Tutte'],['free','Gratis'],['under10','Sotto 10 €'],['cut50','Sconto ≥50%'],['low','Minimo Storico']].map(([id, lbl]) => `
            <button data-action="store-filter" data-filter="${id}" class="gh-cut-sm px-3 py-1.5 border font-black uppercase whitespace-nowrap cursor-pointer ${qBtnCls(id)}">${lbl}</button>
          `).join('')}
        </div>
      </div>

      <!-- Price Range Filter (slider + manual keyboard inputs) -->
      <div class="gh-panel gh-cut-sm px-3.5 py-2.5 flex flex-wrap items-center gap-3 text-xs font-mono">
        <span class="text-[10px] font-black uppercase text-violet-300 shrink-0">Range Prezzo</span>
        <div class="flex items-center gap-1.5 shrink-0">
          <span class="text-white/45 text-[10px]">Min</span>
          <input id="storePriceMinInput" type="number" min="0" max="200" step="1" value="${escapeHtml(st.priceMin)}" placeholder="0" class="w-16 px-2 py-1 gh-cut-sm bg-black/50 border border-violet-500/25 text-white text-center focus:outline-none focus:border-violet-400" />
          <span class="text-white/45">€</span>
        </div>
        <div class="flex items-center gap-2 flex-1 min-w-[160px]">
          <input id="storePriceMinRange" type="range" min="0" max="100" step="1" value="${st.priceMin !== '' ? Number(st.priceMin) : 0}" class="flex-1 accent-violet-400 cursor-pointer" />
          <input id="storePriceMaxRange" type="range" min="0" max="100" step="1" value="${st.priceMax !== '' ? Math.min(100, Number(st.priceMax)) : 100}" class="flex-1 accent-emerald-400 cursor-pointer" />
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <span class="text-white/45 text-[10px]">Max</span>
          <input id="storePriceMaxInput" type="number" min="0" max="200" step="1" value="${escapeHtml(st.priceMax)}" placeholder="Max" class="w-16 px-2 py-1 gh-cut-sm bg-black/50 border border-violet-500/25 text-white text-center focus:outline-none focus:border-violet-400" />
          <span class="text-white/45">€</span>
        </div>
        ${(st.priceMin !== '' || st.priceMax !== '') ? `<button data-action="store-price-clear" class="gh-cut-sm px-2 py-1 border border-rose-400/40 bg-rose-950/45 text-rose-200 text-[10px] font-black cursor-pointer">✕</button>` : ''}
      </div>

      ${!showSearch && (st.platformFilter === 'all' || st.platformFilter === 'epic') && freebies.length ? `
        <section class="space-y-2.5">
          <h2 class="text-sm font-black uppercase tracking-wider text-white"><span class="gh-slash">///</span>Giochi Gratis della Settimana <span class="text-emerald-300 font-mono text-xs">[Epic]</span></h2>
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            ${freebies.map(f => renderOfferCard(f, ctx)).join('')}
          </div>
          ${upcomingFreebies.length ? `
            <div class="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-mono text-white/60">
              <span class="uppercase font-bold text-violet-300">Prossimamente gratis:</span>
              ${upcomingFreebies.slice(0, 3).map(u => `<span class="gh-cut-sm px-2.5 py-1 bg-violet-950/40 border border-violet-500/20 text-white/80">${escapeHtml(u.title)}${u.startsAt ? ` (${fmtShortDate(u.startsAt)})` : ''}</span>`).join('')}
            </div>
          ` : ''}
        </section>
      ` : ''}

      <section class="space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-black uppercase tracking-wider text-white">
            <span class="gh-slash">///</span>${showSearch ? `Risultati per "${escapeHtml(st.query)}"` : 'Tutte le Offerte Multi-Store'}
            <span class="text-violet-300/60 font-mono">[${filtered.length}]</span>
          </h2>
          ${st.loadingFeed || st.searching ? `<span class="text-xs font-mono text-violet-300 animate-pulse">Aggiornamento live...</span>` : ''}
        </div>

        ${(st.loadingFeed && !st.feed) || st.searching ? `
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            ${Array.from({ length: 8 }).map(() => `<div class="gh-panel gh-cut-md h-64 animate-pulse bg-violet-950/20"></div>`).join('')}
          </div>
        ` : (filtered.length ? `
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            ${filtered.map(item => renderOfferCard(item, ctx)).join('')}
          </div>
        ` : `
          <div class="gh-panel gh-cut-md p-8 text-center space-y-3 text-xs">
            <div class="text-base font-black uppercase text-white">Nessuna offerta trovata per questi filtri</div>
            <p class="text-white/60 font-mono">Prova a rimuovere un filtro o apri direttamente lo store collegato.</p>
            <div class="flex justify-center gap-2">
              <button data-action="store-reset-filters" class="gh-btn-tactical px-4 py-2 font-black uppercase cursor-pointer">Mostra tutte</button>
              ${activePlat ? `<button data-action="acc-open" data-platform="${activePlat.id}" data-target="browser" class="gh-btn-primary px-4 py-2 cursor-pointer">Apri ${escapeHtml(activePlat.name)}</button>` : ''}
            </div>
          </div>
        `)}
      </section>

      ${!showSearch && st.platformFilter !== 'all' && activePlat ? `
        <div class="gh-panel gh-cut-md p-4 flex flex-wrap items-center justify-between gap-3 text-xs border border-violet-400/30">
          <div>
            <div class="text-sm font-black uppercase text-white"><span class="gh-slash">///</span>Vuoi sfogliare tutto il catalogo ${escapeHtml(activePlat.name)}?</div>
            <div class="text-[11px] font-mono text-white/60 mt-0.5">Apri la vista Catalogo dedicata con filtri per genere, prezzo e ordinamento.</div>
          </div>
          <button data-action="cat-open-plat" data-plat="${activePlat.id}" class="gh-btn-primary px-5 py-2.5 text-xs cursor-pointer">Apri Catalogo ${escapeHtml(activePlat.name)} →</button>
        </div>
      ` : ''}

      ${!showSearch && upcoming.length ? `
        <section class="space-y-3 pt-2">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-black uppercase tracking-wider text-white"><span class="gh-slash">///</span>Prossime Uscite &amp; Preorder</h2>
            <button data-action="store-sub" data-sub="upcoming" class="gh-btn-tactical px-3 py-1.5 text-xs font-black uppercase cursor-pointer">Vedi tutte (${upcoming.length}) →</button>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            ${upcoming.slice(0, 4).map(item => renderOfferCard(item, ctx)).join('')}
          </div>
        </section>
      ` : ''}
    `;
  }

  function renderUpcomingView(ctx) {
    const raw = (st.feed && st.feed.upcoming) || [];
    const list = raw.filter(item => {
      if (st.platformFilter !== 'all' && item.platformId !== st.platformFilter) return false;
      if (st.upcomingFilter === 'preorder' && !item.isPreorder) return false;
      if (st.upcomingFilter === 'soon' && item.isPreorder) return false;
      return true;
    });
    const fCls = id => st.upcomingFilter === id ? 'border-violet-400 bg-violet-500/25 text-white' : 'border-violet-500/20 bg-violet-950/25 text-white/60 hover:text-white';

    return `
      ${renderPlatformBar(ctx)}
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-sm font-black uppercase tracking-wider text-white"><span class="gh-slash">///</span>Prossime Uscite &amp; Preorder <span class="text-violet-300/60 font-mono">[${list.length}]</span></h2>
        <div class="flex items-center gap-1.5 text-xs">
          ${[['all','Tutte'],['preorder','Preorder'],['soon','In Arrivo']].map(([id, lbl]) => `
            <button data-action="up-filter" data-filter="${id}" class="gh-cut-sm px-3 py-1.5 border font-black uppercase cursor-pointer ${fCls(id)}">${lbl}</button>
          `).join('')}
        </div>
      </div>
      ${list.length ? `
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          ${list.map(item => renderOfferCard(item, ctx)).join('')}
        </div>
      ` : `
        <div class="gh-panel gh-cut-md p-8 text-center text-xs font-mono text-white/60">Nessuna uscita imminente trovata per questo filtro.</div>
      `}
    `;
  }

  function renderWishlistView(ctx) {
    const { escapeHtml } = ctx;
    const { items, alerts, unreadCount } = st.wishlist;
    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-sm font-black uppercase tracking-wider text-white"><span class="gh-slash">///</span>Wishlist &amp; Avvisi Prezzo</h2>
            <p class="text-[11px] font-mono text-white/55 mt-0.5">GamesHub controlla automaticamente i prezzi dei preferiti (★) ogni 30 minuti con notifica Windows.</p>
          </div>
          <div class="flex items-center gap-2">
            ${unreadCount ? `<button data-action="wl-mark-read" class="gh-btn-tactical px-3 py-2 text-xs font-bold uppercase cursor-pointer">Segna letti (${unreadCount})</button>` : ''}
            <button data-action="wl-check-now" ${st.checkingPrices ? 'disabled' : ''} class="gh-btn-primary px-4 py-2 text-xs cursor-pointer">${st.checkingPrices ? 'Controllo...' : 'Controlla Prezzi Ora'}</button>
          </div>
        </div>
        ${alerts.length ? `
          <div class="gh-panel gh-cut-md p-4 space-y-2 border border-amber-400/35">
            <div class="text-xs font-black uppercase text-amber-200"><span class="gh-slash">///</span>Variazioni Prezzo Rilevate</div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs font-mono">
              ${alerts.slice(0, 6).map(a => `
                <div class="gh-cut-sm p-2.5 bg-black/45 border ${a.direction === 'down' ? 'border-emerald-400/40' : 'border-rose-400/35'} flex items-center justify-between gap-2">
                  <div class="min-w-0">
                    <div class="font-bold text-white truncate">${escapeHtml(a.title)}</div>
                    <div class="text-[10px] ${a.direction === 'down' ? 'text-emerald-300' : 'text-rose-300'}">${fmtPrice(a.oldPrice, a.currency)} → <strong>${fmtPrice(a.newPrice, a.currency)}</strong>${a.hitTarget ? ' · TARGET!' : ''}</div>
                  </div>
                  <span class="text-[10px] text-white/45 shrink-0">${fmtShortDate(a.at)}</span>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}
        ${items.length ? `
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            ${items.map(w => {
              st.itemMap.set(w.id, w);
              const delta = Number(w.lastPrice || 0) - Number(w.addedPrice || 0);
              const deltaStr = Math.abs(delta) < 0.01 ? 'Invariato' : (delta < 0 ? `${fmtPrice(Math.abs(delta), w.currency)} in meno` : `+${fmtPrice(delta, w.currency)}`);
              return `
                <div class="gh-panel gh-cut-md gh-corners p-3.5 flex gap-3 items-stretch">
                  <button data-action="store-open-detail" data-item-id="${escapeHtml(w.id)}" class="w-32 shrink-0 gh-cut-sm overflow-hidden bg-black/50 cursor-pointer">
                    ${w.imageUrl ? `<img src="${escapeHtml(w.imageUrl)}" class="w-full h-full object-cover block" />` : `<div class="w-full h-full flex items-center justify-center text-[10px] font-black text-white/50 p-2 text-center">${escapeHtml(w.title)}</div>`}
                  </button>
                  <div class="flex-1 min-w-0 flex flex-col justify-between gap-2 text-xs">
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0">
                        <div class="text-sm font-black uppercase text-white truncate">${escapeHtml(w.title)}</div>
                        <div class="text-[11px] font-mono text-white/55">${escapeHtml(w.storeName || w.platform)} · ${deltaStr}</div>
                      </div>
                      <span class="font-mono text-base font-black text-white shrink-0">${fmtPrice(w.lastPrice, w.currency)}</span>
                    </div>
                    <div class="flex flex-wrap items-center gap-1.5">
                      <button data-action="wl-fav" data-id="${escapeHtml(w.id)}" data-fav="${w.favorite ? '0' : '1'}" class="gh-cut-sm px-2.5 py-1.5 border text-[10px] font-black uppercase cursor-pointer ${w.favorite ? 'border-amber-400/70 bg-amber-950/50 text-amber-200' : 'border-white/20 bg-white/5 text-white/55'}">${w.favorite ? '★ Avvisi ON' : '☆ Avvisi OFF'}</button>
                      <button data-action="wl-target" data-id="${escapeHtml(w.id)}" class="gh-cut-sm px-2.5 py-1.5 border border-violet-400/35 bg-violet-950/35 text-violet-200 text-[10px] font-mono font-bold cursor-pointer">${w.targetPrice ? `Target ≤ ${w.targetPrice} €` : 'Qualsiasi ribasso'}</button>
                      <button data-action="store-open-detail" data-item-id="${escapeHtml(w.id)}" class="gh-btn-tactical px-2.5 py-1.5 text-[10px] font-black uppercase cursor-pointer">Grafico</button>
                      <button data-action="wl-remove" data-id="${escapeHtml(w.id)}" title="Rimuovi" class="gh-cut-sm w-8 h-[28px] inline-flex items-center justify-center border border-rose-400/45 bg-rose-950/45 text-rose-200 text-xs font-black cursor-pointer ml-auto">✕</button>
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : `
          <div class="gh-panel gh-cut-md p-8 text-center space-y-2 text-xs">
            <div class="text-base font-black uppercase text-white">La tua Wishlist è vuota</div>
            <p class="text-white/60 font-mono">Premi <strong>♡</strong> su qualsiasi gioco in Offerte &amp; Vetrina per seguirlo e ricevere avvisi appena cambia il prezzo.</p>
            <button data-action="store-sub" data-sub="deals" class="gh-btn-primary px-5 py-2 text-xs cursor-pointer mt-2">Esplora Offerte</button>
          </div>
        `}
      </div>
    `;
  }

  function renderDetailView(ctx) {
    const { escapeHtml, platforms } = ctx;
    const item = st.detailItem;
    const d = st.detailData;
    const sd = d?.steamDetails || null;
    const ph = d?.priceHistory || null;
    const rev = d?.reviews || { summary: null, reviews: [] };
    const gogRev = d?.gogReviews || { summary: null, reviews: [] };
    const sites = d?.reviewSites || {};
    const news = d?.news || [];
    const fr = d?.friends || { configured: {}, playingThis: [], onlineOther: [] };
    const cl = d?.communityLinks || null;
    const mods = d?.modManagers || {};
    const allImages = sd?.screenshots || [];
    const wl = isWishlisted(item);

    const heroImg = sd?.heroUrl || sd?.capsuleUrl || sd?.headerImage || item.imageUrl || '';
    const displayPrice = ph ? ph.currentPrice : (item.price ?? item.lastPrice ?? 0);
    const displayCurrency = ph ? ph.currency : (item.currency || 'EUR');
    const isInstalled = item.ownershipState === 'installed';
    const isOwned = item.ownershipState === 'owned';

    const primaryCta = isInstalled
      ? `<button data-action="store-play" data-game-id="${escapeHtml(item.localGameId)}" class="gh-cut-sm px-7 py-3 text-sm font-black uppercase bg-emerald-500/25 border border-emerald-400/70 text-emerald-200 cursor-pointer">▶ Gioca</button>`
      : (isOwned
        ? `<button data-action="store-install" data-platform="${escapeHtml(item.platformId)}" data-uri="${escapeHtml(item.installUri || '')}" data-url="${escapeHtml(item.url || '')}" data-appid="${escapeHtml(d?.steamAppId || item.steamAppId || '')}" class="gh-cut-sm px-7 py-3 text-sm font-black uppercase bg-sky-500/25 border border-sky-400/70 text-sky-200 cursor-pointer">⬇ Installa</button>`
        : `<button data-action="store-buy" data-platform="${escapeHtml(item.platformId || 'steam')}" data-url="${escapeHtml(item.url || '')}" class="gh-btn-primary px-7 py-3 text-sm cursor-pointer">${item.isUpcoming ? (item.isPreorder ? `Preordina · ${fmtPrice(displayPrice, displayCurrency)}` : 'Apri Store') : (displayPrice <= 0 ? 'Riscatta Gratis' : `Acquista · ${fmtPrice(displayPrice, displayCurrency)}`)}</button>`);

    const tfBtn = tf => `<button data-action="chart-tf" data-tf="${tf}" title="${tf === 'MAX' ? 'All Time dal Day 1 ad oggi' : tf}" class="gh-cut-sm px-2.5 py-1 border text-[11px] font-mono font-bold cursor-pointer ${st.chartTf === tf ? 'border-violet-400 bg-violet-500/30 text-white' : 'border-violet-500/20 bg-violet-950/30 text-white/60 hover:text-white'}">${tf === 'MAX' ? 'MAX (Day 1)' : tf}</button>`;
    const revBtn = (id, lbl) => `<button data-action="rev-filter" data-filter="${id}" class="gh-cut-sm px-2.5 py-1 border text-[10px] font-black uppercase cursor-pointer ${st.reviewFilter === id ? 'border-violet-400 bg-violet-500/30 text-white' : 'border-violet-500/20 bg-violet-950/25 text-white/60 hover:text-white'}">${lbl}</button>`;
    const srcBtn = (id, lbl) => `<button data-action="rev-source" data-src="${id}" class="gh-cut-sm px-2.5 py-1 border text-[10px] font-black uppercase cursor-pointer ${st.reviewSource === id ? 'border-sky-400 bg-sky-500/25 text-sky-100' : 'border-white/15 bg-black/30 text-white/60 hover:text-white'}">${lbl}</button>`;

    const combinedReviews = st.reviewSource === 'gog'
      ? gogRev.reviews
      : (st.reviewSource === 'steam' ? rev.reviews : [...rev.reviews, ...gogRev.reviews]);
    const extSite = ['metacritic', 'opencritic', 'multiplayer', 'everyeye'].includes(st.reviewSource) ? sites[st.reviewSource] : null;

    return `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <button data-action="detail-back" class="gh-btn-tactical px-3.5 py-2 text-xs font-black uppercase cursor-pointer">← Torna ai Negozi</button>
          <div class="flex items-center gap-2 text-xs">
            <button data-action="wl-toggle-detail" class="gh-cut-sm px-3.5 py-2 border font-black uppercase cursor-pointer ${wl ? 'border-rose-400/70 bg-rose-950/55 text-rose-200' : 'border-violet-500/25 bg-violet-950/30 text-white/80'}">${wl ? '♥ In Wishlist' : '♡ Aggiungi a Wishlist'}</button>
            ${wl ? `<button data-action="wl-fav" data-id="${escapeHtml(wl.id)}" data-fav="${wl.favorite ? '0' : '1'}" class="gh-cut-sm px-3 py-2 border font-black uppercase cursor-pointer ${wl.favorite ? 'border-amber-400/70 bg-amber-950/50 text-amber-200' : 'border-white/20 text-white/55'}">${wl.favorite ? '★ Avvisi ON' : '☆ Avvisi OFF'}</button>` : ''}
          </div>
        </div>

        <section class="relative gh-cut-lg gh-corners border border-violet-500/25 overflow-hidden min-h-[240px] flex flex-col justify-end p-5 sm:p-7">
          ${heroImg ? `<img src="${escapeHtml(heroImg)}" class="absolute inset-0 w-full h-full object-cover opacity-70" />` : ''}
          <div class="absolute inset-0 bg-gradient-to-t from-[#06040C] via-[#090614]/65 to-transparent"></div>
          <div class="relative z-1 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div class="space-y-2 max-w-2xl">
              <div class="flex flex-wrap items-center gap-2 text-xs">
                ${platforms.platformBadge(item.platform || 'Steam', 'w-8 h-8', 18)}
                ${rev.summary ? `<span class="gh-cut-sm px-2.5 py-1 bg-black/65 border border-emerald-400/45 text-emerald-300 font-mono font-bold">★ ${rev.summary.percentPositive}% · ${escapeHtml(rev.summary.scoreDesc)}</span>` : ''}
                ${sd?.metacriticScore ? `<span class="gh-cut-sm px-2.5 py-1 bg-black/65 border border-amber-400/45 text-amber-200 font-mono font-bold">MC ${sd.metacriticScore}</span>` : ''}
                ${d?.currentPlayers > 0 ? `<span class="gh-cut-sm px-2.5 py-1 bg-black/65 border border-emerald-400/40 text-emerald-200 font-mono font-bold">● ${d.currentPlayers.toLocaleString('it-IT')} online</span>` : ''}
                ${sd?.releaseDate ? `<span class="gh-cut-sm px-2 py-1 bg-black/55 border border-white/15 text-white/75 font-mono text-[11px]">${escapeHtml(sd.releaseDate)}</span>` : ''}
              </div>
              <h2 class="text-2xl sm:text-4xl font-black uppercase tracking-tight text-white">${escapeHtml(sd?.name || item.title)}</h2>
              ${sd?.shortDescription ? `<p class="text-xs sm:text-sm text-white/80 line-clamp-2">${escapeHtml(sd.shortDescription)}</p>` : ''}
            </div>
            <div class="shrink-0">${primaryCta}</div>
          </div>
        </section>

        ${st.loadingDetail ? `
          <div class="gh-panel gh-cut-md p-10 text-center text-xs font-mono text-violet-200 animate-pulse">Caricamento grafico prezzi Day 1, recensioni, galleria e community...</div>
        ` : `
          <div class="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <div class="xl:col-span-2 gh-panel gh-cut-md gh-corners p-4 space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="text-sm font-black uppercase text-white"><span class="gh-slash">///</span>Cronologia Prezzi</span>
                    ${ph?.isPartialHistory
                      ? `<span class="gh-cut-sm px-2 py-0.5 border border-amber-400/55 bg-amber-950/55 text-amber-200 text-[9px] font-mono font-black uppercase">Storico parziale</span>`
                      : (ph?.hasItadHistory ? `<span class="gh-cut-sm px-2 py-0.5 border border-emerald-400/55 bg-emerald-950/55 text-emerald-200 text-[9px] font-mono font-black uppercase">Storico ITAD completo</span>` : '')}
                  </div>
                  <div id="ghChartReadoutInline" class="text-[11px] font-mono text-violet-200/90 mt-0.5">${ph ? escapeHtml(ph.sourceLabel) : 'In attesa dei dati'}</div>
                </div>
                <div class="flex flex-wrap items-center gap-1">
                  ${['1D', '1W', '1M', 'YTD', 'MAX'].map(tfBtn).join('')}
                  ${ph?.itadHistoryUrl ? `<button data-action="web-open-inapp" data-url="${escapeHtml(ph.itadHistoryUrl)}" data-title="Storico Prezzi ITAD" class="gh-btn-tactical px-2.5 py-1 text-[10px] font-black uppercase text-amber-200 cursor-pointer ml-1">Storico ITAD</button>` : ''}
                  <button data-action="chart-expand" class="gh-btn-tactical px-2.5 py-1 text-[11px] font-black uppercase cursor-pointer ml-1">⤢ Espandi</button>
                </div>
              </div>
              ${ph?.isPartialHistory ? `
                <div class="gh-cut-sm px-3 py-2 bg-amber-950/30 border border-amber-400/35 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-amber-100/90">
                  <span class="leading-snug">${ph.hasItadKey
                    ? '<strong>Storico parziale:</strong> chiave IsThereAnyDeal attiva, ma per questo titolo non è disponibile uno storico nella valuta corrente. I tratti tratteggiati indicano periodi senza rilevazioni.'
                    : '<strong>Storico parziale:</strong> mancano i dati storici giornalieri IsThereAnyDeal. Sono mostrati solo i punti reali disponibili (tratti tratteggiati = dati mancanti). Inserisci una chiave gratuita ITAD in <em>Account &amp; API</em> per lo storico completo.'}</span>
                  ${!ph.hasItadKey ? `<button data-action="store-open-itad-setup" class="gh-btn-tactical px-2.5 py-1 text-[10px] font-black uppercase text-amber-200 border-amber-400/45 shrink-0 cursor-pointer">Configura chiave ITAD →</button>` : ''}
                </div>
              ` : ''}
              <div id="ghPriceChartInline" class="w-full h-[270px] gh-cut-sm overflow-hidden border border-violet-500/20"></div>
              <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-mono text-white/55">
                <span><span class="text-emerald-300">●</span> Punti reali</span>
                <span><span class="text-violet-300">━━</span> Prezzo confermato (gradini)</span>
                <span><span class="text-violet-300/70">┄┄</span> Tratto senza dati</span>
                ${ph?.allTimeLowInSeries ? `<span><span class="text-amber-300">┄┄</span> Minimo storico (${escapeHtml(ph.currency)})</span>` : ''}
              </div>
              ${ph ? `
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs font-mono">
                  <div class="gh-cut-sm p-2.5 bg-black/45 border border-violet-500/15">
                    <div class="text-white/50 text-[10px]">ATTUALE</div>
                    <div class="text-emerald-300 font-black text-sm">${fmtPrice(ph.currentPrice, ph.currency)}</div>
                  </div>
                  <div class="gh-cut-sm p-2.5 bg-black/45 border border-violet-500/15">
                    <div class="text-white/50 text-[10px]">LISTINO</div>
                    <div class="text-white font-black text-sm">${fmtPrice(ph.regularPrice, ph.currency)}</div>
                  </div>
                  ${ph.currency === 'EUR' && !ph.hasItadHistory && ph.cheapSharkLowUsd ? `
                    <div class="gh-cut-sm p-2.5 bg-black/45 border border-amber-400/35">
                      <div class="text-amber-300/85 text-[10px]">MINIMO STORICO (USD · RIF.)</div>
                      <div class="text-amber-200 font-black text-sm">${fmtPrice(ph.cheapSharkLowUsd.price, 'USD')} <span class="text-[10px] font-normal text-amber-200/75">USD</span></div>
                      <div class="text-[10px] text-white/50 mt-0.5">CheapShark · ${fmtShortDate(new Date(ph.cheapSharkLowUsd.date).toISOString())} · escluso dal grafico €</div>
                    </div>
                  ` : `
                    <div class="gh-cut-sm p-2.5 bg-black/45 border border-amber-400/30">
                      <div class="text-amber-300/80 text-[10px]">${ph.hasItadHistory || ph.allTimeLowSource === 'cheapshark_usd' ? 'MINIMO STORICO' : `MIN. RILEVATO (${escapeHtml(ph.currency)})`}</div>
                      <div class="text-amber-200 font-black text-sm">${fmtPrice(ph.allTimeLow, ph.currency)}</div>
                      <div class="text-[10px] text-white/50 mt-0.5">${ph.hasItadHistory ? `ITAD · ${fmtShortDate(new Date(ph.allTimeLowAt).toISOString())}` : (ph.allTimeLowSource === 'cheapshark_usd' ? `CheapShark · ${fmtShortDate(new Date(ph.allTimeLowAt).toISOString())}` : 'Solo rilevazioni locali')}</div>
                    </div>
                  `}
                </div>
                ${ph.storeOffers?.length ? `
                  <div class="space-y-1.5 pt-1">
                    <div class="text-[11px] font-mono uppercase text-white/55">Confronto Prezzi Store</div>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs font-mono">
                      ${ph.storeOffers.slice(0, 6).map(o => `
                        <button data-action="store-buy" data-platform="${escapeHtml(o.platformId)}" data-url="${escapeHtml(o.url)}" class="gh-cut-sm px-3 py-2 bg-violet-950/25 border border-violet-500/20 hover:border-violet-400/60 flex items-center justify-between gap-2 cursor-pointer">
                          <span class="font-bold text-white truncate">${escapeHtml(o.storeName)}</span>
                          <span class="shrink-0 flex items-center gap-1.5">
                            ${o.discountPct > 0 ? `<span class="text-[10px] text-emerald-300">-${o.discountPct}%</span>` : ''}
                            <strong class="text-white">${fmtPrice(o.price, o.currency)}</strong>
                          </span>
                        </button>
                      `).join('')}
                    </div>
                  </div>
                ` : ''}
              ` : ''}
            </div>

            <div class="gh-panel gh-cut-md gh-corners p-4 space-y-3 text-xs">
              <div class="text-sm font-black uppercase text-white"><span class="gh-slash">///</span>Amici in Gioco</div>
              ${fr.playingThis?.length ? `
                <div class="space-y-2">
                  <div class="text-[10px] font-mono uppercase text-emerald-300 font-bold">Stanno giocando a questo titolo</div>
                  ${fr.playingThis.map(f => `
                    <div class="gh-cut-sm p-2.5 bg-emerald-950/35 border border-emerald-400/35 flex items-center gap-2.5">
                      ${f.avatar ? `<img src="${escapeHtml(f.avatar)}" class="w-8 h-8 rounded-full" />` : `<div class="w-8 h-8 rounded-full bg-emerald-500/25 flex items-center justify-center font-black">${escapeHtml(f.name[0])}</div>`}
                      <div class="min-w-0">
                        <div class="font-bold text-white truncate">${escapeHtml(f.name)}</div>
                        <div class="text-[10px] font-mono text-emerald-300">● In gioco · ${escapeHtml(f.platform)}</div>
                      </div>
                    </div>
                  `).join('')}
                </div>
              ` : ''}
              ${fr.onlineOther?.length ? `
                <div class="space-y-1.5">
                  <div class="text-[10px] font-mono uppercase text-white/55">Altri amici online (${fr.totalFriendsOnline})</div>
                  ${fr.onlineOther.slice(0, 5).map(f => `
                    <div class="gh-cut-sm px-2.5 py-2 bg-violet-950/25 border border-violet-500/15 flex items-center justify-between gap-2">
                      <span class="font-bold text-white/85 truncate">${escapeHtml(f.name)}</span>
                      <span class="text-[10px] font-mono text-white/50 truncate max-w-[120px]">${escapeHtml(f.gameName || 'Online')}</span>
                    </div>
                  `).join('')}
                </div>
              ` : ''}
              ${!fr.configured?.steam && !fr.configured?.xbox ? `
                <div class="gh-cut-sm p-3 bg-violet-950/30 border border-violet-500/20 space-y-2 font-mono text-[11px] text-white/70">
                  <p>Collega la chiave gratuita <strong>Steam Web API</strong> o <strong>OpenXBL</strong> in <em>Account &amp; API</em> per vedere in tempo reale quali amici stanno giocando.</p>
                  <button data-action="store-sub" data-sub="accounts" class="gh-btn-tactical w-full py-1.5 text-[10px] font-black uppercase cursor-pointer">Apri Account &amp; API →</button>
                </div>
              ` : (!fr.playingThis?.length && !fr.onlineOther?.length ? `<p class="text-[11px] font-mono text-white/55">Nessun amico online in questo momento.</p>` : '')}
            </div>
          </div>

          <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <!-- Reviews with multi-site filter -->
            <div class="gh-panel gh-cut-md gh-corners p-4 space-y-3 text-xs">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="text-sm font-black uppercase text-white"><span class="gh-slash">///</span>Recensioni</div>
                ${!extSite ? `<div class="flex flex-wrap gap-1">${revBtn('all', 'Tutte')}${revBtn('positive', 'Positive')}${revBtn('negative', 'Negative')}${revBtn('recent', 'Recenti')}</div>` : ''}
              </div>
              <div class="flex flex-wrap gap-1">
                ${srcBtn('all', 'Tutte')}
                ${srcBtn('steam', rev.summary ? `Steam ${rev.summary.percentPositive}%` : 'Steam')}
                ${gogRev.summary ? srcBtn('gog', `GOG ${gogRev.summary.avgRating.toFixed(1)}/5`) : ''}
                ${srcBtn('metacritic', sites.metacritic?.score ? `Metacritic ${sites.metacritic.score}` : 'Metacritic')}
                ${srcBtn('opencritic', 'OpenCritic')}
                ${srcBtn('multiplayer', 'Multiplayer.it')}
                ${srcBtn('everyeye', 'Everyeye')}
              </div>
              ${extSite ? `
                <div class="gh-cut-sm p-5 bg-black/45 border border-violet-500/25 text-center space-y-3">
                  <div class="text-lg font-black uppercase text-white">${escapeHtml(extSite.name)}${extSite.score ? ` · <span class="text-amber-300">${extSite.score}/100</span>` : ''}</div>
                  <p class="text-[11px] font-mono text-white/65">Apri le recensioni ufficiali e della critica di <strong>${escapeHtml(extSite.name)}</strong> direttamente dentro GamesHub.</p>
                  <button data-action="web-open-inapp" data-url="${escapeHtml(extSite.url)}" data-title="${escapeHtml(extSite.name)}" class="gh-btn-primary px-5 py-2.5 text-xs cursor-pointer">Apri recensioni ${escapeHtml(extSite.name)} in GamesHub</button>
                </div>
              ` : `
                ${rev.summary && st.reviewSource !== 'gog' ? `
                  <div class="space-y-1.5">
                    <div class="flex justify-between font-mono text-[11px]">
                      <span class="text-emerald-300 font-bold">${escapeHtml(rev.summary.scoreDesc)} (${rev.summary.percentPositive}%)</span>
                      <span class="text-white/55">${rev.summary.totalReviews.toLocaleString('it-IT')} recensioni</span>
                    </div>
                    <div class="w-full h-2 bg-rose-500/45 rounded overflow-hidden"><div class="h-full bg-emerald-400" style="width:${rev.summary.percentPositive}%"></div></div>
                  </div>
                ` : ''}
                ${st.loadingReviews ? `<div class="text-[11px] font-mono text-violet-200 animate-pulse">Aggiornamento recensioni...</div>` : `
                  <div class="space-y-2 max-h-[360px] overflow-y-auto gh-scrollbar pr-1">
                    ${combinedReviews.length ? combinedReviews.map(r => `
                      <div class="gh-cut-sm p-3 bg-black/40 border ${r.votedUp ? 'border-emerald-400/25' : 'border-rose-400/25'} space-y-1.5">
                        <div class="flex items-center justify-between text-[10px] font-mono">
                          <span class="${r.votedUp ? 'text-emerald-300' : 'text-rose-300'} font-bold">${r.votedUp ? '👍 Consigliato' : '👎 Sconsigliato'} · ${escapeHtml(r.sourceName)}${r.playtimeHours ? ` · ${r.playtimeHours}h` : (r.rating ? ` · ${r.rating}/5` : '')}</span>
                          <span class="text-white/45">${fmtShortDate(r.createdAt)}</span>
                        </div>
                        ${r.title ? `<div class="text-xs font-bold text-white">${escapeHtml(r.title)}</div>` : ''}
                        <p class="text-[11px] text-white/80 leading-relaxed">${escapeHtml(r.text)}</p>
                      </div>
                    `).join('') : `<p class="text-[11px] font-mono text-white/50">Nessuna recensione trovata per questo filtro.</p>`}
                  </div>
                `}
              `}
            </div>

            <!-- Community (In-App) -->
            <div class="gh-panel gh-cut-md gh-corners p-4 space-y-3 text-xs">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="text-sm font-black uppercase text-white"><span class="gh-slash">///</span>Community del Gioco</div>
                ${d?.currentPlayers > 0 ? `<span class="text-[10px] font-mono text-emerald-300 font-bold">● ${d.currentPlayers.toLocaleString('it-IT')} giocatori ora</span>` : ''}
              </div>
              ${cl ? `
                <div class="flex flex-wrap gap-1.5">
                  <button data-action="comm-open-inapp" data-url="${cl.hub}" data-title="Hub Community" class="gh-btn-tactical px-2.5 py-1.5 text-[10px] font-black uppercase cursor-pointer">Hub Community</button>
                  <button data-action="comm-open-inapp" data-url="${cl.discussions}" data-title="Discussioni" class="gh-btn-tactical px-2.5 py-1.5 text-[10px] font-black uppercase cursor-pointer">Discussioni</button>
                  <button data-action="comm-open-inapp" data-url="${cl.guides}" data-title="Guide" class="gh-btn-tactical px-2.5 py-1.5 text-[10px] font-black uppercase cursor-pointer">Guide</button>
                  <button data-action="comm-open-inapp" data-url="${cl.screenshots}" data-title="Screenshot" class="gh-btn-tactical px-2.5 py-1.5 text-[10px] font-black uppercase cursor-pointer">Screenshot</button>
                  <button data-action="comm-open-inapp" data-url="${cl.workshop}" data-title="Workshop" class="gh-btn-tactical px-2.5 py-1.5 text-[10px] font-black uppercase cursor-pointer">Workshop</button>
                  ${mods.r2modman?.installed ? `<button data-action="mod-open" data-tool="r2modman" class="gh-btn-tactical px-2.5 py-1.5 text-[10px] font-black uppercase text-sky-200 cursor-pointer">r2modman</button>` : ''}
                  ${mods.curseforge?.installed ? `<button data-action="mod-open" data-tool="curseforge" class="gh-btn-tactical px-2.5 py-1.5 text-[10px] font-black uppercase text-amber-200 cursor-pointer">CurseForge</button>` : ''}
                </div>
              ` : ''}
              <div class="space-y-2 max-h-[360px] overflow-y-auto gh-scrollbar pr-1">
                ${news.length ? news.map((n, idx) => `
                  <button data-action="news-open" data-idx="${idx}" class="w-full text-left gh-cut-sm p-3 bg-black/40 border border-violet-500/20 hover:border-violet-400/60 space-y-1 cursor-pointer block">
                    <div class="flex items-center justify-between gap-2 text-[10px] font-mono">
                      <span class="text-violet-300 font-bold uppercase">${escapeHtml(n.feedLabel)}</span>
                      <span class="text-white/45">${fmtShortDate(n.date)}</span>
                    </div>
                    <div class="font-bold text-white text-xs">${escapeHtml(n.title)}</div>
                    ${n.excerpt ? `<div class="text-[11px] text-white/65 line-clamp-2">${escapeHtml(n.excerpt)}</div>` : ''}
                  </button>
                `).join('') : `<p class="text-[11px] font-mono text-white/50">Nessuna notizia recente trovata per questo titolo.</p>`}
              </div>
            </div>
          </div>

          <!-- Full-width In-App Image Gallery -->
          ${allImages.length ? `
            <section class="gh-panel gh-cut-md gh-corners p-4 space-y-3">
              <div class="flex items-center justify-between">
                <h3 class="text-sm font-black uppercase text-white"><span class="gh-slash">///</span>Galleria Immagini</h3>
                <span class="gh-cut-sm px-2.5 py-1 bg-violet-950/55 border border-violet-400/35 text-[11px] font-mono font-bold text-violet-200">Immagini: ${allImages.length}</span>
              </div>
              <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                ${allImages.map((s, idx) => `
                  <button data-action="gallery-open" data-idx="${idx}" class="gh-cut-sm overflow-hidden aspect-video bg-black/60 border border-violet-500/20 hover:border-violet-400 cursor-pointer block">
                    <img src="${escapeHtml(s.thumb)}" loading="lazy" class="w-full h-full object-cover block hover:scale-105 transition-transform" />
                  </button>
                `).join('')}
              </div>
            </section>
          ` : ''}
        `}
      </div>

      ${st.chartModalOpen && ph ? `
        <div id="ghChartModal" class="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div class="gh-panel gh-cut-lg gh-corners w-full max-w-6xl p-5 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-base font-black uppercase text-white"><span class="gh-slash">///</span>${escapeHtml(sd?.name || item.title)} — Grafico Prezzi</span>
                  ${ph.isPartialHistory
                    ? `<span class="gh-cut-sm px-2 py-0.5 border border-amber-400/55 bg-amber-950/55 text-amber-200 text-[9px] font-mono font-black uppercase">Storico parziale</span>`
                    : `<span class="gh-cut-sm px-2 py-0.5 border border-emerald-400/55 bg-emerald-950/55 text-emerald-200 text-[9px] font-mono font-black uppercase">Storico ITAD completo</span>`}
                </div>
                <div id="ghChartReadoutModal" class="text-xs font-mono text-violet-200 mt-0.5">${escapeHtml(ph.sourceLabel)}</div>
              </div>
              <div class="flex items-center gap-1.5">
                ${['1D', '1W', '1M', 'YTD', 'MAX'].map(tfBtn).join('')}
                <button data-action="chart-close" class="gh-cut-sm w-9 h-8 inline-flex items-center justify-center border border-rose-400/55 bg-rose-950/55 text-rose-200 font-black cursor-pointer ml-2">✕</button>
              </div>
            </div>
            ${ph.isPartialHistory ? `
              <div class="gh-cut-sm px-3 py-2 bg-amber-950/30 border border-amber-400/35 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-amber-100/90">
                <span><strong>Storico parziale:</strong> ${ph.hasItadKey ? 'nessuno storico ITAD trovato per questo titolo.' : 'aggiungi una chiave gratuita IsThereAnyDeal in Account &amp; API per lo storico giornaliero completo.'}</span>
                ${!ph.hasItadKey ? `<button data-action="store-open-itad-setup" class="gh-btn-tactical px-2.5 py-1 text-[10px] font-black uppercase text-amber-200 border-amber-400/45 shrink-0 cursor-pointer">Configura chiave ITAD →</button>` : ''}
              </div>
            ` : ''}
            <div id="ghPriceChartModalCanvas" class="w-full h-[58vh] min-h-[360px] gh-cut-sm overflow-hidden border border-violet-500/25"></div>
          </div>
        </div>
      ` : ''}

      ${st.galleryIdx !== null && allImages[st.galleryIdx] ? `
        <div id="ghGalleryModal" class="fixed inset-0 z-50 bg-black/92 backdrop-blur-md flex flex-col items-center justify-center p-4 gap-3">
          <div class="w-full max-w-6xl flex items-center justify-between">
            <span class="text-xs font-mono font-bold text-violet-200 uppercase">${escapeHtml(sd?.name || item.title)} · Immagine ${st.galleryIdx + 1} / ${allImages.length}</span>
            <button data-action="gallery-close" class="gh-cut-sm w-9 h-8 inline-flex items-center justify-center border border-rose-400/55 bg-rose-950/55 text-rose-200 font-black cursor-pointer">✕</button>
          </div>
          <div class="w-full max-w-6xl flex items-center gap-3">
            <button data-action="gallery-step" data-delta="-1" class="gh-btn-tactical w-11 h-12 text-lg font-black shrink-0 cursor-pointer">←</button>
            <div class="flex-1 flex items-center justify-center bg-black/60 gh-cut-md overflow-hidden border border-violet-500/25 max-h-[68vh]">
              <img src="${escapeHtml(allImages[st.galleryIdx].full)}" class="max-h-[68vh] w-auto max-w-full object-contain block" />
            </div>
            <button data-action="gallery-step" data-delta="1" class="gh-btn-tactical w-11 h-12 text-lg font-black shrink-0 cursor-pointer">→</button>
          </div>
          <div class="w-full max-w-6xl flex items-center gap-2 overflow-x-auto gh-scrollbar py-1">
            ${allImages.map((s, idx) => `
              <button data-action="gallery-open" data-idx="${idx}" class="w-24 aspect-video shrink-0 gh-cut-sm overflow-hidden border ${idx === st.galleryIdx ? 'border-violet-400 ring-1 ring-violet-300' : 'border-white/15 opacity-60 hover:opacity-100'} cursor-pointer">
                <img src="${escapeHtml(s.thumb)}" class="w-full h-full object-cover block" />
              </button>
            `).join('')}
          </div>
        </div>
      ` : ''}

      ${st.newsModalItem ? `
        <div id="ghNewsModal" class="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div class="gh-panel gh-cut-lg gh-corners w-full max-w-3xl max-h-[82vh] flex flex-col p-5 gap-3">
            <div class="flex items-start justify-between gap-3">
              <div>
                <div class="text-[10px] font-mono text-violet-300 uppercase font-bold">${escapeHtml(st.newsModalItem.feedLabel)} · ${fmtShortDate(st.newsModalItem.date)}</div>
                <h3 class="text-lg font-black uppercase text-white mt-0.5">${escapeHtml(st.newsModalItem.title)}</h3>
              </div>
              <button data-action="news-close" class="gh-cut-sm w-9 h-8 inline-flex items-center justify-center border border-rose-400/55 bg-rose-950/55 text-rose-200 font-black cursor-pointer shrink-0">✕</button>
            </div>
            <div class="flex-1 overflow-y-auto gh-scrollbar text-sm text-white/85 leading-relaxed pr-1 whitespace-pre-line">${escapeHtml(st.newsModalItem.fullText || st.newsModalItem.excerpt || '')}</div>
            <div class="flex justify-end gap-2 pt-2 border-t border-violet-500/15">
              <button data-action="web-open-inapp" data-url="${escapeHtml(st.newsModalItem.url)}" data-title="${escapeHtml(st.newsModalItem.title)}" class="gh-btn-primary px-4 py-2 text-xs cursor-pointer">Apri articolo completo in GamesHub</button>
            </div>
          </div>
        </div>
      ` : ''}
    `;
  }

  function renderAccountsView(ctx) {
    const { escapeHtml, platforms } = ctx;
    const plats = getPlatforms();
    const meta = (st.accounts && st.accounts.apiKeysMeta) || {};
    const localSteam = st.accounts && st.accounts.localSteam;
    const ownedCount = (st.accounts && st.accounts.steamOwnedCount) || 0;

    return `
      <section class="space-y-3">
        <div>
          <h2 class="text-sm font-black uppercase tracking-wider text-white"><span class="gh-slash">///</span>Account Store Collegati (Sessioni Integrate)</h2>
          <p class="text-[11px] font-mono text-white/55 mt-0.5">Le app installate con login attivo si collegano automaticamente e restano salvate anche se disinstalli l'app. Usa <strong>✕</strong> per scollegare.</p>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          ${plats.map(p => {
            const b = platforms.PLATFORM_BRAND[p.brandKey] || platforms.PLATFORM_BRAND.Local;
            const statusText = p.linked ? 'COLLEGATO' : (p.disconnectedByUser ? 'SCOLLEGATO' : (p.localInstalled ? 'APP PRESENTE' : 'NON COLLEGATO'));
            const statusCls = p.linked ? 'border-emerald-400/60 bg-emerald-950/55 text-emerald-300' : (p.disconnectedByUser ? 'border-rose-400/40 bg-rose-950/35 text-rose-200/80' : (p.localInstalled ? 'border-sky-400/50 bg-sky-950/45 text-sky-200' : 'border-white/15 bg-white/5 text-white/50'));
            const subLabel = p.linked ? (p.label ? escapeHtml(p.label) : 'Sessione attiva') : (p.localGamesCount ? `${p.localGamesCount} giochi installati` : 'Sessione dedicata');
            return `
              <div class="gh-panel gh-cut-md gh-corners p-4 flex flex-col justify-between gap-3">
                <div class="flex items-start justify-between gap-2">
                  <div class="flex items-center gap-2.5 min-w-0">
                    <span class="gh-cut-sm w-10 h-10 inline-flex items-center justify-center border shrink-0" style="color:${b.color}; background:${b.bg}; border-color:${b.border};">${platforms.platformLogoSvg(p.brandKey, 20)}</span>
                    <div class="min-w-0">
                      <div class="text-sm font-black uppercase text-white truncate">${escapeHtml(p.name)}</div>
                      <div class="text-[11px] font-mono text-white/55 truncate">${subLabel}</div>
                    </div>
                  </div>
                  <span class="gh-cut-sm px-2 py-0.5 border text-[9px] font-mono font-bold shrink-0 ${statusCls}">${statusText}</span>
                </div>
                <div class="flex items-center gap-1.5 text-xs">
                  <button data-action="acc-open" data-platform="${p.id}" data-target="browser" class="gh-btn-primary flex-1 py-2 text-[11px] cursor-pointer">${p.linked ? 'Apri Store' : 'Apri / Collega'}</button>
                  ${p.nativeStoreUri ? `<button data-action="acc-open" data-platform="${p.id}" data-target="native" data-nav-ignore="1" class="gh-btn-tactical px-2.5 py-2 text-[11px] font-bold uppercase cursor-pointer" title="Apri app installata">App</button>` : ''}
                  ${p.linked ? `<button data-action="acc-unlink" data-platform="${p.id}" title="Scollega ${escapeHtml(p.name)} da GamesHub" aria-label="Scollega ${escapeHtml(p.name)}" class="gh-cut-sm w-9 h-[34px] inline-flex items-center justify-center border border-rose-400/55 bg-rose-950/55 hover:bg-rose-500/30 hover:border-rose-300 text-rose-200 text-sm font-black leading-none cursor-pointer shrink-0">✕</button>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <section class="space-y-3">
        <h2 class="text-sm font-black uppercase tracking-wider text-white"><span class="gh-slash">///</span>Chiavi API Gratuite (Salvate solo sul tuo PC)</h2>
        <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
          ${API_PROVIDERS.map(ap => {
            const m = meta[ap.id] || {};
            const isSaving = st.savingKey === ap.id;
            return `
              <div class="gh-panel gh-cut-md gh-corners p-4 flex flex-col justify-between gap-3 text-xs">
                <div class="space-y-1.5">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-sm font-black uppercase text-white">${ap.title}</span>
                    <span class="gh-cut-sm px-2 py-0.5 border font-mono text-[9px] font-bold ${m.configured ? 'border-emerald-400/60 bg-emerald-950/55 text-emerald-300' : 'border-amber-400/45 bg-amber-950/40 text-amber-200'}">${m.configured ? 'ATTIVA' : ap.badge}</span>
                  </div>
                  <p class="text-[11px] font-mono text-white/65 leading-snug">${ap.desc}</p>
                  ${m.configured ? `<div class="text-[10px] font-mono text-emerald-300/90">Chiave salvata: ${escapeHtml(m.masked)}</div>` : ''}
                  ${ap.id === 'steam' && localSteam ? `<div class="text-[10px] font-mono text-sky-300">Steam locale: <strong>${escapeHtml(localSteam.personaName || '')}</strong> (${escapeHtml(localSteam.steamId64)})</div>` : ''}
                </div>
                <div class="space-y-2">
                  <input id="apiKeyInput_${ap.id}" type="password" value="${escapeHtml(st.keyDrafts[ap.id] || '')}" placeholder="${ap.placeholder}" class="w-full px-3 py-2 gh-cut-sm bg-violet-950/30 border border-violet-500/25 text-xs font-mono text-white placeholder:text-white/35 focus:outline-none focus:border-violet-400" />
                  <div class="flex flex-wrap items-center gap-1.5">
                    <button data-action="api-save" data-provider="${ap.id}" ${isSaving ? 'disabled' : ''} class="gh-btn-primary flex-1 py-2 text-[11px] cursor-pointer">${isSaving ? (ap.id === 'openxbl' ? 'Connessione Xbox...' : 'Verifica...') : 'Salva & Verifica'}</button>
                    <button data-action="open-url" data-url="${ap.url}" class="gh-btn-tactical px-2.5 py-2 text-[10px] font-bold uppercase cursor-pointer">Ottieni ↗</button>
                    ${m.configured ? `<button data-action="api-clear" data-provider="${ap.id}" class="gh-cut-sm px-2.5 py-2 border border-rose-400/40 bg-rose-950/45 text-rose-200 text-[10px] font-bold uppercase cursor-pointer">Rimuovi</button>` : ''}
                  </div>
                  ${ap.id === 'steam' && m.configured ? `<button data-action="steam-sync" ${st.syncingSteam ? 'disabled' : ''} class="gh-btn-tactical w-full py-1.5 text-[11px] font-black uppercase text-sky-200 cursor-pointer">${st.syncingSteam ? 'Sincronizzazione...' : `Sincronizza giochi posseduti (${ownedCount})`}</button>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>
    `;
  }

  function renderRedeemView(ctx) {
    const { escapeHtml, platforms } = ctx;
    const plats = getPlatforms();
    const sel = findPlat(st.redeemPlatform);
    const history = (st.accounts && Array.isArray(st.accounts.redeemHistory)) ? st.accounts.redeemHistory : [];
    return `
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div class="lg:col-span-2 gh-panel gh-cut-md gh-corners p-5 space-y-4 text-xs">
          <div>
            <h2 class="text-base font-black uppercase text-white"><span class="gh-slash">///</span>Riscatta Codice Gioco / Abbonamento</h2>
            <p class="text-[11px] font-mono text-white/60 mt-0.5">Seleziona la piattaforma, incolla la key e riscatta direttamente col tuo account collegato.</p>
          </div>
          <div class="grid grid-cols-3 sm:grid-cols-5 gap-2">
            ${plats.map(p => {
              const b = platforms.PLATFORM_BRAND[p.brandKey] || platforms.PLATFORM_BRAND.Local;
              const act = st.redeemPlatform === p.id;
              const style = act ? `color:${b.color}; background:${b.bg}; border-color:${b.color}; box-shadow:0 0 14px -4px ${b.glow};` : `color:${b.color}; background:rgba(12,9,20,0.65); border-color:${b.border};`;
              return `<button data-action="redeem-plat" data-platform="${p.id}" style="${style}" class="gh-cut-sm p-2.5 border flex flex-col items-center justify-center gap-1 cursor-pointer">${platforms.platformLogoSvg(p.brandKey, 18)}<span class="text-[10px] font-black uppercase truncate w-full text-center text-white">${escapeHtml(p.name.split(' ')[0])}</span></button>`;
            }).join('')}
          </div>
          <div class="gh-cut-sm px-3 py-2 bg-violet-950/35 border border-violet-500/20 text-[11px] font-mono text-violet-100/85"><strong>${escapeHtml(sel.name)}:</strong> ${escapeHtml(sel.tip || '')}</div>
          <div class="flex flex-col sm:flex-row gap-2">
            <input id="redeemCodeInput" type="text" value="${escapeHtml(st.redeemCode)}" placeholder="XXXXX-XXXXX-XXXXX" class="flex-1 px-4 py-3 gh-cut-sm bg-black/55 border border-violet-400/40 text-sm font-mono font-bold tracking-widest text-white placeholder:text-white/30 focus:outline-none focus:border-violet-300 uppercase" />
            <button data-action="redeem-paste" class="gh-btn-tactical px-4 py-3 text-xs font-black uppercase cursor-pointer">Incolla</button>
            <button data-action="redeem-clear" class="gh-btn-tactical px-3 py-3 text-xs font-black uppercase cursor-pointer">Pulisci</button>
          </div>
          <div class="flex flex-wrap gap-2">
            <button data-action="redeem-go" data-target="browser" class="gh-btn-primary px-6 py-3 text-xs cursor-pointer">Riscatta nel Browser Predefinito</button>
            ${sel.nativeRedeemUri ? `<button data-action="redeem-go" data-target="native" class="gh-btn-tactical px-4 py-3 text-xs font-black uppercase cursor-pointer">Apri App Ufficiale</button>` : ''}
            <button data-action="redeem-go" data-target="browser" class="gh-btn-tactical px-4 py-3 text-xs font-bold uppercase cursor-pointer">Apri nel Browser ↗</button>
          </div>
        </div>
        <div class="gh-panel gh-cut-md gh-corners p-5 space-y-3 text-xs">
          <div class="text-sm font-black uppercase text-white"><span class="gh-slash">///</span>Riscatti Recenti</div>
          ${history.length ? `<div class="space-y-2">${history.map(h => `<div class="gh-cut-sm p-2.5 bg-violet-950/25 border border-violet-500/18 flex items-center justify-between gap-2 font-mono"><div class="min-w-0"><div class="font-bold text-white truncate">${escapeHtml(h.platformName)}</div><div class="text-[10px] text-violet-300">${escapeHtml(h.maskedCode)}</div></div><span class="text-[10px] text-white/45 shrink-0">${fmtShortDate(h.at)}</span></div>`).join('')}</div>` : `<p class="text-[11px] font-mono text-white/50">Nessun codice ancora riscattato da GamesHub. I codici completi non vengono mai salvati.</p>`}
        </div>
      </div>
    `;
  }

  function mountCharts() {
    destroyCharts();
    const ph = st.detailData?.priceHistory;
    if (!ph || !window.GH_PRICE_CHART) return;
    const inlineEl = document.getElementById('ghPriceChartInline');
    const inlineReadout = document.getElementById('ghChartReadoutInline');
    if (inlineEl) {
      st.chartCtrlInline = window.GH_PRICE_CHART.mount(inlineEl, ph, {
        timeframe: st.chartTf,
        onReadout: pt => {
          if (inlineReadout) inlineReadout.textContent = window.GH_PRICE_CHART.formatReadout(pt, ph);
        }
      });
    }
    if (st.chartModalOpen) {
      const modalEl = document.getElementById('ghPriceChartModalCanvas');
      const modalReadout = document.getElementById('ghChartReadoutModal');
      if (modalEl) {
        st.chartCtrlModal = window.GH_PRICE_CHART.mount(modalEl, ph, {
          timeframe: st.chartTf,
          onReadout: pt => {
            if (modalReadout) modalReadout.textContent = window.GH_PRICE_CHART.formatReadout(pt, ph);
          }
        });
      }
    }
  }

  return {
    openGameDetailFromLibrary(game, ctx) {
      if (!game) return;
      st.lastCtx = ctx;
      const item = {
        id: game.id,
        steamAppId: game.steamAppId || null,
        title: game.title,
        platformId: String(game.platform || 'steam').toLowerCase().replace(/[^a-z]/g, '') || 'steam',
        platform: game.platform || 'Steam',
        storeName: game.platform || 'Steam',
        imageUrl: game.heroUrl || game.posterUrl || null,
        price: 0,
        regularPrice: 0,
        currency: 'EUR',
        url: game.steamAppId ? `https://store.steampowered.com/app/${game.steamAppId}` : '',
        ownershipState: 'installed',
        localGameId: game.id
      };
      loadWishlist(ctx);
      loadAccounts(ctx);
      openDetail(item, ctx);
    },

    onEnter(ctx) {
      st.lastCtx = ctx;
      if (!st.focusListenerBound) {
        st.focusListenerBound = true;
        window.addEventListener('focus', () => {
          if (st.lastCtx && st.lastCtx.state.activeTab === 'store') loadAccounts(st.lastCtx);
        });
      }
      loadAccounts(ctx);
      loadWishlist(ctx);
      loadCatalogMeta(ctx);
      if (!st.feed) loadFeed(ctx, false);
    },

    render(ctx) {
      st.lastCtx = ctx;
      st.itemMap.clear();
      const body = st.detailItem
        ? renderDetailView(ctx)
        : (st.subView === 'catalog'
          ? renderCatalogView(ctx)
          : (st.subView === 'accounts'
            ? renderAccountsView(ctx)
            : (st.subView === 'redeem'
              ? renderRedeemView(ctx)
              : (st.subView === 'wishlist'
                ? renderWishlistView(ctx)
                : (st.subView === 'upcoming' ? renderUpcomingView(ctx) : renderDealsView(ctx))))));
      return `<div class="max-w-7xl mx-auto space-y-5">${renderHeader(ctx)}${body}</div>`;
    },

    onAfterRender(ctx) {
      const searchEl = document.getElementById('storeSearchInput');
      if (searchEl) {
        searchEl.addEventListener('input', e => { st.query = e.target.value; });
        searchEl.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); runSearch(ctx); } });
      }
      const codeEl = document.getElementById('redeemCodeInput');
      if (codeEl) codeEl.addEventListener('input', e => { st.redeemCode = e.target.value; });
      API_PROVIDERS.forEach(ap => {
        const inp = document.getElementById(`apiKeyInput_${ap.id}`);
        if (inp) inp.addEventListener('input', e => { st.keyDrafts[ap.id] = e.target.value; });
      });
      const bindPriceInput = (id, key) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('change', e => {
          st[key] = String(e.target.value || '').trim();
          ctx.render();
        });
        el.addEventListener('keydown', e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            st[key] = String(e.target.value || '').trim();
            ctx.render();
          }
        });
      };
      bindPriceInput('storePriceMinInput', 'priceMin');
      bindPriceInput('storePriceMaxInput', 'priceMax');
      const bindCatPriceInput = (id, key) => {
        const el = document.getElementById(id);
        if (!el) return;
        const applyVal = v => {
          st.catalog[key] = String(v || '').trim();
          st.catalog.pricePreset = 'all';
          ctx.render();
        };
        el.addEventListener('change', e => applyVal(e.target.value));
        el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); applyVal(e.target.value); } });
      };
      bindCatPriceInput('catPriceMinInput', 'priceMin');
      bindCatPriceInput('catPriceMaxInput', 'priceMax');
      const minRange = document.getElementById('storePriceMinRange');
      if (minRange) minRange.addEventListener('change', e => { st.priceMin = Number(e.target.value) > 0 ? String(e.target.value) : ''; ctx.render(); });
      const maxRange = document.getElementById('storePriceMaxRange');
      if (maxRange) maxRange.addEventListener('change', e => { st.priceMax = Number(e.target.value) < 100 ? String(e.target.value) : ''; ctx.render(); });
      if (st.detailItem && !st.loadingDetail) mountCharts();
    },

    onBack(ctx) {
      if (st.galleryIdx !== null) { st.galleryIdx = null; ctx.render(); return true; }
      if (st.newsModalItem) { st.newsModalItem = null; ctx.render(); return true; }
      if (st.chartModalOpen) { st.chartModalOpen = false; ctx.render(); return true; }
      if (st.detailItem) { destroyCharts(); st.detailItem = null; st.detailData = null; ctx.render(); return true; }
      if (st.subView !== 'deals') { st.subView = 'deals'; ctx.render(); return true; }
      if (st.searchResults !== null) { st.searchResults = null; st.query = ''; ctx.render(); return true; }
      return false;
    },

    async onAction(act, el, ctx) {
      if (act === 'store-sub') {
        destroyCharts();
        st.detailItem = null;
        st.detailData = null;
        st.chartModalOpen = false;
        st.galleryIdx = null;
        st.newsModalItem = null;
        st.subView = el.dataset.sub || 'deals';
        if (st.subView === 'catalog') {
          await loadCatalogMeta(ctx);
          const targetPlat = st.catalog.platformId || 'steam';
          if (!st.catalog.items.length && !st.catalog.storeOnly && !st.catalog.loading) {
            await loadPlatformCatalog(ctx, targetPlat, { append: false });
            return;
          }
        }
        ctx.render();
        return;
      }
      if (act === 'store-open-itad-setup') {
        destroyCharts();
        st.detailItem = null;
        st.detailData = null;
        st.chartModalOpen = false;
        st.galleryIdx = null;
        st.newsModalItem = null;
        st.subView = 'accounts';
        ctx.render();
        setTimeout(() => {
          const inp = document.getElementById('apiKeyInput_itad');
          if (inp) {
            inp.scrollIntoView({ behavior: 'smooth', block: 'center' });
            inp.focus();
          }
        }, 60);
        return;
      }
      if (act === 'detail-back') { destroyCharts(); st.detailItem = null; st.detailData = null; st.chartModalOpen = false; st.galleryIdx = null; st.newsModalItem = null; ctx.render(); return; }
      if (act === 'store-open-detail') { const item = st.itemMap.get(el.dataset.itemId); if (item) await openDetail(item, ctx); return; }
      if (act === 'chart-tf') { st.chartTf = el.dataset.tf || 'MAX'; if (st.chartCtrlInline) st.chartCtrlInline.setTimeframe(st.chartTf); if (st.chartCtrlModal) st.chartCtrlModal.setTimeframe(st.chartTf); ctx.render(); return; }
      if (act === 'chart-expand') { st.chartModalOpen = true; ctx.render(); return; }
      if (act === 'chart-close') { st.chartModalOpen = false; ctx.render(); return; }
      if (act === 'gallery-open') { st.galleryIdx = Number(el.dataset.idx || 0); ctx.render(); return; }
      if (act === 'gallery-step') {
        const len = (st.detailData?.steamDetails?.screenshots || []).length;
        if (len > 0 && st.galleryIdx !== null) { st.galleryIdx = (st.galleryIdx + Number(el.dataset.delta || 1) + len) % len; ctx.render(); }
        return;
      }
      if (act === 'gallery-close') { st.galleryIdx = null; ctx.render(); return; }
      if (act === 'news-open') {
        const idx = Number(el.dataset.idx || 0);
        const n = (st.detailData?.news || [])[idx];
        if (n) { st.newsModalItem = n; ctx.render(); }
        return;
      }
      if (act === 'news-close') { st.newsModalItem = null; ctx.render(); return; }
      if (act === 'web-open-inapp' || act === 'comm-open-inapp') {
        const plat = act === 'comm-open-inapp' ? 'steam' : 'web';
        await ctx.api.cmd('accountsOpenStore', { platformId: plat, url: el.dataset.url, title: el.dataset.title || '', target: 'browser' });
        ctx.showToast(`Apertura ${el.dataset.title || 'pagina'} nel browser predefinito`);
        return;
      }
      if (act === 'rev-source') { st.reviewSource = el.dataset.src || 'all'; ctx.render(); return; }
      if (act === 'rev-filter') {
        st.reviewFilter = el.dataset.filter || 'all';
        const appid = st.detailData?.steamAppId;
        if (appid) {
          st.loadingReviews = true;
          ctx.render();
          try {
            const r = await ctx.api.cmd('storeGameReviews', { steamAppId: appid, filter: st.reviewFilter });
            if (r && st.detailData) st.detailData.reviews = { summary: r.summary || st.detailData.reviews.summary, reviews: r.reviews || [] };
          } finally { st.loadingReviews = false; ctx.render(); }
        }
        return;
      }
      if (act === 'up-filter') { st.upcomingFilter = el.dataset.filter || 'all'; ctx.render(); return; }
      if (act === 'mod-open') { const r = await ctx.api.cmd('storeOpenModManager', el.dataset.tool); ctx.showToast(r && r.ok ? `Avvio ${el.dataset.tool}...` : ((r && r.error) || 'Errore')); return; }
      if (act === 'wl-toggle' || act === 'wl-toggle-detail') {
        const item = act === 'wl-toggle-detail' ? st.detailItem : st.itemMap.get(el.dataset.itemId);
        if (!item) return;
        const r = await ctx.api.cmd('wishlistToggle', { ...item, steamAppId: st.detailData?.steamAppId || item.steamAppId || null, price: item.price ?? item.lastPrice ?? 0 });
        if (r && r.ok) { st.wishlist = r.snapshot; ctx.showToast(r.added ? `${item.title} aggiunto alla Wishlist` : `${item.title} rimosso dalla Wishlist`); ctx.render(); }
        return;
      }
      if (act === 'wl-fav') { const r = await ctx.api.cmd('wishlistUpdate', { id: el.dataset.id, favorite: el.dataset.fav === '1' }); if (r && r.ok) { st.wishlist = r.snapshot; ctx.showToast(el.dataset.fav === '1' ? 'Avvisi prezzo attivati (★)' : 'Avvisi prezzo disattivati'); ctx.render(); } return; }
      if (act === 'wl-target') {
        const w = st.wishlist.items.find(x => x.id === el.dataset.id);
        if (!w) return;
        const next = TARGET_PRICE_STEPS[(TARGET_PRICE_STEPS.indexOf(w.targetPrice ?? null) + 1) % TARGET_PRICE_STEPS.length];
        const r = await ctx.api.cmd('wishlistUpdate', { id: w.id, targetPrice: next });
        if (r && r.ok) { st.wishlist = r.snapshot; ctx.showToast(next ? `Target prezzo: ≤ ${next} €` : 'Avviso su qualsiasi ribasso'); ctx.render(); }
        return;
      }
      if (act === 'wl-remove') { const r = await ctx.api.cmd('wishlistRemove', el.dataset.id); if (r && r.ok) { st.wishlist = r.snapshot; ctx.showToast('Rimosso dalla Wishlist'); ctx.render(); } return; }
      if (act === 'wl-mark-read') { const r = await ctx.api.cmd('wishlistMarkAlertsRead'); if (r && r.ok) { st.wishlist = r.snapshot; ctx.render(); } return; }
      if (act === 'wl-check-now') {
        st.checkingPrices = true; ctx.render();
        const r = await ctx.api.cmd('wishlistCheckPrices');
        st.checkingPrices = false;
        if (r && r.ok) { st.wishlist = r.snapshot; ctx.showToast(`Controllati ${r.checkedCount} titoli (${r.newAlertsCount} nuovi avvisi)`); }
        else ctx.showToast('Errore controllo prezzi');
        ctx.render(); return;
      }
      if (act === 'store-plat') {
        const nextPlat = el.dataset.plat || 'all';
        st.platformFilter = nextPlat;
        ctx.render();
        return;
      }
      if (act === 'cat-open-plat') {
        const nextPlat = el.dataset.plat || 'steam';
        destroyCharts();
        st.detailItem = null;
        st.detailData = null;
        st.subView = 'catalog';
        await loadCatalogMeta(ctx);
        st.catalog.pricePreset = 'all';
        st.catalog.priceMin = '';
        st.catalog.priceMax = '';
        await loadPlatformCatalog(ctx, nextPlat, { append: false, sort: 'popular', category: 'all', onSaleOnly: false });
        return;
      }
      if (act === 'cat-genre') {
        const cat = el.dataset.cat || 'all';
        await loadPlatformCatalog(ctx, st.catalog.platformId || 'steam', { append: false, category: cat });
        return;
      }
      if (act === 'cat-sort') {
        await loadPlatformCatalog(ctx, st.catalog.platformId || 'steam', { append: false, sort: el.dataset.sort || 'popular' });
        return;
      }
      if (act === 'cat-sale-toggle') {
        await loadPlatformCatalog(ctx, st.catalog.platformId || 'steam', { append: false, onSaleOnly: !st.catalog.onSaleOnly });
        return;
      }
      if (act === 'cat-price-preset') {
        st.catalog.pricePreset = el.dataset.preset || 'all';
        st.catalog.priceMin = '';
        st.catalog.priceMax = '';
        ctx.render();
        return;
      }
      if (act === 'cat-reset-filters') {
        st.catalog.pricePreset = 'all';
        st.catalog.priceMin = '';
        st.catalog.priceMax = '';
        const needReload = st.catalog.category !== 'all' || st.catalog.onSaleOnly;
        if (needReload) {
          await loadPlatformCatalog(ctx, st.catalog.platformId || 'steam', { append: false, category: 'all', onSaleOnly: false });
        } else {
          ctx.render();
        }
        return;
      }
      if (act === 'cat-retry') {
        await loadPlatformCatalog(ctx, st.catalog.platformId || 'steam', { append: false });
        return;
      }
      if (act === 'cat-more') {
        await loadPlatformCatalog(ctx, st.catalog.platformId || 'steam', { append: true, sort: st.catalog.sort, category: st.catalog.category, onSaleOnly: st.catalog.onSaleOnly });
        return;
      }
      if (act === 'store-price-clear') { st.priceMin = ''; st.priceMax = ''; ctx.render(); return; }
      if (act === 'store-filter') { st.dealFilter = el.dataset.filter || 'all'; ctx.render(); return; }
      if (act === 'store-reset-filters') { st.platformFilter = 'all'; st.dealFilter = 'all'; st.priceMin = ''; st.priceMax = ''; st.searchResults = null; st.query = ''; ctx.render(); return; }
      if (act === 'store-refresh') { ctx.showToast('Aggiornamento offerte multi-store...'); await loadFeed(ctx, true); return; }
      if (act === 'store-search') { await runSearch(ctx); return; }
      if (act === 'store-clear-search') { st.searchResults = null; st.query = ''; ctx.render(); return; }
      if (act === 'store-play') { const r = await ctx.api.launchGame(el.dataset.gameId); ctx.showToast(r && r.ok ? `Avvio di ${r.activeGame.title}...` : ((r && r.error) || 'Errore avvio')); return; }
      if (act === 'store-install') { await ctx.api.cmd('storeInstallGame', { platformId: el.dataset.platform, installUri: el.dataset.uri, steamAppId: el.dataset.appid, url: el.dataset.url }); ctx.showToast('Avvio installazione...'); return; }
      if (act === 'store-buy') { const r = await ctx.api.cmd('accountsOpenStore', { platformId: el.dataset.platform, url: el.dataset.url, target: 'browser' }); if (r && r.ok) ctx.showToast('Store aperto nel browser predefinito'); return; }
      if (act === 'store-buy-ext') { if (el.dataset.url) ctx.api.openExternal(el.dataset.url); return; }
      if (act === 'acc-open') { const r = await ctx.api.cmd('accountsOpenStore', { platformId: el.dataset.platform, target: el.dataset.target || 'browser' }); ctx.showToast(r && r.ok ? (r.mode === 'native' ? 'Apertura app ufficiale...' : 'Aperto nel browser predefinito') : ((r && r.error) || 'Errore apertura store')); loadAccounts(ctx); return; }
      if (act === 'acc-unlink') { const r = await ctx.api.cmd('accountsUnlink', el.dataset.platform); if (r && r.ok) { st.accounts = r.snapshot; ctx.showToast(`${r.platformName || 'Account'} scollegato da GamesHub`); ctx.render(); } return; }
      if (act === 'api-save') {
        const provider = el.dataset.provider;
        const val = String(st.keyDrafts[provider] || '').trim();
        if (!val) { ctx.showToast('Incolla prima la chiave API'); return; }
        st.savingKey = provider; ctx.render();
        const r = await ctx.api.cmd('accountsSaveKey', { provider, apiKey: val });
        st.savingKey = null;
        if (r && r.ok) { st.keyDrafts[provider] = ''; if (r.snapshot) st.accounts = r.snapshot; ctx.showToast(r.message || 'Chiave salvata!'); if (provider === 'itad') loadFeed(ctx, true); }
        else ctx.showToast((r && r.error) || 'Chiave non valida');
        ctx.render(); return;
      }
      if (act === 'api-clear') { const r = await ctx.api.cmd('accountsClearKey', el.dataset.provider); if (r && r.ok) { st.accounts = r.snapshot; ctx.showToast('Chiave API rimossa'); ctx.render(); if (el.dataset.provider === 'itad') loadFeed(ctx, true); } return; }
      if (act === 'steam-sync') {
        st.syncingSteam = true; ctx.render();
        const r = await ctx.api.cmd('accountsSyncSteamOwned');
        st.syncingSteam = false;
        if (r && r.ok) { st.accounts = r.snapshot; ctx.showToast(`Sincronizzati ${r.count} giochi Steam!`); }
        else ctx.showToast((r && r.error) || 'Errore sync Steam');
        ctx.render(); return;
      }
      if (act === 'redeem-plat') { st.redeemPlatform = el.dataset.platform || 'steam'; ctx.render(); return; }
      if (act === 'redeem-paste') { const r = await ctx.api.cmd('storeReadClipboard'); if (r && r.text) { st.redeemCode = r.text; ctx.showToast('Codice incollato dagli appunti'); ctx.render(); } else ctx.showToast('Appunti vuoti'); return; }
      if (act === 'redeem-clear') { st.redeemCode = ''; ctx.render(); return; }
      if (act === 'redeem-go') { const r = await ctx.api.cmd('storeRedeemCode', { platformId: st.redeemPlatform, code: st.redeemCode, target: el.dataset.target || 'browser' }); if (r && r.ok) { if (st.accounts && Array.isArray(r.history)) st.accounts.redeemHistory = r.history; ctx.showToast(r.message || 'Pagina riscatto aperta'); ctx.render(); } else ctx.showToast((r && r.error) || 'Errore riscatto'); }
    }
  };
})();
