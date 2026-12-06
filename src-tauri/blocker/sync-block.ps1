# JARVIS blocker: keeps the Windows hosts file in line with JARVIS's request.
#
# Installed by install-blocker.ps1 into %ProgramData%\JARVIS\blocker (only
# SYSTEM/Administrators can change it) and run every minute as SYSTEM by the
# "JARVIS Blocker" scheduled task.
#
# The request file holds just "on" or "off" (written by the JARVIS app, which
# runs without admin rights). The domain list lives only here, so the request
# file can turn blocking on or off but can never block or redirect anything
# else.
#
# Parameters exist for testing against temporary files; the scheduled task
# passes none.

param(
  [string]$HostsPath   = "$env:SystemRoot\System32\drivers\etc\hosts",
  [string]$RequestPath = "$env:ProgramData\JARVIS\blocker-request\request.txt",
  [switch]$NoFlush
)

$ErrorActionPreference = 'Stop'

$Start = '# >>> JARVIS blocker: managed by JARVIS, do not edit >>>'
$End   = '# <<< JARVIS blocker <<<'

$Domains = @(
  'instagram.com', 'www.instagram.com', 'i.instagram.com', 'l.instagram.com',
  'help.instagram.com', 'about.instagram.com', 'graph.instagram.com',
  'youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com',
  'youtu.be', 'www.youtu.be', 'youtubei.googleapis.com',
  'youtube-nocookie.com', 'www.youtube-nocookie.com'
)

$want = $false
if (Test-Path -LiteralPath $RequestPath) {
  $raw = Get-Content -LiteralPath $RequestPath -Raw -ErrorAction SilentlyContinue
  if ($raw) { $want = $raw.Trim().ToLowerInvariant() -eq 'on' }
}

$current = ''
if (Test-Path -LiteralPath $HostsPath) { $current = [IO.File]::ReadAllText($HostsPath) }

# Drop any existing JARVIS section, then add a fresh one when blocking.
$section = '(?ms)^' + [regex]::Escape($Start) + '.*?^' + [regex]::Escape($End) + '[ \t]*(\r?\n)?'
$next = [regex]::Replace($current, $section, '')

if ($want) {
  if ($next.Length -gt 0 -and -not $next.EndsWith("`n")) { $next += "`r`n" }
  $lines = @($Start)
  foreach ($d in $Domains) { $lines += "0.0.0.0 $d"; $lines += ":: $d" }
  $lines += $End
  $next += ($lines -join "`r`n") + "`r`n"
}

if ($next -ne $current) {
  [IO.File]::WriteAllText($HostsPath, $next, (New-Object Text.UTF8Encoding $false))
  if (-not $NoFlush) { ipconfig /flushdns | Out-Null }
}
