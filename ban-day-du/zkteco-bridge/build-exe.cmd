@echo off
cd /d "%~dp0"
echo Dang cai dat thu vien pyzk va pyinstaller...
python -m pip install --upgrade pyzk pyinstaller
if errorlevel 1 goto :err

echo Dang dong goi AlphaBooks-ZKTeco-Bridge.exe...
python -m PyInstaller --onefile --noconsole --name AlphaBooks-ZKTeco-Bridge zk_bridge.py
if errorlevel 1 goto :err

copy /Y config.example.json dist\config.json >nul
echo.
echo === THANH CONG! ===
echo File EXE nam tai: dist\AlphaBooks-ZKTeco-Bridge.exe
echo Hay sua file dist\config.json roi chay thu.
pause
exit /b 0

:err
echo Co loi khi dong goi!
pause
exit /b 1
