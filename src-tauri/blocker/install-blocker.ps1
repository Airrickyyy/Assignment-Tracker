# JARVIS blocker setup. Run once, elevated (the app asks Windows for admin
# approval). Copies sync-block.ps1 to an admin-only folder, makes a folder the
# app can write its on/off request to, and registers a SYSTEM scheduled task
# that applies the request every minute.

$ErrorActionPreference = 'Stop'

$TaskName = 'JARVIS Blocker'
$Root     = Join-Path $env:ProgramData 'JARVIS'
$Bin      = Join-Path $Root 'blocker'
$ReqDir   = Join-Path $Root 'blocker-request'
$Script   = Join-Path $Bin 'sync-block.ps1'
$Request  = Join-Path $ReqDir 'request.txt'

# Well-known SIDs, so this works on any Windows language.
$System = '*S-1-5-18'
$Admins = '*S-1-5-32-544'
$Users  = '*S-1-5-32-545'

New-Item -ItemType Directory -Force -Path $Bin, $ReqDir | Out-Null

# Script folder: only SYSTEM and Administrators can change what the task runs.
icacls $Bin /inheritance:r /grant:r "${System}:(OI)(CI)F" "${Admins}:(OI)(CI)F" "${Users}:(OI)(CI)RX" | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'sync-block.ps1') -Destination $Script -Force
icacls $Script /reset | Out-Null

# Request folder: the app (a normal user) writes "on" / "off" here.
icacls $ReqDir /inheritance:r /grant:r "${System}:(OI)(CI)F" "${Admins}:(OI)(CI)F" "${Users}:(OI)(CI)M" | Out-Null
if (-not (Test-Path -LiteralPath $Request)) { Set-Content -LiteralPath $Request -Value 'off' -Encoding ASCII }

$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Script`""
$triggers = @(
  (New-ScheduledTaskTrigger -AtStartup),
  (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 1))
)
$principal = New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew -StartWhenAvailable

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $triggers -Principal $principal `
  -Settings $settings -Description 'Applies JARVIS Instagram/YouTube blocking to the hosts file.' -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName
exit 0
