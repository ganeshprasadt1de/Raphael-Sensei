@echo off
title Raphael Sensei
setlocal
cd /d "%~dp0"
if not exist "settings.json" (
  copy /b "settings.default.json" "settings.json" >nul
  if errorlevel 1 goto failed
)
if not exist "runtime\temp" mkdir "runtime\temp"
set "TEMP=%CD%\runtime\temp"
set "TMP=%TEMP%"
set "npm_config_cache=%CD%\runtime\npm-cache"
set "RAYON_NUM_THREADS=3"
set "OMP_NUM_THREADS=4"
echo Raphael Sensei   ^|   Install or repair for Windows x64
echo.
echo   1   Both modes    14.74 GB   [recommended]
echo   2   Quality only  13.29 GB
echo   3   Fast only     2.22 GB
echo.
echo Totals include models and reviewer files. Setup checks existing files first.
echo Supported NVIDIA systems can add 656.13 MB for Quality.
echo Reserve 3 GB for the runtime, packages and setup files.
set "RAPHAEL_REUSE=%~1"
choice /C 123 /N /M "Choose 1, 2 or 3: "
set "PICK=%ERRORLEVEL%"
set "MODE=both"
if "%PICK%"=="2" set "MODE=quality"
if "%PICK%"=="3" set "MODE=fast"
if "%PICK%"=="255" goto failed
set "NVER=v24.24.0"
set "RT=%CD%\runtime\node-%NVER%-win-x64"
set "PATH=%RT%;%PATH%"
if exist "%RT%\node.exe" if exist "%RT%\node_modules\npm\bin\npm-cli.js" (
  "%RT%\node.exe" -e "if(process.version!=='v24.24.0')process.exit(1)"
  if not errorlevel 1 goto modules
)
echo Checking previous releases for Node.js.
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File lib\recover.ps1
if exist "%RT%\node.exe" if exist "%RT%\node_modules\npm\bin\npm-cli.js" if not errorlevel 1 goto modules
if exist "runtime\node.zip" (
  powershell.exe -NoProfile -NonInteractive -Command "if ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes('runtime\node.zip'))).Replace('-','') -ne '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc') {exit 1}"
  if not errorlevel 1 goto unpack
)
echo Fetching the portable Node.js runtime from nodejs.org
curl.exe -q -fL --retry 4 --proto "=https" --proto-redir "=https" -o "runtime\node.zip" "https://nodejs.org/dist/%NVER%/node-%NVER%-win-x64.zip"
if errorlevel 1 goto failed
powershell.exe -NoProfile -NonInteractive -Command "if ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes('runtime\node.zip'))).Replace('-','') -ne '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc') {exit 1}"
if errorlevel 1 goto failed
:unpack
tar.exe -xf "runtime\node.zip" -C "runtime"
if errorlevel 1 goto failed
del "runtime\node.zip"
:modules
"%RT%\node.exe" lib/packages.mjs
if not errorlevel 1 goto models
"%RT%\node.exe" lib/recover.mjs packages
if errorlevel 1 goto failed
if exist node_modules if exist node_modules\adm-zip (
  "%RT%\node.exe" lib/packages.mjs
  if not errorlevel 1 goto models
)
echo Installing the packages listed in package-lock.json
"%RT%\node.exe" "%RT%\node_modules\npm\bin\npm-cli.js" ci --prefer-offline --ignore-scripts --include=optional --no-fund --no-audit --no-update-notifier
if errorlevel 1 goto failed
"%RT%\node.exe" lib/packages.mjs
if errorlevel 1 goto failed
:models
"%RT%\node.exe" setup.mjs %MODE%
if errorlevel 1 goto failed
call Build.cmd
if errorlevel 1 (
  echo Desktop build failed. Check .NET Framework 4.8 and run Build.cmd again.
  echo You can still open 02_Library.cmd.
  pause
  exit /b 1
)
echo Setup complete. Open Raphael-Sensei.exe.
pause
exit /b 0
:failed
echo Setup stopped. Check the message above. Fix it and rerun setup.
echo Use a short local folder such as C:\Raphael-Sensei with enough free space.
pause
exit /b 1

