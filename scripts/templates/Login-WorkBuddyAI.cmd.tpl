@echo off
chcp 65001 >nul
title WorkBuddy AI Login (workbuddy.ai)
"{{NODE_EXE_WIN}}" "{{T3_DIR_WIN}}\bridges\codebuddy-edition-login.mjs" ai
pause
