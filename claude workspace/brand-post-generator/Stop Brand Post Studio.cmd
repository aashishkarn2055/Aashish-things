@echo off
rem Stops the hidden Brand Post Studio server (port 4401). Posts being made right now are stopped too.
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /r /c:":4401 .*LISTENING"') do taskkill /pid %%p /f >nul && echo Brand Post Studio stopped.
timeout /t 3 >nul
