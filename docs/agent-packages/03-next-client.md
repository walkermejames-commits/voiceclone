# Agent 3 Package: Next.js Gateway and Consent Engineer

## Working copy

- Checkout: the root of your assigned clone or worktree
- Branch: `ai/next-gateway-client`
- Base commit: `4969c01`

Work only in your assigned clone or worktree. Do not switch branches and do not modify another agent's checkout.

## Mission

Replace the placeholder local-clone assumptions with a typed, testable Next.js client for the versioned Python voice gateway. Make saved project settings drive health checks and synthesis, enforce consent at the final server-side generation boundary, and report capabilities honestly in the UI.

Do not implement Python inference, model selection, diarization, DSP, or a broad UI redesign.

## Required reading

1. `README.md`
2. `docs/voice-clone-research-roadmap.md`
3. `docs/ai-team-prompts.md`, especially Shared Operating Rules and Prompt 7
4. `lib/server/voice-engines/**`
5. `lib/server/projects.ts`
6. `lib/shared/types.ts`
7. `app/health/page.tsx`
8. `app/projects/[id]/settings/page.tsx`
9. All generation, consent, reference-asset, and voice-profile API routes

The architecture agent owns the final OpenAPI contract on branch `ai/voice-gateway-contract`. Until integrated, use the provisional /v1 endpoints described below and keep wire schemas isolated.

## Provisional gateway behavior

Consume:

- `GET /v1/health`
- `GET /v1/capabilities`
- `POST /v1/voices`
- `GET /v1/voices/{voiceId}`
- `DELETE /v1/voices/{voiceId}`
- `POST /v1/synthesis`, returning HTTP 202
- `GET /v1/jobs/{jobId}`
- `DELETE /v1/jobs/{jobId}`
- `GET /v1/jobs/{jobId}/audio`, returning `audio/wav`

Synthesis is asynchronous. Submit a stable `requestId`, then poll with bounded exponential backoff and an overall deadline. Download audio only for a succeeded job. Validate response bodies at runtime with Zod before trusting them. Reject content that is not a parseable WAV before persisting it.

## Configuration requirements

- Project settings are the runtime source of truth for selected engine, local URL, enabled state, and experimental flags.
- Environment variables provide defaults only when a project is created.
- Normalize and validate the gateway URL. Default to loopback and reject unsupported protocols.
- Do not accept an arbitrary request-supplied URL at the generation endpoint.
- Keep shared tokens server-only and out of project JSON, browser props, logs, and client bundles.
- Add bounded connect/request/poll timeouts and useful failure messages.
- Health checks and synthesis must use the same resolved configuration.
- Capability discovery must control which performance fields are enabled or sent.

## Consent enforcement

Create one server-side policy function used immediately before enrollment and synthesis. It must fail closed unless all applicable checks pass:

1. Project cloned-voice consent is confirmed.
2. Selected voice profile consent is confirmed and not revoked or expired.
3. Every linked reference asset has confirmed permission for cloning and the current intended use.
4. The selected profile actually owns or links the requested reference assets.
5. Required evidence/audit fields are present.

Return stable internal error codes such as `CONSENT_REQUIRED`, `CONSENT_REVOKED`, and `REFERENCE_PERMISSION_REQUIRED`. Do not rely on disabled buttons or client-side checks for enforcement. Record a consent snapshot and source hashes in the generation manifest without exposing sensitive filesystem paths.

## Capability truthfulness

Update the engine abstraction so controls have explicit support states. Unsupported emotion, pitch, energy, stage direction, streaming, diarization, or guide-performance options must be disabled or labeled unavailable and must not be silently sent. Windows System Speech must only advertise behavior it actually applies.

Do not make controls disappear based solely on a temporary health failure. Distinguish unsupported, configured-but-offline, and available.

## Deliverables

1. A focused gateway client under `lib/server/voice-gateway/**` or an equivalent established server boundary.
2. Zod schemas for every external gateway response.
3. Project-setting resolution used consistently by settings, health, enrollment, and synthesis.
4. A centralized consent policy with focused tests.
5. Enrollment and synthesis integration through the existing voice-engine registry.
6. Safe asynchronous job polling and WAV validation.
7. Actionable server and UI errors without stack traces or secrets.
8. Tests covering settings precedence, URL validation, consent combinations, capability mapping, timeouts, malformed responses, idempotent request IDs, and invalid audio.
9. Documentation of required server-only environment variables.

## Ownership boundaries

Prefer `lib/server/**`, `lib/shared/**`, relevant API routes, and minimal Settings/Voice Lab changes. Avoid unrelated component styling. Do not modify `services/**`. Preserve Windows speech fallback behavior and existing project data through normalization/migration.

## Verification

Run:

```powershell
npm run doctor
npm run verify:audio-play
npm run typecheck
npm run lint
npm run build
git diff --check
git status --short
```

Add focused tests using the repository's existing tooling. If dependencies are unavailable, run every dependency-free check and report exactly what could not run. Do not weaken validation to make tests pass.

## Handoff

Commit with:

```text
Connect projects to versioned voice gateway
```

Report the commit hash, files changed, consent rules enforced, settings precedence, tests and results, unresolved contract questions, and manual verification steps. Leave the checkout clean and report every intentionally untracked local file.
