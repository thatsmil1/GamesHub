const fs = require('fs');
const path = require('path');

function safeId(id) {
  return String(id).replace(/[^a-zA-Z0-9_-]/g, '_');
}

function toAssetUrl(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  return `gh-asset://local/${encodeURIComponent(filePath)}`;
}

async function fetchWithTimeout(url, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'GamesHub/0.1 (Windows)' }
    });
    if (!res.ok) return null;
    return res;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function downloadToFile(urls, destPath) {
  for (const url of urls) {
    const res = await fetchWithTimeout(url, 6000);
    if (!res) continue;
    try {
      const ab = await res.arrayBuffer();
      const buf = Buffer.from(ab);
      if (buf.length > 3500) {
        fs.writeFileSync(destPath, buf);
        return destPath;
      }
    } catch {}
  }
  return null;
}

function attachLocalCovers(games, store) {
  return games.map(g => {
    const sid = safeId(g.id);
    const cachedPoster = path.join(store.COVERS_DIR, `${sid}_poster.jpg`);
    const cachedHero = path.join(store.COVERS_DIR, `${sid}_hero.jpg`);

    const posterFile =
      (fs.existsSync(cachedPoster) ? cachedPoster : null) ||
      (g.localPosterPath && fs.existsSync(g.localPosterPath) ? g.localPosterPath : null);

    const heroFile =
      (fs.existsSync(cachedHero) ? cachedHero : null) ||
      (g.localHeroPath && fs.existsSync(g.localHeroPath) ? g.localHeroPath : null) ||
      posterFile;

    return {
      ...g,
      posterUrl: toAssetUrl(posterFile),
      heroUrl: toAssetUrl(heroFile)
    };
  });
}

async function resolveMissingCoversInBackground(games, store, onUpdate) {
  let changed = false;
  const updates = [];

  for (const g of games) {
    if (g.isPs5Deck) continue;
    const sid = safeId(g.id);
    const cachedPoster = path.join(store.COVERS_DIR, `${sid}_poster.jpg`);
    const cachedHero = path.join(store.COVERS_DIR, `${sid}_hero.jpg`);

    const hasPoster = fs.existsSync(cachedPoster) || (g.localPosterPath && fs.existsSync(g.localPosterPath) && g.platform === 'Steam');
    const hasHero = fs.existsSync(cachedHero) || (g.localHeroPath && fs.existsSync(g.localHeroPath) && g.platform === 'Steam');
    if (hasPoster && hasHero) continue;

    let appId = g.steamAppId || null;
    if (!appId) {
      const q = encodeURIComponent(g.title);
      const searchRes = await fetchWithTimeout(
        `https://store.steampowered.com/api/storesearch/?term=${q}&l=italian&cc=IT`,
        6000
      );
      if (searchRes) {
        try {
          const json = await searchRes.json();
          const items = Array.isArray(json.items) ? json.items : [];
          const normTitle = g.title.toLowerCase().replace(/[^a-z0-9]/g, '');
          const exact = items.find(it => (it.name || '').toLowerCase().replace(/[^a-z0-9]/g, '') === normTitle);
          if (exact && exact.id) appId = String(exact.id);
        } catch {}
      }
    }

    if (!appId) continue;

    let newPoster = null;
    let newHero = null;
    if (!hasPoster) {
      newPoster = await downloadToFile([
        `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900_2x.jpg`,
        `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900.jpg`,
        `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`
      ], cachedPoster);
    }
    if (!hasHero) {
      newHero = await downloadToFile([
        `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_hero.jpg`,
        `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`
      ], cachedHero);
    }

    if (newPoster || newHero) {
      changed = true;
      updates.push({
        id: g.id,
        posterUrl: toAssetUrl(newPoster || (fs.existsSync(cachedPoster) ? cachedPoster : g.localPosterPath)),
        heroUrl: toAssetUrl(newHero || (fs.existsSync(cachedHero) ? cachedHero : g.localHeroPath))
      });
    }
  }

  if (changed && typeof onUpdate === 'function') {
    onUpdate(updates);
  }
}

module.exports = {
  attachLocalCovers,
  resolveMissingCoversInBackground,
  toAssetUrl
};
