@echo off
node "%~dp0server.mjs" stop
if errorlevel 1 pause
