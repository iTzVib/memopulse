@echo off
setlocal
start "MemoPulse Backend" cmd /k ""%~dp0start-backend.bat""
start "MemoPulse Frontend" cmd /k ""%~dp0start-frontend.bat""
