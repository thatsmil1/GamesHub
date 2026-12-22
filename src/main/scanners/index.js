const { scanSteam } = require('./steam');
const { scanXbox } = require('./xbox');
const { scanEpic } = require('./epic');
const { scanGog } = require('./gog');
const { scanAmazon, scanEa, scanUbisoft, scanBattleNet } = require('./other-launchers');
const { scanPs5RemoteDeck } = require('./ps5');
const { scanCustom } = require('./custom');

const PLATFORM_THEMES = {
  'Steam':      { accent: '#66C0F4', accent2: '#8B5CF6', whisper: 'rgba(88, 28, 135, 0.18)', glow: 'rgba(102, 192, 244, 0.28)', glow2: 'rgba(139, 92, 246, 0.22)' },
  'Xbox':       { accent: '#2DD35C', accent2: '#8B5CF6', whisper: 'rgba(76, 29, 149, 0.18)', glow: 'rgba(45, 211, 92, 0.26)',   glow2: 'rgba(139, 92, 246, 0.20)' },
  'Epic':       { accent: '#E2E8F0', accent2: '#A78BFA', whisper: 'rgba(88, 28, 135, 0.18)', glow: 'rgba(226, 232, 240, 0.22)', glow2: 'rgba(167, 139, 250, 0.22)' },
  'GOG':        { accent: '#C76CFF', accent2: '#38BDF8', whisper: 'rgba(107, 33, 168, 0.22)', glow: 'rgba(199, 108, 255, 0.30)', glow2: 'rgba(56, 189, 248, 0.20)' },
  'Amazon':     { accent: '#FF9900', accent2: '#9333EA', whisper: 'rgba(88, 28, 135, 0.18)', glow: 'rgba(255, 153, 0, 0.26)',   glow2: 'rgba(147, 51, 234, 0.22)' },
  'PS5 Remote': { accent: '#3B9EFF', accent2: '#6366F1', whisper: 'rgba(67, 56, 202, 0.22)', glow: 'rgba(59, 158, 255, 0.32)',  glow2: 'rgba(99, 102, 241, 0.24)' },
  'EA':         { accent: '#FF4747', accent2: '#8B5CF6', whisper: 'rgba(88, 28, 135, 0.18)', glow: 'rgba(255, 71, 71, 0.26)',   glow2: 'rgba(139, 92, 246, 0.20)' },
  'Ubisoft':    { accent: '#4C8DFF', accent2: '#A78BFA', whisper: 'rgba(88, 28, 135, 0.18)', glow: 'rgba(76, 141, 255, 0.26)',  glow2: 'rgba(167, 139, 250, 0.20)' },
  'Battle.net': { accent: '#00AEFF', accent2: '#8B5CF6', whisper: 'rgba(88, 28, 135, 0.18)', glow: 'rgba(0, 174, 255, 0.26)',   glow2: 'rgba(139, 92, 246, 0.20)' },
  'Local':      { accent: '#A78BFA', accent2: '#6366F1', whisper: 'rgba(88, 28, 135, 0.20)', glow: 'rgba(167, 139, 250, 0.30)', glow2: 'rgba(99, 102, 241, 0.22)' }
};

function scanAllPlatforms(store) {
  const results = [
    scanSteam(),
    scanXbox(),
    scanEpic(),
    scanGog(),
    scanAmazon(),
    scanEa(),
    scanUbisoft(),
    scanBattleNet(),
    scanPs5RemoteDeck(),
    scanCustom(store)
  ];

  const activity = store.getActivity();
  const games = [];
  const platformSummary = [];

  for (const res of results) {
    platformSummary.push({
      platform: res.platform,
      installed: res.installed,
      count: res.games.length
    });
    for (const g of res.games) {
      const act = activity[g.id] || {};
      const theme = PLATFORM_THEMES[g.platform] || PLATFORM_THEMES.Local;
      games.push({
        ...g,
        ...theme,
        lastPlayedAt: act.lastPlayedAt || g.lastPlayedAt || null,
        playSeconds: act.playSeconds || 0,
        hours: Math.round((Math.max((act.playSeconds || 0) / 3600, (g.steamPlayMinutes || 0) / 60)) * 10) / 10,
        launches: act.launches || 0
      });
    }
  }

  games.sort((a, b) => {
    const ta = a.lastPlayedAt ? Date.parse(a.lastPlayedAt) : 0;
    const tb = b.lastPlayedAt ? Date.parse(b.lastPlayedAt) : 0;
    if (tb !== ta) return tb - ta;
    return a.title.localeCompare(b.title, 'it');
  });

  return { games, platformSummary };
}

module.exports = { scanAllPlatforms };
