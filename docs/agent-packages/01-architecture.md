# Agent 1 Package: Voice Gateway Technical Lead

## Working copy

- Checkout: the root of your assigned clone or worktree
- Branch: `ai/voice-gateway-contract`
- Base commit: `4969c01`

Work only in your assigned clone or worktree. Do not switch branches and do not modify another agent's checkout.

## Mission

Own Sprint 0 architecture. Define one truthful, versioned contract between the Next.js studio and a local Python voice gateway. The contract must support consented voice enrollment, asynchronous synthesis, capability discovery, parseable WAV output, deterministic testing, cancellation-ready job semantics, and later extensions for diarization and performance transfer.

Do not implement model inference or product UI. Your output is the contract and architecture decision that the Python, Next.js, and QA agents can implement independently.

## Required reading

1. `README.md`
2. `docs/voice-clone-research-roadmap.md`
3. `docs/ai-team-prompts.md`, especially Shared Operating Rules and Prompt 1
4. `lib/server/voice-engines/types.ts`
5. `lib/server/voice-engines/local-clone-placeholder.ts`
6. `services/xtts_server/app.py`
7. `lib/shared/types.ts`

## Provisional Sprint 0 contract

Use this as the starting point and improve it only when the ADR explains why:

- Base path: `/v1`
- `GET /v1/health`: readiness, version, engine readiness, device, and queue depth
- `GET /v1/capabilities`: engines and truthful support for cloning, emotion, pace, pitch, energy, style prompt, guide performance, languages, streaming, and diarization
- `POST /v1/voices`: multipart enrollment with `profileName`, `consentRecord` JSON, and one or more `samples`
- `GET /v1/voices/{voiceId}`: enrollment state, immutable source hashes, engine, and capability snapshot
- `DELETE /v1/voices/{voiceId}`: revoke/delete a local profile and return an audit result
- `POST /v1/synthesis`: validated JSON request returning HTTP 202 and a job resource
- `GET /v1/jobs/{jobId}`: queued/running/succeeded/failed/cancelled status with structured progress and errors
- `DELETE /v1/jobs/{jobId}`: cancellation request
- `GET /v1/jobs/{jobId}/audio`: `audio/wav` only after success

The synthesis request must include `requestId`, `projectId`, `voiceId`, `text`, `language`, `seed`, `controls`, and output requirements. Controls must distinguish requested values from capabilities actually applied. The completed job must report applied controls, model/engine identity, source hashes, timings, sample rate, channels, duration, and output SHA-256.

Consent must be structured, not a boolean. At minimum include subject/voice owner, confirmer, timestamp, evidence reference, allowed uses, expiry, revocation state, and hashes of enrolled sources. Define stable error codes including `CONSENT_REQUIRED`, `CONSENT_REVOKED`, `CAPABILITY_UNSUPPORTED`, `INVALID_AUDIO`, `VOICE_NOT_FOUND`, `JOB_NOT_READY`, and `ENGINE_UNAVAILABLE`.

## Deliverables

1. `services/voice_server/openapi.yaml`, valid OpenAPI 3.1 with examples and schemas.
2. `docs/adr/0001-versioned-voice-gateway.md`, recording decisions, rejected alternatives, trust boundaries, lifecycle, compatibility policy, and migration from the current XTTS prototype.
3. `docs/voice-gateway-integration-sequence.md`, listing the exact implementation and merge order for the other three branches.
4. A contract checklist mapping each endpoint and schema to an acceptance test.

Keep model-specific parameters behind an extension object or engine adapter. Do not let XTTS, CosyVoice, Chatterbox, or another engine dictate the public contract.

## Acceptance criteria

- The API never claims unsupported performance controls.
- Every cloning operation has enforceable consent inputs and auditable output metadata.
- Audio retrieval has an explicit WAV format contract.
- Duplicate `requestId` behavior is defined and idempotent.
- Timeouts, retries, cancellation, partial failure, and server restart behavior are documented.
- Localhost security defaults, authentication, CORS, upload limits, and path handling are specified.
- Diarization and guide-performance conversion have reserved extension points without being falsely advertised as implemented.
- The Python and TypeScript agents can implement the contract without inventing missing response shapes.

## Verification

Run available YAML/OpenAPI validation if dependencies exist. Always run:

```powershell
git diff --check
git status --short
```

Review the specification manually for broken `$ref` values and inconsistent required fields. Do not download speech models.

## Handoff

Commit with:

```text
Define versioned local voice gateway contract
```

Report the commit hash, files changed, validation performed, unresolved decisions, and any changes the other three agents must make to their provisional assumptions. Leave the checkout clean and report every intentionally untracked local file.
