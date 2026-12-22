const fs = require('fs');
const path = require('path');

function scanPs5RemoteDeck() {
  const root = 'C:\\Dev\\PS5RemoteDeck';
  const exe = path.join(root, 'build', 'ps5_engine.exe');
  const bat = path.join(root, 'PlayPS5.bat');
  if (!fs.existsSync(exe) && !fs.existsSync(bat)) {
    return { platform: 'PS5 Remote', installed: false, games: [] };
  }

  return {
    platform: 'PS5 Remote',
    installed: true,
    games: [
      {
        id: 'ps5:remotedeck',
        title: 'PS5 RemoteDeck',
        platform: 'PS5 Remote',
        genre: 'Streaming Locale',
        installed: true,
        sizeGb: null,
        lastPlayedAt: null,
        localPosterPath: null,
        localHeroPath: null,
        isPs5Deck: true,
        launch: { type: 'ps5deck', cwd: root, exe, bat }
      }
    ]
  };
}

module.exports = { scanPs5RemoteDeck };
