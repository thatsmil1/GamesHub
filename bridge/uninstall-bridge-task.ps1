$ErrorActionPreference = 'SilentlyContinue'

$TaskName = 'GamesHub_SensorBridge'
$tokenPath = Join-Path $env:APPDATA 'GamesHub\bridge-token.txt'
if (Test-Path $tokenPath) {
    $token = (Get-Content -Path $tokenPath -Raw).Trim()
    try {
        Invoke-RestMethod -Uri 'http://127.0.0.1:8428/fan/reset-all' -Method Post -Headers @{ 'X-GamesHub-Token' = $token } -TimeoutSec 2 | Out-Null
        Invoke-RestMethod -Uri 'http://127.0.0.1:8428/shutdown' -Method Post -Headers @{ 'X-GamesHub-Token' = $token } -TimeoutSec 2 | Out-Null
    } catch {}
}

Start-Sleep -Milliseconds 300
Get-Process -Name 'GamesHubSensorBridge' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
}
Write-Output 'OK'
