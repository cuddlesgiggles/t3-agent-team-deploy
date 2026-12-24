@echo off
chcp 65001 >nul
title Doubao CLI Login (Auto-Refresh QR)
:retry
cls
echo ============================================================
echo  Doubao CLI Login
echo  Scan with Doubao App or Feishu App ONLY (NOT WeChat).
echo  QR code expires in about 2 minutes.
echo ============================================================
echo.
"{{DOUBAO_EXE_WIN}}" login
if %errorlevel% == 0 goto done
echo.
echo QR expired or login not completed (exit code %errorlevel%).
echo Generating a FRESH QR code in 3 seconds - watch this window...
echo (Close this window anytime to stop.)
timeout /t 3 /nobreak >nul
goto retry

:done
echo.
echo Doubao login succeeded! You can close this window.
pause >nul
