# Voice gateway implementation and merge sequence

The architecture contract is merged first. Do not change its endpoint shapes independently; propose changes as a versioned contract PR with fixtures.

| Order | Branch / owner | Implementation scope | Must consume / prove | Merge gate |
| --- | --- | --- | --- | --- |
| 1 | `ai/voice-gateway-contract` / technical lead | OpenAPI, ADR, acceptance checklist | Baseline for all work | YAML parses; references and required fields reviewed |
| 2 | Python voice gateway | `/v1` routes, durable store/worker, fake adapter, WAV writer, auth/CORS/limits | Exact OpenAPI responses and errors | Fake enrollment -> 202 job -> valid non-silent WAV; restart/cancel/idempotency tests |
| 3 | Reference audio pipeline | Stream/quarantine, analysis, consent policy, source hashes, enrollment/revocation | `ConsentRecord`, `VoiceResource`, `INVALID_AUDIO` | Denied/revoked/expired and malformed/oversize media tests |
| 4 | Next.js data/jobs | Typed client, project settings context, persistence/migration, polling/progress | No filesystem paths or environment-only selected endpoint | Contract fixture tests; Windows System.Speech remains usable |
| 5 | Performance control | Direction compiler and adapter mappings | `RequestedControls`, `AppliedControls`, capabilities | Every requested control is applied, approximated, rejected, or ignored visibly |
| 6 | Diarization/character mapping | Optional adapters and correction data | Reserved capability/extension shape only | Remains `planned`/`unsupported` until measured |
| 7 | Studio UI | Enrollment/review controls, capability labels, job cancellation | Typed client resources and manifest | Accessible disabled/unsupported states and consent warnings |
| 8 | QA/regression then integration reviewer | Fake-gateway end-to-end and cross-branch compatibility | Contract acceptance tests below | No consent bypass, invalid WAV, missing manifest, or hidden control drop |

## Contract checklist and acceptance tests

| Contract item | Acceptance test |
| --- | --- |
| `GET /v1/health` / `HealthResponse` | Gateway reachable when engine is unavailable returns HTTP 200 with `ready: false`, engine readiness, device, and all queue counters. |
| `GET /v1/capabilities` / `EngineCapabilities` | Fake and Windows/XTTS adapters report every required feature as `supported`, `unsupported`, or `planned`; no UI defaults to supported. |
| `POST /v1/voices` / multipart + `ConsentRecord` | Valid consented WAV is hashed and creates a pending/ready voice; missing subject/evidence/source hash, expiry, or active revocation is rejected. |
| `GET /v1/voices/{voiceId}` / `VoiceResource` | Response contains enrollment state, immutable source hashes, engine identity, and capability snapshot without paths. |
| `DELETE /v1/voices/{voiceId}` / `DeletionAudit` | Revocation blocks a later synthesis with `CONSENT_REVOKED`; repeated delete is safe and returns audit data. |
| `POST /v1/synthesis` / `SynthesisRequest` | Required IDs, text, BCP-47 language, seed, controls, and WAV requirements validate; response is `202` with a durable queued job. |
| request idempotency | Same normalized request and `requestId` returns the same job (`200`); changed content returns `409 REQUEST_ID_CONFLICT`. |
| consent + capability policy | Revoked consent gives `CONSENT_REVOKED`; missing/expired consent gives `CONSENT_REQUIRED`; an unsupported requested control gives `CAPABILITY_UNSUPPORTED`, never silent success. |
| `GET /v1/jobs/{jobId}` / `JobResource` | Observe queued, running, succeeded, failed, and cancelled fixtures; progress is structured and terminal error is structured. |
| `DELETE /v1/jobs/{jobId}` | Queued cancellation reaches `cancelled`; running cancellation is cooperative; repeated cancellation is idempotent; terminal non-cancelled job returns `JOB_TERMINAL`. |
| `GET /v1/jobs/{jobId}/audio` | Before success it returns `409 JOB_NOT_READY`; after fake-engine success it is `audio/wav`, has RIFF/WAVE headers, requested format, non-silent PCM, length >=44, and ETag equal to manifest SHA-256. |
| `GenerationManifest` | Success includes engine/revision, consent reference, source hashes, seed, requested and applied control groups, timings, WAV metadata, duration, and output SHA-256. |
| restart / partial failure | Persisted queued work recovers; interrupted running work is deterministically requeued/failed with diagnostics; incomplete artifacts are never retrievable. |
| local security | Loopback is default; LAN bind without token fails startup; allowed CORS origin succeeds and an unlisted origin fails; traversal-looking names/paths never escape server storage. |

## Contract changes each agent must make

- The current `POST /api/tts`, `POST /generate`, `/health`, `/voices`, raw PCM response, and JSON `outputPath` are obsolete external assumptions. New code targets only `/v1` endpoints and obtains audio from the job-audio endpoint.
- Use `POST /v1/synthesis` (not `generations`) and `GET /v1/health` (not `/healthz`) as the normative Sprint 0 contract. The roadmap's earlier names are superseded by ADR 0001 because a single consistent base path is less error-prone.
- `requestId` is a UUID idempotency key, and requests must include `projectId`, `voiceId`, `text`, `language`, `seed`, `controls`, and strict WAV output requirements.
- Clients must not send `referenceAudioPath`, `outputPath`, or any server filesystem path. Upload samples only through enrollment; use returned IDs.
- UI and adapters must read actual support from `/v1/capabilities`, and render applied-control metadata from the completed job instead of assuming emotion/pitch/etc. worked.
- Persist the gateway voice ID, engine ID/revision, source hashes, consent/audit reference, job ID, and manifest/output hash. Do not persist gateway tokens in project JSON.
- The prototype's optimistic clone/emotion/pitch booleans are not proof of support. Keep cloning disabled unless capability discovery and consent checks pass.
