const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const storeAccounts = require('./store-accounts');

const steamIdCache = new Map();
let friendsCache = { at: 0, steam: [], xbox: [] };

const CS_STORES_META = {
  '1':  { name: 'Steam', platformId: 'steam', platform: 'Steam' },
  '2':  { name: 'GamersGate', platformId: 'steam', platform: 'Steam' },
  '3':  { name: 'GreenManGaming', platformId: 'steam', platform: 'Steam' },
  '7':  { name: 'GOG', platformId: 'gog', platform: 'GOG' },
  '8':  { name: 'EA / Origin', platformId: 'ea', platform: 'EA' },
  '11': { name: 'Humble Store', platformId: 'steam', platform: 'Steam' },
  '13': { name: 'Ubisoft', platformId: 'ubisoft', platform: 'Ubisoft' },
  '15': { name: 'Fanatical', platformId: 'steam', platform: 'Steam' },
  '23': { name: 'GameBillet', platformId: 'steam', platform: 'Steam' },
  '25': { name: 'Epic Games', platformId: 'epic', platform: 'Epic' }
};

function normTitle(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/™|®|©/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function cleanText(raw, maxLen = 400) {
  const s = String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[\/?(b|i|u|h1|h2|h3|list|\*|url|img|quote|code|spoiler|strike|noparse|table|tr|th|td|hr|olist)[^\]]*\]/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length <= maxLen) return s;
  return s.slice(0, maxLen).replace(/\s+\S*$/, '') + '…';
}

function makeGameKey({ steamAppId, title, id } = {}) {
  if (steamAppId) return `steam:${steamAppId}`;
  if (id && String(id).startsWith('steam:')) return String(id);
  return `title:${normTitle(title || id || 'game')}`;
}

async function fetchJson(url, opts = {}, timeoutMs = 8500) {
  const res = await fetch(url, {
    ...opts,
    headers: { 'User-Agent': 'GamesHub/0.1 (Windows NT 11)', ...(opts.headers || {}) },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

async function resolveSteamAppId(title) {
  const key = normTitle(title);
  if (!key) return null;
  if (steamIdCache.has(key)) return steamIdCache.get(key);
  try {
    const data = await fetchJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(title)}&l=italian&cc=it`);
    const items = Array.isArray(data?.items) ? data.items : [];
    const exact = items.find(i => normTitle(i.name) === key);
    const chosen = exact || items[0] || null;
    const id = chosen && chosen.id ? String(chosen.id) : null;
    steamIdCache.set(key, id);
    return id;
  } catch {
    return null;
  }
}

function parseReleaseDateMs(str) {
  const s = String(str || '').trim().toLowerCase();
  if (!s) return null;
  const iso = Date.parse(s);
  if (!Number.isNaN(iso) && iso > 0 && iso < Date.now()) return iso;
  const months = {
    gen: 0, gennaio: 0, jan: 0, january: 0,
    feb: 1, febbraio: 1, february: 1,
    mar: 2, marzo: 2, march: 2,
    apr: 3, aprile: 3, april: 3,
    mag: 4, maggio: 4, may: 4,
    giu: 5, giugno: 5, jun: 5, june: 5,
    lug: 6, luglio: 6, jul: 6, july: 6,
    ago: 7, agosto: 7, aug: 7, august: 7,
    set: 8, settembre: 8, sep: 8, sept: 8, september: 8,
    ott: 9, ottobre: 9, oct: 9, october: 9,
    nov: 10, novembre: 10, november: 10,
    dic: 11, dicembre: 11, dec: 11, december: 11
  };
  const m = s.match(/(\d{1,2})\s+([a-zà]+)[.,]?\s+(\d{4})/i);
  if (m && months[m[2]] !== undefined) {
    const dt = new Date(Number(m[3]), months[m[2]], Number(m[1])).getTime();
    if (dt < Date.now()) return dt;
  }
  const m2 = s.match(/([a-zà]+)[.,]?\s+(\d{1,2})[.,]?\s+(\d{4})/i);
  if (m2 && months[m2[1]] !== undefined) {
    const dt = new Date(Number(m2[3]), months[m2[1]], Number(m2[2])).getTime();
    if (dt < Date.now()) return dt;
  }
  const yr = s.match(/\b(19\d{2}|20\d{2})\b/);
  if (yr) {
    const dt = new Date(Number(yr[1]), 0, 1).getTime();
    if (dt < Date.now()) return dt;
  }
  return null;
}

async function fetchSteamCurrentPlayers(appid) {
  if (!appid) return 0;
  try {
    const data = await fetchJson(`https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${encodeURIComponent(appid)}`);
    return Number(data?.response?.player_count || 0);
  } catch {
    return 0;
  }
}

async function fetchSteamAppDetails(appid) {
  if (!appid) return null;
  try {
    const data = await fetchJson(`https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appid)}&cc=it&l=italian`);
    const entry = data && data[String(appid)];
    if (!entry || !entry.success || !entry.data) return null;
    const d = entry.data;
    const po = d.price_overview || null;
    return {
      steamAppId: String(appid),
      name: d.name || '',
      shortDescription: cleanText(d.short_description, 320),
      headerImage: d.header_image || null,
      heroUrl: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appid}/library_hero.jpg`,
      capsuleUrl: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appid}/capsule_616x353.jpg`,
      genres: (d.genres || []).map(g => g.description).filter(Boolean).slice(0, 4),
      developers: (d.developers || []).slice(0, 2),
      releaseDate: d.release_date?.date || null,
      metacriticScore: d.metacritic?.score || null,
      metacriticUrl: d.metacritic?.url || null,
      isFree: Boolean(d.is_free),
      priceEur: po ? Number(po.final || 0) / 100 : (d.is_free ? 0 : null),
      regularEur: po ? Number(po.initial || po.final || 0) / 100 : (d.is_free ? 0 : null),
      discountPct: po ? Number(po.discount_percent || 0) : 0,
      screenshots: (d.screenshots || []).map(s => ({
        id: s.id,
        thumb: s.path_thumbnail,
        full: s.path_full
      }))
    };
  } catch {
    return null;
  }
}

function mapScoreDesc(desc) {
  const map = {
    'Overwhelmingly Positive': 'Estremamente positiva',
    'Very Positive': 'Molto positiva',
    'Mostly Positive': 'Perlopiù positiva',
    'Positive': 'Positiva',
    'Mixed': 'Nella media',
    'Negative': 'Negativa',
    'Mostly Negative': 'Perlopiù negativa',
    'Very Negative': 'Molto negativa',
    'Overwhelmingly Negative': 'Estremamente negativa'
  };
  return map[desc] || desc || 'Recensioni Steam';
}

async function fetchSteamReviews(appid, filterMode = 'all') {
  if (!appid) return { summary: null, reviews: [] };
  const mode = ['all', 'positive', 'negative', 'recent'].includes(filterMode) ? filterMode : 'all';
  const filterParam = mode === 'recent' ? 'recent' : 'all';
  const typeParam = mode === 'positive' ? 'positive' : (mode === 'negative' ? 'negative' : 'all');

  const urlIt = `https://api.steampowered.com/IUserReviewsService/GetAppReviews/v1/?appid=${encodeURIComponent(appid)}&language=italian&purchase_type=all&filter=${filterParam}&review_type=${typeParam}&num_per_page=8`;
  const urlAll = `https://api.steampowered.com/IUserReviewsService/GetAppReviews/v1/?appid=${encodeURIComponent(appid)}&language=all&purchase_type=all&filter=${filterParam}&review_type=${typeParam}&num_per_page=8`;

  const [itRes, allRes] = await Promise.allSettled([fetchJson(urlIt), fetchJson(urlAll)]);
  const allPayload = allRes.status === 'fulfilled' ? allRes.value?.response : null;
  const itPayload = itRes.status === 'fulfilled' ? itRes.value?.response : null;

  let summary = null;
  const qs = (allPayload && allPayload.query_summary) || (itPayload && itPayload.query_summary) || null;
  if (qs) {
    const total = Number(qs.total_reviews || 0);
    const pos = Number(qs.total_positive || 0);
    summary = {
      totalReviews: total,
      totalPositive: pos,
      totalNegative: Number(qs.total_negative || 0),
      percentPositive: total > 0 ? Math.round((pos / total) * 100) : 0,
      scoreDesc: mapScoreDesc(qs.review_score_desc)
    };
  }

  let rawReviews = Array.isArray(itPayload?.reviews) ? itPayload.reviews.slice() : [];
  if (rawReviews.length < 4 && Array.isArray(allPayload?.reviews)) {
    const seen = new Set(rawReviews.map(r => r.recommendationid));
    for (const r of allPayload.reviews) {
      if (!seen.has(r.recommendationid)) rawReviews.push(r);
      if (rawReviews.length >= 8) break;
    }
  }

  const reviews = rawReviews.slice(0, 8).map(r => ({
    id: r.recommendationid,
    source: 'steam',
    sourceName: 'Steam',
    votedUp: Boolean(r.voted_up),
    playtimeHours: Math.round(((Number(r.author?.playtime_forever || 0)) / 60) * 10) / 10,
    createdAt: r.timestamp_created ? new Date(r.timestamp_created * 1000).toISOString() : null,
    votesUp: Number(r.votes_up || 0),
    language: r.language || 'it',
    text: cleanText(r.review, 460)
  })).filter(r => r.text.length > 0);

  return { summary, reviews };
}

async function fetchGogReviews(gogId) {
  if (!gogId) return { summary: null, reviews: [] };
  try {
    const data = await fetchJson(`https://reviews.gog.com/v1/products/${encodeURIComponent(gogId)}/reviews?limit=6&page=1`);
    const avg = Number(data?.overallAvgRating || 0);
    const count = Number(data?.reviewCount || data?.ratingCount || 0);
    const items = Array.isArray(data?._embedded?.items) ? data._embedded.items : [];
    return {
      summary: count > 0 ? { avgRating: avg, reviewCount: count, percentPositive: Math.round((avg / 5) * 100) } : null,
      reviews: items.map(it => ({
        id: it.id,
        source: 'gog',
        sourceName: 'GOG',
        author: it.reviewer?.username || 'Utente GOG',
        votedUp: Number(it.rating || 0) >= 3.5,
        rating: Number(it.rating || 0),
        createdAt: it.date || null,
        title: cleanText(it.content?.title || '', 90),
        text: cleanText(it.content?.description || it.content?.title || '', 420)
      })).filter(r => r.text.length > 0)
    };
  } catch {
    return { summary: null, reviews: [] };
  }
}

async function fetchSteamNews(appid) {
  if (!appid) return [];
  try {
    const data = await fetchJson(`https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${encodeURIComponent(appid)}&count=6&maxlength=0&format=json`);
    const items = Array.isArray(data?.appnews?.newsitems) ? data.appnews.newsitems : [];
    return items.map(n => ({
      id: n.gid,
      title: n.title || 'Aggiornamento',
      date: n.date ? new Date(n.date * 1000).toISOString() : null,
      feedLabel: n.feedlabel || 'Notizia',
      url: n.url || `https://store.steampowered.com/news/app/${appid}`,
      excerpt: cleanText(n.contents, 240),
      fullText: cleanText(n.contents, 3600)
    }));
  } catch {
    return [];
  }
}

const ITAD_SHOP_BY_PLATFORM = {
  steam: 61,
  epic: 16,
  gog: 35,
  ea: 52,
  ubisoft: 62,
  xbox: 48,
  amazon: 15
};

async function fetchPriceHistoryAndOffers(input, deps) {
  const { store } = deps;
  const gameKey = makeGameKey(input);
  const cfg = store ? store.getAccountsConfig() : { apiKeys: {} };
  const itadKey = String(cfg.apiKeys?.itad || '').trim();
  const baseCurrency = input.currency === 'USD' ? 'USD' : 'EUR';
  const now = Date.now();
  const releaseTs = parseReleaseDateMs(input.releaseDate);

  const currentPrice = typeof input.price === 'number' ? input.price : 0;
  const regularPrice = typeof input.regularPrice === 'number' && input.regularPrice >= currentPrice ? input.regularPrice : currentPrice;
  const currentCut = regularPrice > 0 && currentPrice < regularPrice ? Math.round((1 - currentPrice / regularPrice) * 100) : 0;

  if (store && typeof input.price === 'number') {
    store.recordPricePoint(gameKey, {
      ts: now,
      price: currentPrice,
      regular: regularPrice,
      cut: currentCut,
      currency: baseCurrency,
      store: input.storeName || input.platform || 'Store'
    });
  }

  const csJob = (async () => {
    if (input.steamAppId) {
      const byId = await fetchJson(`https://www.cheapshark.com/api/1.0/games?steamAppID=${encodeURIComponent(input.steamAppId)}&limit=3`).catch(() => []);
      if (Array.isArray(byId) && byId[0]?.gameID) {
        return await fetchJson(`https://www.cheapshark.com/api/1.0/games?id=${encodeURIComponent(byId[0].gameID)}`);
      }
    }
    const title = String(input.title || '').trim();
    if (!title) return null;
    const list = await fetchJson(`https://www.cheapshark.com/api/1.0/games?title=${encodeURIComponent(title)}&limit=5`);
    if (!Array.isArray(list) || !list.length) return null;
    const hit = (input.steamAppId && list.find(g => String(g.steamAppID) === String(input.steamAppId))) ||
      list.find(g => normTitle(g.external) === normTitle(title)) ||
      list[0];
    if (!hit || !hit.gameID) return null;
    return await fetchJson(`https://www.cheapshark.com/api/1.0/games?id=${encodeURIComponent(hit.gameID)}`);
  })();

  const itadJob = itadKey ? (async () => {
    let uuid = input.itadId || null;
    if (!uuid && input.steamAppId) {
      const lu = await fetchJson(`https://api.isthereanydeal.com/games/lookup/v1?appid=${encodeURIComponent(input.steamAppId)}&key=${encodeURIComponent(itadKey)}`);
      uuid = lu?.game?.id || null;
    }
    if (!uuid && input.title) {
      const sr = await fetchJson(`https://api.isthereanydeal.com/games/search/v1?title=${encodeURIComponent(input.title)}&results=1&key=${encodeURIComponent(itadKey)}`);
      uuid = Array.isArray(sr) && sr[0]?.id ? sr[0].id : null;
    }
    if (!uuid) return [];
    const minSince = Date.parse('2010-01-01T00:00:00Z');
    const sinceTs = releaseTs
      ? Math.max(minSince, releaseTs - 7 * 86400 * 1000)
      : Date.parse('2015-01-01T00:00:00Z');
    const sinceIso = new Date(sinceTs).toISOString();
    const country = baseCurrency === 'USD' ? 'US' : 'IT';
    const hist = await fetchJson(`https://api.isthereanydeal.com/games/history/v2?id=${encodeURIComponent(uuid)}&country=${country}&since=${encodeURIComponent(sinceIso)}&key=${encodeURIComponent(itadKey)}`);
    return Array.isArray(hist) ? hist : [];
  })() : Promise.resolve([]);

  const [csRes, itadRes] = await Promise.allSettled([csJob, itadJob]);
  const csData = csRes.status === 'fulfilled' ? csRes.value : null;
  const itadHist = itadRes.status === 'fulfilled' ? itadRes.value : [];

  const points = [];
  const storeOffers = [];

  if (input.url) {
    storeOffers.push({
      storeName: input.storeName || input.platform || 'Store',
      platformId: input.platformId || 'steam',
      platform: input.platform || 'Steam',
      price: currentPrice,
      regularPrice,
      currency: baseCurrency,
      discountPct: currentCut,
      url: input.url
    });
  }

  // Parse real ITAD v2 history (handles both h.deal.price and legacy flat h.price)
  const parsedItad = [];
  for (const h of itadHist) {
    const ts = h?.timestamp ? Date.parse(h.timestamp) : 0;
    const dealObj = h?.deal || h || {};
    const priceObj = dealObj.price || h?.price || null;
    const regObj = dealObj.regular || h?.regular || null;
    const p = Number(priceObj?.amount);
    if (!ts || Number.isNaN(p)) continue;
    const cur = String(priceObj?.currency || baseCurrency).toUpperCase();
    if (cur !== baseCurrency) continue;
    const reg = Number(regObj?.amount ?? p);
    parsedItad.push({
      ts,
      price: p,
      regular: Number.isNaN(reg) ? p : reg,
      cut: Number(dealObj.cut ?? h?.cut ?? 0),
      shopId: Number(h?.shop?.id || 0),
      store: h?.shop?.name || 'Store',
      kind: 'itad',
      verified: true
    });
  }

  // Select a single consistent storefront timeline from ITAD to prevent multi-shop zigzags
  let selectedItad = [];
  if (parsedItad.length) {
    const targetShopId = ITAD_SHOP_BY_PLATFORM[String(input.platformId || '').toLowerCase()] || (input.steamAppId ? 61 : 0);
    const matchingShop = targetShopId ? parsedItad.filter(p => p.shopId === targetShopId) : [];
    if (matchingShop.length) {
      selectedItad = matchingShop;
    } else {
      const byShop = new Map();
      for (const p of parsedItad) {
        const key = p.shopId || p.store;
        if (!byShop.has(key)) byShop.set(key, []);
        byShop.get(key).push(p);
      }
      let bestList = [];
      for (const list of byShop.values()) {
        if (list.length > bestList.length) bestList = list;
      }
      selectedItad = bestList;
    }
    for (const p of selectedItad) {
      points.push({
        ts: p.ts,
        price: p.price,
        regular: p.regular,
        cut: p.cut,
        store: p.store,
        kind: 'itad',
        verified: true
      });
    }
  }

  // Extract CheapShark USD historical low separately — NEVER mix USD into an EUR series!
  let cheapSharkLowUsd = null;
  if (csData) {
    if (csData.cheapestPriceEver && csData.cheapestPriceEver.price !== undefined) {
      const atl = parseFloat(csData.cheapestPriceEver.price);
      const atlTs = Number(csData.cheapestPriceEver.date || 0) * 1000;
      if (!Number.isNaN(atl) && atl >= 0 && atlTs > 0) {
        cheapSharkLowUsd = {
          price: atl,
          currency: 'USD',
          date: atlTs,
          store: 'CheapShark (USD)'
        };
        if (baseCurrency === 'USD') {
          points.push({
            ts: atlTs,
            price: atl,
            regular: regularPrice || atl,
            cut: regularPrice > 0 ? Math.max(0, Math.round((1 - atl / regularPrice) * 100)) : 0,
            store: 'Minimo Storico (CheapShark USD)',
            kind: 'atl',
            verified: true
          });
        }
      }
    }
    for (const d of (csData.deals || []).slice(0, 8)) {
      const meta = CS_STORES_META[String(d.storeID)] || { name: 'Store PC', platformId: 'steam', platform: 'Steam' };
      const sale = parseFloat(d.price || '0') || 0;
      const retail = parseFloat(d.retailPrice || sale) || sale;
      const cut = Math.round(parseFloat(d.savings || '0') || 0);
      if (storeOffers.some(o => o.storeName.toLowerCase() === meta.name.toLowerCase())) continue;
      storeOffers.push({
        storeName: meta.name,
        platformId: meta.platformId,
        platform: meta.platform,
        price: sale,
        regularPrice: retail,
        currency: 'USD',
        discountPct: cut,
        url: d.storeID === '1' && input.steamAppId
          ? `https://store.steampowered.com/app/${input.steamAppId}`
          : `https://www.cheapshark.com/redirect?dealID=${d.dealID}`
      });
    }
  }

  // Add local saved snapshots (only matching currency so USD/EUR are never mixed)
  const localPts = store ? store.getPriceHistory(gameKey) : [];
  const localPtsSameCurrency = localPts.filter(lp => !lp.currency || String(lp.currency).toUpperCase() === baseCurrency);
  for (const lp of localPtsSameCurrency) {
    points.push({
      ts: lp.ts,
      price: lp.price,
      regular: lp.regular,
      cut: lp.cut,
      store: lp.store || 'Snapshot locale',
      kind: 'snapshot',
      verified: true
    });
  }

  // Real Day-1 release anchor ONLY when an actual release date is known (never fabricate now - 365d)
  if (regularPrice > 0 && releaseTs) {
    const earliest = points.length ? Math.min(...points.map(p => p.ts)) : now;
    if (releaseTs < earliest) {
      points.push({
        ts: releaseTs,
        price: regularPrice,
        regular: regularPrice,
        cut: 0,
        store: `Day 1 · ${input.releaseDate}`,
        kind: 'day1',
        verified: true
      });
    }
  }

  // Always end with current live point
  points.push({
    ts: now,
    price: currentPrice,
    regular: regularPrice,
    cut: currentCut,
    store: input.storeName || input.platform || 'Attuale',
    kind: 'current',
    verified: true
  });

  const KIND_PRIORITY = { day1: 1, atl: 2, snapshot: 3, itad: 4, current: 5 };
  points.sort((a, b) => a.ts - b.ts || (KIND_PRIORITY[a.kind] || 0) - (KIND_PRIORITY[b.kind] || 0));
  const deduped = [];
  for (const pt of points) {
    const prev = deduped[deduped.length - 1];
    if (prev && Math.abs(pt.ts - prev.ts) < 60000) {
      const pPrev = KIND_PRIORITY[prev.kind] || 0;
      const pCurr = KIND_PRIORITY[pt.kind] || 0;
      if (pCurr >= pPrev) deduped[deduped.length - 1] = pt;
    } else {
      deduped.push(pt);
    }
  }

  // Compute same-currency observed low (never polluted by USD CheapShark on EUR series)
  let allTimeLow = currentPrice;
  let allTimeLowAt = now;
  let allTimeLowStore = input.storeName || input.platform || 'Attuale';
  for (const pt of deduped) {
    if (pt.kind === 'day1') continue;
    if (pt.price < allTimeLow) {
      allTimeLow = pt.price;
      allTimeLowAt = pt.ts;
      allTimeLowStore = pt.store || allTimeLowStore;
    }
  }

  storeOffers.sort((a, b) => a.price - b.price);
  const hasItadKey = Boolean(itadKey);
  const hasItadHistory = selectedItad.length > 0;
  const hasFullHistory = hasItadHistory;
  const isPartialHistory = !hasItadHistory;
  const allTimeLowSource = hasItadHistory
    ? 'itad'
    : (baseCurrency === 'USD' && cheapSharkLowUsd && allTimeLow <= cheapSharkLowUsd.price + 0.001
      ? 'cheapshark_usd'
      : 'observed');
  const allTimeLowInSeries = Boolean(
    hasItadHistory ||
    (baseCurrency === 'USD' && cheapSharkLowUsd) ||
    (localPtsSameCurrency.length >= 2 && allTimeLow < currentPrice)
  );

  return {
    gameKey,
    currency: baseCurrency,
    currentPrice,
    regularPrice,
    allTimeLow,
    allTimeLowAt,
    allTimeLowStore,
    allTimeLowSource,
    allTimeLowInSeries,
    cheapSharkLowUsd,
    releaseDate: input.releaseDate || null,
    releaseTs: releaseTs || null,
    hasItadKey,
    hasItadHistory,
    hasFullHistory,
    isPartialHistory,
    itadPointsCount: selectedItad.length,
    itadHistoryUrl: `https://isthereanydeal.com/search/?q=${encodeURIComponent(input.title || '')}`,
    points: deduped,
    storeOffers,
    localPointsCount: localPtsSameCurrency.length,
    sourceLabel: hasItadHistory
      ? `Storico completo IsThereAnyDeal (${selectedItad.length} rilevazioni · ${selectedItad[0].store})`
      : (hasItadKey
        ? 'Storico parziale (nessuno storico ITAD trovato per questo titolo · solo punti locali)'
        : 'Storico parziale (senza chiave IsThereAnyDeal · solo punti reali disponibili)')
  };
}

async function fetchFriendsForGame({ steamAppId, title }, deps) {
  const { store } = deps;
  const cfg = store ? store.getAccountsConfig() : { apiKeys: {} };
  const steamKey = String(cfg.apiKeys?.steam || '').trim();
  const xblKey = String(cfg.apiKeys?.openxbl || '').trim();
  const localSteam = storeAccounts.detectLocalSteamUser();
  const now = Date.now();

  if (now - friendsCache.at > 60000) {
    const steamFriends = [];
    const xboxFriends = [];

    const sJob = (steamKey && localSteam?.steamId64) ? (async () => {
      const fl = await fetchJson(`https://api.steampowered.com/ISteamUser/GetFriendList/v1/?key=${encodeURIComponent(steamKey)}&steamid=${encodeURIComponent(localSteam.steamId64)}&relationship=friend`);
      const ids = (fl?.friendslist?.friends || []).map(f => f.steamid).slice(0, 100);
      if (!ids.length) return;
      const sum = await fetchJson(`https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${encodeURIComponent(steamKey)}&steamids=${ids.join(',')}`);
      for (const p of (sum?.response?.players || [])) {
        if (Number(p.personastate || 0) === 0 && !p.gameid) continue;
        steamFriends.push({
          id: p.steamid,
          name: p.personaname || 'Amico Steam',
          avatar: p.avatar || null,
          platform: 'Steam',
          gameId: p.gameid ? String(p.gameid) : null,
          gameName: p.gameextrainfo || null,
          online: true
        });
      }
    })() : Promise.resolve();

    const xJob = xblKey ? (async () => {
      const data = await fetchJson('https://api.xbl.io/v2/friends', {
        headers: { 'X-Authorization': xblKey, Accept: 'application/json' }
      }, 15000);
      const people = Array.isArray(data?.people) ? data.people : (Array.isArray(data?.content?.people) ? data.content.people : []);
      for (const p of people) {
        if (!/online/i.test(String(p.presenceState || ''))) continue;
        xboxFriends.push({
          id: p.xuid || p.gamertag,
          name: p.modernGamertag || p.gamertag || 'Amico Xbox',
          avatar: p.displayPicRaw || null,
          platform: 'Xbox',
          gameId: null,
          gameName: p.presenceText && !/^online$/i.test(p.presenceText) ? p.presenceText : null,
          online: true
        });
      }
    })() : Promise.resolve();

    await Promise.allSettled([sJob, xJob]);
    friendsCache = { at: now, steam: steamFriends, xbox: xboxFriends };
  }

  const all = [...friendsCache.steam, ...friendsCache.xbox];
  const nt = normTitle(title);
  const playingThis = all.filter(f =>
    (steamAppId && f.gameId && String(f.gameId) === String(steamAppId)) ||
    (nt && f.gameName && normTitle(f.gameName).includes(nt))
  );
  const playingIds = new Set(playingThis.map(f => `${f.platform}:${f.id}`));
  const onlineOther = all.filter(f => !playingIds.has(`${f.platform}:${f.id}`)).slice(0, 8);

  return {
    configured: { steam: Boolean(steamKey && localSteam?.steamId64), xbox: Boolean(xblKey) },
    playingThis,
    onlineOther,
    totalFriendsOnline: all.length
  };
}

function detectModManagers() {
  const local = process.env.LOCALAPPDATA || '';
  const desktop = path.join(process.env.USERPROFILE || '', 'Desktop');
  const candidates = {
    r2modman: [
      path.join(local, 'Programs', 'r2modman', 'r2modman.exe'),
      'C:\\Program Files\\r2modman\\r2modman.exe',
      path.join(desktop, 'r2modman.lnk')
    ],
    curseforge: [
      path.join(local, 'Programs', 'CurseForge Windows', 'CurseForge.exe'),
      path.join(desktop, 'CurseForge.lnk')
    ]
  };
  const out = {};
  for (const [id, list] of Object.entries(candidates)) {
    const hit = list.find(p => p && fs.existsSync(p)) || null;
    out[id] = { installed: Boolean(hit), path: hit };
  }
  return out;
}

async function openModManager(toolId, deps) {
  const mods = detectModManagers();
  const target = mods[toolId];
  if (!target || !target.installed || !target.path) {
    return { ok: false, error: `${toolId} non trovato sul PC.` };
  }
  try {
    if (target.path.toLowerCase().endsWith('.lnk') && deps.shell) {
      await deps.shell.openPath(target.path);
    } else {
      spawn(target.path, [], { detached: true, stdio: 'ignore' }).unref();
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function getGameDetails(input = {}, deps = {}) {
  const steamAppId = input.steamAppId ? String(input.steamAppId) : await resolveSteamAppId(input.title);
  const steamDetails = steamAppId ? await fetchSteamAppDetails(steamAppId) : null;
  const effectiveRelease = steamDetails?.releaseDate || input.releaseDate || null;

  const useSteamPrice = Boolean(
    steamDetails &&
    typeof steamDetails.priceEur === 'number' &&
    ((!input.price && !input.regularPrice && !steamDetails.isFree) ||
      (input.platformId === 'steam' && input.price === undefined))
  );
  const priceInput = {
    ...input,
    steamAppId,
    releaseDate: effectiveRelease,
    ...(useSteamPrice ? {
      price: steamDetails.priceEur,
      regularPrice: steamDetails.regularEur ?? steamDetails.priceEur,
      currency: 'EUR',
      storeName: input.storeName || 'Steam'
    } : {})
  };

  const [reviewsRes, gogRevRes, newsRes, priceRes, friendsRes, playersRes] = await Promise.allSettled([
    steamAppId ? fetchSteamReviews(steamAppId, 'all') : Promise.resolve({ summary: null, reviews: [] }),
    input.gogId ? fetchGogReviews(input.gogId) : Promise.resolve({ summary: null, reviews: [] }),
    steamAppId ? fetchSteamNews(steamAppId) : Promise.resolve([]),
    fetchPriceHistoryAndOffers(priceInput, deps),
    fetchFriendsForGame({ steamAppId, title: input.title }, deps),
    steamAppId ? fetchSteamCurrentPlayers(steamAppId) : Promise.resolve(0)
  ]);

  const reviews = reviewsRes.status === 'fulfilled' ? reviewsRes.value : { summary: null, reviews: [] };
  const gogReviews = gogRevRes.status === 'fulfilled' ? gogRevRes.value : { summary: null, reviews: [] };
  const news = newsRes.status === 'fulfilled' ? newsRes.value : [];
  const priceHistory = priceRes.status === 'fulfilled' ? priceRes.value : null;
  const friends = friendsRes.status === 'fulfilled' ? friendsRes.value : { configured: { steam: false, xbox: false }, playingThis: [], onlineOther: [], totalFriendsOnline: 0 };
  const currentPlayers = playersRes.status === 'fulfilled' ? playersRes.value : 0;
  const gameKey = makeGameKey({ steamAppId, title: input.title, id: input.id });
  const qTitle = encodeURIComponent(steamDetails?.name || input.title || '');

  return {
    ok: true,
    gameKey,
    steamAppId,
    steamDetails,
    reviews,
    gogReviews,
    news,
    currentPlayers,
    priceHistory,
    friends,
    modManagers: detectModManagers(),
    reviewSites: {
      metacritic: {
        name: 'Metacritic',
        score: steamDetails?.metacriticScore || null,
        url: steamDetails?.metacriticUrl || `https://www.metacritic.com/search/${qTitle}/`
      },
      opencritic: {
        name: 'OpenCritic',
        url: `https://opencritic.com/browse/all?search=${qTitle}`
      },
      multiplayer: {
        name: 'Multiplayer.it',
        url: `https://multiplayer.it/ricerca/?q=${qTitle}`
      },
      everyeye: {
        name: 'Everyeye.it',
        url: `https://www.everyeye.it/cerca/?q=${qTitle}`
      }
    },
    communityLinks: steamAppId ? {
      hub: `https://steamcommunity.com/app/${steamAppId}`,
      discussions: `https://steamcommunity.com/app/${steamAppId}/discussions/`,
      guides: `https://steamcommunity.com/app/${steamAppId}/guides/`,
      screenshots: `https://steamcommunity.com/app/${steamAppId}/screenshots/`,
      workshop: `https://steamcommunity.com/app/${steamAppId}/workshop/`
    } : null
  };
}

async function getGameReviews({ steamAppId, filter = 'all' } = {}) {
  if (!steamAppId) return { ok: true, summary: null, reviews: [] };
  const data = await fetchSteamReviews(steamAppId, filter);
  return { ok: true, ...data };
}

function getWishlistSnapshot(deps = {}) {
  const { store, getCurrentLibrary } = deps;
  const data = store ? store.getWishlistData() : { items: [], alerts: [] };
  const libGames = (typeof getCurrentLibrary === 'function' ? getCurrentLibrary()?.games : []) || [];
  const items = data.items.map(item => {
    const nt = normTitle(item.title);
    const inst = libGames.find(g => (item.steamAppId && String(g.steamAppId) === String(item.steamAppId)) || normTitle(g.title) === nt);
    return {
      ...item,
      ownershipState: inst ? 'installed' : (item.ownershipState || 'store'),
      localGameId: inst ? inst.id : null
    };
  });
  return {
    items,
    alerts: data.alerts,
    unreadCount: data.alerts.filter(a => !a.read).length
  };
}

function toggleWishlistItem(item = {}, deps = {}) {
  const { store } = deps;
  const key = makeGameKey(item);
  const data = store.getWishlistData();
  const idx = data.items.findIndex(x => x.id === key);
  let added = false;

  if (idx >= 0) {
    data.items.splice(idx, 1);
  } else {
    added = true;
    const price = Number(item.price || 0);
    const entry = {
      id: key,
      steamAppId: item.steamAppId ? String(item.steamAppId) : null,
      itadId: item.itadId || null,
      title: String(item.title || 'Gioco'),
      platformId: item.platformId || 'steam',
      platform: item.platform || 'Steam',
      storeName: item.storeName || item.platform || 'Steam',
      imageUrl: item.imageUrl || null,
      url: item.url || '',
      currency: item.currency === 'USD' ? 'USD' : 'EUR',
      addedPrice: price,
      lastPrice: price,
      regularPrice: Number(item.regularPrice ?? price),
      discountPct: Number(item.discountPct || 0),
      lowestSeenPrice: price,
      favorite: true,
      targetPrice: null,
      addedAt: new Date().toISOString(),
      lastCheckedAt: new Date().toISOString()
    };
    data.items.unshift(entry);
    store.recordPricePoint(key, {
      ts: Date.now(),
      price,
      regular: entry.regularPrice,
      cut: entry.discountPct,
      currency: entry.currency,
      store: entry.storeName
    });
  }

  store.saveWishlistData(data);
  return { ok: true, added, id: key, snapshot: getWishlistSnapshot(deps) };
}

function updateWishlistItem({ id, favorite, targetPrice } = {}, deps = {}) {
  const data = deps.store.getWishlistData();
  const item = data.items.find(x => x.id === id);
  if (!item) return { ok: false, error: 'Gioco non trovato nella wishlist.' };
  if (typeof favorite === 'boolean') item.favorite = favorite;
  if (targetPrice !== undefined) item.targetPrice = targetPrice === null || targetPrice === '' ? null : Number(targetPrice);
  deps.store.saveWishlistData(data);
  return { ok: true, item, snapshot: getWishlistSnapshot(deps) };
}

function removeWishlistItem(id, deps = {}) {
  const data = deps.store.getWishlistData();
  data.items = data.items.filter(x => x.id !== id);
  deps.store.saveWishlistData(data);
  return { ok: true, snapshot: getWishlistSnapshot(deps) };
}

function markAlertsRead(deps = {}) {
  const data = deps.store.getWishlistData();
  data.alerts.forEach(a => { a.read = true; });
  deps.store.saveWishlistData(data);
  return { ok: true, snapshot: getWishlistSnapshot(deps) };
}

async function checkWishlistPrices(deps = {}) {
  const { store, Notification, broadcast } = deps;
  const data = store.getWishlistData();
  const targets = data.items.slice(0, 25);
  let checkedCount = 0;
  let newAlertsCount = 0;

  for (const item of targets) {
    let livePrice = null;
    let liveRegular = item.regularPrice || item.lastPrice || 0;
    let liveCut = item.discountPct || 0;

    try {
      if (item.steamAppId) {
        const d = await fetchSteamAppDetails(item.steamAppId);
        if (d && typeof d.priceEur === 'number') {
          livePrice = d.priceEur;
          liveRegular = d.regularEur ?? liveRegular;
          liveCut = d.discountPct || 0;
          item.currency = 'EUR';
        }
      } else {
        const list = await fetchJson(`https://www.cheapshark.com/api/1.0/deals?title=${encodeURIComponent(item.title)}&pageSize=1&sortBy=Price`);
        if (Array.isArray(list) && list[0]) {
          livePrice = parseFloat(list[0].salePrice || '0');
          liveRegular = parseFloat(list[0].normalPrice || livePrice);
          liveCut = Math.round(parseFloat(list[0].savings || '0'));
        }
      }
    } catch {}

    if (livePrice === null || Number.isNaN(livePrice)) continue;
    checkedCount++;

    const prevPrice = Number(item.lastPrice ?? livePrice);
    item.lastPrice = livePrice;
    item.regularPrice = liveRegular;
    item.discountPct = liveCut;
    item.lowestSeenPrice = Math.min(Number(item.lowestSeenPrice ?? livePrice), livePrice);
    item.lastCheckedAt = new Date().toISOString();

    store.recordPricePoint(item.id, {
      ts: Date.now(),
      price: livePrice,
      regular: liveRegular,
      cut: liveCut,
      currency: item.currency,
      store: item.storeName
    });

    if (item.favorite) {
      const dropped = livePrice < prevPrice - 0.01;
      const hitTarget = item.targetPrice !== null && livePrice <= item.targetPrice && prevPrice > item.targetPrice;
      const rose = prevPrice > 0 && livePrice > prevPrice * 1.05;
      if (dropped || hitTarget || rose) {
        newAlertsCount++;
        const alert = {
          id: `alert:${Date.now()}:${item.id}`,
          gameId: item.id,
          title: item.title,
          oldPrice: prevPrice,
          newPrice: livePrice,
          currency: item.currency,
          discountPct: liveCut,
          direction: dropped || hitTarget ? 'down' : 'up',
          hitTarget: Boolean(hitTarget),
          read: false,
          at: new Date().toISOString()
        };
        data.alerts.unshift(alert);

        const sym = item.currency === 'USD' ? '$' : '€';
        const bodyText = hitTarget
          ? `Raggiunto target! Ora a ${livePrice.toFixed(2)} ${sym} (prima ${prevPrice.toFixed(2)} ${sym})`
          : (dropped
            ? `Sconto -${liveCut}%! Ora a ${livePrice.toFixed(2)} ${sym} (prima ${prevPrice.toFixed(2)} ${sym})`
            : `Prezzo risalito a ${livePrice.toFixed(2)} ${sym} (prima ${prevPrice.toFixed(2)} ${sym})`);

        try {
          if (Notification && Notification.isSupported && Notification.isSupported()) {
            new Notification({ title: `GamesHub — ${item.title}`, body: bodyText }).show();
          }
        } catch {}
        if (typeof broadcast === 'function') broadcast('wishlist:alert', alert);
      }
    }
  }

  store.saveWishlistData(data);
  return { ok: true, checkedCount, newAlertsCount, snapshot: getWishlistSnapshot(deps) };
}

module.exports = {
  getGameDetails,
  getGameReviews,
  getWishlistSnapshot,
  toggleWishlistItem,
  updateWishlistItem,
  removeWishlistItem,
  markAlertsRead,
  checkWishlistPrices,
  openModManager
};
