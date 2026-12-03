Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(WScript.ScriptFullName)
psExe = shell.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\WindowsPowerShell\v1.0\powershell.exe"
trayScript = fso.BuildPath(root, "tray.ps1")
If fso.FileExists(trayScript) Then
  shell.Run Chr(34) & psExe & Chr(34) & " -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -STA -File " & Chr(34) & trayScript & Chr(34), 0, False
End If
