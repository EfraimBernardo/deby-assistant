@echo off
setlocal
set "ROOT_DIR=%~dp0"
set "BACKEND_DIR=%ROOT_DIR%backend"
set "FRONTEND_DIR=%ROOT_DIR%frontend"

echo [D.E.B.Y.] Iniciando Backend FastAPI...
if exist "%BACKEND_DIR%\.venv\Scripts\python.exe" (
    start "DEBY Backend" cmd /k "cd /d "%BACKEND_DIR%" && .venv\Scripts\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload"
) else (
    start "DEBY Backend" cmd /k "cd /d "%BACKEND_DIR%" && python -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload"
)

echo [D.E.B.Y.] Iniciando Frontend HUD Vite...
start "DEBY Frontend" cmd /k "cd /d "%FRONTEND_DIR%" && npm run dev"

echo [D.E.B.Y.] Servidores iniciados! Acesse http://localhost:5173
endlocal
