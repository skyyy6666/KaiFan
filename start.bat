@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  ============================================
echo    美食开箱 - 管理端
echo    启动后请用浏览器打开: http://127.0.0.1:8000
echo    手机在同一局域网也可访问: http://本机IP:8000
echo  ============================================
echo.
.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000
pause
