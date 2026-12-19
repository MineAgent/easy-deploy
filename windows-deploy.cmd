@echo off
setlocal EnableExtensions

rem Platform bootstrap for MineAgent. It runs deploy.js with a suitable Node.js
rem and downloads Node.js 24 into runtime\node-24 when no usable Node is found.

set "ROOT=%~dp0"
set "NODE_VERSION=24.24.0"
set "RUNTIME_DIR=%ROOT%runtime\node-24"
set "LOCAL_NODE=%RUNTIME_DIR%\node.exe"
set "NODE_CHECK=process.exit(Number(process.versions.node.split('.')[0]) >= 20 ? 0 : 1)"
set "NODE_BIN="
set "NODE_SOURCE="
set "WORK="

if exist "%ROOT%deploy.js" goto :find_node
echo deploy.js was not found next to windows-deploy.cmd
endlocal & exit /b 1

:find_node
if not exist "%LOCAL_NODE%" goto :check_system
"%LOCAL_NODE%" -e "%NODE_CHECK%" >nul 2>nul
if not errorlevel 1 goto :use_local

:check_system
if defined MINEAGENT_FORCE_LOCAL_RUNTIMES goto :download
set "SYS_NODE="
for /f "delims=" %%P in ('where node 2^>nul') do if not defined SYS_NODE set "SYS_NODE=%%P"
if not defined SYS_NODE goto :download
"%SYS_NODE%" -e "%NODE_CHECK%" >nul 2>nul
if errorlevel 1 goto :download
set "NODE_BIN=%SYS_NODE%"
set "NODE_SOURCE=system PATH"
goto :run

:use_local
set "NODE_BIN=%LOCAL_NODE%"
set "NODE_SOURCE=project runtime\node-24"
goto :run

:download
echo No suitable Node.js (20 or newer) found. Downloading Node.js v%NODE_VERSION% ...
where powershell >nul 2>nul
if errorlevel 1 goto :no_powershell

set "ARCH=%PROCESSOR_ARCHITECTURE%"
if defined PROCESSOR_ARCHITEW6432 set "ARCH=%PROCESSOR_ARCHITEW6432%"
if /i "%ARCH%"=="AMD64" goto :arch_x64
if /i "%ARCH%"=="ARM64" goto :arch_arm64
echo Unsupported CPU architecture: %ARCH%
goto :fail

:arch_x64
set "NODE_ARCH=x64"
set "NODE_FILE=node-v%NODE_VERSION%-win-x64.zip"
set "NODE_SHA256=97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc"
goto :arch_ready

:arch_arm64
set "NODE_ARCH=arm64"
set "NODE_FILE=node-v%NODE_VERSION%-win-arm64.zip"
set "NODE_SHA256=e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f"
goto :arch_ready

:arch_ready
if not exist "%ROOT%temp" mkdir "%ROOT%temp" >nul 2>nul
set "WORK=%ROOT%temp\node-install-%RANDOM%-%RANDOM%"
mkdir "%WORK%" >nul 2>nul
if not exist "%WORK%" goto :fail
set "NODE_URL=https://nodejs.org/dist/v%NODE_VERSION%/%NODE_FILE%"
set "NODE_ARCHIVE=%WORK%\%NODE_FILE%"
set "NODE_EXTRACT=%WORK%\extract"

rem Use .NET SHA-256 because Get-FileHash can be unavailable when Windows PowerShell inherits PowerShell 7's PSModulePath.
rem Windows PowerShell 5.1 must use its own modules instead of the PowerShell 7 module paths inherited from pwsh.
set "PSModulePath=%SystemRoot%\System32\WindowsPowerShell\v1.0\Modules"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; try { [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -UseBasicParsing -Uri $env:NODE_URL -OutFile $env:NODE_ARCHIVE; $sha=[Security.Cryptography.SHA256]::Create(); $fs=[IO.File]::OpenRead($env:NODE_ARCHIVE); try { $actual=([BitConverter]::ToString($sha.ComputeHash($fs))).Replace('-','').ToLowerInvariant() } finally { $fs.Dispose(); $sha.Dispose() }; if ($actual -ne $env:NODE_SHA256.ToLowerInvariant()) { throw 'SHA-256 mismatch' }; New-Item -ItemType Directory -Force -Path $env:NODE_EXTRACT | Out-Null; Expand-Archive -LiteralPath $env:NODE_ARCHIVE -DestinationPath $env:NODE_EXTRACT -Force } catch { Write-Error $_; exit 1 }"
if errorlevel 1 goto :fail

set "STAGED_DIR=%NODE_EXTRACT%\node-v%NODE_VERSION%-win-%NODE_ARCH%"
set "STAGED_NODE=%STAGED_DIR%\node.exe"
if not exist "%STAGED_NODE%" goto :fail
"%STAGED_NODE%" -e "%NODE_CHECK%" >nul 2>nul
if errorlevel 1 goto :fail

if not exist "%ROOT%runtime" mkdir "%ROOT%runtime" >nul 2>nul
if exist "%RUNTIME_DIR%" rmdir /s /q "%RUNTIME_DIR%" >nul 2>nul
move /Y "%STAGED_DIR%" "%RUNTIME_DIR%" >nul
if errorlevel 1 goto :fail
if not exist "%LOCAL_NODE%" goto :fail

set "NODE_BIN=%LOCAL_NODE%"
set "NODE_SOURCE=project runtime\node-24 (downloaded)"
if exist "%WORK%" rmdir /s /q "%WORK%" >nul 2>nul
goto :run

:no_powershell
echo Windows PowerShell is required to download Node.js automatically.
goto :fail

:run
echo Using Node.js from %NODE_BIN%
"%NODE_BIN%" -v
"%NODE_BIN%" "%ROOT%deploy.js" %*
set "EXITCODE=%ERRORLEVEL%"
endlocal & exit /b %EXITCODE%

:fail
echo Failed to prepare Node.js v%NODE_VERSION%. Check your network connection, or install Node.js 20 or newer manually and run this script again.
if defined WORK if exist "%WORK%" rmdir /s /q "%WORK%" >nul 2>nul
endlocal & exit /b 1
