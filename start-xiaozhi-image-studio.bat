@echo off
setlocal
cd /d "%~dp0"
start "Xiaozhi Image Studio" /b node server.js
timeout /t 1 /nobreak >nul
start "" http://127.0.0.1:4173
