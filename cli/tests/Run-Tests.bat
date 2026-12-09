@echo off
rem Ferret self-test. Double-click to run. Runs on Windows PowerShell 5.1,
rem and on PowerShell 7 too if it is installed.
title Ferret self-test
cd /d "%~dp0"
echo.
echo  === Windows PowerShell 5.1 ===
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Test-Ferret.ps1" -ResultFile "%~dp0Test-Ferret-results-ps51.txt"
set "R51=%ERRORLEVEL%"
set "R7=skipped (PowerShell 7 not installed)"
where pwsh >nul 2>nul
if %ERRORLEVEL%==0 (
  echo.
  echo  === PowerShell 7 ===
  pwsh -NoProfile -ExecutionPolicy Bypass -File "%~dp0Test-Ferret.ps1" -ResultFile "%~dp0Test-Ferret-results-ps7.txt"
  call set "R7=%%ERRORLEVEL%% failures"
)
echo.
echo  ------------------------------------------------------------
echo   PowerShell 5.1 : %R51% failures
echo   PowerShell 7   : %R7%
echo   Logs: Test-Ferret-results-*.txt in this folder
echo  ------------------------------------------------------------
echo.
pause
