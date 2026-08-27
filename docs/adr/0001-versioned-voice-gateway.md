# ADR 0001: Versioned local voice gateway

**Status:** Accepted (Sprint 0 contract)
**Date:** 2026-08-26

## Context

The Studio currently uses Windows System.Speech successfully, but its disabled local-clone adapter calls `POST /api/tts` while the XTTS prototype exposes synchronous `POST /generate` and returns raw PCM. Neither shape supports durable work, auditable consent, truthful controls, or a safely parseable artifact.

## Decision

The Next.js Studio remains the user-intent, project, review, and export surface. A separate Python gateway owns local inference, server-owned references and artifacts, engine adapters, durable jobs, hashing, and manifest creation. Its public contract is [`services/voice_server/openapi.yaml`](../../services/voice_server/openapi.yaml), versioned at `/v1`.

```text
Studio -> typed gateway client -> /v1 gateway -> durable job store -> adapter worker
                                               -> artifact/reference store
                                               -> later: analysis, diarization, evaluation, mixer
```

The gateway binds to `127.0.0.1` by default. A non-loopback binding requires an explicit token, restricted CORS origins, and a security review. Clients never send filesystem paths, model paths, or artifact paths.

### Lifecycle and reliability

- Enrollment requires a structured consent record and one or more uploaded samples. Hashes are immutable and linked to the voice resource.
- `POST /v1/synthesis` validates consent and capabilities, writes a durable job, and returns `202`. `requestId` is an idempotency key: an identical replay returns the original job; different normalized content returns `REQUEST_ID_CONFLICT`.
- Jobs progress `queued -> running -> succeeded|failed|cancelled`; cancellation is idempotent and cooperative for a running adapter.
- Only a succeeded job has retrievable audio. It is `audio/wav`, with RIFF/WAVE PCM, requested sample rate/channel/bit depth, `Content-Length`, and SHA-256 ETag.
- Every terminal success has a manifest recording consent reference, source hashes, engine/revision, seed, requested controls, accepted/approximated/ignored/rejected controls, timings, and output metadata.
- Retry only an unchanged `requestId`; callers poll jobs. The gateway may retry an internal transient adapter failure only when no output was committed.
- On restart, persisted queued jobs resume or fail deterministically with `ENGINE_UNAVAILABLE`; a formerly running job is recovered as queued only if no engine invocation was confirmed. Partial artifacts are quarantined and never exposed.
- Voice deletion revokes first, cancels queued work, blocks future generation, removes local reference/profile material per retention policy, and returns an audit record of affected jobs. Existing derived outputs are retained or deleted according to the caller's documented retention policy, but are always marked affected.

### Capability truthfulness

`GET /v1/capabilities` is the sole support matrix. Each feature is `supported`, `unsupported`, or `planned`; guide performance and diarization are reserved but default to `planned`/`unsupported` until implemented. The request can name controls, while the result tells precisely what an adapter applied. Unsupported required behavior fails with `CAPABILITY_UNSUPPORTED`; no control may be silently dropped. Engine-specific options live only in a namespaced `extensions` object.

### Compatibility and migration

`/v1` is additive and stable. Backward-compatible fields may be added; fields, enum values, and semantics are not removed or changed within v1. Breaking changes require `/v2`, a migration guide, dual-read support during the deprecation window, and contract fixtures for both versions.

1. Keep the Windows System.Speech path unchanged and label its actual capability limits.
2. Implement a fake gateway and contract tests against this OpenAPI document.
3. Replace the placeholder adapter with the typed `/v1` client and project-derived endpoint configuration; environment variables seed defaults only.
4. Rework the XTTS prototype as an internal adapter, not a public compatibility endpoint. It must return WAV through job artifacts and advertise only measured support.
5. Add real adapters only after the evaluation branch pins a revision and capability evidence.

## Rejected alternatives

- **Keep direct `/api/tts` and `/generate` calls:** incompatible contracts, paths leak across the trust boundary, and raw PCM is ambiguous.
- **Make inference synchronous in Next.js or FastAPI requests:** cannot provide cancellation, restart recovery, bounded concurrency, or reliable progress.
- **Expose model-specific fields publicly:** prevents engine comparison and makes clients claim unsupported features.
- **A boolean consent flag:** cannot enforce authority, scope, expiry, revocation, source linkage, or auditability.
- **Return arbitrary output paths or signed URLs only:** output paths are an exposure and portability hazard; local v1 returns verified WAV bytes.

## Trust boundaries and operational defaults

- Treat samples, consent evidence, tokens, source hashes, and project text as sensitive local data. Do not log raw samples, tokens, or filesystem paths.
- Stream uploads to quarantine, enforce server limits (recommended: 10 samples, 25 MiB each, 100 MiB request), decode/validate containers, and atomically promote accepted files.
- The Studio stores endpoint/engine selection but never tokens in project JSON. Resolve tokens from a local secret provider.
- Verify WAV headers and non-empty decoded PCM before committing an artifact. All generated paths are server-generated, content-addressed, and constrained beneath the artifact root.
- The gateway advertises only a configured CORS Studio origin; wildcard CORS and unauthenticated LAN mode are prohibited.

## Consequences

Python gains ownership of durable state and inference behavior; TypeScript must use the gateway client rather than emulate it. The existing XTTS service is explicitly a prototype until migrated. The architecture deliberately does not select a final model, promise emotion/performance transfer, or promise diarization.
