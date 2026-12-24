param([switch]$Css)

$PSNativeCommandUseErrorActionPreference = $false
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if ($Css) {
  npm run build:css
  if ($LASTEXITCODE -ne 0) {
    Write-Host "CSS_BUILD=FAIL"
    exit $LASTEXITCODE
  }
}

$errs = 0
Get-ChildItem -Path (Join-Path $root 'src') -Recurse -Filter '*.js' | ForEach-Object {
  node --check $_.FullName
  if ($LASTEXITCODE -ne 0) {
    $errs++
    Write-Host "FAIL: $($_.FullName)"
  }
}
Write-Host "SYNTAX_ERRORS=$errs"
if ($errs -gt 0) { exit 1 }
