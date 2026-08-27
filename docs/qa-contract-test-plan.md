# Voice gateway QA contract test plan

Run `npm run test:voice-gateway`. The local WAV/policy suite is dependency-free; the black-box suite requires `VOICE_GATEWAY_BASE_URL` (for example `http://127.0.0.1:8020/v1`) and, where required, `VOICE_GATEWAY_TOKEN` and `VOICE_GATEWAY_SUCCEEDED_JOB_ID`.

| ID | Acceptance requirement | Test |
| --- | --- | --- |
| WAV-001–004 | RIFF/WAVE, PCM-16, mono, chunk consistency; bad/truncated/boundary fixtures | local |
| WAV-005 | fixed fake render is deterministic; changed text/seed changes bytes | local |
| POL-001–002 | explicit active/expired/revoked consent and complete synthesis inputs | local |
| CFG-001–003 | saved-settings precedence and endpoint protocol/credential/host policy | local contract oracle |
| REG-001 | Windows audio-play smoke remains an explicit release gate | external command |
| GW-001 | health schema, queue fields, and truthful capability states | black-box |
| GW-002 | missing/expired/revoked consent and malformed/headerless input error envelopes | black-box |
| GW-003 | server-generated voice IDs, immutable hashes, no local paths | black-box |
| GW-004 | idempotent request IDs, conflicts, bounded cancellation, pre-success audio gate | black-box |
| GW-005 | successful WAV, ETag, SHA-256, and manifest metadata agree | black-box |

## Integration-dependent coverage

| Planned ID | Requirement | State / merge gate |
| --- | --- | --- |
| CONS-001–004 | missing, malformed, expired, denied, and revoked consent; project/profile/source permission | blocked on policy evaluator and typed client |
| UP-001–004 | empty, oversized, excessive, spoofed, malformed, and wrong-content-type uploads | blocked on streaming quarantine pipeline |
| JOB-001–005 | allowed transitions, bounded cancellation, audio state gate, timeout/unreachable error, restart recovery | blocked on durable Python worker |
| DET-001–003 | fake-engine byte identity; changed seed/text divergence; manifest controls truthfulness | blocked on fake adapter and manifest writer |
| CFG-004–006 | health/synthesis endpoint equivalence, production precedence wiring, controls never silently applied | blocked on Next.js gateway client |
| SEC-001–004 | malformed JSON cannot mutate state, concurrent writes, cleanup on rejection/cancellation/failure, log/error redaction | blocked on persistence/quarantine implementation |
| WIN-001 | actual Windows System.Speech fallback renders and remains audible | blocked on a Windows voice-enabled integration host; `verify:audio-play` is source/workflow smoke only |

These are release gates, not passing claims. The production settings implementation must be wired to CFG-001–003; their local contract oracle does not claim the current environment-only adapter is compliant.

## Synthetic fixtures

`tests/contract/fixtures.mjs` provides valid PCM WAV, truncated WAV, JSON wrong-header, and an on-demand exact 25 MiB boundary WAV. No real-person recording is stored in the repository.
