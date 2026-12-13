@echo off
setlocal enabledelayedexpansion

cd /d "%~dp0"

echo =================================================
echo Preparando WipPos en Windows
echo Proyecto: %CD%
echo =================================================

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js no esta instalado o no esta en PATH.
  echo Instala Node.js 20 LTS desde https://nodejs.org/
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm no esta disponible en PATH.
  echo Reinstala Node.js 20 LTS y vuelve a intentar.
  exit /b 1
)

echo [1/4] Versiones detectadas
node -v
npm -v

echo.
echo [2/4] Instalando dependencias npm...
call npm install
if errorlevel 1 (
  echo [ERROR] Fallo npm install.
  exit /b 1
)

echo.
echo [3/5] Generando cliente Prisma...
call npm run prisma:generate
if errorlevel 1 (
  echo [ERROR] Fallo prisma generate.
  exit /b 1
)

echo.
echo [4/5] Aplicando migraciones Prisma...
call npm run migrate:deploy
if errorlevel 1 (
  echo [ERROR] Fallo migrate:deploy.
  exit /b 1
)

echo.
echo [5/5] Verificando build del proceso Electron...
call npm run build:electron-main
if errorlevel 1 (
  echo [ERROR] Fallo build:electron-main.
  exit /b 1
)

echo.
echo =================================================
echo WipPos quedo preparado en Windows.
echo Siguientes pasos:
echo   1. Para ejecutar en desarrollo: npm run dev:electron-local
echo   2. Para generar instalador:      npm run package:win
echo =================================================

exit /b 0
