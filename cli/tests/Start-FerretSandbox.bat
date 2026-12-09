@echo off
rem Opens Ferret in Windows Sandbox: a clean, throwaway Windows with NO network,
rem like an airgapped workstation. Runs the self-test and opens Ferret.html in Edge.
rem Needs Windows 10/11 Pro or Enterprise with the "Windows Sandbox" feature on:
rem   Settings > System > Optional features > More Windows features > Windows Sandbox
setlocal
for %%I in ("%~dp0..\..") do set "ROOT=%%~fI"
set "WSB=%TEMP%\Ferret-Test.wsb"
> "%WSB%" echo ^<Configuration^>
>>"%WSB%" echo   ^<Networking^>Disable^</Networking^>
>>"%WSB%" echo   ^<ClipboardRedirection^>Enable^</ClipboardRedirection^>
>>"%WSB%" echo   ^<MappedFolders^>
>>"%WSB%" echo     ^<MappedFolder^>
>>"%WSB%" echo       ^<HostFolder^>%ROOT%^</HostFolder^>
>>"%WSB%" echo       ^<SandboxFolder^>C:\FerretSource^</SandboxFolder^>
>>"%WSB%" echo       ^<ReadOnly^>true^</ReadOnly^>
>>"%WSB%" echo     ^</MappedFolder^>
>>"%WSB%" echo   ^</MappedFolders^>
>>"%WSB%" echo   ^<LogonCommand^>
>>"%WSB%" echo     ^<Command^>cmd.exe /c robocopy C:\FerretSource C:\Ferret /E /NFL /NDL /NJH /NJS ^&amp; start "" C:\Ferret\cli\tests\Run-Tests.bat ^&amp; start "" msedge.exe C:\Ferret\Ferret.html^</Command^>
>>"%WSB%" echo   ^</LogonCommand^>
>>"%WSB%" echo ^</Configuration^>
where WindowsSandbox.exe >nul 2>nul
if errorlevel 1 (
  echo Windows Sandbox is not turned on. Turn on the "Windows Sandbox" optional feature, restart, and run this again.
  pause
  exit /b 1
)
echo Starting Windows Sandbox with %ROOT% (read-only, network off)...
start "" "%WSB%"
