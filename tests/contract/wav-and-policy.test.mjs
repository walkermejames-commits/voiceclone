import test from "node:test";
import assert from "node:assert/strict";
import { MAX_SAMPLE_BYTES, WAV_FORMAT, activeConsent, makePcmWav, parsePcmWav, sha256, synthesisRequest, wavFixtures } from "./fixtures.mjs";

test("WAV-001 valid synthetic fixture is RIFF/WAVE PCM 16-bit mono", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(parsePcmWav(wavFixtures.valid)).filter(([key]) => ["format", "sampleRateHz", "channels", "bitDepth"].includes(key))), WAV_FORMAT);
});
test("WAV-002 rejects JSON masquerading as audio and truncated headers", () => {
  for (const fixture of [wavFixtures.wrongHeader, wavFixtures.truncated]) assert.throws(() => parsePcmWav(fixture));
});
test("WAV-003 detects RIFF and PCM-data size corruption", () => {
  const badRiff = Buffer.from(wavFixtures.valid); badRiff.writeUInt32LE(1, 4);
  const badData = Buffer.from(wavFixtures.valid); badData.writeUInt32LE(999, 40);
  assert.throws(() => parsePcmWav(badRiff)); assert.throws(() => parsePcmWav(badData));
});
test("WAV-004 boundary-size fixture is exact and remains parseable", () => {
  const boundary = wavFixtures.boundarySize(); assert.equal(boundary.length, MAX_SAMPLE_BYTES); assert.equal(parsePcmWav(boundary).bytes, MAX_SAMPLE_BYTES);
});
test("WAV-005 synthetic deterministic fake output is byte stable for the same normalized input", () => {
  const request = synthesisRequest({ requestId: "00000000-0000-4000-8000-000000000001" });
  const render = (value) => makePcmWav({ samples: [...Buffer.from(`${value.text}:${value.seed}`)].map((byte) => (byte - 128) * 128) });
  assert.equal(sha256(render(request)), sha256(render({ ...request, text: request.text.trim() })));
  assert.notEqual(sha256(render(request)), sha256(render({ ...request, seed: request.seed + 1 })));
  assert.notEqual(sha256(render(request)), sha256(render({ ...request, text: "Changed text." })));
});
test("POL-001 consent fixture differentiates active, expired, and revoked records", () => {
  assert.equal(activeConsent().revocation.state, "active");
  assert.ok(Date.parse(activeConsent({ expiresAt: "2000-01-01T00:00:00.000Z" }).expiresAt) < Date.now());
  assert.equal(activeConsent({ state: "revoked" }).revocation.state, "revoked");
});
test("POL-002 synthesis fixture has all immutable inputs required for idempotency", () => {
  const request = synthesisRequest();
  assert.match(request.requestId, /^[0-9a-f-]{36}$/i); assert.equal(request.output.format, "wav"); assert.equal(request.output.bitDepth, 16); assert.ok(request.text.length > 0);
});
