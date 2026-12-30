@echo off
rem Starts Lactic's MCP server for Claude on Windows. The plugin runs "scripts/lactic-mcp", and
rem Windows picks this .cmd for that name; Macs and Linux run the file without an ending.
rem It does the same job: find where Lactic is installed and start "lactic --mcp", which passes
rem Claude's requests to the Lactic app on this computer over 127.0.0.1. Lactic first, then a
rem Lactic installed in a folder of the rider's choice (the installer notes it in the registry),
rem then Lactic Preview.

if exist "%LOCALAPPDATA%\Lactic\lactic.exe" (
  "%LOCALAPPDATA%\Lactic\lactic.exe" --mcp
  exit /b
)
for /f "tokens=2,*" %%a in ('%SystemRoot%\System32\reg.exe query "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Lactic" /v InstallLocation 2^>nul') do (
  if exist "%%~b\lactic.exe" (
    "%%~b\lactic.exe" --mcp
    exit /b
  )
)
if exist "%LOCALAPPDATA%\Lactic Preview\lactic.exe" (
  "%LOCALAPPDATA%\Lactic Preview\lactic.exe" --mcp
  exit /b
)

echo Lactic isn't installed. Download it free from https://lactic.fit, open it once, then restart Claude. 1>&2
exit /b 1
