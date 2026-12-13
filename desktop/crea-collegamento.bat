@echo off
REM SELF CASTLE - doppio clic per mettere l'icona sul desktop e nel menu Start.
REM Esegue crea-collegamento.ps1 senza dover cambiare le impostazioni di PowerShell.
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0crea-collegamento.ps1"
echo.
pause
