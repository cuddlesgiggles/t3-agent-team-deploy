@echo off
chcp 65001 >nul
title WorkBuddy CN Login (workbuddy.cn)
"{{NODE_EXE_WIN}}" "{{T3_DIR_WIN}}\bridges\codebuddy-edition-login.mjs" cn
pause
