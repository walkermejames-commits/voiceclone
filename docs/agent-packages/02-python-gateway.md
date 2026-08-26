# Agent 2 Package: Python Voice Gateway Engineer

## Working copy

- Checkout: the root of your assigned clone or worktree
- Branch: `ai/python-voice-gateway`
- Base commit: `4969c01`

Work only in your assigned clone or worktree. Do not switch branches and do not modify another agent's checkout.

## Mission

Build the safe, model-independent Python service boundary for local voice cloning. Sprint 0 uses a deterministic fake engine that enrolls consented samples and produces a standards-compliant WAV. The purpose is to prove the contract, storage, lifecycle, and failure behavior before downloading large speech models.

Do not integrate XTTS, CosyVoice, Chatterbox, F5-TTS, diarization, or voice conversion in this branch. Do not edit the Next.js application.

## Required reading

1. `README.md`
2. `docs/voice-clone-research-roadmap.md`
3. `docs/ai-team-prompts.md`, especially Shared Operating Rules and Prompt 3
4. `services/xtts_server/app.py` as a prototype to replace, not a contract to preserve
5. `lib/server/voice-engines/local-clone-placeholder.ts`
6. `lib/server/voice-engines/types.ts`

The architecture agent owns the final OpenAPI document on branch `ai/voice-gateway-contract`. Until its commit is integrated, implement the provisional contract below and isolate schemas so contract changes are small.

## Provisional /v1 contract

Implement:

- `GET /v1/health`
- `GET /v1/capabilities`
- `POST /v1/voices` using multipart `profileName`, JSON `consentRecord`, and one or more `samples`
- `GET /v1/voices/{voiceId}`
- `DELETE /v1/voices/{voiceId}`
- `POST /v1/synthesis`, returning HTTP 202
- `GET /v1/jobs/{jobId}`
- `DELETE /v1/jobs/{jobId}`
- `GET /v1/jobs/{jobId}/audio`, returning `audio/wav` after success

A synthesis request contains `requestId`, `projectId`, `voiceId`, `text`, `language`, integer `seed`, `controls`, and output requirements. Use stable job states: `queued`, `running`, `succeeded`, `failed`, and `cancelled`. Duplicate request IDs must be idempotent.

Expose truthful fake-engine capabilities. Pace, pitch, energy, emotion, style prompt, guide performance, streaming, and diarization are unsupported unless the fake engine demonstrably applies them. Return structured errors with stable codes.

## Security and consent requirements

- Bind to loopback by default.
- Use an explicit studio-origin allowlist; never wildcard CORS with credentials.
- Define a shared-token header. Local development can generate/document a token, but non-loopback binding must fail closed without one.
- Enforce request, text, sample-count, per-file, and total-upload limits.
- Validate audio signatures/content, not only extensions. Sprint 0 may accept WAV only if that makes validation reliable.
- Generate server-side IDs and filenames. Never use client paths.
- Stream uploads into a quarantine location and promote only after validation.
- Hash source bytes with SHA-256 and persist hashes in profile metadata.
- Require a structured consent record for enrollment and reject expired, denied, or revoked consent.
- Store profile/job metadata atomically under a configurable data root.
- Do not expose local filesystem paths in API responses.
- Return generic client errors and keep diagnostic detail in server logs.
- Add safe startup checks, timeouts, bounded queue/concurrency, and graceful shutdown.

## Fake audio engine

Generate a deterministic, parseable PCM WAV using Python's standard library. It may be a short tone or clearly synthetic test signal, not an imitation of the uploaded person. The same normalized request and seed must produce byte-identical audio.

Required WAV properties:

- RIFF/WAVE header
- PCM 16-bit mono
- declared sample rate, default 24 kHz
- bounded duration
- correct chunk sizes
- output SHA-256 and duration in the completed job manifest

The fake engine exists only for contract testing. Label it clearly in capabilities and metadata.

## Deliverables

1. New service under `services/voice_server/`.
2. FastAPI/Pydantic schemas separated from engine and storage implementations.
3. A small engine protocol plus deterministic fake engine.
4. Atomic local profile/job persistence and configurable paths.
5. Locked or tightly constrained requirements suitable for reproducible installation.
6. Unit and API tests for validation, consent, enrollment, idempotency, cancellation, WAV output, CORS, limits, and error schemas.
7. `services/voice_server/README.md` with Windows PowerShell setup and run commands.
8. A migration note explaining why `services/xtts_server` remains a prototype and is not started by default.

## Ownership boundaries

Prefer changes only under `services/voice_server/**` plus narrowly required root scripts/docs. Do not change `components/**`, `app/**`, or the production TypeScript adapter. Do not claim real cloning quality.

## Verification

Run the service tests and dependency checks available locally. At minimum:

```powershell
python -m compileall services/voice_server
python -m pytest services/voice_server
git diff --check
git status --short
```

If dependencies cannot be installed, still run standard-library syntax checks and report the exact missing dependency. Do not hide skipped tests and do not download model weights.

## Handoff

Commit with:

```text
Add versioned Python voice gateway
```

Report the commit hash, endpoints implemented, tests and results, run command, configuration variables, security choices, and any contract differences requiring architecture-agent approval. Leave the checkout clean and report every intentionally untracked local file.
