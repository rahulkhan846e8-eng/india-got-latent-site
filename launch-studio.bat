@echo off
title Latent+ 4K Video Encoder Studio
set "PATH=C:\Program Files\nodejs;%PATH%"
echo Starting Latent+ Video Encoder Studio...
start "" "http://localhost:3456/"
node "%~dp0studio-server.js"
pause
