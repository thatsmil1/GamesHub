const fs = require('fs');
const { execFileSync } = require('child_process');

function scanGog() {
  const dbExists = fs.existsSync('C:\\ProgramData\\GOG.com\\Galaxy\\storage\\galaxy-2.0.db');
  const games = [];

  try {
    const out = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        "Get-ChildItem 'HKLM:\\SOFTWARE\\WOW6432Node\\GOG.com\\Games' -ErrorAction SilentlyContinue | ForEach-Object { Get-ItemProperty $_.PSPath | Select-Object gameID,gameName,exe,path } | ConvertTo-Json -Compress"
      ],
      { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    if (out && out.trim()) {
      const parsed = JSON.parse(out);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of list) {
        if (!item || !item.gameName || !item.exe || !fs.existsSync(item.exe)) continue;
        games.push({
          id: `gog:${item.gameID || item.gameName.replace(/\W+/g, '_')}`,
          title: item.gameName,
          platform: 'GOG',
          genre: 'GOG Galaxy',
          installed: true,
          sizeGb: null,
          lastPlayedAt: null,
          localPosterPath: null,
          localHeroPath: null,
          launch: { type: 'exe', exe: item.exe, cwd: item.path || null, args: [] }
        });
      }
    }
  } catch {}

  return { platform: 'GOG', installed: dbExists || games.length > 0, games };
}

module.exports = { scanGog };
