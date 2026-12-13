@echo off
REM SELF CASTLE (gia' SECOND SELF) - avvio con un comando (Windows).
REM Primo avvio: crea l'ambiente Python e compila l'interfaccia. Poi apre la finestra dell'app.
REM "start.bat update"  reinstalla le dipendenze e ricompila l'interfaccia (dopo un aggiornamento).
REM "start.bat browser" apre l'interfaccia in una scheda del browser invece che in una finestra.
REM "start.bat collegamento" (ri)crea l'icona SELF CASTLE sul desktop e nel menu Start.
setlocal
cd /d "%~dp0"
title SELF CASTLE

where python >nul 2>nul
if errorlevel 1 (
  echo [!] Python 3.11 o superiore non trovato. Installalo da https://www.python.org/downloads/
  echo     e spunta "Add python.exe to PATH" durante l'installazione.
  goto :fail
)

set "MODE=--desktop"
if /I "%~1"=="collegamento" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0desktop\crea-collegamento.ps1"
  pause
  goto :eof
)
if /I "%~1"=="update" (
  if exist backend\.venv rmdir /s /q backend\.venv
  if exist frontend\dist rmdir /s /q frontend\dist
)
if /I "%~1"=="browser" set "MODE="

if not exist backend\.venv\Scripts\python.exe (
  echo Prima installazione: preparo l'ambiente Python...
  python -m venv backend\.venv || goto :fail
  backend\.venv\Scripts\python -m pip install --disable-pip-version-check -q -r backend\requirements.txt || goto :fail
  echo Creo l'icona SELF CASTLE sul desktop e nel menu Start...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0desktop\crea-collegamento.ps1" -SeManca
)

REM Ricompila l'interfaccia se manca o se i sorgenti sono piu' recenti della versione compilata
REM (per esempio dopo un aggiornamento): una versione vecchia puo' mostrare una pagina bianca.
set "BUILD=0"
if not exist frontend\dist\index.html set "BUILD=1"
if "%BUILD%"=="0" (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$d=(Get-Item 'frontend\dist\index.html').LastWriteTime; $n=(Get-ChildItem 'frontend\src','frontend\public','frontend\index.html','frontend\package.json' -Recurse -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1).LastWriteTime; if ($n -gt $d) { exit 1 } else { exit 0 }" >nul 2>nul
  if errorlevel 1 set "BUILD=1"
)
if "%BUILD%"=="1" (
  where npm >nul 2>nul
  if errorlevel 1 (
    if exist frontend\dist\index.html (
      echo [!] L'interfaccia andrebbe ricompilata ma Node.js non e' installato: uso la versione gia' compilata.
    ) else (
      echo [!] Node.js non trovato: serve solo per compilare l'interfaccia.
      echo     Installalo da https://nodejs.org/ ^(versione LTS^) e rilancia start.bat
      goto :fail
    )
  ) else (
    echo Compilo l'interfaccia...
    pushd frontend
    if not exist node_modules\.bin\vite.cmd (
      call npm install --no-audit --no-fund || (popd & goto :fail)
    ) else (
      call npm install --no-audit --no-fund >nul 2>nul
    )
    call npm run build || (popd & goto :fail)
    popd
  )
)

cd backend
echo.
echo Chiudi la finestra di SELF CASTLE (o questa console) per fermarlo.
.venv\Scripts\python -m app %MODE%
goto :eof

:fail
echo.
echo Avvio non riuscito. Leggi il messaggio qui sopra.
pause
exit /b 1
