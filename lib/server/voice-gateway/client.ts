import { z } from "zod";

const gatewayErrorSchema = z.object({ error: z.object({ code: z.string(), message: z.string(), retryable: z.boolean() }) });
export const capabilitiesSchema = z.object({
  engineId: z.string(), engineKind: z.string(), engineRevision: z.string(), displayName: z.string(), description: z.string(),
  supportsCloning: z.boolean(), supportsEmotion: z.boolean(), supportsPace: z.boolean(), supportsPitch: z.boolean(), supportsEnergy: z.boolean(),
  supportsStylePrompt: z.boolean(), supportsGuidePerformance: z.boolean(), supportsStreaming: z.boolean(), supportsDiarization: z.boolean(),
  languages: z.array(z.string()).min(1), output: z.object({ formats: z.array(z.literal("wav")), codec: z.literal("pcm_s16le"), channels: z.literal(1), bitDepth: z.literal(16), defaultSampleRateHz: z.literal(24000), sampleRatesHz: z.array(z.literal(24000)) }),
}).strict();
const consentSchema = z.object({ subjectName: z.string(), subjectRole: z.enum(["voice-owner", "performer"]), confirmedBy: z.string(), confirmedAt: z.string(), evidenceReference: z.string(), allowedUses: z.array(z.string()), expiresAt: z.string().nullable(), status: z.string(), revoked: z.boolean(), revokedAt: z.string().nullable(), sourceHashes: z.array(z.string()), notes: z.string().optional() });
export const voiceSchema = z.object({ voiceId: z.string(), profileName: z.string(), status: z.enum(["ready", "deleted"]), createdAt: z.string(), updatedAt: z.string(), engineId: z.string(), engineKind: z.string(), sampleCount: z.number(), sourceHashes: z.array(z.string()), samples: z.array(z.object({ sampleId: z.string(), sha256: z.string(), durationMs: z.number(), sampleRateHz: z.number(), channels: z.number(), byteLength: z.number() })), consent: consentSchema, capabilities: capabilitiesSchema }).strict();
export const jobSchema = z.object({ jobId: z.string(), requestId: z.string(), projectId: z.string(), voiceId: z.string(), status: z.enum(["queued", "running", "succeeded", "failed", "cancelled"]), progress: z.object({ percent: z.number(), stage: z.string(), message: z.string() }), createdAt: z.string(), updatedAt: z.string(), startedAt: z.string().nullable(), completedAt: z.string().nullable(), error: z.object({ code: z.string(), message: z.string(), retryable: z.boolean() }).nullable(), manifest: z.record(z.string(), z.unknown()).nullable() }).strict();

export type GatewayCapabilities = z.infer<typeof capabilitiesSchema>;
export type GatewayVoice = z.infer<typeof voiceSchema>;
export type GatewayJob = z.infer<typeof jobSchema>;

export class GatewayError extends Error { constructor(public code: string, message: string, public retryable = false) { super(message); } }

function baseUrl(value: string) {
  const url = new URL(value);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new GatewayError("VALIDATION_ERROR", "Gateway URL must use HTTP or HTTPS.");
  if (url.username || url.password) throw new GatewayError("VALIDATION_ERROR", "Gateway URL must not contain credentials.");
  return url.toString().replace(/\/$/, "").replace(/\/v1$/, "") + "/v1";
}
function headers(extra: HeadersInit = {}) { return { ...extra, ...(process.env.LOCAL_TTS_SERVER_TOKEN ? { "X-ChipVoice-Token": process.env.LOCAL_TTS_SERVER_TOKEN } : {}) }; }
async function request(url: string, init: RequestInit, timeout = 10_000) {
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), timeout);
  try { return await fetch(url, { ...init, headers: headers(init.headers), signal: controller.signal, cache: "no-store" }); }
  catch { throw new GatewayError("ENGINE_UNAVAILABLE", "The configured local voice gateway is unreachable.", true); }
  finally { clearTimeout(timer); }
}
async function bodyOrError(response: Response) {
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) { const parsed = gatewayErrorSchema.safeParse(json); throw new GatewayError(parsed.success ? parsed.data.error.code : "ENGINE_UNAVAILABLE", parsed.success ? parsed.data.error.message : `Voice gateway returned HTTP ${response.status}.`, parsed.success && parsed.data.error.retryable); }
  return json;
}
export function isWav(buffer: Buffer) { return buffer.length >= 44 && buffer.subarray(0, 4).toString() === "RIFF" && buffer.subarray(8, 12).toString() === "WAVE"; }

export class VoiceGatewayClient {
  readonly base: string;
  constructor(url: string) { this.base = baseUrl(url); }
  async capabilities() { return capabilitiesSchema.parse(await bodyOrError(await request(`${this.base}/capabilities`, { method: "GET" }))); }
  async enroll(profileName: string, consentRecord: unknown, samples: Array<{ name: string; type: string; buffer: Buffer }>) {
    const form = new FormData(); form.set("profileName", profileName); form.set("consentRecord", JSON.stringify(consentRecord));
    for (const sample of samples) form.append("samples", new Blob([new Uint8Array(sample.buffer)], { type: sample.type || "audio/wav" }), sample.name);
    return voiceSchema.parse(await bodyOrError(await request(`${this.base}/voices`, { method: "POST", body: form }, 60_000)));
  }
  async submit(input: unknown) { return jobSchema.parse(await bodyOrError(await request(`${this.base}/synthesis`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }))); }
  async job(jobId: string) { return jobSchema.parse(await bodyOrError(await request(`${this.base}/jobs/${encodeURIComponent(jobId)}`, { method: "GET" }))); }
  async cancel(jobId: string) { return jobSchema.parse(await bodyOrError(await request(`${this.base}/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" }))); }
  async audio(jobId: string) {
    const response = await request(`${this.base}/jobs/${encodeURIComponent(jobId)}/audio`, { method: "GET" }, 60_000);
    if (!response.ok) { await bodyOrError(response); }
    if (response.headers.get("content-type")?.split(";", 1)[0] !== "audio/wav") throw new GatewayError("INVALID_AUDIO", "Voice gateway returned audio with an unexpected content type.");
    const output = Buffer.from(await response.arrayBuffer());
    if (!isWav(output)) throw new GatewayError("INVALID_AUDIO", "Voice gateway returned invalid WAV audio.");
    return output;
  }
  async revoke(voiceId: string) { return voiceSchema.parse(await bodyOrError(await request(`${this.base}/voices/${encodeURIComponent(voiceId)}/revoke`, { method: "POST" }))); }
}
