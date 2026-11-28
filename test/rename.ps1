# Renaming a sorted folder from its card: bad names are refused, the folder and the list of changes
# get the new name, and Undo still puts every file back.
#   powershell -File test\rename.ps1 [-Mode move|copy]
param([string]$Mode = 'move')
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
$ok = $true
function Check($what, $cond) { "{0,-46} {1}" -f $what, $(if ($cond) { 'ok' } else { 'FAILED' }); if (-not $cond) { $script:ok = $false } }
try {
  $tok = [regex]::Match((Invoke-WebRequest "$base/" -UseBasicParsing).Content, 'content="([0-9a-f]{32})"').Groups[1].Value
  $h = @{ 'X-Token' = $tok }
  $post = { param($url, $body) Invoke-RestMethod -Method Post "$base$url" -Headers $h -ContentType 'application/json' -Body ($body | ConvertTo-Json) }
  & $post '/api/start' @{ source = $src; dest = $dest; speed = 'fast'; mode = $Mode; layout = 'type' } | Out-Null
  do { Start-Sleep -Milliseconds 200; $s = Invoke-RestMethod "$base/api/status" } while ($s.state -eq 'running')

  $photos = @(Get-ChildItem (Join-Path $dest 'Images\Photos') -File).Count
  Check 'refuses a name with a slash' (-not (& $post '/api/rename' @{ key = 'Images\Photos'; name = 'a/b' }).ok)
  Check 'refuses a Windows device name (CON)' (-not (& $post '/api/rename' @{ key = 'Images\Photos'; name = 'CON' }).ok)
  Check 'refuses a name already used (Screenshots)' (-not (& $post '/api/rename' @{ key = 'Images\Photos'; name = 'Screenshots' }).ok)
  Check 'refuses a folder outside the sort' (-not (& $post '/api/rename' @{ key = '..\..'; name = 'x' }).ok)
  Check 'renames Images\Photos to "Family photos"' ((& $post '/api/rename' @{ key = 'Images\Photos'; name = 'Family photos' }).ok)
  Check 'files are in the renamed folder' (@(Get-ChildItem (Join-Path $dest 'Images\Family photos') -File).Count -eq $photos -and -not (Test-Path (Join-Path $dest 'Images\Photos')))
  Check 'list of changes uses the new name' ((Invoke-WebRequest "$base/api/report" -UseBasicParsing).Content -like '*Images\Family photos\*')
  Check 'a change of capitals only is allowed' ((& $post '/api/rename' @{ key = 'Images\Family photos'; name = 'Family Photos' }).ok)

  & $post '/api/undo' @{} | Out-Null
  do { Start-Sleep -Milliseconds 200; $s = Invoke-RestMethod "$base/api/status" } while ($s.state -eq 'undoing')
  Check 'renaming is refused once undone' (-not (& $post '/api/rename' @{ key = 'Images\Family Photos'; name = 'x' }).ok)
  node test/verify.js $src $dest --after-undo | ForEach-Object { Check "undo after renaming ($Mode): $_" ($_ -eq 'PASS') }
} finally { Stop-Process $p.Id }
if (-not $ok) { 'RENAME CHECK FAILED'; exit 1 } else { 'Rename check passed.' }
