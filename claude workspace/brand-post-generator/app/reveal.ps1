# Show in Explorer: opens the folder of $env:BPS_REVEAL with that file highlighted, and brings the Explorer window to the front
# (started from the background, Windows otherwise leaves it behind the other windows).
Add-Type -Namespace W -Name S -MemberDefinition @'
[DllImport("shell32.dll", CharSet = CharSet.Unicode)] public static extern int SHParseDisplayName(string n, IntPtr b, out IntPtr pidl, uint a, out uint o);
[DllImport("shell32.dll")] public static extern int SHOpenFolderAndSelectItems(IntPtr dir, uint n, IntPtr[] items, uint flags);
[DllImport("ole32.dll")] public static extern void CoTaskMemFree(IntPtr p);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint f);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
'@
$dir = Split-Path $env:BPS_REVEAL -Parent; $sh = New-Object -ComObject Shell.Application
# Explorer can leave a closed window behind, invisible; Windows then reuses it and nothing appears. Close such ghosts first.
foreach ($w in @($sh.Windows())) {
  $at = try { $w.Document.Folder.Self.Path } catch { $null }
  if ($at -eq $dir -and -not [W.S]::IsWindowVisible([IntPtr]$w.HWND)) { try { $w.Quit() } catch {} }
}
$p = $env:BPS_REVEAL; [uint32]$o = 0; [IntPtr]$d = 0; [IntPtr]$f = 0
if ([W.S]::SHParseDisplayName((Split-Path $p -Parent), [IntPtr]::Zero, [ref]$d, 0, [ref]$o) -ne 0) { exit 2 }
if ([W.S]::SHParseDisplayName($p, [IntPtr]::Zero, [ref]$f, 0, [ref]$o) -ne 0) { exit 3 }
$r = [W.S]::SHOpenFolderAndSelectItems($d, 1, @($f), 0)
[W.S]::CoTaskMemFree($d); [W.S]::CoTaskMemFree($f)
if ($r -ne 0) { exit 1 }
# The window can take a moment to appear: find the Explorer window showing this folder, then raise it.
for ($i = 0; $i -lt 60; $i++) {
  foreach ($w in $sh.Windows()) {
    $at = try { $w.Document.Folder.Self.Path } catch { $null } # a window still loading has no folder yet
    if ($at -ne $dir) { continue }
    $h = [IntPtr]$w.HWND
    if (-not [W.S]::IsWindowVisible($h)) { if ($i -lt 20) { continue }; [void][W.S]::ShowWindow($h, 5) } # still loading; a ghost that wouldn't close is shown instead
    if ([W.S]::IsIconic($h)) { [void][W.S]::ShowWindow($h, 9) }
    foreach ($z in -1, -2) { [void][W.S]::SetWindowPos($h, [IntPtr]$z, 0, 0, 0, 0, 0x13) } # always-on-top on, then off: lands above every window even when Windows refuses the focus below
    for ($k = 0; $k -lt 4; $k++) {
      [W.S]::mouse_event(0, 0, 0, 0, [UIntPtr]::Zero) # an empty input event: Windows only lets the last process with input raise a window
      [void][W.S]::SetForegroundWindow($h); Start-Sleep -Milliseconds 80
      if ([W.S]::GetForegroundWindow() -eq $h) { exit 0 }
    }
    exit 0
  }
  Start-Sleep -Milliseconds 50
}
exit 0
