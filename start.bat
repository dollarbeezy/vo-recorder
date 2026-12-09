@echo off
cd /d "%~dp0"
echo Starting local server for VO Recorder...
echo Once it starts, open http://localhost:8000 in Chrome or Edge.
echo Press Ctrl+C to stop the server when you're done.
echo.

where python >nul 2>nul
if %ERRORLEVEL%==0 (
    python -m http.server 8000
    goto :eof
)

where py >nul 2>nul
if %ERRORLEVEL%==0 (
    py -m http.server 8000
    goto :eof
)

where npx >nul 2>nul
if %ERRORLEVEL%==0 (
    npx --yes serve -l 8000 .
    goto :eof
)

echo Could not find Python or Node.js on this machine.
echo Install Python (https://python.org) or Node.js (https://nodejs.org) and try again.
pause
