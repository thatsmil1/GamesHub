param(
  [Parameter(Mandatory = $true)]
  [string]$Version,
  [string]$Notes = ''
)

$ErrorActionPreference = 'Stop'
$ver = $Version.TrimStart('v', 'V')
if ($ver -notmatch '^\d+\.\d+\.\d+$') {
  throw "Versione non valida: '$Version' (usa formato X.Y.Z, es. 0.6.2)"
}

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host ">>> Aggiorno versione a $ver..." -ForegroundColor Cyan
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
foreach ($pkgPath in @('package.json', 'mobile\package.json')) {
  $full = Join-Path $root $pkgPath
  $json = [IO.File]::ReadAllText($full, $utf8NoBom)
  $updated = $json -replace '("version"\s*:\s*)"[^"]+"', "`$1`"$ver`""
  [IO.File]::WriteAllText($full, $updated, $utf8NoBom)
}
$mobFull = Join-Path $root 'src\renderer\mobile.js'
$mobJs = [IO.File]::ReadAllText($mobFull, $utf8NoBom)
$mobJs = $mobJs -replace "(const MOBILE_APP_VERSION\s*=\s*')[^']+(';)", "`$1$ver`$2"
[IO.File]::WriteAllText($mobFull, $mobJs, $utf8NoBom)

Write-Host ">>> Ricompilo CSS, verifico sintassi e sincronizzo mobile..." -ForegroundColor Cyan
& '.\scripts\check.ps1' -Css
if ($LASTEXITCODE -ne 0) { throw 'Controllo sintassi fallito!' }
node 'mobile\scripts\sync-www.js'
if ($LASTEXITCODE -ne 0) { throw 'Sync mobile fallito!' }

Write-Host ">>> Compilo GamesHub Setup $ver.exe..." -ForegroundColor Cyan
npm run build:win
if ($LASTEXITCODE -ne 0) { throw 'Build Windows .exe fallita!' }

$exe = "dist\GamesHub Setup $ver.exe"
if (-not (Test-Path $exe)) { throw "Installer non trovato: $exe" }

Write-Host ">>> Commit, push, tag v$ver e GitHub Release..." -ForegroundColor Cyan
git add -A
git commit -m "GamesHub v$ver"
git push
git tag "v$ver"
git push origin "v$ver"

$gh = 'C:\Program Files\GitHub CLI\gh.exe'
if (-not (Test-Path $gh)) { $gh = 'gh' }
$relNotes = if ($Notes) { $Notes } else { "### Novita`n- Rilascio GamesHub v$ver (Windows .exe + Android APK firmato)." }
& $gh release create "v$ver" $exe --title "GamesHub v$ver" --notes $relNotes

Write-Host ">>> FATTO! GitHub Actions sta compilando e allegando l'APK firmato su v$ver." -ForegroundColor Green
