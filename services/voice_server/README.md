# ChipVoice Voice Gateway (Sprint 0)

Local FastAPI service that owns consented voice enrollment, asynchronous synthesis jobs, and WAV artifacts. This branch ships a **deterministic fake tone engine** so the `/v1` contract, storage, lifecycle, and failure behavior can be tested without downloading speech models.

This engine does **not** clone, imitate, or convert voices. It enrolls consented WAV samples, stores SHA-256 hashes, and returns a synthetic PCM tone. Real model adapters are out of scope here.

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

Duplicate `requestId` values replay the original job when the payload fingerprint matches. A reused `requestId` with a different payload returns `IDEMPOTENCY_CONFLICT`.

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
$env:VOICE_SERVER_PORT = "8090"
$env:VOICE_SERVER_TOKEN = [guid]::NewGuid().ToString("N")
$env:VOICE_SERVER_ALLOW_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000"
$env:VOICE_SERVER_DATA_ROOT = "$PWD\services\voice_server\data"
```

Run:

```powershell
python -m services.voice_server
```

The process binds to loopback on port 8090 by default. Send the token with header `X-ChipVoice-Token` whenever `VOICE_SERVER_TOKEN` is set.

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
| `VOICE_SERVER_PORT` | `8090` | Listen port |
| `VOICE_SERVER_TOKEN` | empty | Shared-secret header value |
| `VOICE_SERVER_TOKEN_HEADER` | `X-ChipVoice-Token` | Authentication header name |
| `VOICE_SERVER_ALLOW_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Explicit CORS allowlist. `*` is rejected. |
| `VOICE_SERVER_DATA_ROOT` | `services/voice_server/data` | Atomic profile/job storage root |
| `VOICE_SERVER_ENGINE` | `fake-tone` | Only `fake-tone` is implemented |
| `VOICE_SERVER_MAX_TEXT_CHARS` | `4000` | Synthesis text limit |
| `VOICE_SERVER_MAX_SAMPLES` | `5` | Enrollment file count |
| `VOICE_SERVER_MAX_SAMPLE_BYTES` | `10485760` | Per-file upload limit |
| `VOICE_SERVER_MAX_UPLOAD_BYTES` | `15728640` | Total sample upload limit |
| `VOICE_SERVER_MAX_REQUEST_BYTES` | `16777216` | Request `Content-Length` limit |
| `VOICE_SERVER_MAX_QUEUE` | `8` | Bounded job queue depth |
| `VOICE_SERVER_MAX_CONCURRENCY` | `1` | Worker concurrency |
| `VOICE_SERVER_JOB_TIMEOUT_SECONDS` | `30` | Per-job timeout |
| `VOICE_SERVER_SAMPLE_RATE` | `24000` | Output sample rate |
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
- API errors use `{ "error": { "code", "message" } }` and do not include filesystem paths.
- Consent must be a structured record. Expired, denied, revoked, unknown, and reference-only records are rejected.

## Consent record

`consentRecord` is a JSON object field in the enrollment multipart body:

```json
{
  "subjectName": "Voice owner",
  "subjectRole": "voice-owner",
  "confirmedBy": "studio-operator",
  "confirmedAt": "2026-08-26T12:00:00+00:00",
  "evidenceReference": "studio://consent/voice-owner",
  "allowedUses": ["enrollment", "synthesis"],
  "expiresAt": "2027-08-26T12:00:00+00:00",
  "status": "confirmed",
  "revoked": false,
  "notes": ""
}
```

Enrollment requires `status=confirmed`, `revoked=false`, `enrollment` in `allowedUses`, and a non-expired `expiresAt`. Synthesis requires the stored record to still allow `synthesis`.

## Fake audio

Output is a RIFF/WAVE PCM 16-bit mono file at 24 kHz. Duration is bounded and derived from the normalized text plus integer seed, so the same request is byte-identical. The signal is a synthetic tone, not a recording or imitation of the enrolled speaker.
