const fs = require('fs');
const path = require('path');

function scanAmazon() {
  const base = path.join(process.env.LOCALAPPDATA || '', 'Amazon Games');
  const installed = fs.existsSync(base);
  return { platform: 'Amazon', installed, games: [] };
}

function scanEa() {
  const installed =
    fs.existsSync('C:\\Program Files\\Electronic Arts\\EA Desktop') ||
    fs.existsSync('C:\\Program Files (x86)\\Origin');
  return { platform: 'EA', installed, games: [] };
}

function scanUbisoft() {
  const installed =
    fs.existsSync('C:\\Program Files (x86)\\Ubisoft\\Ubisoft Game Launcher');
  return { platform: 'Ubisoft', installed, games: [] };
}

function scanBattleNet() {
  const installed =
    fs.existsSync('C:\\Program Files (x86)\\Battle.net');
  return { platform: 'Battle.net', installed, games: [] };
}

module.exports = { scanAmazon, scanEa, scanUbisoft, scanBattleNet };
