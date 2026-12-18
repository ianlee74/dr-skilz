# Repairs Windows file associations left by Dr Skilz 0.3.9 and earlier.
#
# Those installers registered their Markdown and text types under the ProgIds
# "Markdown Document" and "Text Document", the same names Markus uses. Dr Skilz
# installs per user (HKCU) and Markus per machine (HKLM), and HKCU wins, so the
# shared ProgId started opening Dr Skilz and Markus vanished from "Open with".
#
# This script, for the current user only:
#   1. removes Dr Skilz's per-user copies of those two ProgIds, so they fall
#      back to whichever per-machine app owns them (Markus);
#   2. registers Dr Skilz under its own ProgIds (DrSkilz.Markdown, DrSkilz.Text)
#      and lists them in "Open with" for each extension, without making it the
#      default;
#   3. adds an "Open with Dr Skilz" item to the right-click menu.
#
# Run it from a normal (not elevated) PowerShell window.

$ErrorActionPreference = 'Stop'

$exe = Join-Path $env:LOCALAPPDATA 'Programs\Dr Skilz\Dr Skilz.exe'
if (-not (Test-Path $exe)) { throw "Dr Skilz not found at $exe" }

$classes = 'HKCU:\Software\Classes'
$types = @(
  @{ ProgId = 'DrSkilz.Markdown'; Old = 'Markdown Document'; Desc = 'Markdown Document'; Exts = '.md', '.markdown', '.mdown', '.mkd', '.mdx' },
  @{ ProgId = 'DrSkilz.Text';     Old = 'Text Document';     Desc = 'Text Document';     Exts = @('.txt') }
)

function Set-Default($path, $value) {
  if (-not (Test-Path -LiteralPath $path)) { New-Item -Path $path -Force | Out-Null }
  Set-Item -LiteralPath $path -Value $value
}

foreach ($t in $types) {
  # 1. Drop the colliding per-user ProgId, but only if it points at Dr Skilz.
  $oldKey = "$classes\$($t.Old)"
  $cmd = (Get-ItemProperty -LiteralPath "$oldKey\shell\open\command" -ErrorAction SilentlyContinue).'(default)'
  if ($cmd -like '*Dr Skilz.exe*') {
    Remove-Item -LiteralPath $oldKey -Recurse -Force
    Write-Host "Removed per-user '$($t.Old)' (pointed at Dr Skilz)"
  }

  # 2. Dr Skilz's own ProgId.
  $key = "$classes\$($t.ProgId)"
  Set-Default $key $t.Desc
  Set-Default "$key\DefaultIcon" "`"$exe`",0"
  Set-Default "$key\shell\open" 'Open with Dr Skilz'
  Set-Default "$key\shell\open\command" "`"$exe`" `"%1`""

  foreach ($ext in $t.Exts) {
    $owp = "$classes\$ext\OpenWithProgids"
    if (-not (Test-Path -LiteralPath $owp)) { New-Item -Path $owp -Force | Out-Null }
    New-ItemProperty -LiteralPath $owp -Name $t.ProgId -PropertyType None -Value ([byte[]]@()) -Force | Out-Null
    # The old installer also listed the colliding ProgId here and set it as the
    # per-user default for the extension; both now resolve to Markus, so leave them.

    # 3. Right-click verb.
    $verb = "$classes\SystemFileAssociations\$ext\shell\OpenWithDrSkilz"
    Set-Default $verb 'Open with Dr Skilz'
    New-ItemProperty -LiteralPath $verb -Name Icon -Value "`"$exe`",0" -Force | Out-Null
    Set-Default "$verb\command" "`"$exe`" `"%1`""
  }
}

# Tell Explorer the associations changed.
Add-Type -Namespace Win32 -Name Shell -MemberDefinition '[DllImport("shell32.dll")] public static extern void SHChangeNotify(int e, int f, System.IntPtr a, System.IntPtr b);'
[Win32.Shell]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)

Write-Host 'Done. Markus is the default again; Dr Skilz is under Open with and the right-click menu.'
