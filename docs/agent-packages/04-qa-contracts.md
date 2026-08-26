# Agent 4 Package: Contract and Audio QA Engineer

## Working copy

- Checkout: the root of your assigned clone or worktree
- Branch: `ai/contract-tests`
- Base commit: `4969c01`

Work only in your assigned clone or worktree. Do not switch branches and do not modify another agent's checkout.

## Mission

Build the independent verification layer for Sprint 0. Test the public voice-gateway contract, consent policy behavior, deterministic WAV generation, settings precedence, capability truthfulness, failure handling, and the existing Windows audio-play fallback.

You are the test owner, not a second implementation team. Do not repair production code silently inside tests. A test that exposes a defect should fail clearly and document the expected behavior.

## Required reading

1. `README.md`
2. `docs/voice-clone-research-roadmap.md`
3. `docs/ai-team-prompts.md`, especially Shared Operating Rules and Prompt 10
4. `scripts/doctor.mjs`
5. `scripts/verify-audio-play.mjs`
6. `lib/server/voice-engines/**`
7. `lib/server/projects.ts`
8. Existing API routes for consent, voice profiles, uploads, generation, and recordings

The architecture agent owns the final contract on branch `ai/voice-gateway-contract`. Until it is integrated, target the provisional /v1 endpoints in this brief. Keep expected schemas and reusable fixtures centralized so changes are easy to review.

## Required test matrix

### Contract and lifecycle

- Health and capability responses validate against the agreed schema.
- Enrollment rejects missing, malformed, expired, denied, and revoked consent.
- Enrollment rejects empty, oversized, excessive, spoofed, or malformed audio files.
- Enrollment uses server-generated identifiers and reports immutable SHA-256 source hashes.
- Duplicate synthesis `requestId` values are idempotent.
- Job transitions follow only allowed state transitions.
- Cancellation is bounded and produces a stable final state.
- Audio is unavailable before success and available after success.
- Every error uses the documented envelope and stable code.

### Audio validity and determinism

- Output begins with RIFF/WAVE and has internally consistent chunk sizes.
- Output is PCM 16-bit mono at the declared sample rate.
- Duration and byte length stay within configured limits.
- Manifest duration, format, channels, sample rate, and SHA-256 match the file.
- The same normalized request and seed produce byte-identical fake WAV output.
- A changed seed or text produces a different output when required by the contract.
- Headerless PCM, JSON masquerading as audio, truncated WAV, and wrong content type are rejected.

### Next.js policy and configuration

- Saved project settings override environment defaults.
- Environment values initialize new projects but do not override later saved settings.
- Health and synthesis resolve the same endpoint.
- Non-HTTP protocols, credentials in URLs, and disallowed hosts are rejected.
- Project consent alone is insufficient.
- Profile consent alone is insufficient.
- Every linked source requires permission for cloning and intended use.
- Revocation after enrollment blocks later synthesis.
- Unsupported controls are not sent and are not reported as applied.
- Offline, disabled, and unsupported engine states remain distinct.

### Regression and resilience

- Windows System Speech fallback and current audio-play verification still pass.
- Timeouts and unreachable services produce useful bounded errors.
- Malformed gateway JSON cannot corrupt project state.
- Concurrent project writes cannot silently lose consent or job state.
- Temporary files are cleaned after rejection, cancellation, and failure.
- Logs and API errors do not contain tokens, full local paths, or reference audio bytes.

## Deliverables

1. A written test plan mapping every acceptance requirement to a test identifier.
2. Small reusable WAV fixtures: valid, truncated, wrong-header, and boundary-size.
3. Black-box gateway contract tests that can run against a configurable base URL.
4. Focused TypeScript tests for consent and settings behavior, ready to run after the implementation branch is integrated.
5. Dependency-free smoke checks where practical.
6. A single documented verification command for local development and CI.
7. A concise known-gaps report separating blocked tests from failed tests.
8. No real person's voice sample in the repository. Use synthetic fixtures only.

## Parallel-work rule

Your branch does not yet contain the Python or Next.js implementations. Do not fabricate passing results. Build tests against the provisional contract, mark genuinely integration-dependent cases clearly, and provide the integration captain with the exact order for running them after the other commits are cherry-picked.

Avoid editing production implementation files unless a tiny test seam is essential and explicitly justified in your handoff. Never weaken an assertion because current code fails.

## Verification

Run every available existing check plus your test entrypoints:

```powershell
npm run doctor
npm run verify:audio-play
npm run typecheck
npm run lint
npm run build
git diff --check
git status --short
```

Run Python or black-box tests when their dependencies are available. Record exact commands, pass/fail/blocked counts, and environment assumptions. Do not download speech models or use copyrighted or non-consented voice recordings.

## Handoff

Commit with:

```text
Add voice gateway contract and audio regression tests
```

Report the commit hash, test inventory, commands and results, expected failures before integration, fixtures added, uncovered risks, and the exact post-merge verification sequence. Leave the checkout clean and report every intentionally untracked local file.
