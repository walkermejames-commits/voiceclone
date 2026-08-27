import assert from "node:assert/strict";
import { test } from "node:test";

import { createVoiceGatewayClient } from "../../lib/server/voice-gateway/client";
import {
  capabilitiesSchema,
  gatewayErrorSchema,
  healthSchema,
  jobSchema,
  voiceSchema,
} from "../../lib/server/voice-gateway/schemas";
import { evaluateConsentPolicy } from "../../lib/server/consent-policy";
import { resolveGatewaySettings, validateGatewayUrl } from "../../lib/server/voice-gateway";

const liveHealth = {
  apiVersion: "1.0.0",
  serviceVersion: "0.1.0",
  ready: true,
  engineReady: true,
  engineId: "fake",
  engineRevision: "fake-1",
  device: "cpu",
  queue: { queued: 0, running: 0, concurrencyLimit: 1 },
  serverTime: "2026-08-26T12:00:00Z",
};

const liveCapabilities = {
  apiVersion: "1.0.0",
  engines: [
    {
      engineId: "fake",
      displayName: "Deterministic fake tone engine",
      revision: "fake-1",
      ready: true,
      capabilities: {
        cloning: { status: "unsupported" },
        emotion: { status: "unsupported" },
        pace: { status: "unsupported" },
        pitch: { status: "unsupported" },
        energy: { status: "unsupported" },
        stylePrompt: { status: "unsupported" },
        guidePerformance: { status: "planned" },
        languages: ["en"],
        streaming: { status: "unsupported" },
        diarization: { status: "planned" },
      },
    },
  ],
};

const liveJob = {
  jobId: "job_0123456789abcdef0123456789abcdef",
  requestId: "018f6d53-9176-7b9a-9c4f-245a0a2de890",
  state: "succeeded",
  progress: { phase: "complete", percent: 100, message: "Audio is ready." },
  cancellationRequestedAt: null,
  error: null,
  manifest: {
    engine: { engineId: "fake", revision: "fake-1" },
    sourceHashes: ["a".repeat(64)],
    seed: 7,
    requestedControls: { emotion: "neutral", pace: "normal", pitch: "normal", energy: "normal" },
    appliedControls: { accepted: {}, approximated: {}, ignored: { emotion: "neutral" }, rejected: {} },
    timings: { queuedMs: 1, executionMs: 2, totalMs: 3 },
    output: {
      format: "wav",
      sampleRateHz: 24000,
      channels: 1,
      bitDepth: 16,
      durationMs: 400,
      sha256: "b".repeat(64),
      bytes: 19244,
    },
    createdAt: "2026-08-26T12:00:01Z",
  },
  createdAt: "2026-08-26T12:00:00Z",
  startedAt: "2026-08-26T12:00:00Z",
  completedAt: "2026-08-26T12:00:01Z",
  updatedAt: "2026-08-26T12:00:01Z",
};

const liveVoice = {
  voiceId: "voice_0123456789abcdef0123456789abcdef",
  profileName: "QA",
  enrollmentState: "ready",
  engine: { engineId: "fake", revision: "fake-1" },
  sourceHashes: ["a".repeat(64)],
  consent: {
    subject: "Synthetic",
    confirmer: "QA",
    confirmedAt: "2026-08-26T12:00:00Z",
    evidenceReference: "local://qa",
    allowedUses: ["local-synthesis"],
    expiresAt: "2099-01-01T00:00:00Z",
    revocation: { state: "active", revokedAt: null, reason: null },
    sourceHashes: ["a".repeat(64)],
  },
  createdAt: "2026-08-26T12:00:00Z",
  updatedAt: "2026-08-26T12:00:00Z",
};

test("NX-001 live health fixture parses through the gateway client schema", () => {
  const parsed = healthSchema.safeParse(liveHealth);
  assert.equal(parsed.success, true, parsed.success ? "" : parsed.error.toString());
});

test("NX-002 live capabilities fixture parses through the gateway client schema", () => {
  const parsed = capabilitiesSchema.safeParse(liveCapabilities);
  assert.equal(parsed.success, true, parsed.success ? "" : parsed.error.toString());
});

test("NX-003 live job fixture parses through the gateway client schema", () => {
  const parsed = jobSchema.safeParse(liveJob);
  assert.equal(parsed.success, true, parsed.success ? "" : parsed.error.toString());
});

test("NX-004 live voice fixture parses through the gateway client schema", () => {
  const parsed = voiceSchema.safeParse(liveVoice);
  assert.equal(parsed.success, true, parsed.success ? "" : parsed.error.toString());
});

test("NX-005 live error envelope requires retryable", () => {
  const parsed = gatewayErrorSchema.safeParse({
    error: { code: "VOICE_NOT_FOUND", message: "missing", retryable: false },
  });
  assert.equal(parsed.success, true);
});

test("NX-006 client waitForJob treats state as the job lifecycle field", async () => {
  const client = createVoiceGatewayClient({
    baseUrl: "http://127.0.0.1:8020",
    fetchImpl: async () =>
      new Response(JSON.stringify(liveJob), { status: 200, headers: { "content-type": "application/json" } }),
  });
  const job = await client.waitForJob(liveJob.jobId);
  assert.equal((job as { state?: string }).state, "succeeded");
});

test("NX-007 saved settings still override environment defaults", () => {
  const resolved = resolveGatewaySettings({
    defaultEngineId: "fake",
    localVoiceServerUrl: "http://127.0.0.1:8020",
    enableLocalCloning: true,
    enableExperimentalVoiceConversion: false,
    outputFormat: "wav",
  });
  assert.equal(resolved.gatewayUrl, "http://127.0.0.1:8020");
  assert.equal(resolved.source, "project");
  assert.throws(() => validateGatewayUrl("http://example.test:8020"));
  assert.throws(() => validateGatewayUrl("http://user:pass@127.0.0.1:8020"));
});

test("NX-008 consent policy still fail-closes without project and profile consent", () => {
  const project = {
    consentConfirmedForVoiceReferences: false,
    referenceNarrationAssets: [],
    voiceProfiles: [],
  } as never;
  const profile = {
    id: "voice-1",
    consentStatus: "confirmed",
    referenceAssetIds: ["asset-1"],
    consentRevokedAt: null,
    consentExpiresAt: null,
    consentEvidenceReference: "studio://x",
    consentConfirmedBy: "qa",
  } as never;
  assert.throws(() => evaluateConsentPolicy({ project, voiceProfile: profile, intendedUse: "synthesis" }));
});
