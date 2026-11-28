# Crash check: kill the server in the middle of a sort, start it again, press Undo,
# and check every fixture file is back where it was.
#   powershell -File test\interrupt.ps1 [-Mode move|copy] [-After 30]
param([string]$Mode = 'move', [int]$After = 30)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
$src = Join-Path $root 'test\fixture-src'
$dest = Join-Path $root 'test\fixture-dest'
$base = 'http://127.0.0.1:4317'
$env:NO_BROWSER = '1'
# Stop if File Organizer is already running on port 4317: that copy would be tested instead of this one.
if (Get-NetTCPConnection -LocalPort 4317 -State Listen -ErrorAction SilentlyContinue) { throw 'File Organizer is already running on port 4317. Close it first.' }

function Start-Server { $p = Start-Process node -ArgumentList 'server.js' -PassThru -WindowStyle Hidden; Start-Sleep 2; $p }
function Token { [regex]::Match((Invoke-WebRequest "$base/" -UseBasicParsing).Content, 'content="([0-9a-f]{32})"').Groups[1].Value }

if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
node test/make-fixture.js | Out-Null

$p = Start-Server
$body = @{ source = $src; dest = $dest; speed = 'watch'; mode = $Mode; layout = 'type' } | ConvertTo-Json
$tok = Token
Invoke-RestMethod -Method Post "$base/api/start" -Headers @{ 'X-Token' = $tok } -ContentType 'application/json' -Body $body | Out-Null
# "Show each file" waits with the plan for Start.
do { Start-Sleep -Milliseconds 200; $s = Invoke-RestMethod "$base/api/status" } while ($s.state -eq 'running')
Invoke-RestMethod -Method Post "$base/api/go" -Headers @{ 'X-Token' = $tok } -ContentType 'application/json' -Body '{"start":true}' | Out-Null
do { Start-Sleep -Milliseconds 100; $s = Invoke-RestMethod "$base/api/status" } while ($s.counts.moved -lt $After -and $s.state -eq 'running')
Stop-Process $p.Id -Force
"killed the server after $($s.counts.moved) of $($s.counts.found) files ($Mode)"

$p = Start-Server
try {
  $s = Invoke-RestMethod "$base/api/status"
  "after restart: state=$($s.state) canUndo=$($s.canUndo) undoMode=$($s.undoMode)"
  Invoke-RestMethod -Method Post "$base/api/undo" -Headers @{ 'X-Token' = Token } -ContentType 'application/json' -Body '{}' | Out-Null
  do { Start-Sleep -Milliseconds 300; $s = Invoke-RestMethod "$base/api/status" } while ($s.state -eq 'undoing')
  "undo finished: errors=$($s.counts.errors)"
  node test/verify.js $src $dest --after-undo
  $ok = $LASTEXITCODE -eq 0
} finally { Stop-Process $p.Id }
if (-not $ok) { exit 1 }
