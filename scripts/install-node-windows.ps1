# Optional headless Windows Scheduled Task installer for @xernerx/pulse-headless
# (Use the Electron Desktop App popup wizard instead for interactive GUI setup!)
param(
  [Parameter(Mandatory = $true)][string]$RelayWsUrl,
  [Parameter(Mandatory = $true)][string]$UserId,
  [Parameter(Mandatory = $true)][string]$DeviceId,
  [Parameter(Mandatory = $true)][string]$SiteId,
  [string]$DeviceToken = "",
  [string]$DeviceType = "server",
  [string]$NodeExe = "node.exe"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$EntryPoint = Join-Path $RepoRoot "clients\headless\dist\index.js"

if (-not (Test-Path $EntryPoint)) {
  throw "Build @xernerx/pulse-headless first: pnpm --filter @xernerx/pulse-headless build"
}

$EnvScript = Join-Path $RepoRoot "clients\headless\run-service.cmd"
@"
@echo off
set PULSE_RELAY_WS_URL=$RelayWsUrl
set PULSE_USER_ID=$UserId
set PULSE_DEVICE_ID=$DeviceId
set PULSE_SITE_ID=$SiteId
set PULSE_DEVICE_TOKEN=$DeviceToken
set PULSE_DEVICE_TYPE=$DeviceType
"$NodeExe" "$EntryPoint"
"@ | Set-Content -Path $EnvScript -Encoding ASCII

$Action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"$EnvScript`""
$Trigger = New-ScheduledTaskTrigger -AtStartup
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask `
  -TaskName "XernerxPulseNodeService" `
  -Action $Action `
  -Trigger $Trigger `
  -Settings $Settings `
  -User "SYSTEM" `
  -RunLevel Highest `
  -Force

Write-Host "XernerxPulseNodeService registered cleanly." -ForegroundColor Green
