@echo off
title Video Quality Splitter (1080p / 720p / 480p / 360p)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0split-qualities.ps1" "%~1"
pause
