@echo off
title THZ Dashboard
color 0A
echo.
echo  =========================================
echo    THZ TikTok Dashboard - Iniciando...
echo  =========================================
echo.
echo  [1/2] Iniciando servidor API...
echo.

cd /d "%~dp0"

:: Inicia o servidor Node em background
start "THZ-API" /min cmd /c "node server.js & pause"

:: Aguarda o servidor ficar pronto (tenta a cada 2s, max 30s)
echo  [2/2] Aguardando servidor ficar pronto...
set /a tentativas=0
:wait_loop
set /a tentativas+=1
if %tentativas% gtr 15 goto open_anyway
timeout /t 2 /nobreak >nul
curl -s http://localhost:3001/api/health >nul 2>&1
if %errorlevel% equ 0 goto open_browser
goto wait_loop

:open_browser
echo.
echo  Servidor pronto! Abrindo dashboard...
echo.

:open_anyway
start "" "http://localhost:3001"

echo  Dashboard aberto em: http://localhost:3001
echo.
echo  Pressione qualquer tecla para fechar este aviso.
echo  (O servidor continua rodando em segundo plano)
pause >nul
