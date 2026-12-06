# Removes the JARVIS blocker: deletes the scheduled task, takes the JARVIS
# section out of the hosts file and deletes its folders. Run elevated.

$ErrorActionPreference = 'Stop'

$TaskName = 'JARVIS Blocker'
$Root     = Join-Path $env:ProgramData 'JARVIS'
$Bin      = Join-Path $Root 'blocker'
$ReqDir   = Join-Path $Root 'blocker-request'

Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue

# Run the sync once with blocking off to clean the hosts file.
$off = Join-Path $env:TEMP "jarvis-blocker-off-$PID.txt"
Set-Content -LiteralPath $off -Value 'off' -Encoding ASCII
& (Join-Path $PSScriptRoot 'sync-block.ps1') -RequestPath $off
Remove-Item -LiteralPath $off -Force -ErrorAction SilentlyContinue

Remove-Item -LiteralPath $Bin, $ReqDir -Recurse -Force -ErrorAction SilentlyContinue
if ((Test-Path -LiteralPath $Root) -and -not (Get-ChildItem -LiteralPath $Root -Force)) {
  Remove-Item -LiteralPath $Root -Force
}
exit 0
