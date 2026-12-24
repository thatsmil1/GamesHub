param(
  [Parameter(Mandatory = $true)]
  [string]$Version,
  [string]$Notes = '',
  [switch]$NoLocalInstall
)

$PSNativeCommandUseErrorActionPreference = $false
$ErrorActionPreference = 'Stop'

function Invoke-Native {
  param(
    [Parameter(Mandatory = $true)][scriptblock]$Command,
    [string]$FailMessage = 'Comando fallito'
  )
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $global:LASTEXITCODE = 0
    & $Command
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevEap
  }
  if ($code -ne 0) {
    throw "$FailMessage (exit code $code)"
  }
}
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
$mobJs = $mobJs -replace "(const MOBILE_APP_VERSION\s*=\s*')[^']+(';)", "`${1}$ver`${2}"
[IO.File]::WriteAllText($mobFull, $mobJs, $utf8NoBom)

Write-Host ">>> Ricompilo CSS, verifico sintassi e sincronizzo mobile..." -ForegroundColor Cyan
Invoke-Native { & '.\scripts\check.ps1' -Css } 'Controllo sintassi fallito!'
Invoke-Native { node 'mobile\scripts\sync-www.js' } 'Sync mobile fallito!'

Write-Host ">>> Compilo GamesHub Setup $ver.exe..." -ForegroundColor Cyan
Invoke-Native { npm run build:win } 'Build Windows .exe fallita!'

$exe = "dist\GamesHub Setup $ver.exe"
if (-not (Test-Path $exe)) { throw "Installer non trovato: $exe" }

$sumsPath = "dist\SHA256SUMS.txt"
$exeHash = (Get-FileHash -Path $exe -Algorithm SHA256).Hash.ToLowerInvariant()
$exeName = Split-Path -Leaf $exe
[IO.File]::WriteAllText((Join-Path $root $sumsPath), "$exeHash  $exeName`n", $utf8NoBom)
Write-Host ">>> SHA-256: $exeHash  $exeName" -ForegroundColor Gray

Write-Host ">>> Commit, push, tag v$ver e GitHub Release..." -ForegroundColor Cyan
Invoke-Native { git add -A } 'git add fallito!'
Invoke-Native { git commit -m "GamesHub v$ver" } 'git commit fallito!'
Invoke-Native { git push } 'git push fallito!'
Invoke-Native { git tag "v$ver" } 'git tag fallito!'
Invoke-Native { git push origin "v$ver" } 'git push tag fallito!'

$gh = 'C:\Program Files\GitHub CLI\gh.exe'
if (-not (Test-Path $gh)) { $gh = 'gh' }
$relNotes = if ($Notes) { $Notes } else { "### Novita`n- Rilascio GamesHub v$ver (Windows .exe + Android APK firmato)." }
Invoke-Native { & $gh release create "v$ver" $exe $sumsPath --title "GamesHub v$ver" --notes $relNotes } 'Creazione GitHub Release fallita!'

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
    $prevEapAdb = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
      $devs = @(adb devices | Select-String -Pattern '\tdevice$')
    } finally {
      $ErrorActionPreference = $prevEapAdb
    }
    if ($devs.Count -gt 0) {
      Write-Host ">>> Telefono ADB rilevato! Attendo APK firmato v$ver e aggiorno..." -ForegroundColor Cyan
      Start-Sleep -Seconds 8
      $prevEapGh = $ErrorActionPreference
      $ErrorActionPreference = 'Continue'
      try {
        $runId = (& $gh run list --workflow build-mobile.yml --limit 1 --json databaseId --jq '.[0].databaseId')
      } finally {
        $ErrorActionPreference = $prevEapGh
      }
      if ($runId) {
        Invoke-Native { & $gh run watch $runId --exit-status --interval 15 } 'Attesa workflow mobile fallita!'
        $tmpApk = Join-Path $env:TEMP "GamesHub-v$ver.apk"
        Invoke-Native { & $gh release download "v$ver" --pattern '*.apk' --output $tmpApk --clobber } 'Download APK fallito!'
        if (Test-Path $tmpApk) {
          Invoke-Native { adb install -r $tmpApk } 'Installazione APK via ADB fallita!'
          Remove-Item $tmpApk -Force -ErrorAction SilentlyContinue
        }
      }
    } else {
      Write-Host ">>> Nessun telefono ADB collegato: apri GamesHub Mobile -> Sistema -> Aggiornamenti App per aggiornare in 1 tap." -ForegroundColor Yellow
    }
  }
}

Write-Host ">>> FATTO! GamesHub v$ver pubblicato e aggiornato!" -ForegroundColor Green
