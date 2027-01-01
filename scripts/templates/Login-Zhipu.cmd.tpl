@echo off
chcp 65001 >nul
setlocal
title 智谱清言 登录 / 修复
echo ============================================================
echo  智谱清言桌面端 登录 / 白屏修复
echo  1. 自动清理会干扰 Electron 启动的环境变量（ELECTRON_RUN_AS_NODE / NODE_OPTIONS 等）
echo  2. 若客户端曾被启动哨兵降级为 --in-process-gpu（表现为窗口内容整片空白），
echo     自动重置为正常 GPU 模式
echo  3. 以 --remote-debugging-port=9333 启动智谱清言（已在运行则会唤起窗口）
echo  4. 请在打开的窗口里用微信扫码或手机号登录
echo  5. 登录后保持客户端运行即可，T3 桥接会直接复用该窗口与登录态
echo  （如果本机此前已登录过，通常无需此步，桥接器会直接复用）
echo ============================================================
echo.
set "ELECTRON_RUN_AS_NODE="
set "NODE_OPTIONS="
for /f "tokens=1 delims==" %%A in ('set CODEBUDDY_ 2^>nul') do set "%%A="
for /f "tokens=1 delims==" %%A in ('set VSCODE_ 2^>nul') do set "%%A="
for %%V in (HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy) do set "%%V="

set "ZHIPU_EXE={{ZHIPU_APP_EXE_WIN}}"
set "GUARD_FILE={{ZHIPU_USER_DATA_WIN}}\startup-guard.json"

findstr /i "inprocess safe" "%GUARD_FILE%" >nul 2>&1
if not errorlevel 1 (
  echo [修复] 检测到启动降级模式（inprocess/safe），正在重置为正常 GPU 模式...
  taskkill /F /IM "智谱清言.exe" >nul 2>&1
  ping -n 2 127.0.0.1 >nul
  >"%GUARD_FILE%" echo {"badStarts":0,"lastStartAt":0,"mode":"normal","modeAt":0,"modeVersion":""}
)

curl -s --max-time 1 "http://127.0.0.1:9333/json/version" >nul 2>&1
if errorlevel 1 (
  taskkill /F /IM "智谱清言.exe" >nul 2>&1
  ping -n 2 127.0.0.1 >nul
)
start "" "%ZHIPU_EXE%" --remote-debugging-port=9333
echo.
echo 已启动/唤起智谱清言（调试端口 9333）。完成登录后关闭本窗口即可。
ping -n 3 127.0.0.1 >nul
pause
