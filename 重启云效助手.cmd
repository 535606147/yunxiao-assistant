@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"

set "PID_FILE=%~dp0runtime\private\server.pid"
set "POWERSHELL_EXE=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"

if exist "%PID_FILE%" (
  set /p TARGET_PID=<"%PID_FILE%"
  if not "!TARGET_PID!"=="" (
    "%POWERSHELL_EXE%" -NoProfile -Command "$proc=Get-CimInstance Win32_Process -Filter 'ProcessId=!TARGET_PID!' -ErrorAction SilentlyContinue; if(-not $proc){exit 2}; if($proc.Name -ne 'node.exe' -or $proc.CommandLine -notlike '*scripts/start-local.mjs*'){exit 3}; Stop-Process -Id !TARGET_PID! -Force"
    if errorlevel 3 (
      echo [WARN] The saved PID does not belong to Yunxiao Assistant. Restart stopped for safety.
      pause
      exit /b 1
    )
  )
  del /f /q "%PID_FILE%" >nul 2>nul
)

start "" wscript.exe "%~dp0start-hidden.vbs"
exit /b 0
