Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(WScript.ScriptFullName)
launcher = fso.BuildPath(root, "start-local.cmd")
shell.Run Chr(34) & launcher & Chr(34), 0, False
trayLauncher = fso.BuildPath(root, "start-tray.vbs")
If fso.FileExists(trayLauncher) Then
  shell.Run Chr(34) & trayLauncher & Chr(34), 0, False
End If
