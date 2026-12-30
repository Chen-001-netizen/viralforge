@echo off
chcp 65001 >nul
title ViralForge
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows-launch.ps1" %*
if errorlevel 1 (
  echo.
  echo ViralForge did not start. Please read the messages above.
  pause
)
