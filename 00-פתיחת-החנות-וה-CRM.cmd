@echo off
rem AI-ERP: double-click this file to open the landing page, the store and the staff CRM.
rem It runs scripts\serve_local.py in this window (127.0.0.1 only) and opens the browser.
rem If the server is already running, it only opens the browser. Close the server window to stop it.
rem Optional: a port number as the first argument (default 8795).
rem cmd mangles the en dash and Hebrew of this folder in %~dp0, so the relative path comes first (as in team.cmd).
setlocal
title AI-ERP - local server
set "PORT=8795"
if not "%~1"=="" set "PORT=%~1"
set "URL=http://127.0.0.1:%PORT%/app/"
set "SERVE=scripts\serve_local.py"
if not exist "%SERVE%" set "SERVE=%~dp0scripts\serve_local.py"
echo.
echo   AI-ERP - Shon Electronics - local server
echo.
echo   Landing page : %URL%
echo   Store        : %URL%store/
echo   Staff CRM    : %URL%crm/
echo.
echo   Demo sign-in: one-click buttons on the sign-in screens
echo.
netstat -ano | findstr /r /c:"127.0.0.1:%PORT% .*LISTENING" >nul
if not errorlevel 1 (
  echo   The server is already running. Opening the browser.
  if not defined AIERP_NO_BROWSER start "" "%URL%"
  ping -n 5 127.0.0.1 >nul
  goto :eof
)
echo   Close this window to stop the server.
echo.
if not defined AIERP_NO_BROWSER start "" /min cmd /c "ping -n 3 127.0.0.1 >nul & start %URL%"
python "%SERVE%" %PORT%
if errorlevel 1 (
  echo.
  echo   The server stopped or did not start.
  echo   Check that Python is installed: python --version
  pause
)
