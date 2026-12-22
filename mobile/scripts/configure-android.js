const fs = require('fs');
const path = require('path');

const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'package.json'), 'utf8'));
const candidates = [process.env.RELEASE_TAG, process.env.GITHUB_REF_NAME, pkg.version];
let ver = '0.6.1';
for (const c of candidates) {
  const cleaned = String(c || '').replace(/^v/i, '').trim();
  if (/^\d+\.\d+\.\d+$/.test(cleaned)) { ver = cleaned; break; }
}
const parts = ver.split('.').map(n => parseInt(n, 10) || 0);
const vCode = Math.max(1, (parts[0] * 10000) + (parts[1] * 100) + (parts[2] || 0));

const gradlePath = path.resolve(__dirname, '..', 'android', 'app', 'build.gradle');
let g = fs.readFileSync(gradlePath, 'utf8');
g = g.replace(/versionCode\s+\d+/, `versionCode ${vCode}`);
g = g.replace(/versionName\s+"[^"]+"/, `versionName "${ver}"`);

const hasKeystore = Boolean(process.env.ANDROID_KEYSTORE_BASE64);
if (hasKeystore && !g.includes('ghRelease')) {
  const signBlock = [
    '    signingConfigs {',
    '        ghRelease {',
    '            storeFile file("/tmp/gameshub-release.p12")',
    '            storeType "PKCS12"',
    '            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")',
    '            keyAlias System.getenv("ANDROID_KEY_ALIAS")',
    '            keyPassword System.getenv("ANDROID_KEY_PASSWORD")',
    '        }',
    '    }',
    '    buildTypes {'
  ].join('\n');
  g = g.replace(/buildTypes\s*\{/, signBlock);
  g = g.replace(/(buildTypes\s*\{[\s\S]*?release\s*\{)/, '$1\n            signingConfig signingConfigs.ghRelease');
}

fs.writeFileSync(gradlePath, g, 'utf8');
console.log(`Configured Android build: versionName=${ver} versionCode=${vCode} signed=${hasKeystore}`);
