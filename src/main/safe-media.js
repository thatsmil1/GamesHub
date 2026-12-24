const fs = require('fs');
const path = require('path');

const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.bmp']);

function normPath(p) {
  return path.resolve(String(p || '')).toLowerCase();
}

function isInsideDir(filePath, dirPath) {
  if (!filePath || !dirPath) return false;
  const nf = normPath(filePath);
  let nd = normPath(dirPath);
  if (!nd.endsWith(path.sep)) nd += path.sep;
  return nf.startsWith(nd);
}

function isAllowedImageExtension(filePath) {
  if (!filePath) return false;
  const ext = path.extname(String(filePath)).toLowerCase();
  return ALLOWED_IMAGE_EXTS.has(ext);
}

function buildAllowedRoots({ appRoot, store }) {
  const roots = [];
  if (store && store.COVERS_DIR) roots.push(store.COVERS_DIR);
  if (appRoot) roots.push(path.join(appRoot, 'assets'));

  // Steam screenshots & librarycache
  const steamRoots = [
    'C:\\Program Files (x86)\\Steam\\userdata',
    'C:\\Program Files (x86)\\Steam\\appcache\\librarycache'
  ];
  for (const r of steamRoots) {
    if (fs.existsSync(r)) roots.push(r);
  }

  // Windows user captures & screenshots
  const profile = process.env.USERPROFILE || '';
  if (profile) {
    roots.push(path.join(profile, 'Videos', 'Captures'));
    roots.push(path.join(profile, 'Pictures', 'Screenshots'));
  }

  return roots;
}

function buildExplicitAllowedFiles({ store, getCurrentLibrary }) {
  const allowed = new Set();
  try {
    const meta = store && typeof store.getLibraryMeta === 'function' ? store.getLibraryMeta() : null;
    if (meta && meta.customCovers && typeof meta.customCovers === 'object') {
      for (const p of Object.values(meta.customCovers)) {
        if (typeof p === 'string' && p.trim() && isAllowedImageExtension(p)) {
          allowed.add(normPath(p));
        }
      }
    }
  } catch {}
  try {
    const lib = typeof getCurrentLibrary === 'function' ? getCurrentLibrary() : null;
    if (lib && Array.isArray(lib.games)) {
      for (const g of lib.games) {
        for (const p of [g.localPosterPath, g.localHeroPath, g.posterPath]) {
          if (typeof p === 'string' && p.trim() && isAllowedImageExtension(p)) {
            allowed.add(normPath(p));
          }
        }
      }
    }
  } catch {}
  return allowed;
}

function resolveAllowedMediaFile(rawPath, opts = {}) {
  if (!rawPath || typeof rawPath !== 'string') return null;
  if (rawPath.includes('\0')) return null;

  let candidate;
  try {
    candidate = path.resolve(rawPath);
  } catch {
    return null;
  }

  if (!isAllowedImageExtension(candidate)) return null;
  if (!fs.existsSync(candidate)) return null;

  let stat;
  try {
    stat = fs.statSync(candidate);
  } catch {
    return null;
  }
  if (!stat.isFile()) return null;

  let real = candidate;
  try {
    real = fs.realpathSync(candidate);
  } catch {}

  if (!isAllowedImageExtension(real)) return null;

  const roots = buildAllowedRoots(opts);
  const inRoot = roots.some(root => isInsideDir(candidate, root) && isInsideDir(real, root));
  if (inRoot) return real;

  const explicit = buildExplicitAllowedFiles(opts);
  if (explicit.has(normPath(candidate)) && explicit.has(normPath(real))) {
    return real;
  }

  return null;
}

module.exports = {
  ALLOWED_IMAGE_EXTS,
  isAllowedImageExtension,
  isInsideDir,
  resolveAllowedMediaFile
};
