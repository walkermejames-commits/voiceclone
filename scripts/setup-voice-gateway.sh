#!/usr/bin/env bash
set -euo pipefail
sudo apt-get update
sudo apt-get install -y ffmpeg libsndfile1 python3-venv build-essential
python3 -m venv services/voice_server/.venv
services/voice_server/.venv/bin/python -m pip install --upgrade pip
services/voice_server/.venv/bin/python -m pip install -r services/voice_server/requirements.txt
echo 'Start: VOICE_SERVER_PORT=8020 services/voice_server/.venv/bin/python -m services.voice_server'
