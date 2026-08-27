import { createHash, randomUUID } from "node:crypto";

export const WAV_FORMAT = Object.freeze({ format: "wav", sampleRateHz: 24000, channels: 1, bitDepth: 16 });
export const MAX_SAMPLE_BYTES = 25 * 1024 * 1024;

export function makePcmWav({ sampleRateHz = 24000, channels = 1, bitDepth = 16, samples = [0, 1200, -1200, 600] } = {}) {
  if (bitDepth !== 16) throw new Error("Synthetic fixture only supports PCM 16-bit.");
  const bytesPerSample = bitDepth / 8;
  const data = Buffer.alloc(samples.length * channels * bytesPerSample);
  for (let index = 0; index < samples.length * channels; index += 1) data.writeInt16LE(samples[index % samples.length], index * bytesPerSample);
  const wav = Buffer.alloc(44 + data.length);
  wav.write("RIFF", 0, "ascii"); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8, "ascii");
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(channels, 22);
  wav.writeUInt32LE(sampleRateHz, 24); wav.writeUInt32LE(sampleRateHz * channels * bytesPerSample, 28);
  wav.writeUInt16LE(channels * bytesPerSample, 32); wav.writeUInt16LE(bitDepth, 34); wav.write("data", 36, "ascii");
  wav.writeUInt32LE(data.length, 40); data.copy(wav, 44);
  return wav;
}

export const wavFixtures = Object.freeze({
  valid: makePcmWav(),
  truncated: makePcmWav().subarray(0, 43),
  wrongHeader: Buffer.from('{"not":"audio"}', "utf8"),
  // Boundary fixture uses the maximum accepted sample size minus the RIFF header; it is generated on demand, never committed as a large blob.
  boundarySize: () => {
    const wav = Buffer.concat([makePcmWav().subarray(0, 44), Buffer.alloc(MAX_SAMPLE_BYTES - 44)]);
    wav.writeUInt32LE(wav.length - 8, 4); wav.writeUInt32LE(wav.length - 44, 40);
    return wav;
  },
});

export function sha256(buffer) { return createHash("sha256").update(buffer).digest("hex"); }

export function parsePcmWav(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 44 || buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") throw new Error("Expected RIFF/WAVE container.");
  if (buffer.readUInt32LE(4) + 8 !== buffer.length) throw new Error("RIFF chunk size does not match file length.");
  let offset = 12; let format; let data;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString("ascii", offset, offset + 4); const size = buffer.readUInt32LE(offset + 4); const start = offset + 8; const end = start + size;
    if (end > buffer.length) throw new Error(`Truncated ${id} chunk.`);
    if (id === "fmt ") format = buffer.subarray(start, end);
    if (id === "data") data = buffer.subarray(start, end);
    offset = end + (size % 2);
  }
  if (!format || format.length < 16 || !data) throw new Error("WAV must contain fmt and data chunks.");
  const audioFormat = format.readUInt16LE(0), channels = format.readUInt16LE(2), sampleRateHz = format.readUInt32LE(4), bitDepth = format.readUInt16LE(14);
  const blockAlign = format.readUInt16LE(12);
  if (audioFormat !== 1 || bitDepth !== 16 || blockAlign !== channels * 2 || data.length % blockAlign !== 0) throw new Error("Expected aligned PCM 16-bit data.");
  return { format: "wav", sampleRateHz, channels, bitDepth, bytes: buffer.length, durationMs: Math.round((data.length / blockAlign / sampleRateHz) * 1000), sha256: sha256(buffer), data };
}

export function activeConsent({ expiresAt = "2099-01-01T00:00:00.000Z", state = "active" } = {}) {
  return { subject: "Synthetic test performer", confirmer: "QA test", confirmedAt: "2026-08-26T12:00:00.000Z", evidenceReference: "local://qa/consent/synthetic", allowedUses: ["local-synthesis"], expiresAt, revocation: { state, revokedAt: state === "revoked" ? "2026-08-27T00:00:00.000Z" : null, reason: state === "revoked" ? "QA fixture" : null }, sourceHashes: [sha256(wavFixtures.valid)] };
}

export function synthesisRequest(overrides = {}) {
  return { requestId: randomUUID(), projectId: "project_contract_01", voiceId: "voice_contract_0001", text: "Synthetic contract fixture.", language: "en", seed: 12345, controls: { emotion: "neutral", pace: "normal", pitch: "normal", energy: "normal" }, output: { ...WAV_FORMAT }, ...overrides };
}
