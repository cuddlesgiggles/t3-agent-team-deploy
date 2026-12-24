@echo off
chcp 65001 >nul
title DevEco Code Huawei ID Login
echo Follow the prompts to sign in with HUAWEI ID for DevEco built-in models.
echo.
"{{DEVECO_EXE_WIN}}" providers login -p deveco
echo.
pause
