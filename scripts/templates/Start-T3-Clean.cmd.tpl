@echo off
REM Start T3 Code with a clean Windows environment (no sandbox shims/proxies).
start "" "{{NODE_EXE_WIN}}" "{{T3_DIR_WIN}}\tools\launch-t3-clean.mjs"
