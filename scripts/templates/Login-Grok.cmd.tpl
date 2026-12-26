@echo off
chcp 65001 >nul
title Grok Build Login
set "GROK_HOME={{GROK_HOME_WIN}}"
echo ============================================================
echo  Grok (xAI Build) CLI Login
echo  Needs network access to auth.x.ai.
echo  If direct connection fails and you have a local HTTP proxy:
echo    set HTTPS_PROXY=http://127.0.0.1:7897
echo    set HTTP_PROXY=http://127.0.0.1:7897
echo ============================================================
echo.
"{{GROK_EXE_WIN}}" login
echo.
pause
