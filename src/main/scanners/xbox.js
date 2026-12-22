const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function getXboxStartApps() {
  try {
    const out = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        "Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress"
      ],
      { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    const parsed = JSON.parse(out);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

function getXboxRoots() {
  const roots = [];
  for (let code = 67; code <= 90; code++) {
    const drive = `${String.fromCharCode(code)}:\\XboxGames`;
    if (fs.existsSync(drive)) roots.push(drive);
  }
  return roots;
}

function findConfigFile(contentDir) {
  if (!fs.existsSync(contentDir)) return null;
  try {
    const entries = fs.readdirSync(contentDir);
    const match = entries.find(e => e.toLowerCase() === 'microsoftgame.config');
    return match ? path.join(contentDir, match) : null;
  } catch {
    return null;
  }
}

function resolveExistingPath(baseDir, relPath) {
  if (!relPath) return null;
  const normalized = path.join(baseDir, relPath.replace(/\//g, '\\'));
  return fs.existsSync(normalized) ? normalized : null;
}

function scanXbox() {
  const roots = getXboxRoots();
  if (!roots.length) return { platform: 'Xbox', installed: false, games: [] };

  const startApps = getXboxStartApps();
  const games = [];
  const seen = new Set();

  for (const root of roots) {
    let dirs = [];
    try {
      dirs = fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory());
    } catch {
      continue;
    }

    for (const dir of dirs) {
      const contentDir = path.join(root, dir.name, 'Content');
      const cfgPath = findConfigFile(contentDir);
      if (!cfgPath) continue;

      let xml = '';
      try {
        xml = fs.readFileSync(cfgPath, 'utf8');
      } catch {
        continue;
      }

      // Skip DLC / expansion packages (e.g. Shattered Space, Constellation, Terran Armada)
      if (/<TargetDeviceFamilyForDLC>/i.test(xml) || /<MainPackageDependency\b/i.test(xml)) continue;
      if (!/<ExecutableList\b/i.test(xml)) continue;

      const identityMatch = xml.match(/<Identity\b[^>]*Name="([^"]+)"/i);
      const identityName = identityMatch ? identityMatch[1] : '';
      const execMatch = xml.match(/<Executable\b[^>]*Id="([^"]+)"/i);
      const execId = execMatch ? execMatch[1] : '';
      const visualsTag = (xml.match(/<ShellVisuals\b[^>]*>/i) || [''])[0];

      const displayNameMatch = visualsTag.match(/DefaultDisplayName="([^"]+)"/i);
      const title = (displayNameMatch ? displayNameMatch[1] : dir.name).trim();
      if (!title || /^ms-resource:/i.test(title) || seen.has(title.toLowerCase())) continue;

      // Match AUMID from Get-StartApps
      let aumid = null;
      if (identityName) {
        const hit = startApps.find(
          a => a && a.AppID && a.AppID.toLowerCase().startsWith(identityName.toLowerCase() + '_')
        );
        if (hit) aumid = hit.AppID;
      }
      if (!aumid) {
        const hitByName = startApps.find(
          a => a && a.Name && a.Name.toLowerCase() === title.toLowerCase()
        );
        if (hitByName) aumid = hitByName.AppID;
      }
      if (!aumid && identityName && execId) continue;

      seen.add(title.toLowerCase());

      const splashMatch = visualsTag.match(/SplashScreenImage="([^"]+)"/i);
      const sq480Match = visualsTag.match(/Square480x480Logo="([^"]+)"/i);
      const sq150Match = visualsTag.match(/Square150x150Logo="([^"]+)"/i);

      const localHeroPath = resolveExistingPath(contentDir, splashMatch && splashMatch[1]);
      const localPosterPath =
        resolveExistingPath(contentDir, sq480Match && sq480Match[1]) ||
        resolveExistingPath(contentDir, sq150Match && sq150Match[1]) ||
        localHeroPath;

      games.push({
        id: `xbox:${(identityName || dir.name).replace(/[^a-zA-Z0-9_-]/g, '_')}`,
        title,
        platform: 'Xbox',
        genre: 'Xbox / Game Pass',
        installed: true,
        sizeGb: null,
        lastPlayedAt: null,
        localPosterPath,
        localHeroPath,
        launch: { type: 'aumid', aumid }
      });
    }
  }

  return { platform: 'Xbox', installed: true, games };
}

module.exports = { scanXbox };
