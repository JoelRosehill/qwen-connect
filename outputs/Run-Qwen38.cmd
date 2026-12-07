@echo off
title Qwen 3.8 27B Uncensored
powershell.exe -NoProfile -Command "try { Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/version' -TimeoutSec 2 -ErrorAction Stop | Out-Null } catch { Start-Process -FilePath (Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama app.exe') -WindowStyle Hidden; Start-Sleep -Seconds 5 }"
ollama run qwen38-uncensored --think=false
if errorlevel 1 pause
