import assert from "node:assert/strict";
import { test } from "node:test";

import { ConsentPolicyError, evaluateConsentPolicy } from "./consent-policy";
import type { ProjectRecord, ReferenceNarrationAsset, VoiceProfile } from "../shared/types";

function asset(overrides: Partial<ReferenceNarrationAsset> = {}): ReferenceNarrationAsset {
  return {
    id: "asset-1",
    projectId: "proj-1",
    title: "Consented take",
    originalFilename: "take.wav",
    filePath: "assets/reference-audio/take.wav",
    format: "wav",
    durationSeconds: 12,
    sampleRateHz: 24000,
    channels: 1,
    bitrateKbps: 384,
    notes: "",
    assetType: "cloning-source",
    voiceSource: "Pat the performer",
    permissionStatus: "confirmed",
    permissionNotes: "Signed studio release",
    intendedUse: "character cloning and synthesis",
    assignedCharacterId: null,
    qualityFlags: ["good candidate"],
    uploadedAt: new Date().toISOString(),
    analysis: {
      estimatedAveragePaceNote: "",
      manualStyleSummary: "",
      referenceTags: [],
      placeholders: {
        pausePatternAnalysis: null,
        speakingRateEstimation: null,
        pronunciationComparison: null,
        deliveryStyleNotes: null,
      },
    },
    ...overrides,
  };
}

function profile(overrides: Partial<VoiceProfile> = {}): VoiceProfile {
  return {
    id: "voice-1",
    displayName: "Pat clone",
    engineId: "local-clone-placeholder",
    mode: "cloned-local",
    systemVoiceName: null,
    cloneVoiceId: "gateway-voice",
    linkedCharacterIds: [],
    referenceAssetIds: ["asset-1"],
    defaultEmotion: "neutral",
    defaultPace: "normal",
    defaultPitch: "normal",
    defaultEnergy: "normal",
    accentNotes: "",
    pronunciationDictionary: {},
    consentStatus: "confirmed",
    consentConfirmedBy: "studio-operator",
    consentConfirmedAt: new Date().toISOString(),
    consentExpiresAt: new Date(Date.now() + 86400000).toISOString(),
    consentRevokedAt: null,
    consentEvidenceReference: "studio://consent/pat",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function project(overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  const reference = asset();
  const voice = profile();
  return {
    id: "proj-1",
    title: "Play",
    author: "A",
    description: "",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    manuscriptText: "",
    narrator: {
      name: "Narrator",
      provider: "windows",
      voice: "Zira",
      defaultPace: 1,
      defaultPauseMs: 380,
      defaultDeliveryPreset: "neutral",
      pronunciationDictionary: {},
    },
    chapters: [],
    referenceNarrationAssets: [reference],
    primaryReferenceAssetId: reference.id,
    consentConfirmedForVoiceReferences: true,
    characters: [],
    voiceProfiles: [voice],
    audioScenes: [],
    sfxLibrary: [],
    voiceEngineSettings: {
      defaultEngineId: "windows-system-speech",
      localVoiceServerUrl: "http://127.0.0.1:8090",
      enableLocalCloning: true,
      enableExperimentalVoiceConversion: false,
      outputFormat: "wav",
    },
    annotatedScript: {
      id: "script",
      projectId: "proj-1",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      sourceManuscriptUpdatedAt: null,
      generationMethod: "rules-based",
      generationNotes: [],
      speakerProfiles: [],
      lines: [],
    },
    recordingWorkspace: { takes: [] },
    generationStatus: {
      state: "ready",
      generatedSentences: 0,
      totalSentences: 0,
      generatedChapters: 0,
      totalChapters: 0,
    },
    exportStatus: { lastChapterExportAt: null, lastBundleExportAt: null },
    ...overrides,
  };
}

test("all consent layers together allow cloning", () => {
  const decision = evaluateConsentPolicy({
    project: project(),
    voiceProfile: profile(),
    intendedUse: "synthesis",
    sourceHashes: { "asset-1": "abc" },
  });
  assert.equal(decision.ok, true);
  assert.deepEqual(decision.snapshot.assetIds, ["asset-1"]);
  assert.deepEqual(decision.snapshot.sourceHashes, ["abc"]);
});

test("project consent alone is insufficient", () => {
  assert.throws(
    () =>
      evaluateConsentPolicy({
        project: project(),
        voiceProfile: profile({ consentStatus: "unknown" }),
        intendedUse: "synthesis",
      }),
    (error: unknown) => error instanceof ConsentPolicyError && error.code === "CONSENT_REQUIRED",
  );
});

test("profile consent alone is insufficient", () => {
  assert.throws(
    () =>
      evaluateConsentPolicy({
        project: project({ consentConfirmedForVoiceReferences: false }),
        voiceProfile: profile(),
        intendedUse: "synthesis",
      }),
    (error: unknown) => error instanceof ConsentPolicyError && error.code === "CONSENT_REQUIRED",
  );
});

test("linked source permission is required", () => {
  assert.throws(
    () =>
      evaluateConsentPolicy({
        project: project({
          referenceNarrationAssets: [asset({ permissionStatus: "reference-only" })],
        }),
        voiceProfile: profile(),
        intendedUse: "enrollment",
      }),
    (error: unknown) => error instanceof ConsentPolicyError && error.code === "REFERENCE_PERMISSION_REQUIRED",
  );
});

test("revoked and expired profile consent fail closed", () => {
  assert.throws(
    () =>
      evaluateConsentPolicy({
        project: project(),
        voiceProfile: profile({ consentRevokedAt: new Date().toISOString() }),
        intendedUse: "synthesis",
      }),
    (error: unknown) => error instanceof ConsentPolicyError && error.code === "CONSENT_REVOKED",
  );
  assert.throws(
    () =>
      evaluateConsentPolicy({
        project: project(),
        voiceProfile: profile({ consentExpiresAt: new Date(Date.now() - 1000).toISOString() }),
        intendedUse: "synthesis",
      }),
    (error: unknown) => error instanceof ConsentPolicyError && error.code === "CONSENT_EXPIRED",
  );
});

test("unlinked assets cannot be used", () => {
  assert.throws(
    () =>
      evaluateConsentPolicy({
        project: project(),
        voiceProfile: profile({ referenceAssetIds: ["asset-1"] }),
        intendedUse: "synthesis",
        referenceAssetIds: ["asset-missing"],
      }),
    (error: unknown) => error instanceof ConsentPolicyError && error.code === "REFERENCE_NOT_LINKED",
  );
});
