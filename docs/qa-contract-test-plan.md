# Voice gateway QA contract test plan

Single verification command:

```powershell
npm run test:voice-gateway
```

That runs:

1. Local Node contract tests (`tests/contract/*.test.mjs`)
2. Next.js client fixture tests (`tests/contract/*.test.ts`)
3. Unit tests for the typed client (`npm run verify:voice-gateway`)
4. Live FastAPI contract/security tests plus the Python service suite (`npm run test:python-contract`)

Optional remote black-box: set `VOICE_GATEWAY_BASE_URL` (for example `http://127.0.0.1:8020/v1`) and run `npm run test:gateway`.

| ID | Requirement | Test |
| --- | --- | --- |
| CT-OPENAPI-001 | Live `/v1/health` matches implementation OpenAPI required fields | `tests/contract/python/test_live_gateway_contract.py` |
| CT-OPENAPI-002 | Live `/v1/capabilities` feature-support objects | same |
| CT-OPENAPI-003 | Documents the split between `docs/voice-gateway/openapi.yaml` and `services/voice_server/openapi.yaml` | same |
| CT-OPENAPI-004 | FastAPI exposes every `/v1` route | same |
| CT-AUTH-001 | Health is unauthenticated; other `/v1` routes require the token when configured | same |
| CT-SYN-001 | Synthesis validation and unsupported controls | same |
| CT-JOB-001 | Job lifecycle, audio gate, terminal `JOB_TERMINAL` | same |
| CT-IDEM-001/002 | Replay 200, conflict 409, duplicate-request race | same |
| CT-CANCEL-001 | Cancellation race stays cancelled | same |
| CT-ENROLL-001 | Failed multi-sample enrollment leaves no files | same |
| CT-TRAV-001 | `voiceId`/`jobId` traversal rejected | same |
| CT-CONSENT-001 | Expired/revoked consent and post-delete synthesis | same |
| CT-ERR-001 | Error envelope includes `retryable` | same |
| CT-AUDIO-001 | WAV download ETag/metadata/length | same |
| NX-001–008 | Next.js client parses live fixtures; settings and consent still fail closed | `tests/contract/next-gateway-client.test.ts` |
| WAV-001–005 | Synthetic WAV fixtures | `tests/contract/wav-and-policy.test.mjs` |
| CFG-001–003 | Settings precedence oracle | `tests/contract/configuration-and-regression.test.mjs` |
| GW-001–005 | Optional HTTP black-box against a running origin | `tests/contract/gateway.blackbox.test.mjs` |

## Known contract split (unresolved)

After merging the amended architecture contract, two OpenAPI documents exist:

- `services/voice_server/openapi.yaml` — the document the running FastAPI service implements (`apiVersion`/`ready`/`state`/`phase`, `voice_`/`job_` prefixes, `REQUEST_ID_CONFLICT`, `JOB_TERMINAL`, cancel HTTP 202).
- `docs/voice-gateway/openapi.yaml` — later amendment (`ok`/`status`/`stage`, unprefixed resource IDs, `IDEMPOTENCY_CONFLICT`, `JOB_NOT_CANCELLABLE`, cancel HTTP 200, different consent fields).

Live gateway tests bind to the implementation spec. Architecture should collapse the two documents. Tests do **not** weaken assertions to hide this.

The Next.js Zod client originally required the first Python shape (`ok`, top-level `supportsCloning`, job `status`). Fixture tests proved it could not parse the reconciled gateway; the client schemas now accept both shapes.

## Synthetic fixtures

`tests/contract/fixtures.mjs` remains the committed WAV/consent/synthesis factory. No real-person recordings are stored.
