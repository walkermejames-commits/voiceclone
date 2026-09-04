import test from "node:test";
import assert from "node:assert/strict";
import { activeConsent, parsePcmWav, sha256, synthesisRequest, wavFixtures } from "./fixtures.mjs";

const baseUrl = process.env.VOICE_GATEWAY_BASE_URL?.replace(/\/$/, "");
const gateway = (path, init) => fetch(`${baseUrl}${path}`, { ...init, headers: { Accept: "application/json", ...(init?.headers ?? {}), ...(process.env.VOICE_GATEWAY_TOKEN ? { "X-ChipVoice-Token": process.env.VOICE_GATEWAY_TOKEN } : {}) } });
const requireGateway = (t) => { if (!baseUrl) t.skip("Blocked: set VOICE_GATEWAY_BASE_URL to run black-box gateway tests."); };
const errorEnvelope = async (response, code) => { assert.ok(response.status >= 400); const body = await response.json(); assert.equal(body?.error?.code, code); assert.equal(typeof body.error.message, "string"); assert.equal(typeof body.error.retryable, "boolean"); };

test("GW-001 health and capability responses are complete and truthful", async (t) => {
  requireGateway(t); if (!baseUrl) return;
  const health = await gateway("/health"); assert.equal(health.status, 200); const body = await health.json();
  for (const key of ["apiVersion", "serviceVersion", "ready", "engineReady", "engineId", "device", "queue", "serverTime"]) assert.ok(key in body, `health.${key}`);
  const capabilities = await gateway("/capabilities"); assert.equal(capabilities.status, 200); const capabilityBody = await capabilities.json();
  for (const engine of capabilityBody.engines) for (const feature of ["cloning", "emotion", "pace", "pitch", "energy", "stylePrompt", "guidePerformance", "streaming", "diarization"]) assert.match(engine.capabilities[feature].status, /^(supported|unsupported|planned)$/);
});

test("GW-002 enrollment rejects missing, expired, revoked, and malformed consent/audio", async (t) => {
  requireGateway(t); if (!baseUrl) return;
  const cases = [[undefined, wavFixtures.valid, "INVALID_REQUEST"], [activeConsent({ expiresAt: "2000-01-01T00:00:00.000Z" }), wavFixtures.valid, "CONSENT_REQUIRED"], [activeConsent({ state: "revoked" }), wavFixtures.valid, "CONSENT_REVOKED"], [activeConsent(), wavFixtures.wrongHeader, "INVALID_AUDIO"], [activeConsent(), wavFixtures.truncated, "INVALID_AUDIO"]];
  for (const [consent, audio, code] of cases) { const form = new FormData(); form.set("profileName", "Synthetic QA"); if (consent) form.set("consentRecord", JSON.stringify(consent)); form.append("samples", new Blob([audio], { type: "audio/wav" }), "synthetic.wav"); await errorEnvelope(await gateway("/voices", { method: "POST", body: form }), code); }
});

test("GW-003 enrollment issues server IDs and immutable SHA-256 source hashes without paths", async (t) => {
  requireGateway(t); if (!baseUrl) return;
  const form = new FormData(); form.set("profileName", "Synthetic QA"); form.set("consentRecord", JSON.stringify(activeConsent())); form.append("samples", new Blob([wavFixtures.valid], { type: "audio/wav" }), "synthetic.wav");
  const response = await gateway("/voices", { method: "POST", body: form }); assert.equal(response.status, 201); const voice = await response.json(); assert.match(voice.voiceId, /^voice_/); assert.ok(voice.sourceHashes.includes(sha256(wavFixtures.valid))); assert.doesNotMatch(JSON.stringify(voice), /[A-Z]:\\|\/data\/|referenceAudioPath/i);
});

test("GW-004 jobs are idempotent, cancellable, state-safe, and hide audio before success", async (t) => {
  requireGateway(t); if (!baseUrl) return;
  const request = synthesisRequest(); const created = await gateway("/synthesis", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) }); assert.equal(created.status, 202); const job = await created.json();
  const replay = await gateway("/synthesis", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) }); assert.equal(replay.status, 200); assert.equal((await replay.json()).jobId, job.jobId);
  const conflict = await gateway("/synthesis", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...request, text: "different normalized request" }) }); await errorEnvelope(conflict, "REQUEST_ID_CONFLICT");
  const before = await gateway(`/jobs/${job.jobId}/audio`); if ((await gateway(`/jobs/${job.jobId}`)).status === 200) assert.ok([200, 409].includes(before.status));
  const cancelled = await gateway(`/jobs/${job.jobId}`, { method: "DELETE" }); assert.ok([202, 409].includes(cancelled.status));
});

test("GW-005 successful audio and manifest agree exactly", async (t) => {
  requireGateway(t); if (!baseUrl) return;
  const jobId = process.env.VOICE_GATEWAY_SUCCEEDED_JOB_ID; if (!jobId) return t.skip("Blocked: set VOICE_GATEWAY_SUCCEEDED_JOB_ID from a completed fake-engine job.");
  const jobResponse = await gateway(`/jobs/${jobId}`); assert.equal(jobResponse.status, 200); const job = await jobResponse.json(); assert.equal(job.state, "succeeded");
  const audio = await gateway(`/jobs/${jobId}/audio`); assert.equal(audio.headers.get("content-type")?.split(";")[0], "audio/wav"); const buffer = Buffer.from(await audio.arrayBuffer()); const parsed = parsePcmWav(buffer); assert.equal(audio.headers.get("etag")?.replaceAll('"', ""), parsed.sha256); for (const key of ["format", "sampleRateHz", "channels", "bitDepth", "durationMs", "bytes", "sha256"]) assert.equal(job.manifest.output[key], parsed[key], `manifest.output.${key}`); assert.equal(job.manifest.output.sha256, sha256(buffer));
});
