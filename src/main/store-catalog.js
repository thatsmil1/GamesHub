const CACHE_TTL_MS = 10 * 60 * 1000;
const UA = 'GamesHub/1.0 (Windows Desktop App; local)';

let cachedFeed = null;
let cachedAt = 0;
let cachedItadKey = '';

const ITAD_SHOP_MAP = {
  61: { platformId: 'steam', platform: 'Steam' },
  35: { platformId: 'gog', platform: 'GOG' },
  16: { platformId: 'epic', platform: 'Epic' },
  48: { platformId: 'xbox', platform: 'Xbox' },
  52: { platformId: 'ea', platform: 'EA' },
  62: { platformId: 'ubisoft', platform: 'Ubisoft' },
  4:  { platformId: 'amazon', platform: 'Amazon' }
};

const CS_STORE_MAP = {
  '1':  { platformId: 'steam', platform: 'Steam', name: 'Steam' },
  '7':  { platformId: 'gog', platform: 'GOG', name: 'GOG' },
  '25': { platformId: 'epic', platform: 'Epic', name: 'Epic Games' },
  '8':  { platformId: 'ea', platform: 'EA', name: 'EA / Origin' },
  '13': { platformId: 'ubisoft', platform: 'Ubisoft', name: 'Ubisoft' },
  '3':  { platformId: 'steam', platform: 'Steam', name: 'GreenManGaming' },
  '11': { platformId: 'steam', platform: 'Steam', name: 'Humble Store' },
  '15': { platformId: 'steam', platform: 'Steam', name: 'Fanatical' },
  '2':  { platformId: 'steam', platform: 'Steam', name: 'GamersGate' },
  '23': { platformId: 'steam', platform: 'Steam', name: 'GameBillet' }
};

function normTitle(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/™|®|©/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function steamHighResCard(appid) {
  return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appid}/capsule_616x353.jpg`;
}

function steamHighResHero(appid) {
  return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appid}/library_hero.jpg`;
}

function steamHeaderFallback(appid) {
  return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appid}/header.jpg`;
}

function pickEpicImage(keyImages = []) {
  const order = ['OfferImageWide', 'DieselStoreFrontWide', 'DieselGameBoxWide', 'Thumbnail', 'OfferImageTall'];
  for (const type of order) {
    const hit = keyImages.find(img => img && img.type === type && img.url);
    if (hit) return hit.url;
  }
  const first = keyImages.find(img => img && img.url);
  return first ? first.url : null;
}

function pickXboxHighResImage(images = []) {
  const purposes = ['SuperHeroArt', 'TitledHeroArt', 'BrandedKeyArt', 'BoxArt', 'Poster'];
  for (const purpose of purposes) {
    const candidates = images.filter(i => i && i.ImagePurpose === purpose && i.Uri);
    if (candidates.length) {
      candidates.sort((a, b) => (Number(b.Width || 0) * Number(b.Height || 0)) - (Number(a.Width || 0) * Number(a.Height || 0)));
      const uri = candidates[0].Uri;
      return uri.startsWith('//') ? `https:${uri}` : uri;
    }
  }
  const any = images.find(i => i && i.Uri);
  if (!any) return null;
  return any.Uri.startsWith('//') ? `https:${any.Uri}` : any.Uri;
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(9000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

async function fetchEpicFreebies() {
  const url = 'https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=it&country=IT&allowCountries=IT';
  const data = await fetchJson(url);
  const elements = data?.data?.Catalog?.searchStore?.elements || [];
  const freebies = [];
  const upcomingFreebies = [];

  for (const el of elements) {
    const promos = el.promotions || {};
    const activeOffers = (promos.promotionalOffers || []).flatMap(g => g.promotionalOffers || []);
    const nextOffers = (promos.upcomingPromotionalOffers || []).flatMap(g => g.promotionalOffers || []);

    const slug = el.catalogNs?.mappings?.[0]?.pageSlug || el.productSlug || el.urlSlug || '';
    const cleanSlug = String(slug).replace(/\/home$/i, '');
    const storeUrl = cleanSlug ? `https://store.epicgames.com/it/p/${cleanSlug}` : 'https://store.epicgames.com/it/free-games';
    const basePrice = Number(el.price?.totalPrice?.originalPrice || 0) / 100;
    const imageUrl = pickEpicImage(el.keyImages);

    const activeFree = activeOffers.find(o => Number(o?.discountSetting?.discountPercentage) === 0);
    if (activeFree) {
      freebies.push({
        id: `epic:${el.id}`,
        itadId: null,
        steamAppId: null,
        title: el.title || 'Gioco Gratis Epic',
        platformId: 'epic',
        platform: 'Epic',
        storeName: 'Epic Games',
        imageUrl,
        fallbackImageUrl: null,
        price: 0,
        regularPrice: basePrice > 0 ? basePrice : 0,
        currency: 'EUR',
        discountPct: 100,
        isFree: true,
        isHistoricalLow: true,
        reviewScore: null,
        reviewLabel: null,
        endsAt: activeFree.endDate || null,
        url: storeUrl,
        source: 'epic'
      });
      continue;
    }

    const nextFree = nextOffers.find(o => Number(o?.discountSetting?.discountPercentage) === 0);
    if (nextFree) {
      upcomingFreebies.push({
        id: `epic-up:${el.id}`,
        title: el.title || 'Prossimo Gratis Epic',
        platformId: 'epic',
        platform: 'Epic',
        storeName: 'Epic Games',
        imageUrl,
        startsAt: nextFree.startDate || null,
        endsAt: nextFree.endDate || null,
        url: storeUrl
      });
    }
  }

  return { freebies, upcomingFreebies };
}

async function fetchSteamFeatured() {
  const url = 'https://store.steampowered.com/api/featuredcategories?cc=it&l=italian';
  const data = await fetchJson(url);
  const specials = (Array.isArray(data?.specials?.items) ? data.specials.items : [])
    .filter(item => item && item.id && item.name)
    .map(item => ({
      id: `steam:${item.id}`,
      itadId: null,
      steamAppId: String(item.id),
      title: item.name,
      platformId: 'steam',
      platform: 'Steam',
      storeName: 'Steam',
      imageUrl: steamHighResCard(item.id),
      heroUrl: steamHighResHero(item.id),
      fallbackImageUrl: item.large_capsule_image || steamHeaderFallback(item.id),
      price: Number(item.final_price || 0) / 100,
      regularPrice: Number(item.original_price || item.final_price || 0) / 100,
      currency: 'EUR',
      discountPct: Number(item.discount_percent || 0),
      isFree: Number(item.final_price || 0) === 0,
      isHistoricalLow: false,
      reviewScore: null,
      reviewLabel: null,
      endsAt: item.discount_expiration ? new Date(item.discount_expiration * 1000).toISOString() : null,
      url: `https://store.steampowered.com/app/${item.id}`,
      source: 'steam'
    }));

  const upcoming = (Array.isArray(data?.coming_soon?.items) ? data.coming_soon.items : [])
    .filter(item => item && item.id && item.name)
    .map(item => {
      const price = Number(item.final_price || 0) / 100;
      return {
        id: `steam-up:${item.id}`,
        steamAppId: String(item.id),
        title: item.name,
        platformId: 'steam',
        platform: 'Steam',
        storeName: 'Steam',
        imageUrl: steamHighResCard(item.id),
        heroUrl: steamHighResHero(item.id),
        fallbackImageUrl: item.large_capsule_image || steamHeaderFallback(item.id),
        price,
        regularPrice: Number(item.original_price || item.final_price || 0) / 100,
        currency: 'EUR',
        discountPct: Number(item.discount_percent || 0),
        isFree: false,
        isUpcoming: true,
        isPreorder: price > 0,
        releaseDate: item.release_date || 'In arrivo',
        url: `https://store.steampowered.com/app/${item.id}`,
        source: 'steam'
      };
    });

  return { specials, upcoming };
}

function mapGogProduct(p, isUpcoming = false) {
  const priceObj = p.price || {};
  const finalAmt = parseFloat(String(priceObj.finalMoney?.amount || '0').replace(',', '.')) || 0;
  const baseAmt = parseFloat(String(priceObj.baseMoney?.amount || finalAmt).replace(',', '.')) || finalAmt;
  const discountPct = Math.abs(parseInt(priceObj.discount || 0, 10)) || (baseAmt > finalAmt ? Math.round((1 - finalAmt / baseAmt) * 100) : 0);
  const slug = p.slug || '';
  const rawUrl = p.storeLink || (slug ? `https://www.gog.com/en/game/${slug}` : 'https://www.gog.com/en/games?discounted=true');
  return {
    id: isUpcoming ? `gog-up:${p.id || slug}` : `gog:${p.id || slug}`,
    gogId: p.id ? String(p.id) : null,
    itadId: null,
    steamAppId: null,
    title: p.title,
    platformId: 'gog',
    platform: 'GOG',
    storeName: 'GOG',
    imageUrl: p.coverHorizontal || p.coverVertical || null,
    fallbackImageUrl: p.coverVertical || null,
    price: finalAmt,
    regularPrice: baseAmt,
    currency: 'EUR',
    discountPct,
    isFree: !isUpcoming && finalAmt === 0,
    isHistoricalLow: false,
    isUpcoming,
    isPreorder: isUpcoming && finalAmt > 0,
    releaseDate: p.releaseDate || (isUpcoming ? 'In arrivo' : null),
    reviewScore: p.reviewsRating ? Math.round(Number(p.reviewsRating) * 20) : null,
    reviewLabel: p.reviewsRating ? `${Number(p.reviewsRating).toFixed(1)}/5` : null,
    endsAt: null,
    url: rawUrl,
    source: 'gog'
  };
}

async function fetchGogDeals() {
  const url = 'https://catalog.gog.com/v1/catalog?limit=24&order=desc:bestselling&discounted=eq:true&productType=in:game&countryCode=IT&currencyCode=EUR&locale=en-US';
  const data = await fetchJson(url);
  return (Array.isArray(data?.products) ? data.products : []).filter(p => p && p.title).map(p => mapGogProduct(p, false));
}

async function fetchGogUpcoming() {
  const url = 'https://catalog.gog.com/v1/catalog?limit=14&order=desc:bestselling&releaseStatuses=in:upcoming&productType=in:game&countryCode=IT&currencyCode=EUR&locale=en-US';
  const data = await fetchJson(url);
  return (Array.isArray(data?.products) ? data.products : []).filter(p => p && p.title).map(p => mapGogProduct(p, true));
}

async function hydrateXboxProducts(ids, isUpcoming = false) {
  if (!ids.length) return [];
  const url = `https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${encodeURIComponent(ids.join(','))}&market=IT&languages=it-IT`;
  const data = await fetchJson(url);
  const out = [];
  for (const p of (data?.Products || [])) {
    const loc = p.LocalizedProperties?.[0];
    if (!loc || !loc.ProductTitle) continue;
    const avails = (p.DisplaySkuAvailabilities || []).flatMap(s => s.Availabilities || []);
    const paid = avails.find(a => Number(a?.OrderManagementData?.Price?.MSRP || 0) > 0) || avails[0];
    const pr = paid?.OrderManagementData?.Price || {};
    const listPrice = Number(pr.ListPrice || 0);
    const msrp = Number(pr.MSRP || listPrice || 0);
    const discountPct = msrp > listPrice && msrp > 0 ? Math.round((1 - listPrice / msrp) * 100) : 0;
    const usage = (p.MarketProperties?.[0]?.UsageData || []).find(u => u.AggregateTimeSpan === 'AllTime');
    const avg = usage && Number(usage.AverageRating || 0) > 0 ? Number(usage.AverageRating) : null;
    const img = pickXboxHighResImage(loc.Images || []);
    out.push({
      id: isUpcoming ? `xbox-up:${p.ProductId}` : `xbox:${p.ProductId}`,
      xboxBigId: p.ProductId,
      itadId: null,
      steamAppId: null,
      title: loc.ProductTitle,
      platformId: 'xbox',
      platform: 'Xbox',
      storeName: 'Xbox / MS Store',
      imageUrl: img,
      fallbackImageUrl: null,
      price: listPrice,
      regularPrice: msrp,
      currency: pr.CurrencyCode === 'USD' ? 'USD' : 'EUR',
      discountPct,
      isFree: !isUpcoming && listPrice === 0 && msrp === 0,
      isHistoricalLow: false,
      isUpcoming,
      isPreorder: isUpcoming && listPrice > 0,
      releaseDate: p.MarketProperties?.[0]?.OriginalReleaseDate ? String(p.MarketProperties[0].OriginalReleaseDate).slice(0, 10) : (isUpcoming ? 'In arrivo' : null),
      xboxRating: avg,
      xboxRatingCount: usage ? Number(usage.RatingCount || 0) : 0,
      reviewScore: avg ? Math.round(avg * 20) : null,
      reviewLabel: avg ? `${avg.toFixed(1)}/5` : null,
      endsAt: null,
      url: `https://www.xbox.com/it-IT/games/store/-/${p.ProductId}`,
      source: 'xbox'
    });
  }
  return out;
}

async function fetchXboxCatalog() {
  const [popRes, comingRes] = await Promise.allSettled([
    fetchJson('https://catalog.gamepass.com/sigls/v2?id=fdd9e2a7-0fee-49f6-ad69-4354098401ff&language=it-it&market=IT'),
    fetchJson('https://catalog.gamepass.com/sigls/v2?id=095bda36-f5cd-43f2-9ee1-0a72f371fb96&language=it-it&market=IT')
  ]);
  const popIds = popRes.status === 'fulfilled'
    ? popRes.value.filter(x => x && x.id).slice(5, 29).map(x => x.id)
    : [];
  const comingIds = comingRes.status === 'fulfilled'
    ? comingRes.value.filter(x => x && x.id).slice(0, 14).map(x => x.id)
    : [];
  const [deals, upcoming] = await Promise.all([
    hydrateXboxProducts(popIds, false).catch(() => []),
    hydrateXboxProducts(comingIds, true).catch(() => [])
  ]);
  return { deals, upcoming };
}

function mapCheapSharkDeal(d) {
  const store = CS_STORE_MAP[String(d.storeID)] || { platformId: 'steam', platform: 'Steam', name: 'Store PC' };
  const sale = parseFloat(d.salePrice || '0') || 0;
  const normal = parseFloat(d.normalPrice || sale) || sale;
  const savings = Math.round(parseFloat(d.savings || '0') || 0);
  const steamPct = parseInt(d.steamRatingPercent || '0', 10) || 0;
  const mcScore = parseInt(d.metacriticScore || '0', 10) || 0;
  const hasSteamId = d.steamAppID && d.steamAppID !== 'null';
  return {
    id: `cs:${d.dealID}`,
    itadId: null,
    steamAppId: hasSteamId ? String(d.steamAppID) : null,
    title: d.title,
    platformId: store.platformId,
    platform: store.platform,
    storeName: store.name,
    imageUrl: hasSteamId ? steamHighResCard(d.steamAppID) : (d.thumb || null),
    fallbackImageUrl: d.thumb || null,
    price: sale,
    regularPrice: normal,
    currency: 'USD',
    discountPct: savings,
    isFree: sale === 0,
    isHistoricalLow: false,
    reviewScore: steamPct > 0 ? steamPct : (mcScore > 0 ? mcScore : null),
    reviewLabel: steamPct > 0 ? `${steamPct}%` : (mcScore > 0 ? `MC ${mcScore}` : null),
    endsAt: null,
    url: d.storeID === '1' && hasSteamId
      ? `https://store.steampowered.com/app/${d.steamAppID}`
      : `https://www.cheapshark.com/redirect?dealID=${d.dealID}`,
    source: 'cheapshark'
  };
}

async function fetchCheapSharkByStore(extraQuery) {
  const url = `https://www.cheapshark.com/api/1.0/deals?${extraQuery}`;
  const list = await fetchJson(url);
  if (!Array.isArray(list)) return [];
  return list.filter(d => d && d.title).map(mapCheapSharkDeal);
}

async function fetchItadDeals(itadKey) {
  const url = `https://api.isthereanydeal.com/deals/v2?country=IT&limit=40&sort=-hot&nondeals=false&key=${encodeURIComponent(itadKey)}`;
  const data = await fetchJson(url);
  const list = Array.isArray(data?.list) ? data.list : [];
  return list
    .filter(item => item && item.title && item.deal)
    .map(item => {
      const deal = item.deal;
      const shop = deal.shop || {};
      const mapped = ITAD_SHOP_MAP[shop.id] || { platformId: 'steam', platform: 'Steam' };
      const price = Number(deal.price?.amount || 0);
      const regular = Number(deal.regular?.amount || price);
      const lowAmt = deal.historyLow && deal.historyLow.amount !== undefined ? Number(deal.historyLow.amount) : null;
      return {
        id: `itad:${item.id}:${shop.id || 0}`,
        itadId: item.id || null,
        steamAppId: null,
        title: item.title,
        platformId: mapped.platformId,
        platform: mapped.platform,
        storeName: shop.name || mapped.platform,
        imageUrl: item.assets?.banner600 || item.assets?.banner400 || item.assets?.boxart || null,
        fallbackImageUrl: item.assets?.banner400 || null,
        price,
        regularPrice: regular,
        currency: deal.price?.currency === 'USD' ? 'USD' : 'EUR',
        discountPct: Number(deal.cut || 0),
        isFree: price === 0,
        isHistoricalLow: lowAmt !== null && price <= lowAmt,
        reviewScore: null,
        reviewLabel: null,
        endsAt: deal.expiry || null,
        url: deal.url || 'https://isthereanydeal.com/',
        source: 'itad'
      };
    });
}

function deduplicateDeals(items) {
  const rank = { itad: 5, epic: 4, xbox: 4, gog: 4, steam: 3, cheapshark: 1 };
  const map = new Map();
  for (const item of items) {
    const key = `${item.platformId}::${normTitle(item.title)}`;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, item);
      continue;
    }
    const curRank = rank[item.source] || 0;
    const prevRank = rank[prev.source] || 0;
    if (curRank > prevRank) {
      map.set(key, {
        ...item,
        reviewScore: item.reviewScore ?? prev.reviewScore,
        reviewLabel: item.reviewLabel ?? prev.reviewLabel,
        itadId: item.itadId || prev.itadId,
        steamAppId: item.steamAppId || prev.steamAppId,
        gogId: item.gogId || prev.gogId
      });
    } else {
      map.set(key, {
        ...prev,
        reviewScore: prev.reviewScore ?? item.reviewScore,
        reviewLabel: prev.reviewLabel ?? item.reviewLabel,
        itadId: prev.itadId || item.itadId,
        steamAppId: prev.steamAppId || item.steamAppId,
        gogId: prev.gogId || item.gogId
      });
    }
  }
  return [...map.values()];
}

function interleaveByPlatform(items) {
  const order = ['steam', 'xbox', 'gog', 'epic', 'ubisoft', 'ea', 'amazon'];
  const buckets = new Map();
  for (const p of order) buckets.set(p, []);
  for (const item of items) {
    if (!buckets.has(item.platformId)) buckets.set(item.platformId, []);
    buckets.get(item.platformId).push(item);
  }
  const out = [];
  let added = true;
  while (added) {
    added = false;
    for (const list of buckets.values()) {
      if (list.length) {
        out.push(list.shift());
        added = true;
      }
    }
  }
  return out;
}

function attachOwnership(items, currentLibrary, ownedCache) {
  const installedBySteam = new Map();
  const installedByTitle = new Map();
  for (const g of (currentLibrary?.games || [])) {
    if (g.steamAppId) installedBySteam.set(String(g.steamAppId), g);
    const nt = normTitle(g.title);
    if (nt) installedByTitle.set(nt, g);
  }
  const ownedSteamById = new Map();
  const ownedSteamByTitle = new Map();
  for (const g of (ownedCache?.steam || [])) {
    if (g.appid) ownedSteamById.set(String(g.appid), g);
    const nt = normTitle(g.name);
    if (nt) ownedSteamByTitle.set(nt, g);
  }
  return (items || []).map(item => {
    const nt = normTitle(item.title);
    const inst = (item.steamAppId && installedBySteam.get(String(item.steamAppId))) || installedByTitle.get(nt) || null;
    if (inst) return { ...item, ownershipState: 'installed', localGameId: inst.id, installUri: null };
    const own = (item.steamAppId && ownedSteamById.get(String(item.steamAppId))) || ownedSteamByTitle.get(nt) || null;
    if (own) return { ...item, ownershipState: 'owned', localGameId: null, installUri: `steam://install/${own.appid}` };
    return { ...item, ownershipState: 'store', localGameId: null, installUri: null };
  });
}

async function getStoreFeed(opts = {}, deps = {}) {
  const force = Boolean(opts.force);
  const { store, getCurrentLibrary } = deps;
  const cfg = store ? store.getAccountsConfig() : { apiKeys: {}, ownedCache: {} };
  const itadKey = String(cfg.apiKeys?.itad || '').trim();
  const now = Date.now();

  if (!force && cachedFeed && cachedItadKey === itadKey && (now - cachedAt) < CACHE_TTL_MS) {
    const lib = typeof getCurrentLibrary === 'function' ? getCurrentLibrary() : { games: [] };
    return {
      ...cachedFeed,
      freebies: attachOwnership(cachedFeed.freebies, lib, cfg.ownedCache),
      deals: attachOwnership(cachedFeed.deals, lib, cfg.ownedCache),
      upcoming: attachOwnership(cachedFeed.upcoming, lib, cfg.ownedCache),
      cached: true
    };
  }

  const jobs = [
    fetchEpicFreebies(),
    fetchSteamFeatured(),
    fetchGogDeals(),
    fetchGogUpcoming(),
    fetchXboxCatalog(),
    fetchCheapSharkByStore('storeID=25&pageSize=14&onSale=1&sortBy=DealRating'),
    fetchCheapSharkByStore('storeID=13&pageSize=12&onSale=1&sortBy=DealRating'),
    fetchCheapSharkByStore('pageSize=24&onSale=1&sortBy=DealRating'),
    itadKey ? fetchItadDeals(itadKey) : Promise.resolve([])
  ];

  const [epicRes, steamRes, gogRes, gogUpRes, xboxRes, csEpicRes, csUbiRes, csGenRes, itadRes] = await Promise.allSettled(jobs);

  const freebies = epicRes.status === 'fulfilled' ? epicRes.value.freebies : [];
  const upcomingFreebies = epicRes.status === 'fulfilled' ? epicRes.value.upcomingFreebies : [];

  const combinedDeals = [
    ...(itadRes.status === 'fulfilled' ? itadRes.value : []),
    ...(steamRes.status === 'fulfilled' ? steamRes.value.specials : []),
    ...(gogRes.status === 'fulfilled' ? gogRes.value : []),
    ...(xboxRes.status === 'fulfilled' ? xboxRes.value.deals : []),
    ...(csEpicRes.status === 'fulfilled' ? csEpicRes.value : []),
    ...(csUbiRes.status === 'fulfilled' ? csUbiRes.value : []),
    ...(csGenRes.status === 'fulfilled' ? csGenRes.value : [])
  ];

  const dedupedDeals = interleaveByPlatform(deduplicateDeals(combinedDeals));

  const combinedUpcoming = [
    ...(steamRes.status === 'fulfilled' ? steamRes.value.upcoming : []),
    ...(gogUpRes.status === 'fulfilled' ? gogUpRes.value : []),
    ...(xboxRes.status === 'fulfilled' ? xboxRes.value.upcoming : [])
  ];
  const dedupedUpcoming = interleaveByPlatform(deduplicateDeals(combinedUpcoming));

  cachedFeed = {
    freebies,
    upcomingFreebies,
    deals: dedupedDeals,
    upcoming: dedupedUpcoming,
    itadActive: Boolean(itadKey),
    updatedAt: new Date().toISOString()
  };
  cachedAt = now;
  cachedItadKey = itadKey;

  const lib = typeof getCurrentLibrary === 'function' ? getCurrentLibrary() : { games: [] };
  return {
    ...cachedFeed,
    freebies: attachOwnership(freebies, lib, cfg.ownedCache),
    deals: attachOwnership(dedupedDeals, lib, cfg.ownedCache),
    upcoming: attachOwnership(dedupedUpcoming, lib, cfg.ownedCache),
    cached: false
  };
}

async function searchStoreCatalog({ query } = {}, deps = {}) {
  const q = String(query || '').trim();
  if (q.length < 2) return { ok: true, query: q, results: [] };
  const { store, getCurrentLibrary } = deps;
  const cfg = store ? store.getAccountsConfig() : { apiKeys: {}, ownedCache: {} };

  const steamSearch = fetchJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&l=italian&cc=it`)
    .then(data => (data?.items || []).map(item => ({
      id: `steam-s:${item.id}`,
      itadId: null,
      steamAppId: String(item.id),
      title: item.name,
      platformId: 'steam',
      platform: 'Steam',
      storeName: 'Steam',
      imageUrl: steamHighResCard(item.id),
      heroUrl: steamHighResHero(item.id),
      fallbackImageUrl: item.tiny_image || steamHeaderFallback(item.id),
      price: item.price ? Number(item.price.final || 0) / 100 : 0,
      regularPrice: item.price ? Number(item.price.initial || item.price.final || 0) / 100 : 0,
      currency: 'EUR',
      discountPct: item.price ? Math.round(((item.price.initial - item.price.final) / Math.max(1, item.price.initial)) * 100) : 0,
      isFree: !item.price || Number(item.price.final || 0) === 0,
      isHistoricalLow: false,
      reviewScore: null,
      reviewLabel: null,
      endsAt: null,
      url: `https://store.steampowered.com/app/${item.id}`,
      source: 'steam'
    })));

  const gogSearch = fetchJson(`https://catalog.gog.com/v1/catalog?limit=12&countryCode=IT&currencyCode=EUR&locale=en-US&search=${encodeURIComponent(q)}&productType=in:game`)
    .then(data => (data?.products || []).map(p => mapGogProduct(p, false)));

  const csSearch = fetchCheapSharkByStore(`title=${encodeURIComponent(q)}&pageSize=16`);

  const [sRes, gRes, cRes] = await Promise.allSettled([steamSearch, gogSearch, csSearch]);
  const merged = interleaveByPlatform(deduplicateDeals([
    ...(sRes.status === 'fulfilled' ? sRes.value : []),
    ...(gRes.status === 'fulfilled' ? gRes.value : []),
    ...(cRes.status === 'fulfilled' ? cRes.value : [])
  ]));

  const lib = typeof getCurrentLibrary === 'function' ? getCurrentLibrary() : { games: [] };
  return { ok: true, query: q, results: attachOwnership(merged, lib, cfg.ownedCache) };
}

let xboxSiglCache = { at: 0, ids: [] };

async function getPlatformCatalog({ platformId, page = 0, sort = 'popular' } = {}, deps = {}) {
  const { store, getCurrentLibrary } = deps;
  const cfg = store ? store.getAccountsConfig() : { ownedCache: {} };
  const lib = typeof getCurrentLibrary === 'function' ? getCurrentLibrary() : { games: [] };
  const p = Math.max(0, Number(page) || 0);
  const pageSize = 24;

  try {
    if (platformId === 'steam') {
      const sortParam = sort === 'price_asc' ? '&sort_by=Price_ASC'
        : (sort === 'price_desc' ? '&sort_by=Price_DESC'
          : (sort === 'new' ? '&sort_by=Released_DESC' : ''));
      const url = `https://store.steampowered.com/search/results/?query=&start=${p * pageSize}&count=${pageSize}&cc=it&l=italian&json=1${sortParam}`;
      const data = await fetchJson(url);
      const rawItems = Array.isArray(data?.items) ? data.items : [];
      const mapped = rawItems.map(it => {
        const m = String(it.logo || '').match(/\/apps\/(\d+)\//);
        const appid = m ? m[1] : null;
        return { appid, name: it.name, logo: it.logo };
      }).filter(x => x.appid);

      let priceMap = {};
      if (mapped.length) {
        try {
          const ids = mapped.map(x => x.appid).join(',');
          priceMap = await fetchJson(`https://store.steampowered.com/api/appdetails?appids=${ids}&filters=price_overview&cc=it`);
        } catch {}
      }

      const items = mapped.map(x => {
        const po = priceMap?.[x.appid]?.data?.price_overview || null;
        const finalP = po ? Number(po.final || 0) / 100 : 0;
        const regP = po ? Number(po.initial || po.final || 0) / 100 : 0;
        return {
          id: `steam-cat:${x.appid}`,
          steamAppId: String(x.appid),
          title: x.name,
          platformId: 'steam',
          platform: 'Steam',
          storeName: 'Steam',
          imageUrl: steamHighResCard(x.appid),
          heroUrl: steamHighResHero(x.appid),
          fallbackImageUrl: x.logo || steamHeaderFallback(x.appid),
          price: finalP,
          regularPrice: regP,
          currency: 'EUR',
          discountPct: po ? Number(po.discount_percent || 0) : 0,
          isFree: finalP === 0,
          isHistoricalLow: false,
          reviewScore: null,
          reviewLabel: null,
          endsAt: null,
          url: `https://store.steampowered.com/app/${x.appid}`,
          source: 'steam'
        };
      });
      return { ok: true, platformId, page: p, items: attachOwnership(items, lib, cfg.ownedCache), hasMore: items.length >= pageSize, totalHint: 'Catalogo Steam IT' };
    }

    if (platformId === 'gog') {
      const order = sort === 'price_asc' ? 'asc:price'
        : (sort === 'price_desc' ? 'desc:price'
          : (sort === 'new' ? 'desc:releaseDate' : 'desc:bestselling'));
      const url = `https://catalog.gog.com/v1/catalog?limit=${pageSize}&page=${p + 1}&order=${order}&productType=in:game&countryCode=IT&currencyCode=EUR&locale=en-US`;
      const data = await fetchJson(url);
      const products = Array.isArray(data?.products) ? data.products : [];
      const items = products.filter(pr => pr && pr.title).map(pr => mapGogProduct(pr, false));
      return { ok: true, platformId, page: p, items: attachOwnership(items, lib, cfg.ownedCache), hasMore: p + 1 < Number(data?.pages || 1), totalHint: data?.productCount ? `${data.productCount} giochi` : 'Catalogo GOG' };
    }

    if (platformId === 'xbox') {
      if (!xboxSiglCache.ids.length || Date.now() - xboxSiglCache.at > CACHE_TTL_MS) {
        const sig = await fetchJson('https://catalog.gamepass.com/sigls/v2?id=fdd9e2a7-0fee-49f6-ad69-4354098401ff&language=it-it&market=IT');
        xboxSiglCache = { at: Date.now(), ids: (Array.isArray(sig) ? sig : []).filter(x => x && x.id).slice(2).map(x => x.id) };
      }
      const slice = xboxSiglCache.ids.slice(p * pageSize, (p + 1) * pageSize);
      const items = slice.length ? await hydrateXboxProducts(slice, false) : [];
      if (sort === 'price_asc') items.sort((a, b) => a.price - b.price);
      else if (sort === 'price_desc') items.sort((a, b) => b.price - a.price);
      return { ok: true, platformId, page: p, items: attachOwnership(items, lib, cfg.ownedCache), hasMore: (p + 1) * pageSize < xboxSiglCache.ids.length, totalHint: `${xboxSiglCache.ids.length} giochi PC` };
    }

    if (platformId === 'epic' || platformId === 'ubisoft') {
      const storeID = platformId === 'epic' ? '25' : '13';
      const csSort = sort === 'price_asc' ? 'Price' : (sort === 'cut' ? 'Savings' : 'DealRating');
      const items = await fetchCheapSharkByStore(`storeID=${storeID}&pageSize=${pageSize}&pageNumber=${p}&sortBy=${csSort}`);
      return { ok: true, platformId, page: p, items: attachOwnership(items, lib, cfg.ownedCache), hasMore: items.length >= pageSize, totalHint: platformId === 'epic' ? 'Catalogo Epic' : 'Catalogo Ubisoft' };
    }

    return { ok: true, platformId, page: p, items: [], hasMore: false, storeOnly: true };
  } catch (err) {
    return { ok: false, platformId, page: p, items: [], hasMore: false, error: err.message };
  }
}

module.exports = {
  getStoreFeed,
  searchStoreCatalog,
  getPlatformCatalog
};
