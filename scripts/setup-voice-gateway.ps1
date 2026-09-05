$ErrorActionPreference = 'Stop'
python -m venv services/voice_server/.venv
& services/voice_server/.venv/Scripts/python.exe -m pip install --upgrade pip
& services/voice_server/.venv/Scripts/python.exe -m pip install -r services/voice_server/requirements.txt
Write-Host 'Start: $env:VOICE_SERVER_PORT="8020"; services/voice_server/.venv/Scripts/python.exe -m services.voice_server'
