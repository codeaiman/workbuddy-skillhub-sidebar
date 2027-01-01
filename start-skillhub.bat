@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

set "PY="
where python >nul 2>nul && set "PY=python"
if not defined PY (
  for /d %%D in ("%USERPROFILE%\.workbuddy\binaries\python\versions\*") do (
    if exist "%%~fD\python.exe" set "PY=%%~fD\python.exe"
  )
)
if not defined PY (
  echo Python 3 not found. Please install Python or run inside WorkBuddy environment.
  pause
  exit /b 1
)

echo Starting SkillHub search desk with %PY% ...
"%PY%" -u "%~dp0server.py" %*
if errorlevel 1 pause
