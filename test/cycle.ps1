# Full check on the test fixture: build it, sort, verify every file, undo, verify again.
#   powershell -File test\cycle.ps1                      every layout, move and copy (npm test)
#   powershell -File test\cycle.ps1 -Layout year -Mode copy -Speed watch   one run
#   powershell -File test\cycle.ps1 -Dest C:\Temp\fo-dest                  sort onto another drive
#   powershell -File test\cycle.ps1 -App "D:\Apps\File Organizer"          test a portable build,
#       started by its own File Organizer.exe with only Windows on the PATH (no installed Node used)
# Starts its own server on 127.0.0.1:4317, so stop any running File Organizer first.
param([string]$Layout = '', [string]$Mode = 'move', [string]$Speed = 'fast', [string]$Dest = '', [string]$App = '')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
$src = Join-Path $root 'test\fixture-src'
$dest = if ($Dest) { $Dest } else { Join-Path $root 'test\fixture-dest' }
$base = 'http://127.0.0.1:4317'

try { Invoke-WebRequest "$base/api/status" -UseBasicParsing -TimeoutSec 2 | Out-Null; throw 'File Organizer is already running on port 4317. Close it first.' }
catch { if ($_.Exception.Message -like '*already running*') { throw } }

function Wait-Idle($what) {
  do { Start-Sleep -Milliseconds 300; $s = Invoke-RestMethod "$base/api/status" } while ($s.state -eq $what)
  $s
}

function Run-Cycle($layout, $mode) {
  if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
  node test/make-fixture.js | Out-Null
  $tok = [regex]::Match((Invoke-WebRequest "$base/" -UseBasicParsing).Content, 'content="([0-9a-f]{32})"').Groups[1].Value
  $h = @{ 'X-Token' = $tok }
  $body = @{ source = $src; dest = $dest; speed = $Speed; mode = $mode; layout = $layout } | ConvertTo-Json
  Invoke-RestMethod -Method Post "$base/api/start" -Headers $h -ContentType 'application/json' -Body $body | Out-Null
  $s = Wait-Idle 'running'
  # "Show each file" stops with the plan: nothing may have been touched yet. Then press Start.
  $paused = ''
  if ($s.state -eq 'ready') {
    $touched = (Test-Path $dest) -and @(Get-ChildItem $dest -Recurse -Force).Count -gt 0
    $paused = if ($touched -or $s.counts.moved) { 'PAUSED BUT FILES CHANGED' } else { ' (paused untouched, then started)' }
    Invoke-RestMethod -Method Post "$base/api/go" -Headers $h -ContentType 'application/json' -Body '{"start":true}' | Out-Null
    $s = Wait-Idle 'running'
  }
  $flag = if ($mode -eq 'copy') { '--copy' } else { '--move' }
  $out = node test/verify.js $src $dest $flag "--layout=$layout"
  $ok = $LASTEXITCODE -eq 0
  Invoke-RestMethod -Method Post "$base/api/undo" -Headers $h -ContentType 'application/json' -Body '{}' | Out-Null
  $u = Wait-Idle 'undoing'
  $out2 = node test/verify.js $src $dest --after-undo
  $ok2 = $LASTEXITCODE -eq 0
  "{0,-11} {1,-5} sorted {2}/{3}, errors {4}: {5} | undo: {6}{7}" -f $layout, $mode, $s.counts.moved, $s.counts.found, $s.counts.errors, ($out | Select-Object -First 1), ($out2 | Select-Object -First 1), $paused
  if (-not $ok) { $out | Select-Object -Skip 1 }
  if (-not $ok2) { $out2 | Select-Object -Skip 1 }
  $ok -and $ok2 -and ($paused -notlike '*CHANGED*')
}

$env:NO_BROWSER = '1'
if ($App) {
  $exe = Join-Path $App 'File Organizer.exe'
  $p = Start-Process cmd.exe -ArgumentList '/c', "set PATH=$env:SystemRoot\System32;$env:SystemRoot&& `"$exe`"" -PassThru -WindowStyle Hidden
} else { $p = Start-Process node -ArgumentList 'server.js' -PassThru -WindowStyle Hidden }
Start-Sleep 3
$failed = 0
try {
  $runs = @()
  if ($Layout) { $runs += , @($Layout, $Mode) }
  else {
    $layouts = 'type', 'type-year', 'type-place', 'year', 'year-month', 'year-type', 'year-place', 'place', 'place-year', 'place-type'
    foreach ($l in $layouts) { foreach ($m in 'move', 'copy') { $runs += , @($l, $m) } }
  }
  foreach ($r in $runs) {
    $results = @(Run-Cycle $r[0] $r[1])
    $results | Select-Object -SkipLast 1
    if (-not $results[-1]) { $failed++ }
  }
} finally {
  Stop-Process $p.Id -ErrorAction SilentlyContinue
  # The .exe starts node.exe as a child: stop the portable app's own processes too.
  if ($App) { Get-Process 'File Organizer' -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$App*" } | Stop-Process -Force }
  if ($App) { Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$App*" } | Stop-Process -Force }
}
if ($failed) { "$failed run(s) FAILED"; exit 1 } else { 'All runs passed.' }
