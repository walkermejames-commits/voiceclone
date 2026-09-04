# Migration note: `services/xtts_server` stays a prototype

Sprint 0 replaces the experimental XTTS process with `services/voice_server`. Do not start `services/xtts_server` by default, and do not treat it as the studio backend.

## Why the prototype is still in the tree

`services/xtts_server/app.py` is useful as a historical prototype of local inference packaging. It is not a contract to preserve.

Incompatible behavior that blocks production use:

- Endpoints are `/health`, `/voices`, and `/generate`, not the versioned `/v1` gateway.
- `/generate` returns headerless PCM (`application/octet-stream`), not a parseable `audio/wav`.
- There is no job resource, idempotency key, cancellation, or artifact hash.
- CORS defaults to `*` with credentials enabled.
- `XTTS_SHARED_TOKEN` may be empty even when binding to `0.0.0.0`.
- Uploads are read entirely into memory and written using client-derived filenames.
- Consent is not a structured, enforceable record.
- The service imports Coqui `TTS` and downloads model weights on first use.

The Next.js placeholder adapter in `lib/server/voice-engines/local-clone-placeholder.ts` calls `POST /api/tts` and expects WAV bytes or JSON with `outputPath`. That does not match the prototype either. Wiring the two together cannot produce a valid sentence WAV.

## What to run instead

Use this package:

```powershell
python -m pip install -r services/voice_server/requirements.txt
python -m services.voice_server
```

Leave `ENABLE_LOCAL_CLONING` false in the Next.js app until the client agent consumes `/v1`. Keep Windows System.Speech as the working narrator.

## Later model adapters

A future engine adapter may load XTTS, CosyVoice, Chatterbox, or another model **behind** the `/v1` contract. That work must:

- keep the public schema stable
- return a real WAV (or a later documented container)
- pin model revisions in the job manifest
- refuse to advertise unsupported controls
- stay out of the Next.js process

Until then, `services/xtts_server` is documentation and salvage only.
