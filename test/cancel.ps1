# "Show each file" stops with the plan; Cancel must leave everything exactly as it was:
# no files moved or copied, the sorted-files folder (made for this run) gone, the last sort's Undo kept.
#   powershell -File test\cancel.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
$src = Join-Path $root 'test\fixture-src'
$dest = Join-Path $root 'test\fixture-dest'
$base = 'http://127.0.0.1:4317'
$env:NO_BROWSER = '1'
# Stop if File Organizer is already running on port 4317: that copy would be tested instead of this one.
if (Get-NetTCPConnection -LocalPort 4317 -State Listen -ErrorAction SilentlyContinue) { throw 'File Organizer is already running on port 4317. Close it first.' }

if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
node test/make-fixture.js | Out-Null
$p = Start-Process node -ArgumentList 'server.js' -PassThru -WindowStyle Hidden
Start-Sleep 2
try {
  $tok = [regex]::Match((Invoke-WebRequest "$base/" -UseBasicParsing).Content, 'content="([0-9a-f]{32})"').Groups[1].Value
  $h = @{ 'X-Token' = $tok }
  # An earlier sort (copied, so the fixture stays put) whose Undo must survive the cancelled plan.
  $earlier = Join-Path $root 'test\fixture-earlier'
  if (Test-Path $earlier) { Remove-Item -Recurse -Force $earlier }
  $body = @{ source = $src; dest = $earlier; speed = 'fast'; mode = 'copy'; layout = 'type' } | ConvertTo-Json
  Invoke-RestMethod -Method Post "$base/api/start" -Headers $h -ContentType 'application/json' -Body $body | Out-Null
  do { Start-Sleep -Milliseconds 200; $s = Invoke-RestMethod "$base/api/status" } while ($s.state -eq 'running')
  $before = $s.canUndo
  $body = @{ source = $src; dest = $dest; speed = 'watch'; mode = 'move'; layout = 'place-year' } | ConvertTo-Json
  Invoke-RestMethod -Method Post "$base/api/start" -Headers $h -ContentType 'application/json' -Body $body | Out-Null
  do { Start-Sleep -Milliseconds 200; $s = Invoke-RestMethod "$base/api/status" } while ($s.state -eq 'running')
  "waiting: state=$($s.state) found=$($s.counts.found) moved=$($s.counts.moved)"
  $u = Invoke-RestMethod -Method Post "$base/api/undo" -Headers $h -ContentType 'application/json' -Body '{}'
  "undo while waiting: $($u.error)"
  Invoke-RestMethod -Method Post "$base/api/go" -Headers $h -ContentType 'application/json' -Body '{"start":false}' | Out-Null
  Start-Sleep -Milliseconds 500
  $s = Invoke-RestMethod "$base/api/status"
  "after cancel: state=$($s.state) dest exists=$(Test-Path $dest) canUndo before/after=$before/$($s.canUndo)"
  node test/verify.js $src $dest --after-undo
  $ok = $LASTEXITCODE -eq 0 -and $s.state -eq 'idle' -and -not (Test-Path $dest) -and $before -and $s.canUndo
  # Undo now still means the earlier sort: its copies are removed.
  Invoke-RestMethod -Method Post "$base/api/undo" -Headers $h -ContentType 'application/json' -Body '{}' | Out-Null
  do { Start-Sleep -Milliseconds 200; $s = Invoke-RestMethod "$base/api/status" } while ($s.state -eq 'undoing')
  node test/verify.js $src $earlier --after-undo | ForEach-Object { "earlier sort undone: $_" }
  $ok = $ok -and $LASTEXITCODE -eq 0
  Remove-Item -Recurse -Force $earlier
} finally { Stop-Process $p.Id }
if (-not $ok) { 'CANCEL CHECK FAILED'; exit 1 } else { 'Cancel check passed.' }
