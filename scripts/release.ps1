param(
  [Parameter(Mandatory = $true)]
  [string]$Version,
  [string]$Notes = '',
  [switch]$NoLocalInstall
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

if (-not $NoLocalInstall) {
  Write-Host ">>> Aggiorno automaticamente GamesHub su questo PC..." -ForegroundColor Cyan
  Get-Process -Name 'GamesHub','electron' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 600
  Start-Process -FilePath (Resolve-Path $exe).Path -ArgumentList '/S' -Wait
  $installedExe = Join-Path $env:LOCALAPPDATA 'Programs\GamesHub\GamesHub.exe'
  if (Test-Path $installedExe) {
    Start-Process -FilePath $installedExe -ArgumentList '--tray'
  }

  # Optional wireless ADB auto-update for connected Android phone
  if (Get-Command adb -ErrorAction SilentlyContinue) {
    $devs = @(adb devices | Select-String -Pattern '\tdevice$')
    if ($devs.Count -gt 0) {
      Write-Host ">>> Telefono ADB rilevato! Attendo APK firmato v$ver e aggiorno..." -ForegroundColor Cyan
      Start-Sleep -Seconds 8
      $runId = (& $gh run list --workflow build-mobile.yml --limit 1 --json databaseId --jq '.[0].databaseId')
      if ($runId) {
        & $gh run watch $runId --exit-status --interval 15
        $tmpApk = Join-Path $env:TEMP "GamesHub-v$ver.apk"
        & $gh release download "v$ver" --pattern '*.apk' --output $tmpApk --clobber
        if (Test-Path $tmpApk) {
          adb install -r $tmpApk
          Remove-Item $tmpApk -Force -ErrorAction SilentlyContinue
        }
      }
    } else {
      Write-Host ">>> Nessun telefono ADB collegato: apri GamesHub Mobile -> Sistema -> Aggiornamenti App per aggiornare in 1 tap." -ForegroundColor Yellow
    }
  }
}

Write-Host ">>> FATTO! GamesHub v$ver pubblicato e aggiornato!" -ForegroundColor Green
