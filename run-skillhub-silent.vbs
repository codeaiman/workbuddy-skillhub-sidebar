' Run the SkillHub local search desk (127.0.0.1:18760) with no console window.
' Used by the SkillHubDesk logon scheduled task / Startup shortcut.
Option Explicit
Dim sh, fso, here, py, i, versions, v
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
here = fso.GetParentFolderName(WScript.ScriptFullName)

py = sh.ExpandEnvironmentStrings("%USERPROFILE%") & "\.workbuddy\binaries\python\versions\3.13.12\pythonw.exe"
If Not fso.FileExists(py) Then
  py = ""
  versions = sh.ExpandEnvironmentStrings("%USERPROFILE%") & "\.workbuddy\binaries\python\versions"
  If fso.FolderExists(versions) Then
    For Each v In fso.GetFolder(versions).SubFolders
      If fso.FileExists(v.Path & "\pythonw.exe") Then py = v.Path & "\pythonw.exe"
    Next
  End If
End If

' Fallback to any pythonw on PATH
If py = "" Then py = "pythonw.exe"

sh.CurrentDirectory = here
sh.Run """" & py & """ -u server.py --no-browser --port 18760", 0, False
