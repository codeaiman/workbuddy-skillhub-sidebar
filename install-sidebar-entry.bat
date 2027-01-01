@echo off
setlocal
rem Install / reinstall the SkillHub sidebar entry into WorkBuddy.
rem Usage: double-click, or run from cmd:  install-sidebar-entry.bat
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
echo.
pause
