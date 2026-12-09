@echo off
setlocal enabledelayedexpansion
title Ferret - STIG Checklist Merge
cd /d "%~dp0"

:menu
cls
echo.
echo  ============================================================
echo    FERRET - STIG CHECKLIST MERGE             (text menu)
echo  ============================================================
echo.
echo    For the point-and-click version, open Ferret.html
echo.
echo    MONTHLY WORKFLOW
echo      1. Export Opens       - build a small "work only these" CKL
echo      2. Merge re-checked   - fold the worked Opens back in
echo.
echo    FULL SCAN WORKFLOW
echo      3. Merge two CKLs     - new status wins, old comments kept
echo      4. New STIG release   - carry answers into a blank checklist
echo.
echo      5. Exit
echo.
echo    Tip: drag a .ckl from Explorer into this window to paste its path.
echo.
set "choice="
set /p choice="  Select [1-5]: "

if "%choice%"=="1" goto opens
if "%choice%"=="2" goto partial
if "%choice%"=="3" goto full
if "%choice%"=="4" goto release
if "%choice%"=="5" goto :eof
goto menu

:opens
echo.
set "src="
set /p src="  Full checklist: "
if not defined src goto menu
set src=%src:"=%
echo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Ferret-Opens.ps1" -Path "%src%"
goto done

:partial
echo.
set "oldf="
set "newf="
set /p oldf="  Last month's FULL checklist: "
if not defined oldf goto menu
set /p newf="  The worked Opens checklist: "
if not defined newf goto menu
set oldf=%oldf:"=%
set newf=%newf:"=%
echo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Ferret-Merge.ps1" -Old "%oldf%" -New "%newf%" -Partial
goto done

:full
echo.
set "oldf="
set "newf="
set /p oldf="  OLD checklist (last month): "
if not defined oldf goto menu
set /p newf="  NEW checklist (this month's scan): "
if not defined newf goto menu
set oldf=%oldf:"=%
set newf=%newf:"=%
echo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Ferret-Merge.ps1" -Old "%oldf%" -New "%newf%"
goto done

:release
echo.
set "oldf="
set "newf="
set /p oldf="  OLD checklist (previous release, completed): "
if not defined oldf goto menu
set /p newf="  NEW blank checklist (new release): "
if not defined newf goto menu
set oldf=%oldf:"=%
set newf=%newf:"=%
echo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Ferret-Merge.ps1" -Old "%oldf%" -New "%newf%" -NewRelease
goto done

:done
echo.
pause
goto menu
