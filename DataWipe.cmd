@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist node_modules (
  echo Installiere Abhaengigkeiten ...
  call npm install --no-fund --no-audit || goto :error
)
node --disable-warning=ExperimentalWarning server\index.js
goto :eof
:error
echo Installation fehlgeschlagen. Ist Node.js installiert? https://nodejs.org
pause
