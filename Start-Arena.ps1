$ErrorActionPreference = 'Stop'
$taskRoot = $PSScriptRoot
if ((Split-Path (Split-Path $taskRoot -Parent) -Leaf) -eq 'outputs') {
  $taskRuntime = [System.IO.Path]::GetFullPath((Join-Path $taskRoot '..\..\work\robot-arena'))
} else {
  $taskRuntime = Join-Path $taskRoot 'work'
}
New-Item -ItemType Directory -Force -Path $taskRuntime | Out-Null
$arenaNode = (Get-Command node -ErrorAction Stop).Source
$env:ARENA_DATA_DIR = $taskRuntime
$arenaUrl = 'http://127.0.0.1:8765'
$arenaAlive = $false
try {
  $arenaState = Invoke-RestMethod -Uri "$arenaUrl/api/state" -TimeoutSec 2
  $arenaAlive = [bool]$arenaState.matchId
} catch { }
if (-not $arenaAlive) {
  $arenaServer = Join-Path $taskRoot 'server.mjs'
  Start-Process -FilePath $arenaNode -ArgumentList @('"' + $arenaServer + '"') -WorkingDirectory $taskRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $taskRuntime 'server.log') -RedirectStandardError (Join-Path $taskRuntime 'server.error.log') | Out-Null
  for ($arenaTry = 0; $arenaTry -lt 40; $arenaTry++) {
    Start-Sleep -Milliseconds 200
    try { $arenaState = Invoke-RestMethod -Uri "$arenaUrl/api/state" -TimeoutSec 1; $arenaAlive = [bool]$arenaState.matchId; if ($arenaAlive) { break } } catch { }
  }
}
if (-not $arenaAlive) { throw "Arena did not start. See $taskRuntime\server.error.log" }
Start-Process $arenaUrl
