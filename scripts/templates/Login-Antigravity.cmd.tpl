@echo off
chcp 65001 >nul
title Antigravity (agy) Login
echo ============================================================
echo  Antigravity (Google) CLI Login
echo  Needs network access to Google OAuth.
echo  If direct connection fails and you have a local HTTP proxy:
echo    set HTTPS_PROXY=http://127.0.0.1:7897
echo    "{{ANTIGRAVITY_AGY_EXE_WIN}}" login --no-browser
echo ============================================================
echo.
"{{ANTIGRAVITY_AGY_EXE_WIN}}" login
echo.
echo Checking status...
"{{ANTIGRAVITY_AGY_EXE_WIN}}" login --status
echo.
pause
