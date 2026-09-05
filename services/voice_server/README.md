# ChipVoice Voice Gateway

This is the one canonical local `/v1` gateway for ChipVoice Studio. It uses **Coqui XTTS v2** for real, local, zero-shot **reference voice cloning** from consented WAV recordings. It does not return fake tones or a success result when Coqui or its model is unavailable.

Reference cloning is not training or fine-tuning: XTTS conditions inference on the supplied enrollment recordings and does not alter model weights. Full fine-tuning is not implemented in this stage and the UI must not call it training.

## Windows PowerShell

Install Python 3.10 or 3.11, Git, and FFmpeg (for example `winget install Gyan.FFmpeg`). From repository root run `powershell -ExecutionPolicy Bypass -File scripts/setup-voice-gateway.ps1`. Then start with:

```powershell
$env:VOICE_SERVER_PORT = '8020'
$env:VOICE_SERVER_TOKEN = [guid]::NewGuid().ToString('N') # recommended, required off loopback
services/voice_server/.venv/Scripts/python.exe -m services.voice_server
```

## Linux Mint / Ubuntu Bash

Install Python 3.10 or 3.11. Run `bash scripts/setup-voice-gateway.sh`, then:

```bash
export VOICE_SERVER_PORT=8020
export VOICE_SERVER_TOKEN="$(python3 -c 'import secrets; print(secrets.token_hex(24))')"
services/voice_server/.venv/bin/python -m services.voice_server
```

Use NVIDIA's platform-appropriate PyTorch/CUDA installation before installing `TTS` to enable GPU. The health endpoint reports `device: cuda` or `cpu`. CPU can prove the workflow but is slow; an NVIDIA GPU is strongly recommended for usable inference. Coqui downloads models to its normal user cache on first startup (set `TTS_HOME` to choose a model-storage directory).

`services/xtts_server` remains an incompatible prototype and is not started by this service. See [MIGRATION.md](MIGRATION.md).

## Endpoints

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/v1/health` | Readiness, fake-engine identity, device, queue depth |
| `GET` | `/v1/capabilities` | Truthful fake-engine capability matrix |
| `POST` | `/v1/voices` | Multipart enrollment: `profileName`, JSON `consentRecord`, `samples` |
| `GET` | `/v1/voices/{voiceId}` | Profile metadata and source hashes (no filesystem paths) |
| `DELETE` | `/v1/voices/{voiceId}` | Delete local profile and return an audit result |
| `POST` | `/v1/synthesis` | JSON body; returns HTTP 202 and a job resource |
| `GET` | `/v1/jobs/{jobId}` | `queued`, `running`, `succeeded`, `failed`, `cancelled` |
| `DELETE` | `/v1/jobs/{jobId}` | Cancellation request |
| `GET` | `/v1/jobs/{jobId}/audio` | `audio/wav` after success |

Duplicate `requestId` values replay the original job with HTTP 200 when the normalized payload matches. A reused `requestId` with different content returns `409 REQUEST_ID_CONFLICT`. New jobs return HTTP 202. Cancellation of a queued or running job returns HTTP 202; a succeeded or failed job returns `409 JOB_TERMINAL`.

## Windows PowerShell setup

From the repository root:

```powershell
cd C:\path\to\voiceclone
python -m venv services\voice_server\.venv
services\voice_server\.venv\Scripts\Activate.ps1
python -m pip install -r services\voice_server\requirements.txt
```

Generate a local shared token (optional on loopback, required for any non-loopback bind):

```powershell
$env:VOICE_SERVER_HOST = "127.0.0.1"
$env:VOICE_SERVER_PORT = "8020"
$env:VOICE_SERVER_TOKEN = [guid]::NewGuid().ToString("N")
$env:VOICE_SERVER_ALLOW_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000"
$env:VOICE_SERVER_DATA_ROOT = "$PWD\services\voice_server\data"
```

Run:

```powershell
python -m services.voice_server
```

The process binds to loopback on port 8020 by default. `GET /v1/health` is unauthenticated. Every other `/v1` route requires `X-ChipVoice-Token` whenever `VOICE_SERVER_TOKEN` is set. Non-loopback binds refuse to start without a token.

## Tests

```powershell
python -m compileall services/voice_server -x "/\\.venv/"
python -m pytest services/voice_server
```

Do not install Coqui TTS, PyTorch, or other speech-model packages for this service. Do not start `services/xtts_server`.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `VOICE_SERVER_HOST` | `127.0.0.1` | Bind address. Non-loopback requires a token. |
| `VOICE_SERVER_PORT` | `8020` | Listen port |
| `VOICE_SERVER_TOKEN` | empty | Shared-secret header value |
| `VOICE_SERVER_TOKEN_HEADER` | `X-ChipVoice-Token` | Authentication header name |
| `VOICE_SERVER_ALLOW_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Explicit CORS allowlist. `*` is rejected. |
| `VOICE_SERVER_DATA_ROOT` | `services/voice_server/data` | Atomic profile/job storage root |
| `VOICE_SERVER_ENGINE` | `fake` | Only `fake` is implemented |
| `VOICE_SERVER_MAX_TEXT_CHARS` | `10000` | Synthesis text limit |
| `VOICE_SERVER_MAX_SAMPLES` | `10` | Enrollment file count (contract cap) |
| `VOICE_SERVER_MAX_SAMPLE_BYTES` | `26214400` | Per-file upload limit |
| `VOICE_SERVER_MAX_UPLOAD_BYTES` | `104857600` | Total sample upload limit |
| `VOICE_SERVER_MAX_REQUEST_BYTES` | `104857600` | Request `Content-Length` limit |
| `VOICE_SERVER_MAX_QUEUE` | `8` | Bounded job queue depth |
| `VOICE_SERVER_MAX_CONCURRENCY` | `1` | Worker threads actually started (max 32) |
| `VOICE_SERVER_JOB_TIMEOUT_SECONDS` | `30` | Cooperative per-job timeout |
| `VOICE_SERVER_MAX_OUTPUT_MS` | `3000` | Fake WAV duration cap |
| `VOICE_SERVER_MIN_SAMPLE_DURATION_MS` | `100` | Enrollment duration floor |
| `VOICE_SERVER_MAX_SAMPLE_DURATION_MS` | `60000` | Enrollment duration ceiling |
| `VOICE_SERVER_LOG_LEVEL` | `INFO` | Process log level |

## Security defaults

- Loopback bind unless `VOICE_SERVER_HOST` is changed.
- Non-loopback bind exits unless `VOICE_SERVER_TOKEN` is set.
- CORS is an explicit studio-origin list with credentials; wildcards are refused at startup.
- Uploads are streamed into quarantine and promoted only after PCM WAV validation.
- IDs and stored filenames are server-generated. Client paths are ignored.
- Source and output bytes are hashed with SHA-256.
- API errors use `{ "error": { "code", "message", "retryable" } }` and do not include filesystem paths.
- Path parameters `voiceId` (`^voice_[A-Za-z0-9_-]{8,128}$`) and `jobId` (`^job_[A-Za-z0-9_-]{8,128}$`) are validated before any filesystem join.
- Consent must match the canonical record: `subject`, `confirmer`, `confirmedAt`, `evidenceReference`, `allowedUses`, `expiresAt`, `revocation`, and `sourceHashes`. Expired consent is `CONSENT_REQUIRED`; revoked consent is `CONSENT_REVOKED`.

## Consent record

`consentRecord` is a JSON object field in the enrollment multipart body. `sourceHashes` must be the SHA-256 digests of the uploaded sample bytes.

```json
{
  "subject": "Voice owner",
  "confirmer": "studio-operator",
  "confirmedAt": "2026-08-26T12:00:00Z",
  "evidenceReference": "studio://consent/voice-owner",
  "allowedUses": ["local-synthesis", "evaluation"],
  "expiresAt": "2027-08-26T12:00:00Z",
  "revocation": { "state": "active", "revokedAt": null, "reason": null },
  "sourceHashes": ["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"]
}
```

## Fake audio

Output is a RIFF/WAVE PCM file at the requested `sampleRateHz`, `channels`, and `bitDepth`. Duration is bounded and derived from the normalized text plus integer seed. The signal is a synthetic tone, not a recording or imitation of the enrolled speaker.

## Synthesis timeout limitation

`VOICE_SERVER_JOB_TIMEOUT_SECONDS` is enforced at cooperative checkpoints: before adapter invocation and after the adapter returns. A blocking in-process adapter cannot be forcibly interrupted from another thread, so a hung adapter may overrun the timeout until it returns. When the checkpoint fires, the job fails with `ENGINE_UNAVAILABLE` (`retryable: true`) and no audio is exposed. Process-isolated adapters can replace this later.
