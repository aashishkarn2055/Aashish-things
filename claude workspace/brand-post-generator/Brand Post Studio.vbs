' Double-click (or the desktop shortcut) to open Brand Post Studio in Brave.
' Starts the app hidden in the background if it isn't running yet: no console window to keep open.
' Its output goes to studio.log next to this file. To stop it, run "Stop Brand Post Studio.cmd".
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
brave = "C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe"
cfg = dir & "\studio-config.json"
If fso.FileExists(cfg) Then
  If InStr(fso.OpenTextFile(cfg).ReadAll, """chrome""") > 0 Then brave = "C:\Program Files\Google\Chrome\Application\chrome.exe"
End If

If sh.Run("curl -s -o nul http://localhost:4401/api/brands", 0, True) <> 0 Then
  sh.CurrentDirectory = dir
  sh.Run "cmd /c node app\server.js >> studio.log 2>&1", 0, False
  For i = 1 To 40 ' wait up to ~10 s for it to answer
    WScript.Sleep 250
    If sh.Run("curl -s -o nul http://localhost:4401/api/brands", 0, True) = 0 Then Exit For
  Next
End If
If fso.FileExists(brave) Then sh.Run """" & brave & """ http://localhost:4401", 1, False Else sh.Run "http://localhost:4401"
