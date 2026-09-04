import { z } from "zod";

export const gatewayErrorSchema = z
  .object({
    error: z.object({
      code: z.string().min(1),
      message: z.string().min(1),
      retryable: z.boolean().optional(),
    }),
  })
  .passthrough();

const featureSupportSchema = z
  .object({
    status: z.enum(["supported", "unsupported", "planned"]),
    notes: z.string().optional(),
  })
  .passthrough();

export const healthSchema = z
  .object({
    apiVersion: z.string().optional(),
    serviceVersion: z.string().optional(),
    ready: z.boolean().optional(),
    engineReady: z.boolean().optional(),
    engineId: z.string().optional(),
    engineRevision: z.string().nullable().optional(),
    ok: z.boolean().optional(),
    status: z.string().optional(),
    version: z.string().optional(),
    service: z.string().optional(),
    device: z.string().optional(),
    serverTime: z.string().optional(),
    engine: z
      .object({
        id: z.string(),
        displayName: z.string().optional(),
        kind: z.string().optional(),
        ready: z.boolean().optional(),
        device: z.string().optional(),
        revision: z.string().optional(),
      })
      .passthrough()
      .optional(),
    queue: z
      .object({
        queued: z.number().optional(),
        depth: z.number().optional(),
        running: z.number().optional(),
        concurrencyLimit: z.number().optional(),
        maxConcurrency: z.number().optional(),
        maxDepth: z.number().optional(),
      })
      .passthrough()
      .optional(),
    bind: z
      .object({
        host: z.string().optional(),
        loopback: z.boolean().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const flatCapabilitiesSchema = z
  .object({
    engineId: z.string(),
    engineKind: z.string().optional(),
    engineRevision: z.string().optional(),
    displayName: z.string().optional(),
    description: z.string().optional(),
    supportsCloning: z.boolean(),
    supportsEmotion: z.boolean(),
    supportsPace: z.boolean(),
    supportsPitch: z.boolean(),
    supportsEnergy: z.boolean(),
    supportsStylePrompt: z.boolean().optional(),
    supportsGuidePerformance: z.boolean().optional(),
    supportsStreaming: z.boolean().optional(),
    supportsDiarization: z.boolean().optional(),
    languages: z.array(z.string()).optional(),
    output: z
      .object({
        formats: z.array(z.string()).optional(),
        codec: z.string().optional(),
        channels: z.number().optional(),
        defaultSampleRate: z.number().optional(),
        sampleRates: z.array(z.number()).optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const engineCapabilitiesSchema = z
  .object({
    engineId: z.string(),
    displayName: z.string().optional(),
    revision: z.string().nullable().optional(),
    ready: z.boolean().optional(),
    capabilities: z
      .object({
        cloning: featureSupportSchema,
        emotion: featureSupportSchema,
        pace: featureSupportSchema,
        pitch: featureSupportSchema,
        energy: featureSupportSchema,
        stylePrompt: featureSupportSchema,
        guidePerformance: featureSupportSchema,
        languages: z.array(z.string()),
        streaming: featureSupportSchema,
        diarization: featureSupportSchema,
      })
      .passthrough(),
  })
  .passthrough();

export const capabilitiesSchema = z.union([
  z
    .object({
      apiVersion: z.string(),
      engines: z.array(engineCapabilitiesSchema).min(1),
    })
    .passthrough(),
  flatCapabilitiesSchema,
]);

export const sampleReceiptSchema = z
  .object({
    sampleId: z.string(),
    sha256: z.string(),
    durationMs: z.number().optional(),
    sampleRate: z.number().optional(),
    channels: z.number().optional(),
    byteLength: z.number().optional(),
  })
  .passthrough();

export const voiceSchema = z
  .object({
    voiceId: z.string().min(1),
    profileName: z.string().optional(),
    status: z.string().optional(),
    enrollmentState: z.string().optional(),
    engineId: z.string().optional(),
    engineKind: z.string().optional(),
    engine: z
      .object({
        engineId: z.string(),
        revision: z.string(),
      })
      .passthrough()
      .optional(),
    sampleCount: z.number().optional(),
    sourceHashes: z.array(z.string()).optional(),
    samples: z.array(sampleReceiptSchema).optional(),
    consent: z.unknown().optional(),
  })
  .passthrough();

export const jobProgressSchema = z
  .object({
    percent: z.number().optional(),
    stage: z.string().optional(),
    phase: z.string().optional(),
    message: z.string().optional(),
  })
  .passthrough();

const jobStateSchema = z.enum(["queued", "running", "succeeded", "failed", "cancelled"]);

export const jobSchema = z
  .object({
    jobId: z.string().min(1),
    requestId: z.string().optional(),
    projectId: z.string().optional(),
    voiceId: z.string().optional(),
    status: jobStateSchema.optional(),
    state: jobStateSchema.optional(),
    progress: jobProgressSchema.optional(),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
    startedAt: z.string().nullable().optional(),
    finishedAt: z.string().nullable().optional(),
    completedAt: z.string().nullable().optional(),
    cancellationRequestedAt: z.string().nullable().optional(),
    error: z
      .object({
        code: z.string(),
        message: z.string(),
        retryable: z.boolean().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    result: z.unknown().nullable().optional(),
    manifest: z.unknown().nullable().optional(),
  })
  .passthrough()
  .refine((value) => Boolean(value.state || value.status), {
    message: "Job responses must include state or status.",
  });

export type GatewayHealth = z.infer<typeof healthSchema>;
export type GatewayCapabilities = z.infer<typeof capabilitiesSchema>;
export type GatewayVoice = z.infer<typeof voiceSchema>;
export type GatewayJob = z.infer<typeof jobSchema>;
