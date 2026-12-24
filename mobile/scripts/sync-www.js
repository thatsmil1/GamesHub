const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src', 'renderer');
const ASSETS = path.join(ROOT, 'assets');
const WWW = path.resolve(__dirname, '..', 'www');

function copyFile(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

fs.rmSync(WWW, { recursive: true, force: true });
fs.mkdirSync(WWW, { recursive: true });

// Copy mobile shell as index.html and inject native companion flag
let html = fs.readFileSync(path.join(SRC, 'mobile.html'), 'utf8');
html = html.replace(
  '<script src="./preview-shim.js"></script>',
  '<script>window.GH_NATIVE_COMPANION = true;</script>\n  <script src="./preview-shim.js"></script>'
);
// Adjust asset paths cleanly inside www/
html = html.replace(/\/assets\//g, './assets/');
html = html.replace(/href="\/manifest\.json"/g, 'href="./manifest.json"');
fs.writeFileSync(path.join(WWW, 'index.html'), html, 'utf8');

// Copy CSS (rewrite ../../assets/fonts/ -> ./assets/fonts/ for www root)
let css = fs.readFileSync(path.join(SRC, 'tailwind.css'), 'utf8');
css = css.replace(/\.\.\/\.\.\/assets\//g, './assets/');
fs.writeFileSync(path.join(WWW, 'tailwind.css'), css, 'utf8');

copyFile(path.join(SRC, 'preview-shim.js'), path.join(WWW, 'preview-shim.js'));
copyFile(path.join(SRC, 'mobile.js'), path.join(WWW, 'mobile.js'));
copyFile(path.join(SRC, 'manifest.json'), path.join(WWW, 'manifest.json'));
copyFile(path.join(SRC, 'shared', 'esc.js'), path.join(WWW, 'shared', 'esc.js'));
copyFile(path.join(SRC, 'shared', 'platforms.js'), path.join(WWW, 'shared', 'platforms.js'));
copyFile(path.join(SRC, 'shared', 'price-chart.js'), path.join(WWW, 'shared', 'price-chart.js'));
copyDir(ASSETS, path.join(WWW, 'assets'));

console.log('Synced GamesHub Mobile Companion web assets to mobile/www/');
