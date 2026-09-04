export type DeliveryPreset = "neutral" | "warm" | "solemn" | "brisk" | "dramatic";

export type ProjectStatus = "empty" | "ready" | "in-progress";
export type ScriptLineType = "narration" | "dialogue" | "sfx" | "note";
export type CharacterRole =
  | "narrator"
  | "protagonist"
  | "antagonist"
  | "chorus"
  | "crowd"
  | "creature"
  | "object"
  | "system";
export type VoiceMode =
  | "windows-system-speech"
  | "cloned-local"
  | "synthetic-local"
  | "external-placeholder";
export type ConsentStatus = "unknown" | "confirmed" | "denied" | "revoked" | "reference-only";
export interface VoiceConsentRecord {
  subjectName: string;
  subjectRole: "voice-owner" | "performer";
  confirmedBy: string;
  confirmedAt: string;
  evidenceReference: string;
  allowedUses: Array<"enrollment" | "synthesis" | "evaluation" | "export">;
  expiresAt: string | null;
  status: "confirmed" | "denied" | "revoked" | "reference-only" | "unknown";
  revoked: boolean;
  revokedAt: string | null;
  sourceHashes: string[];
  notes: string;
}
export type PerformanceEmotion =
  | "neutral"
  | "warm"
  | "angry"
  | "frightened"
  | "amused"
  | "seductive"
  | "exhausted"
  | "commanding"
  | "whisper"
  | "grief"
  | "sarcastic"
  | "ecstatic"
  | "formal"
  | "frantic";
export type PerformancePace = "very-slow" | "slow" | "normal" | "fast" | "very-fast";
export type PerformancePitch = "very-low" | "low" | "normal" | "high" | "very-high";
export type PerformanceEnergy = "flat" | "soft" | "normal" | "bright" | "intense";
export type SfxSource = "generated-placeholder" | "uploaded" | "bundled" | "external-future";
export type PerformanceCueType =
  | "slow-down"
  | "pause"
  | "new-character"
  | "soften-tone"
  | "emphasis"
  | "sfx-ahead"
  | "chapter-transition"
  | "scene-transition"
  | "tone";

export type ReferenceNarrationAssetType =
  | "style-reference"
  | "pronunciation-reference"
  | "pacing-reference"
  | "demo-narration"
  | "archival-audio"
  | "reference-only"
  | "cloning-source";

export interface ReferenceNarrationAnalysis {
  estimatedAveragePaceNote: string;
  manualStyleSummary: string;
  referenceTags: string[];
  placeholders: {
    pausePatternAnalysis: null;
    speakingRateEstimation: null;
    pronunciationComparison: null;
    deliveryStyleNotes: null;
  };
}

export interface ReferenceNarrationAsset {
  id: string;
  projectId: string;
  title: string;
  originalFilename: string;
  filePath: string;
  format: string | null;
  durationSeconds: number | null;
  sampleRateHz: number | null;
  channels: number | null;
  bitrateKbps: number | null;
  notes: string;
  assetType: ReferenceNarrationAssetType;
  voiceSource: string;
  permissionStatus: ConsentStatus;
  permissionNotes: string;
  intendedUse: string;
  assignedCharacterId: string | null;
  qualityFlags: string[];
  uploadedAt: string;
  analysis: ReferenceNarrationAnalysis;
}

export interface NarratorProfile {
  name: string;
  provider: string;
  voice: string;
  defaultPace: number;
  defaultPauseMs: number;
  defaultDeliveryPreset: DeliveryPreset;
  pronunciationDictionary: Record<string, string>;
}

export interface SentenceItem {
  id: string;
  index: number;
  text: string;
  originalText: string;
  pace: number;
  pauseMs: number;
  deliveryPreset: DeliveryPreset;
  pronunciationOverrides: Record<string, string>;
  sfxTag: string | null;
  speakerCharacterId: string | null;
  speakerName: string | null;
  emotion: PerformanceEmotion;
  performancePace: PerformancePace;
  pitch: PerformancePitch;
  energy: PerformanceEnergy;
  pauseBeforeMs: number;
  pauseAfterMs: number;
  emphasisWords: string[];
  stageDirections: string;
  ambienceTags: string[];
  generationStatus: "idle" | "generated" | "failed";
  voiceEngineUsed: string | null;
  generatedAt: string | null;
  audioPath: string | null;
  gatewayJobId?: string | null;
  gatewayJobStatus?: "queued" | "running" | "succeeded" | "failed" | "cancelled" | null;
  gatewayProgress?: number | null;
  gatewayError?: string | null;
  appliedControls?: string[];
}

export interface ChapterItem {
  id: string;
  index: number;
  title: string;
  sentences: SentenceItem[];
  previewAudioPath: string | null;
}

export interface PerformanceCue {
  id: string;
  type: PerformanceCueType;
  label: string;
  note: string;
  intensity: "light" | "medium" | "strong";
  isManual: boolean;
}

export interface SpeakerProfile {
  id: string;
  name: string;
  color: string;
  voiceNote: string;
  pronunciationNotes: string[];
  deliveryNote: string;
  genericVoiceAssignment: string | null;
  detectionSource: "generated" | "manual" | "system";
}

export interface ScriptLine {
  id: string;
  chapterId: string;
  chapterIndex: number;
  lineOrder: number;
  lineType: ScriptLineType;
  originalText: string;
  performanceText: string;
  speakerProfileId: string | null;
  speakerCharacterId: string | null;
  speakerName: string | null;
  emotion: PerformanceEmotion;
  pace: PerformancePace;
  pitch: PerformancePitch;
  energy: PerformanceEnergy;
  pauseBeforeMs: number;
  pauseAfterMs: number;
  sfxTags: string[];
  ambienceTags: string[];
  directionNotes: string;
  audioPath: string | null;
  generationStatus: "idle" | "generated" | "failed";
  colorTag: string | null;
  pronunciationNotes: string[];
  pacingNote: string;
  cueMarkers: PerformanceCue[];
  emphasisNote: string;
  performanceNote: string;
  sectionLabel: string | null;
}

export interface AnnotatedScript {
  id: string;
  projectId: string;
  createdAt: string;
  updatedAt: string;
  sourceManuscriptUpdatedAt: string | null;
  generationMethod: "rules-based";
  generationNotes: string[];
  speakerProfiles: SpeakerProfile[];
  lines: ScriptLine[];
}

export interface RecordingFeedback {
  expectedDurationSeconds: number | null;
  pacingDeltaSeconds: number | null;
  pacingNote: string;
  silenceTooLong: boolean;
  clippingRisk: "low" | "medium" | "high";
  lowVolumeWarning: boolean;
  noiseWarning: boolean;
}

export interface RecordingTake {
  id: string;
  chapterId: string;
  chapterTitle: string;
  lineId: string | null;
  lineOrder: number | null;
  name: string;
  filePath: string;
  mimeType: string;
  durationSeconds: number | null;
  peakLevel: number | null;
  rmsLevel: number | null;
  silenceDurationSeconds: number | null;
  recordedAt: string;
  notes: string;
  feedback: RecordingFeedback;
}

export interface RecordingWorkspace {
  takes: RecordingTake[];
}

export interface CharacterProfile {
  id: string;
  name: string;
  shortName: string;
  role: CharacterRole;
  description: string;
  personalityNotes: string;
  performanceNotes: string;
  defaultEmotion: PerformanceEmotion;
  defaultPace: PerformancePace;
  defaultPitch: PerformancePitch;
  defaultEnergy: PerformanceEnergy;
  defaultAccent: string;
  defaultVoiceMode: VoiceMode;
  assignedVoiceId: string | null;
  referenceVoiceAssetIds: string[];
  colourTag: string;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VoiceProfile {
  id: string;
  displayName: string;
  engineId: string;
  mode: VoiceMode;
  systemVoiceName: string | null;
  cloneVoiceId: string | null;
  linkedCharacterIds: string[];
  referenceAssetIds: string[];
  defaultEmotion: PerformanceEmotion;
  defaultPace: PerformancePace;
  defaultPitch: PerformancePitch;
  defaultEnergy: PerformanceEnergy;
  accentNotes: string;
  pronunciationDictionary: Record<string, string>;
  consentStatus: ConsentStatus;
  profileVersion: number;
  modelVersion: string | null;
  enrollmentStatus: "not-enrolled" | "pending" | "ready" | "failed" | "revoked" | "deleted";
  permittedUse: string;
  consent: VoiceConsentRecord | null;
  sourceHashes: string[];
  createdAt: string;
  updatedAt: string;
}

export interface AudioSceneLine {
  id: string;
  chapterId: string;
  sentenceId: string;
  order: number;
  speakerCharacterId: string | null;
  speakerName: string | null;
  text: string;
  emotion: PerformanceEmotion;
  pace: PerformancePace;
  pitch: PerformancePitch;
  energy: PerformanceEnergy;
  pauseBeforeMs: number;
  pauseAfterMs: number;
  sfxTags: string[];
  ambienceTags: string[];
  directionNotes: string;
  audioPath: string | null;
  generationStatus: "idle" | "generated" | "failed";
}

export interface AudioScene {
  id: string;
  title: string;
  chapterId: string;
  orderedLines: AudioSceneLine[];
  previewAudioPath: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SfxAsset {
  id: string;
  name: string;
  tag: string;
  category: string;
  source: SfxSource;
  filePath: string | null;
  durationSeconds: number | null;
  volume: number;
  notes: string;
}

export interface VoiceEngineSettings {
  defaultEngineId: string;
  localVoiceServerUrl: string;
  enableLocalCloning: boolean;
  enableExperimentalVoiceConversion: boolean;
  outputFormat: "wav";
  gatewayLanguage: string;
}

export interface ProjectRecord {
  id: string;
  title: string;
  author: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  manuscriptText: string;
  narrator: NarratorProfile;
  chapters: ChapterItem[];
  referenceNarrationAssets: ReferenceNarrationAsset[];
  primaryReferenceAssetId: string | null;
  consentConfirmedForVoiceReferences: boolean;
  characters: CharacterProfile[];
  voiceProfiles: VoiceProfile[];
  audioScenes: AudioScene[];
  sfxLibrary: SfxAsset[];
  voiceEngineSettings: VoiceEngineSettings;
  annotatedScript: AnnotatedScript;
  recordingWorkspace: RecordingWorkspace;
  generationStatus: {
    state: ProjectStatus;
    generatedSentences: number;
    totalSentences: number;
    generatedChapters: number;
    totalChapters: number;
  };
  exportStatus: {
    lastChapterExportAt: string | null;
    lastBundleExportAt: string | null;
  };
}

export interface ProjectSummary {
  id: string;
  title: string;
  author: string;
  updatedAt: string;
  chapterCount: number;
  generatedSentences: number;
  totalSentences: number;
  generatedChapters: number;
  totalChapters: number;
}
