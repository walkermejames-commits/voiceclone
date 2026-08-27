import { z } from "zod";

export const gatewayErrorSchema = z
  .object({
    error: z.object({
      code: z.string().min(1),
      message: z.string().min(1),
    }),
  })
  .passthrough();

export const healthSchema = z
  .object({
    ok: z.boolean(),
    status: z.string().optional(),
    version: z.string().optional(),
    service: z.string().optional(),
    device: z.string().optional(),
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
        depth: z.number().optional(),
        running: z.number().optional(),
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

export const capabilitiesSchema = z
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
    engineId: z.string().optional(),
    engineKind: z.string().optional(),
    sampleCount: z.number().optional(),
    sourceHashes: z.array(z.string()).optional(),
    samples: z.array(sampleReceiptSchema).optional(),
  })
  .passthrough();

export const jobProgressSchema = z
  .object({
    percent: z.number().optional(),
    stage: z.string().optional(),
    message: z.string().optional(),
  })
  .passthrough();

export const jobSchema = z
  .object({
    jobId: z.string().min(1),
    requestId: z.string().optional(),
    projectId: z.string().optional(),
    voiceId: z.string().optional(),
    status: z.enum(["queued", "running", "succeeded", "failed", "cancelled"]),
    progress: jobProgressSchema.optional(),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
    startedAt: z.string().nullable().optional(),
    finishedAt: z.string().nullable().optional(),
    error: z
      .object({
        code: z.string(),
        message: z.string(),
      })
      .passthrough()
      .nullable()
      .optional(),
    result: z.unknown().nullable().optional(),
  })
  .passthrough();

export type GatewayHealth = z.infer<typeof healthSchema>;
export type GatewayCapabilities = z.infer<typeof capabilitiesSchema>;
export type GatewayVoice = z.infer<typeof voiceSchema>;
export type GatewayJob = z.infer<typeof jobSchema>;
