const fs = require('fs');

function scanCustom(store) {
  const list = store.getCustomGames();
  const games = list
    .filter(item => item && item.id && item.title && item.exe)
    .map(item => ({
      id: item.id,
      title: item.title,
      platform: item.platform || 'Local',
      genre: item.genre || 'Gioco Manuale',
      installed: fs.existsSync(item.exe),
      sizeGb: null,
      lastPlayedAt: null,
      localPosterPath: item.posterPath && fs.existsSync(item.posterPath) ? item.posterPath : null,
      localHeroPath: item.posterPath && fs.existsSync(item.posterPath) ? item.posterPath : null,
      isCustom: true,
      launch: { type: 'exe', exe: item.exe, cwd: item.cwd || null, args: item.args || [] }
    }));

  return { platform: 'Local', installed: games.length > 0, games };
}

module.exports = { scanCustom };
