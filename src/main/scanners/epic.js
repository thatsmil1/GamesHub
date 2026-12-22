const fs = require('fs');
const path = require('path');

function scanEpic() {
  const dir = 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests';
  if (!fs.existsSync(dir)) return { platform: 'Epic', installed: false, games: [] };

  const games = [];
  const seen = new Set();
  try {
    const items = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith('.item'));
    for (const file of items) {
      try {
        const data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
        if (data.bIsIncompleteInstall) continue;
        if (data.MainGameAppName && data.AppName && data.MainGameAppName !== data.AppName) continue;
        const appName = data.AppName;
        const title = data.DisplayName;
        if (!appName || !title || seen.has(appName)) continue;
        seen.add(appName);

        games.push({
          id: `epic:${appName}`,
          title,
          platform: 'Epic',
          genre: 'Epic Games',
          installed: true,
          sizeGb: data.InstallSize ? Math.round((data.InstallSize / 1024 / 1024 / 1024) * 10) / 10 : null,
          lastPlayedAt: null,
          localPosterPath: null,
          localHeroPath: null,
          launch: { type: 'uri', uri: `com.epicgames.launcher://apps/${encodeURIComponent(appName)}?action=launch&silent=true` }
        });
      } catch {}
    }
  } catch {}

  return { platform: 'Epic', installed: true, games };
}

module.exports = { scanEpic };
