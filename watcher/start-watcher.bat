@echo off
cd /d "%~dp0"
powershell -ExecutionPolicy Bypass -File ".\albionhub-watcher.ps1"
pause
