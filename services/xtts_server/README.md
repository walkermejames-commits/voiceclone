# XTTS Server

This is the consent-gated, self-hosted Coqui XTTS v2 voice gateway for ChipVoice Studio. It creates real clone synthesis only from enrolled, consented references; it has no tone or synthetic fallback.

It supports two deployment styles with the same API:

- same machine as the Next.js app
- another desktop on your local network

## Install

```bash
cd services/xtts_server
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

## Run on the same machine

```bash
set XTTS_SERVER_HOST=127.0.0.1
set XTTS_SERVER_PORT=8020
python app.py
```

Then set the web app to:

```env
LOCAL_VOICE_SERVER_URL=http://127.0.0.1:8020/v1
ENABLE_LOCAL_CLONING=true
```

## Run on another desktop in your LAN

On the voice server machine:

```bash
set XTTS_SERVER_HOST=0.0.0.0
set XTTS_SERVER_PORT=8020
set XTTS_SHARED_TOKEN=choose-a-secret
python app.py
```

On your laptop, point the web app to that machine:

```env
LOCAL_VOICE_SERVER_URL=http://192.168.x.x:8020/v1
LOCAL_TTS_SERVER_TOKEN=choose-a-secret
ENABLE_LOCAL_CLONING=true
```

## Notes

- XTTS downloads model weights on first use.
- GPU is strongly recommended.
- CPU-only works, but can be slow on older hardware.
- The gateway exposes `/v1/health`, `/v1/capabilities`, consented enrollment, asynchronous synthesis jobs, cancellation, WAV retrieval, and revocation.
- The model downloads its weights on first start. A successful real-enrolment/synthesis test still requires an installed Python environment, the XTTS model download, and an external consented reference sample.
