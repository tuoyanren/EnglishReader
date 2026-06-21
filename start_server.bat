@echo off
echo Starting English Reader Backend Server...
echo The server will run on http://0.0.0.0:8000
echo.
echo Make sure your mobile phone is connected to the same Wi-Fi network!
cd server
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
