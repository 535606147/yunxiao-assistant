@echo off
setlocal
cd /d "%~dp0"
title Yunxiao Assistant

where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js 20.6 or newer is required.
  pause
  exit /b 1
)

where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo npm.cmd was not found. Reinstall Node.js with npm enabled.
  pause
  exit /b 1
)

if /I "%~1"=="--check" (
  if not exist "node_modules\" (
    echo Local dependencies are not installed.
    exit /b 2
  )
  echo Yunxiao Assistant local launcher is ready.
  exit /b 0
)

if not exist "node_modules\" (
  echo Installing local dependencies for the first run...
  call npm.cmd ci
  if errorlevel 1 (
    echo Dependency installation failed.
    pause
    exit /b 1
  )
)

set "run_script=start"
if /I "%~1"=="--watch" set "run_script=dev"
if exist ".env.local" set "run_script=%run_script%:env"

call npm.cmd run %run_script%
set "exit_code=%errorlevel%"
if not "%exit_code%"=="0" (
  echo Yunxiao Assistant stopped with exit code %exit_code%.
  pause
)
exit /b %exit_code%
