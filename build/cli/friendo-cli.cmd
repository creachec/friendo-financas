@echo off
setlocal
chcp 65001 >nul 2>nul
set "NODE_NO_WARNINGS=1"
set "SCRIPT_DIR=%~dp0"
set "APP_EXE=%SCRIPT_DIR%..\..\Friendo Finanças.exe"
set "CLI_JS=%SCRIPT_DIR%cli.cjs"
if not exist "%APP_EXE%" (
  for %%F in ("%SCRIPT_DIR%..\..\*.exe") do (
    if /I not "%%~nxF"=="Uninstall Friendo Finanças.exe" (
      set "APP_EXE=%%~fF"
      goto :found_exe
    )
  )
)
:found_exe
if exist "%APP_EXE%" (
  set "ELECTRON_RUN_AS_NODE=1"
  "%APP_EXE%" "%CLI_JS%" %*
  exit /b %ERRORLEVEL%
)
where node >nul 2>nul
if %ERRORLEVEL%==0 (
  node "%CLI_JS%" %*
  exit /b %ERRORLEVEL%
)
echo [Friendo Financas] Executavel do aplicativo nao encontrado. Reinstale o Friendo Financas. 1>&2
exit /b 1
