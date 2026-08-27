import { GatewayError } from "./errors";
import {
  capabilitiesSchema,
  gatewayErrorSchema,
  healthSchema,
  jobSchema,
  voiceSchema,
  type GatewayCapabilities,
  type GatewayHealth,
  type GatewayJob,
  type GatewayVoice,
} from "./schemas";
import { assertParseableWav } from "./wav";

export interface GatewayClientOptions {
  baseUrl: string;
  token?: string;
  tokenHeader?: string;
  connectTimeoutMs?: number;
  requestTimeoutMs?: number;
  pollTimeoutMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export interface EnrollmentSample {
  filename: string;
  bytes: Buffer;
  contentType?: string;
}

export interface SynthesisRequestBody {
  requestId: string;
  projectId: string;
  voiceId: string;
  text: string;
  language: string;
  seed: number;
  controls: Record<string, unknown>;
  output: {
    format: "wav";
    sampleRate: number;
    channels: 1;
  };
}

const DEFAULT_CONNECT_MS = 3000;
const DEFAULT_REQUEST_MS = 10_000;
const DEFAULT_POLL_MS = 30_000;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createVoiceGatewayClient(options: GatewayClientOptions) {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  const wait = options.sleep ?? sleep;
  const tokenHeader = options.tokenHeader ?? "X-ChipVoice-Token";
  const connectTimeoutMs = options.connectTimeoutMs ?? DEFAULT_CONNECT_MS;
  const requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_MS;
  const pollTimeoutMs = options.pollTimeoutMs ?? DEFAULT_POLL_MS;

  function headers(extra?: HeadersInit): Headers {
    const result = new Headers(extra);
    if (options.token) {
      result.set(tokenHeader, options.token);
    }
    return result;
  }

  async function request(path: string, init: RequestInit, timeoutMs = requestTimeoutMs): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetchImpl(`${baseUrl}${path}`, {
        ...init,
        headers: headers(init.headers),
        signal: controller.signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new GatewayError("GATEWAY_TIMEOUT", "The local voice gateway timed out.", 504);
      }
      throw new GatewayError("GATEWAY_UNREACHABLE", "The local voice gateway is enabled but unreachable.", 503);
    } finally {
      clearTimeout(timer);
    }
  }

  async function readJson(response: Response): Promise<unknown> {
    const text = await response.text();
    if (!text) {
      return {};
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new GatewayError("GATEWAY_INVALID_RESPONSE", "The local voice gateway returned invalid JSON.");
    }
  }

  function throwMappedError(payload: unknown, fallbackStatus: number): never {
    const parsed = gatewayErrorSchema.safeParse(payload);
    if (parsed.success) {
      const status =
        parsed.data.error.code === "UNAUTHORIZED"
          ? 401
          : parsed.data.error.code === "VOICE_NOT_FOUND" || parsed.data.error.code === "JOB_NOT_FOUND"
            ? 404
            : fallbackStatus;
      throw new GatewayError(parsed.data.error.code, parsed.data.error.message, status);
    }
    throw new GatewayError("GATEWAY_INVALID_RESPONSE", "The local voice gateway returned an unexpected error.", fallbackStatus);
  }

  async function parseOrThrow<T>(
    response: Response,
    schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false } },
    fallbackMessage: string,
  ): Promise<T> {
    const payload = await readJson(response);
    if (!response.ok) {
      throwMappedError(payload, response.status);
    }
    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      throw new GatewayError("GATEWAY_INVALID_RESPONSE", fallbackMessage);
    }
    return parsed.data;
  }

  return {
    baseUrl,
    async getHealth(): Promise<GatewayHealth> {
      const response = await request("/v1/health", { method: "GET" }, connectTimeoutMs);
      return parseOrThrow(response, healthSchema, "The gateway health response was malformed.");
    },
    async getCapabilities(): Promise<GatewayCapabilities> {
      const response = await request("/v1/capabilities", { method: "GET" }, connectTimeoutMs);
      return parseOrThrow(response, capabilitiesSchema, "The gateway capability response was malformed.");
    },
    async enrollVoice(input: {
      profileName: string;
      consentRecord: Record<string, unknown>;
      samples: EnrollmentSample[];
    }): Promise<GatewayVoice> {
      const form = new FormData();
      form.set("profileName", input.profileName);
      form.set("consentRecord", JSON.stringify(input.consentRecord));
      for (const sample of input.samples) {
        const bytes = new Uint8Array(sample.bytes);
        form.append("samples", new Blob([bytes], { type: sample.contentType ?? "audio/wav" }), sample.filename);
      }
      const response = await request("/v1/voices", { method: "POST", body: form }, requestTimeoutMs);
      return parseOrThrow(response, voiceSchema, "The gateway enrollment response was malformed.");
    },
    async getVoice(voiceId: string): Promise<GatewayVoice> {
      const response = await request(`/v1/voices/${encodeURIComponent(voiceId)}`, { method: "GET" });
      return parseOrThrow(response, voiceSchema, "The gateway voice response was malformed.");
    },
    async deleteVoice(voiceId: string): Promise<void> {
      const response = await request(`/v1/voices/${encodeURIComponent(voiceId)}`, { method: "DELETE" });
      if (!response.ok) {
        throwMappedError(await readJson(response), response.status);
      }
    },
    async submitSynthesis(body: SynthesisRequestBody): Promise<GatewayJob> {
      const response = await request("/v1/synthesis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (response.status !== 202 && !response.ok) {
        throwMappedError(await readJson(response), response.status);
      }
      const payload = await readJson(response);
      const parsed = jobSchema.safeParse(payload);
      if (!parsed.success) {
        throw new GatewayError("GATEWAY_INVALID_RESPONSE", "The gateway synthesis response was malformed.");
      }
      return parsed.data;
    },
    async getJob(jobId: string): Promise<GatewayJob> {
      const response = await request(`/v1/jobs/${encodeURIComponent(jobId)}`, { method: "GET" });
      return parseOrThrow(response, jobSchema, "The gateway job response was malformed.");
    },
    async cancelJob(jobId: string): Promise<GatewayJob> {
      const response = await request(`/v1/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" });
      return parseOrThrow(response, jobSchema, "The gateway cancellation response was malformed.");
    },
    async getJobAudio(jobId: string): Promise<Buffer> {
      const response = await request(`/v1/jobs/${encodeURIComponent(jobId)}/audio`, { method: "GET" }, pollTimeoutMs);
      if (!response.ok) {
        const payload = await readJson(response).catch(() => ({}));
        throwMappedError(payload, response.status);
      }
      const contentType = response.headers.get("content-type") ?? "";
      const buffer = Buffer.from(await response.arrayBuffer());
      assertParseableWav(buffer, contentType);
      return buffer;
    },
    async waitForJob(jobId: string): Promise<GatewayJob> {
      const started = Date.now();
      let delay = 100;
      while (Date.now() - started < pollTimeoutMs) {
        const job = await this.getJob(jobId);
        const lifecycle = job.state ?? job.status;
        if (lifecycle === "succeeded") {
          return job;
        }
        if (lifecycle === "failed") {
          throw new GatewayError(
            job.error?.code ?? "JOB_FAILED",
            job.error?.message ?? "The local voice gateway job failed.",
          );
        }
        if (lifecycle === "cancelled") {
          throw new GatewayError("JOB_FAILED", "The local voice gateway job was cancelled.");
        }
        await wait(delay);
        delay = Math.min(delay * 2, 2000);
      }
      throw new GatewayError("GATEWAY_TIMEOUT", "Timed out waiting for the local voice gateway job.", 504);
    },
    async synthesizeToWav(body: SynthesisRequestBody): Promise<{ job: GatewayJob; audio: Buffer }> {
      const submitted = await this.submitSynthesis(body);
      const lifecycle = submitted.state ?? submitted.status;
      const job = lifecycle === "succeeded" ? submitted : await this.waitForJob(submitted.jobId);
      const audio = await this.getJobAudio(job.jobId);
      return { job, audio };
    },
  };
}

export type VoiceGatewayClient = ReturnType<typeof createVoiceGatewayClient>;
