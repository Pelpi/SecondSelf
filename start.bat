@echo off
REM SECOND SELF - avvio con un comando (Windows).
REM Primo avvio: crea l'ambiente Python e compila l'interfaccia. Poi apre il browser.
REM "start.bat update" reinstalla le dipendenze e ricompila l'interfaccia (dopo un aggiornamento).
setlocal
cd /d "%~dp0"
title SECOND SELF

where python >nul 2>nul
if errorlevel 1 (
  echo [!] Python 3.11 o superiore non trovato. Installalo da https://www.python.org/downloads/
  echo     e spunta "Add python.exe to PATH" durante l'installazione.
  goto :fail
)

if /I "%~1"=="update" (
  if exist backend\.venv rmdir /s /q backend\.venv
  if exist frontend\dist rmdir /s /q frontend\dist
)

if not exist backend\.venv\Scripts\python.exe (
  echo Prima installazione: preparo l'ambiente Python...
  python -m venv backend\.venv || goto :fail
  backend\.venv\Scripts\python -m pip install --disable-pip-version-check -q -r backend\requirements.txt || goto :fail
)

if not exist frontend\dist\index.html (
  where npm >nul 2>nul
  if errorlevel 1 (
    echo [!] Node.js non trovato: serve solo per compilare l'interfaccia la prima volta.
    echo     Installalo da https://nodejs.org/ ^(versione LTS^) e rilancia start.bat
    goto :fail
  )
  echo Compilo l'interfaccia ^(solo la prima volta^)...
  pushd frontend
  call npm install --no-audit --no-fund || (popd & goto :fail)
  call npm run build || (popd & goto :fail)
  popd
)

cd backend
echo.
echo Chiudi questa finestra per fermare SECOND SELF.
.venv\Scripts\python -m app %*
goto :eof

:fail
echo.
echo Avvio non riuscito. Leggi il messaggio qui sopra.
pause
exit /b 1
