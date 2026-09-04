import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

import JSZip from "jszip";
import mammoth from "mammoth";

import { extractAudioMetadata } from "@/lib/server/reference-audio";
import { concatWavFiles, createSfxWav, createSilenceWav } from "@/lib/server/audio";
import {
  createEmptyAnnotatedScript,
  createEmptyRecordingWorkspace,
  generateAnnotatedScript,
} from "@/lib/server/performance-script";
import { dictionaryToLines, parseDictionaryInput, parseManuscriptToChapters } from "@/lib/server/parser";
import { NarratorError, getNarratorStatus, listInstalledVoices } from "@/lib/server/narrator";
import { getVoiceEngine, getVoiceEngineSummaries } from "@/lib/server/voice-engines/registry";
import { GatewayError, VoiceGatewayClient } from "@/lib/server/voice-gateway/client";
import { assertEligibleForClone } from "@/lib/server/voice-gateway/policy";
import {
  annotatedScriptFile,
  ensureProjectScaffold,
  listProjectIds,
  pathExists,
  projectFile,
  readJsonFile,
  recordingsFile,
  safeProjectPath,
  sanitizeFileSegment,
  writeBufferFile,
  writeJsonFile,
} from "@/lib/server/storage";
import type {
  AnnotatedScript,
  AudioScene,
  ChapterItem,
  CharacterProfile,
  ProjectRecord,
  ProjectSummary,
  ReferenceNarrationAnalysis,
  ReferenceNarrationAsset,
  ReferenceNarrationAssetType,
  RecordingTake,
  RecordingWorkspace,
  SentenceItem,
  SfxAsset,
  VoiceProfile,
} from "@/lib/shared/types";

function nowIso() {
  return new Date().toISOString();
}

function createReferenceAnalysis(): ReferenceNarrationAnalysis {
  return {
    estimatedAveragePaceNote: "",
    manualStyleSummary: "",
    referenceTags: [],
    placeholders: {
      pausePatternAnalysis: null,
      speakingRateEstimation: null,
      pronunciationComparison: null,
      deliveryStyleNotes: null,
    },
  };
}

type StoredProjectRecord = Omit<ProjectRecord, "annotatedScript" | "recordingWorkspace">;

const CHARACTER_COLOURS = ["#f4b860", "#7dd3fc", "#c084fc", "#86efac", "#fca5a5", "#fde68a"];

function normaliseSentence(sentence: Partial<SentenceItem>, index: number): SentenceItem {
  const pauseMs = sentence.pauseMs ?? sentence.pauseAfterMs ?? 380;
  return {
    id: sentence.id ?? randomUUID(),
    index: sentence.index ?? index,
    text: sentence.text ?? "",
    originalText: sentence.originalText ?? sentence.text ?? "",
    pace: sentence.pace ?? 1,
    pauseMs,
    deliveryPreset: sentence.deliveryPreset ?? "neutral",
    pronunciationOverrides: sentence.pronunciationOverrides ?? {},
    sfxTag: sentence.sfxTag ?? null,
    speakerCharacterId: sentence.speakerCharacterId ?? null,
    speakerName: sentence.speakerName ?? null,
    emotion: sentence.emotion ?? "neutral",
    performancePace: sentence.performancePace ?? "normal",
    pitch: sentence.pitch ?? "normal",
    energy: sentence.energy ?? "normal",
    pauseBeforeMs: sentence.pauseBeforeMs ?? 0,
    pauseAfterMs: sentence.pauseAfterMs ?? pauseMs,
    emphasisWords: sentence.emphasisWords ?? [],
    stageDirections: sentence.stageDirections ?? "",
    ambienceTags: sentence.ambienceTags ?? [],
    generationStatus: sentence.generationStatus ?? (sentence.audioPath ? "generated" : "idle"),
    voiceEngineUsed: sentence.voiceEngineUsed ?? (sentence.audioPath ? "windows-system-speech" : null),
    generatedAt: sentence.generatedAt ?? null,
    audioPath: sentence.audioPath ?? null,
    gatewayJobId: sentence.gatewayJobId ?? null,
    gatewayJobStatus: sentence.gatewayJobStatus ?? null,
    gatewayProgress: sentence.gatewayProgress ?? null,
    gatewayError: sentence.gatewayError ?? null,
    appliedControls: sentence.appliedControls ?? [],
  };
}

function normaliseChapters(chapters: Partial<ChapterItem>[] | undefined): ChapterItem[] {
  const source = chapters?.length ? chapters : [{ title: "Chapter 1", sentences: [] }];
  return source.map((chapter, chapterIndex) => ({
    id: chapter.id ?? randomUUID(),
    index: chapter.index ?? chapterIndex,
    title: chapter.title ?? `Chapter ${chapterIndex + 1}`,
    previewAudioPath: chapter.previewAudioPath ?? null,
    sentences: (chapter.sentences?.length ? chapter.sentences : [{}]).map((sentence, sentenceIndex) =>
      normaliseSentence(sentence, sentenceIndex),
    ),
  }));
}

function createNarratorCharacter(project: ProjectRecord, createdAt = nowIso()): CharacterProfile {
  return {
    id: "character-narrator",
    name: "Narrator",
    shortName: "Narrator",
    role: "narrator",
    description: "Default narration voice for prose and unassigned lines.",
    personalityNotes: "",
    performanceNotes: "",
    defaultEmotion: "neutral",
    defaultPace: "normal",
    defaultPitch: "normal",
    defaultEnergy: "normal",
    defaultAccent: "",
    defaultVoiceMode: "windows-system-speech",
    assignedVoiceId: "voice-windows-narrator",
    referenceVoiceAssetIds: [],
    colourTag: CHARACTER_COLOURS[0],
    isArchived: false,
    createdAt,
    updatedAt: createdAt,
  };
}

function createWindowsVoiceProfile(project: ProjectRecord, createdAt = nowIso()): VoiceProfile {
  return {
    id: "voice-windows-narrator",
    displayName: project.narrator.name || "Windows narrator",
    engineId: "windows-system-speech",
    mode: "windows-system-speech",
    systemVoiceName: project.narrator.voice,
    cloneVoiceId: null,
    linkedCharacterIds: ["character-narrator"],
    referenceAssetIds: [],
    defaultEmotion: "neutral",
    defaultPace: "normal",
    defaultPitch: "normal",
    defaultEnergy: "normal",
    accentNotes: "",
    pronunciationDictionary: project.narrator.pronunciationDictionary,
    consentStatus: "reference-only",
    profileVersion: 1,
    modelVersion: null,
    enrollmentStatus: "not-enrolled",
    permittedUse: "Windows narration only",
    consent: null,
    sourceHashes: [],
    createdAt,
    updatedAt: createdAt,
  };
}

function defaultVoiceEngineSettings() {
  return {
    defaultEngineId: process.env.VOICE_ENGINE_DEFAULT || "windows-system-speech",
    localVoiceServerUrl: process.env.LOCAL_VOICE_SERVER_URL || process.env.LOCAL_TTS_SERVER_URL || "http://127.0.0.1:8020/v1",
    enableLocalCloning: process.env.ENABLE_LOCAL_CLONING === "true",
    enableExperimentalVoiceConversion: process.env.ENABLE_EXPERIMENTAL_VOICE_CONVERSION === "true",
    outputFormat: "wav" as const,
    gatewayLanguage: "en",
  };
}

function defaultSfxLibrary(): SfxAsset[] {
  return [
    "rain",
    "door",
    "footsteps",
    "thunder",
    "crowd",
    "fire",
    "glass",
    "paper",
  ].map((tag) => ({
    id: `sfx-${tag}`,
    name: tag.replace(/-/g, " "),
    tag,
    category: ["rain", "thunder"].includes(tag) ? "ambience" : "effect",
    source: "generated-placeholder",
    filePath: null,
    durationSeconds: null,
    volume: 1,
    notes: "Generated placeholder, not a copyrighted sound effect.",
  }));
}

function normaliseCharacters(project: ProjectRecord): CharacterProfile[] {
  const base = createNarratorCharacter(project, project.createdAt);
  const characters = Array.isArray(project.characters) ? project.characters : [];
  const normalised = characters.map((character, index) => ({
    ...base,
    ...character,
    id: character.id ?? randomUUID(),
    name: character.name?.trim() || `Character ${index + 1}`,
    shortName: character.shortName?.trim() || character.name?.trim() || `C${index + 1}`,
    role: character.role ?? "protagonist",
    assignedVoiceId: character.assignedVoiceId ?? null,
    referenceVoiceAssetIds: character.referenceVoiceAssetIds ?? [],
    colourTag: character.colourTag ?? CHARACTER_COLOURS[index % CHARACTER_COLOURS.length],
    isArchived: character.isArchived ?? false,
    createdAt: character.createdAt ?? project.createdAt,
    updatedAt: character.updatedAt ?? project.updatedAt,
  }));
  return normalised.some((character) => character.role === "narrator")
    ? normalised
    : [base, ...normalised];
}

function normaliseVoiceProfiles(project: ProjectRecord, characters: CharacterProfile[]): VoiceProfile[] {
  const base = createWindowsVoiceProfile(project, project.createdAt);
  const profiles = Array.isArray(project.voiceProfiles) ? project.voiceProfiles : [];
  const normalised = profiles.map((profile, index) => ({
    ...base,
    ...profile,
    id: profile.id ?? randomUUID(),
    displayName: profile.displayName?.trim() || `Voice profile ${index + 1}`,
    engineId: profile.engineId ?? "windows-system-speech",
    mode: profile.mode ?? "windows-system-speech",
    linkedCharacterIds: profile.linkedCharacterIds ?? [],
    referenceAssetIds: profile.referenceAssetIds ?? [],
    defaultEmotion: profile.defaultEmotion ?? "neutral",
    defaultPace: profile.defaultPace ?? "normal",
    defaultPitch: profile.defaultPitch ?? "normal",
    defaultEnergy: profile.defaultEnergy ?? "normal",
    pronunciationDictionary: profile.pronunciationDictionary ?? {},
    consentStatus: profile.consentStatus ?? "unknown",
    profileVersion: profile.profileVersion ?? 1,
    modelVersion: profile.modelVersion ?? null,
    enrollmentStatus: profile.enrollmentStatus ?? (profile.cloneVoiceId ? "ready" : "not-enrolled"),
    permittedUse: profile.permittedUse ?? "",
    consent: profile.consent ?? null,
    sourceHashes: profile.sourceHashes ?? [],
    createdAt: profile.createdAt ?? project.createdAt,
    updatedAt: profile.updatedAt ?? project.updatedAt,
  }));
  const withBase = normalised.some((profile) => profile.id === base.id) ? normalised : [base, ...normalised];
  return withBase.map((profile) => ({
    ...profile,
    linkedCharacterIds:
      profile.linkedCharacterIds.length > 0
        ? profile.linkedCharacterIds
        : characters.filter((character) => character.assignedVoiceId === profile.id).map((character) => character.id),
  }));
}

function sceneLinesFromChapter(chapter: ChapterItem): AudioScene["orderedLines"] {
  return chapter.sentences.map((sentence) => ({
    id: `scene-line-${sentence.id}`,
    chapterId: chapter.id,
    sentenceId: sentence.id,
    order: sentence.index,
    speakerCharacterId: sentence.speakerCharacterId,
    speakerName: sentence.speakerName,
    text: sentence.text,
    emotion: sentence.emotion,
    pace: sentence.performancePace,
    pitch: sentence.pitch,
    energy: sentence.energy,
    pauseBeforeMs: sentence.pauseBeforeMs,
    pauseAfterMs: sentence.pauseAfterMs,
    sfxTags: sentence.sfxTag ? [sentence.sfxTag] : [],
    ambienceTags: sentence.ambienceTags,
    directionNotes: sentence.stageDirections,
    audioPath: sentence.audioPath,
    generationStatus: sentence.generationStatus,
  }));
}

function normaliseScenes(project: ProjectRecord): AudioScene[] {
  if (Array.isArray(project.audioScenes) && project.audioScenes.length > 0) {
    return project.audioScenes.map((scene) => ({
      ...scene,
      orderedLines: scene.orderedLines ?? [],
      previewAudioPath: scene.previewAudioPath ?? null,
      createdAt: scene.createdAt ?? project.createdAt,
      updatedAt: scene.updatedAt ?? project.updatedAt,
    }));
  }
  return project.chapters.map((chapter) => ({
    id: `scene-${chapter.id}`,
    title: chapter.title,
    chapterId: chapter.id,
    orderedLines: sceneLinesFromChapter(chapter),
    previewAudioPath: chapter.previewAudioPath,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  }));
}

function normaliseAnnotatedScript(projectId: string, annotatedScript?: Partial<AnnotatedScript> | null): AnnotatedScript {
  const base = createEmptyAnnotatedScript(projectId);
  return {
    ...base,
    ...annotatedScript,
    speakerProfiles: annotatedScript?.speakerProfiles ?? base.speakerProfiles,
    lines: (annotatedScript?.lines ?? base.lines).map((line) => ({
      ...line,
      speakerCharacterId: line.speakerCharacterId ?? null,
      speakerName: line.speakerName ?? null,
      emotion: line.emotion ?? "neutral",
      pace: line.pace ?? "normal",
      pitch: line.pitch ?? "normal",
      energy: line.energy ?? "normal",
      pauseBeforeMs: line.pauseBeforeMs ?? 0,
      pauseAfterMs: line.pauseAfterMs ?? 380,
      sfxTags: line.sfxTags ?? [],
      ambienceTags: line.ambienceTags ?? [],
      directionNotes: line.directionNotes ?? "",
      audioPath: line.audioPath ?? null,
      generationStatus: line.generationStatus ?? "idle",
    })),
  };
}

function normaliseRecordingWorkspace(
  recordingWorkspace?: Partial<RecordingWorkspace> | null,
): RecordingWorkspace {
  return {
    ...createEmptyRecordingWorkspace(),
    ...recordingWorkspace,
    takes: recordingWorkspace?.takes ?? [],
  };
}

function normaliseReferenceAssetType(value: string): ReferenceNarrationAssetType {
  if (
    value === "style-reference" ||
    value === "pronunciation-reference" ||
    value === "pacing-reference" ||
    value === "demo-narration" ||
    value === "archival-audio" ||
    value === "reference-only" ||
    value === "cloning-source"
  ) {
    return value;
  }

  return "style-reference";
}

function normaliseReferenceAsset(
  projectId: string,
  asset: Partial<ReferenceNarrationAsset>,
): ReferenceNarrationAsset {
  return {
    id: asset.id ?? randomUUID(),
    projectId,
    title: asset.title?.trim() || asset.originalFilename?.trim() || "Reference narration",
    originalFilename: asset.originalFilename?.trim() || "reference-audio",
    filePath: asset.filePath ?? "",
    format: asset.format ?? null,
    durationSeconds: asset.durationSeconds ?? null,
    sampleRateHz: asset.sampleRateHz ?? null,
    channels: asset.channels ?? null,
    bitrateKbps: asset.bitrateKbps ?? null,
    notes: asset.notes ?? "",
    assetType: normaliseReferenceAssetType(asset.assetType ?? "style-reference"),
    voiceSource: asset.voiceSource ?? "",
    permissionStatus: asset.permissionStatus ?? "unknown",
    permissionNotes: asset.permissionNotes ?? "",
    intendedUse: asset.intendedUse ?? "",
    assignedCharacterId: asset.assignedCharacterId ?? null,
    qualityFlags: asset.qualityFlags ?? [],
    uploadedAt: asset.uploadedAt ?? nowIso(),
    analysis: {
      ...createReferenceAnalysis(),
      ...asset.analysis,
      referenceTags: asset.analysis?.referenceTags ?? [],
      placeholders: {
        ...createReferenceAnalysis().placeholders,
        ...asset.analysis?.placeholders,
      },
    },
  };
}

function normaliseProject(project: ProjectRecord): ProjectRecord {
  const chapters = normaliseChapters(project.chapters);
  const referenceNarrationAssets = Array.isArray(project.referenceNarrationAssets)
    ? project.referenceNarrationAssets.map((asset) => normaliseReferenceAsset(project.id, asset))
    : [];
  const primaryReferenceAssetId =
    project.primaryReferenceAssetId &&
    referenceNarrationAssets.some((asset) => asset.id === project.primaryReferenceAssetId)
      ? project.primaryReferenceAssetId
      : referenceNarrationAssets[0]?.id ?? null;

  const baseProject = {
    ...project,
    chapters,
    referenceNarrationAssets,
    primaryReferenceAssetId,
    consentConfirmedForVoiceReferences: project.consentConfirmedForVoiceReferences ?? false,
    annotatedScript: normaliseAnnotatedScript(project.id, project.annotatedScript),
    recordingWorkspace: normaliseRecordingWorkspace(project.recordingWorkspace),
    voiceEngineSettings: {
      ...defaultVoiceEngineSettings(),
      ...project.voiceEngineSettings,
    },
    sfxLibrary: Array.isArray(project.sfxLibrary) && project.sfxLibrary.length > 0 ? project.sfxLibrary : defaultSfxLibrary(),
  };
  const characters = normaliseCharacters(baseProject);
  const voiceProfiles = normaliseVoiceProfiles(baseProject, characters);
  return {
    ...baseProject,
    characters,
    voiceProfiles,
    audioScenes: normaliseScenes({ ...baseProject, characters, voiceProfiles }),
  };
}

function summariseProject(
  project: Pick<
    ProjectRecord,
    "id" | "title" | "author" | "updatedAt" | "chapters" | "generationStatus"
  >,
): ProjectSummary {
  return {
    id: project.id,
    title: project.title,
    author: project.author,
    updatedAt: project.updatedAt,
    chapterCount: project.chapters.length,
    generatedSentences: project.generationStatus.generatedSentences,
    totalSentences: project.generationStatus.totalSentences,
    generatedChapters: project.generationStatus.generatedChapters,
    totalChapters: project.generationStatus.totalChapters,
  };
}

function recomputeStatuses(project: ProjectRecord): ProjectRecord {
  const totalSentences = project.chapters.reduce(
    (sum, chapter) => sum + chapter.sentences.filter((sentence) => Boolean(sentence.text.trim())).length,
    0,
  );
  const generatedSentences = project.chapters.reduce(
    (sum, chapter) =>
      sum +
      chapter.sentences.filter(
        (sentence) =>
          Boolean(sentence.audioPath) && (Boolean(sentence.text.trim()) || Boolean(sentence.sfxTag)),
      ).length,
    0,
  );
  const generatedChapters = project.chapters.filter((chapter) => Boolean(chapter.previewAudioPath)).length;

  project.generationStatus = {
    state:
      totalSentences === 0
        ? "empty"
        : generatedSentences === 0
          ? "ready"
          : generatedSentences === totalSentences && generatedChapters === project.chapters.length
            ? "ready"
            : "in-progress",
    generatedSentences,
    totalSentences,
    generatedChapters,
    totalChapters: project.chapters.length,
  };

  return project;
}

function createProjectId(title: string) {
  const stem = sanitizeFileSegment(title || "chipvoice-project");
  return `${stem}-${randomUUID().slice(0, 8)}`;
}

async function saveProject(project: ProjectRecord) {
  project.updatedAt = nowIso();
  await ensureProjectScaffold(project.id);
  const normalised = normaliseProject(recomputeStatuses(project));
  const { annotatedScript, recordingWorkspace, ...storedProject } = normalised;
  await writeJsonFile(projectFile(project.id), storedProject satisfies StoredProjectRecord);
  await writeJsonFile(annotatedScriptFile(project.id), annotatedScript);
  await writeJsonFile(recordingsFile(project.id), recordingWorkspace);
  return normalised;
}

async function loadProjectRecord(projectId: string): Promise<ProjectRecord> {
  const project = await readJsonFile<StoredProjectRecord>(projectFile(projectId));
  const [hasAnnotatedScript, hasRecordingWorkspace] = await Promise.all([
    pathExists(annotatedScriptFile(projectId)),
    pathExists(recordingsFile(projectId)),
  ]);
  const [annotatedScript, recordingWorkspace] = await Promise.all([
    hasAnnotatedScript
      ? readJsonFile<AnnotatedScript>(annotatedScriptFile(projectId))
      : Promise.resolve(createEmptyAnnotatedScript(projectId)),
    hasRecordingWorkspace
      ? readJsonFile<RecordingWorkspace>(recordingsFile(projectId))
      : Promise.resolve(createEmptyRecordingWorkspace()),
  ]);

  return normaliseProject({
    ...project,
    annotatedScript,
    recordingWorkspace,
  });
}

export async function getVoices() {
  const voices = await listInstalledVoices();
  if (voices.length === 0) {
    throw new NarratorError(
      "No Windows narrator voices were found. Install a Windows speech voice, then restart the dev server.",
      "no-voices",
    );
  }
  return voices;
}

export { getNarratorStatus };

export async function getVoiceEngines() {
  return getVoiceEngineSummaries();
}

export async function listProjects() {
  const ids = await listProjectIds();
  const projects = await Promise.all(
    ids.map(async (id) => {
      if (!(await pathExists(projectFile(id)))) {
        return null;
      }

      return readJsonFile<StoredProjectRecord>(projectFile(id));
    }),
  );

  return projects
    .filter((project): project is StoredProjectRecord => Boolean(project))
    .map(summariseProject)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export async function getProject(projectId: string) {
  const project = await loadProjectRecord(projectId);
  return recomputeStatuses(project);
}

export async function createProject(input: {
  title: string;
  author: string;
  description?: string;
}) {
  const voices = await getVoices();
  const id = createProjectId(input.title);
  const createdAt = nowIso();

  const project: ProjectRecord = {
    id,
    title: input.title.trim(),
    author: input.author.trim(),
    description: input.description?.trim() ?? "",
    createdAt,
    updatedAt: createdAt,
    manuscriptText: "",
    narrator: {
      name: "House Narrator",
      provider: "Windows System.Speech",
      voice: voices[0],
      defaultPace: 1,
      defaultPauseMs: 380,
      defaultDeliveryPreset: "neutral",
      pronunciationDictionary: {},
    },
    chapters: [
      {
        id: randomUUID(),
        index: 0,
        title: "Chapter 1",
        previewAudioPath: null,
        sentences: [
          {
            id: randomUUID(),
            index: 0,
            text: "",
            originalText: "",
            pace: 1,
            pauseMs: 380,
            deliveryPreset: "neutral",
            pronunciationOverrides: {},
            sfxTag: null,
            speakerCharacterId: "character-narrator",
            speakerName: "Narrator",
            emotion: "neutral",
            performancePace: "normal",
            pitch: "normal",
            energy: "normal",
            pauseBeforeMs: 0,
            pauseAfterMs: 380,
            emphasisWords: [],
            stageDirections: "",
            ambienceTags: [],
            generationStatus: "idle",
            voiceEngineUsed: null,
            generatedAt: null,
            audioPath: null,
          },
        ],
      },
    ],
    referenceNarrationAssets: [],
    primaryReferenceAssetId: null,
    consentConfirmedForVoiceReferences: false,
    characters: [],
    voiceProfiles: [],
    audioScenes: [],
    sfxLibrary: defaultSfxLibrary(),
    voiceEngineSettings: defaultVoiceEngineSettings(),
    annotatedScript: createEmptyAnnotatedScript(id),
    recordingWorkspace: createEmptyRecordingWorkspace(),
    generationStatus: {
      state: "empty",
      generatedSentences: 0,
      totalSentences: 0,
      generatedChapters: 0,
      totalChapters: 1,
    },
    exportStatus: {
      lastBundleExportAt: null,
      lastChapterExportAt: null,
    },
  };

  await saveProject(project);
  return project;
}

function clearAudio(project: ProjectRecord) {
  for (const chapter of project.chapters) {
    chapter.previewAudioPath = null;
    for (const sentence of chapter.sentences) {
      sentence.audioPath = null;
    }
  }

  project.exportStatus.lastBundleExportAt = null;
  project.exportStatus.lastChapterExportAt = null;
}

function upsertCharacterForSpeaker(project: ProjectRecord, speakerName: string | null) {
  const name = speakerName?.trim();
  if (!name) {
    return project.characters.find((character) => character.role === "narrator")?.id ?? null;
  }
  const existing = project.characters.find(
    (character) => character.name.toLowerCase() === name.toLowerCase() || character.shortName.toLowerCase() === name.toLowerCase(),
  );
  if (existing) {
    return existing.id;
  }
  const timestamp = nowIso();
  const character: CharacterProfile = {
    id: randomUUID(),
    name,
    shortName: name,
    role: "protagonist",
    description: "",
    personalityNotes: "",
    performanceNotes: "",
    defaultEmotion: "neutral",
    defaultPace: "normal",
    defaultPitch: "normal",
    defaultEnergy: "normal",
    defaultAccent: "",
    defaultVoiceMode: "windows-system-speech",
    assignedVoiceId: "voice-windows-narrator",
    referenceVoiceAssetIds: [],
    colourTag: CHARACTER_COLOURS[project.characters.length % CHARACTER_COLOURS.length],
    isArchived: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  project.characters.push(character);
  return character.id;
}

function syncSpeakerAssignments(project: ProjectRecord) {
  for (const chapter of project.chapters) {
    for (const sentence of chapter.sentences) {
      sentence.speakerCharacterId = sentence.speakerCharacterId ?? upsertCharacterForSpeaker(project, sentence.speakerName);
    }
  }
}

function rebuildScenes(project: ProjectRecord) {
  project.audioScenes = project.chapters.map((chapter) => ({
    id: project.audioScenes.find((scene) => scene.chapterId === chapter.id)?.id ?? `scene-${chapter.id}`,
    title: chapter.title,
    chapterId: chapter.id,
    orderedLines: sceneLinesFromChapter(chapter),
    previewAudioPath: chapter.previewAudioPath,
    createdAt: project.createdAt,
    updatedAt: nowIso(),
  }));
}

export async function updateConsent(projectId: string, confirmed: boolean) {
  const project = await getProject(projectId);
  project.consentConfirmedForVoiceReferences = confirmed;
  await saveProject(project);
  return project;
}

export async function saveCharacter(
  projectId: string,
  payload: Partial<CharacterProfile> & { action?: string },
) {
  const project = await getProject(projectId);
  const timestamp = nowIso();
  if (payload.action === "archive" && payload.id) {
    const character = project.characters.find((item) => item.id === payload.id);
    if (!character) throw new Error("Character not found.");
    character.isArchived = true;
    character.updatedAt = timestamp;
    await saveProject(project);
    return project;
  }

  const existing = payload.id ? project.characters.find((item) => item.id === payload.id) : null;
  const character: CharacterProfile = {
    ...(existing ?? createNarratorCharacter(project, timestamp)),
    id: existing?.id ?? randomUUID(),
    name: payload.name?.trim() || existing?.name || "New character",
    shortName: payload.shortName?.trim() || payload.name?.trim() || existing?.shortName || "Character",
    role: payload.role ?? existing?.role ?? "protagonist",
    description: payload.description ?? existing?.description ?? "",
    personalityNotes: payload.personalityNotes ?? existing?.personalityNotes ?? "",
    performanceNotes: payload.performanceNotes ?? existing?.performanceNotes ?? "",
    defaultEmotion: payload.defaultEmotion ?? existing?.defaultEmotion ?? "neutral",
    defaultPace: payload.defaultPace ?? existing?.defaultPace ?? "normal",
    defaultPitch: payload.defaultPitch ?? existing?.defaultPitch ?? "normal",
    defaultEnergy: payload.defaultEnergy ?? existing?.defaultEnergy ?? "normal",
    defaultAccent: payload.defaultAccent ?? existing?.defaultAccent ?? "",
    defaultVoiceMode: payload.defaultVoiceMode ?? existing?.defaultVoiceMode ?? "windows-system-speech",
    assignedVoiceId: payload.assignedVoiceId ?? existing?.assignedVoiceId ?? "voice-windows-narrator",
    referenceVoiceAssetIds: payload.referenceVoiceAssetIds ?? existing?.referenceVoiceAssetIds ?? [],
    colourTag: payload.colourTag ?? existing?.colourTag ?? CHARACTER_COLOURS[project.characters.length % CHARACTER_COLOURS.length],
    isArchived: payload.isArchived ?? existing?.isArchived ?? false,
    createdAt: existing?.createdAt ?? timestamp,
    updatedAt: timestamp,
  };

  if (character.role === "narrator") {
    project.characters = project.characters.map((item) => ({ ...item, role: item.id === character.id ? "narrator" : item.role === "narrator" ? "protagonist" : item.role }));
  }
  if (existing) {
    project.characters = project.characters.map((item) => (item.id === character.id ? character : item));
  } else {
    project.characters.push(character);
  }
  await saveProject(project);
  return project;
}

export async function saveVoiceProfile(projectId: string, payload: Partial<VoiceProfile>) {
  const project = await getProject(projectId);
  const timestamp = nowIso();
  const existing = payload.id ? project.voiceProfiles.find((item) => item.id === payload.id) : null;
  const profile: VoiceProfile = {
    ...(existing ?? createWindowsVoiceProfile(project, timestamp)),
    id: existing?.id ?? randomUUID(),
    displayName: payload.displayName?.trim() || existing?.displayName || "New voice profile",
    engineId: payload.engineId ?? existing?.engineId ?? "windows-system-speech",
    mode: payload.mode ?? existing?.mode ?? "windows-system-speech",
    systemVoiceName: payload.systemVoiceName ?? existing?.systemVoiceName ?? project.narrator.voice,
    cloneVoiceId: payload.cloneVoiceId ?? existing?.cloneVoiceId ?? null,
    linkedCharacterIds: payload.linkedCharacterIds ?? existing?.linkedCharacterIds ?? [],
    referenceAssetIds: payload.referenceAssetIds ?? existing?.referenceAssetIds ?? [],
    defaultEmotion: payload.defaultEmotion ?? existing?.defaultEmotion ?? "neutral",
    defaultPace: payload.defaultPace ?? existing?.defaultPace ?? "normal",
    defaultPitch: payload.defaultPitch ?? existing?.defaultPitch ?? "normal",
    defaultEnergy: payload.defaultEnergy ?? existing?.defaultEnergy ?? "normal",
    accentNotes: payload.accentNotes ?? existing?.accentNotes ?? "",
    pronunciationDictionary: payload.pronunciationDictionary ?? existing?.pronunciationDictionary ?? {},
    consentStatus: payload.consentStatus ?? existing?.consentStatus ?? "unknown",
    profileVersion: existing?.profileVersion ?? 1,
    modelVersion: existing?.modelVersion ?? null,
    enrollmentStatus: existing?.enrollmentStatus ?? "not-enrolled",
    permittedUse: payload.permittedUse ?? existing?.permittedUse ?? "",
    consent: payload.consent ?? existing?.consent ?? null,
    sourceHashes: existing?.sourceHashes ?? [],
    createdAt: existing?.createdAt ?? timestamp,
    updatedAt: timestamp,
  };
  project.voiceProfiles = existing
    ? project.voiceProfiles.map((item) => (item.id === profile.id ? profile : item))
    : [...project.voiceProfiles, profile];
  await saveProject(project);
  return project;
}

export async function enrollVoiceProfile(projectId: string, profileId: string, consent: NonNullable<VoiceProfile["consent"]>) {
  const project = await getProject(projectId);
  const profile = project.voiceProfiles.find((item) => item.id === profileId);
  if (!profile) throw new Error("Voice profile not found.");
  if (profile.mode !== "cloned-local") throw new GatewayError("VALIDATION_ERROR", "Choose Local enrolled clone before enrolling a voice.");
  if (!project.voiceEngineSettings.enableLocalCloning) throw new GatewayError("ENGINE_UNAVAILABLE", "Local cloning is disabled for this project.");
  const assets = profile.referenceAssetIds.map((assetId) => project.referenceNarrationAssets.find((asset) => asset.id === assetId)).filter((asset): asset is ReferenceNarrationAsset => Boolean(asset));
  const hashes = await Promise.all(assets.map(async (asset) => createHash("sha256").update(await readFile(safeProjectPath(project.id, asset.filePath))).digest("hex")));
  const consentRecord = { ...consent, sourceHashes: hashes };
  profile.consent = consentRecord;
  assertEligibleForClone(project, profile, assets, "enrollment");
  profile.enrollmentStatus = "pending";
  const gateway = new VoiceGatewayClient(project.voiceEngineSettings.localVoiceServerUrl);
  try {
    const voice = await gateway.enroll(profile.displayName, consentRecord, await Promise.all(assets.map(async (asset) => ({ name: asset.originalFilename, type: asset.format ? `audio/${asset.format.replace(".", "")}` : "audio/wav", buffer: await readFile(safeProjectPath(project.id, asset.filePath)) }))));
    profile.cloneVoiceId = voice.voiceId;
    profile.profileVersion += 1;
    profile.modelVersion = `${voice.engineId}@${voice.capabilities.engineRevision}`;
    profile.enrollmentStatus = voice.status === "ready" ? "ready" : "failed";
    profile.sourceHashes = voice.sourceHashes;
    profile.consent = voice.consent as VoiceProfile["consent"];
    profile.permittedUse = voice.consent.allowedUses.join(", ");
  } catch (error) {
    profile.enrollmentStatus = "failed";
    await saveProject(project);
    throw error;
  }
  await saveProject(project);
  return project;
}

export async function updateVoiceEngineSettings(projectId: string, payload: Partial<ProjectRecord["voiceEngineSettings"]>) {
  const project = await getProject(projectId);
  project.voiceEngineSettings = {
    ...project.voiceEngineSettings,
    ...payload,
    outputFormat: "wav",
    gatewayLanguage: payload.gatewayLanguage ?? project.voiceEngineSettings.gatewayLanguage ?? "en",
  };
  await saveProject(project);
  return project;
}

export async function updateProject(
  projectId: string,
  payload: {
    title: string;
    author: string;
    description: string;
    narratorName: string;
    voice: string;
    defaultPace: number;
    defaultPauseMs: number;
    defaultDeliveryPreset: ProjectRecord["narrator"]["defaultDeliveryPreset"];
    pronunciationLines: string;
  },
) {
  const project = await getProject(projectId);
  const voiceChanged = project.narrator.voice !== payload.voice;
  const defaultsChanged =
    project.narrator.defaultPace !== payload.defaultPace ||
    project.narrator.defaultPauseMs !== payload.defaultPauseMs ||
    project.narrator.defaultDeliveryPreset !== payload.defaultDeliveryPreset ||
    dictionaryToLines(project.narrator.pronunciationDictionary) !== payload.pronunciationLines;

  project.title = payload.title.trim();
  project.author = payload.author.trim();
  project.description = payload.description.trim();
  project.narrator = {
    ...project.narrator,
    name: payload.narratorName.trim(),
    voice: payload.voice,
    defaultPace: payload.defaultPace,
    defaultPauseMs: payload.defaultPauseMs,
    defaultDeliveryPreset: payload.defaultDeliveryPreset,
    pronunciationDictionary: parseDictionaryInput(payload.pronunciationLines),
  };

  if (voiceChanged || defaultsChanged) {
    clearAudio(project);
  }

  await saveProject(project);
  return project;
}

function parseReferenceTags(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function qualityFlagsForReference(file: File, metadata: { durationSeconds: number | null; bitrateKbps: number | null }) {
  const flags: string[] = [];
  if (metadata.durationSeconds !== null && metadata.durationSeconds < 10) flags.push("too short");
  if (metadata.bitrateKbps !== null && metadata.bitrateKbps < 96) flags.push("low bitrate");
  if (file.size === 0) flags.push("unsupported format");
  if (flags.length === 0) flags.push("good candidate");
  return flags;
}

function allowedReferenceAsset(fileName: string) {
  const extension = path.extname(fileName).toLowerCase();
  return extension === ".mp3" || extension === ".wav" || extension === ".m4a";
}

const MAX_REFERENCE_ASSET_BYTES = 250 * 1024 * 1024;
const MAX_RECORDING_BYTES = 500 * 1024 * 1024;

export async function uploadReferenceNarrationAsset(projectId: string, formData: FormData) {
  const project = await getProject(projectId);
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    throw new Error("Choose an audio file to upload.");
  }

  if (file.size > MAX_REFERENCE_ASSET_BYTES) {
    throw new Error("Reference narration uploads are limited to 250 MB.");
  }

  if (!allowedReferenceAsset(file.name)) {
    throw new Error("Reference narration uploads currently support mp3, wav, and m4a.");
  }

  const assetId = randomUUID();
  const extension = path.extname(file.name).toLowerCase();
  const safeBaseName = sanitizeFileSegment(path.basename(file.name, extension));
  const relativePath = path.posix.join(
    "assets",
    "reference-audio",
    `${assetId}-${safeBaseName || "reference-narration"}${extension}`,
  );
  const buffer = Buffer.from(await file.arrayBuffer());
  const extracted = extractAudioMetadata(buffer, file.name);
  const clientDuration = Number(formData.get("clientDurationSeconds"));

  await writeBufferFile(safeProjectPath(project.id, relativePath), buffer);

  const asset = normaliseReferenceAsset(project.id, {
    id: assetId,
    title: String(formData.get("title") ?? path.basename(file.name, extension)).trim() || path.basename(file.name, extension),
    originalFilename: file.name,
    filePath: relativePath,
    format: extracted.format ?? (extension.replace(".", "") || null),
    durationSeconds:
      extracted.durationSeconds ?? (Number.isFinite(clientDuration) && clientDuration > 0 ? clientDuration : null),
    sampleRateHz: extracted.sampleRateHz,
    channels: extracted.channels,
    bitrateKbps: extracted.bitrateKbps,
    notes: String(formData.get("notes") ?? "").trim(),
    assetType: normaliseReferenceAssetType(String(formData.get("assetType") ?? "style-reference")),
    voiceSource: String(formData.get("voiceSource") ?? "").trim(),
    permissionStatus: String(formData.get("permissionStatus") ?? "unknown") as ReferenceNarrationAsset["permissionStatus"],
    permissionNotes: String(formData.get("permissionNotes") ?? "").trim(),
    intendedUse: String(formData.get("intendedUse") ?? "").trim(),
    assignedCharacterId: String(formData.get("assignedCharacterId") ?? "").trim() || null,
    qualityFlags: qualityFlagsForReference(file, {
      durationSeconds:
        extracted.durationSeconds ?? (Number.isFinite(clientDuration) && clientDuration > 0 ? clientDuration : null),
      bitrateKbps: extracted.bitrateKbps,
    }),
    analysis: {
      ...createReferenceAnalysis(),
      estimatedAveragePaceNote: String(formData.get("estimatedAveragePaceNote") ?? "").trim(),
      manualStyleSummary: String(formData.get("manualStyleSummary") ?? "").trim(),
      referenceTags: parseReferenceTags(String(formData.get("referenceTags") ?? "")),
    },
  });

  project.referenceNarrationAssets.push(asset);
  if (!project.primaryReferenceAssetId || formData.get("markPrimary") === "true") {
    project.primaryReferenceAssetId = asset.id;
    asset.assetType = "style-reference";
  }

  await saveProject(project);
  return project;
}

export async function updateReferenceNarrationAsset(
  projectId: string,
  payload: {
    assetId: string;
    title: string;
    notes: string;
    assetType: ReferenceNarrationAssetType;
    manualStyleSummary: string;
    estimatedAveragePaceNote: string;
    referenceTags: string[];
    voiceSource?: string;
    permissionStatus?: ReferenceNarrationAsset["permissionStatus"];
    permissionNotes?: string;
    intendedUse?: string;
    assignedCharacterId?: string | null;
    markPrimaryStyleReference?: boolean;
  },
) {
  const project = await getProject(projectId);
  const asset = project.referenceNarrationAssets.find((item) => item.id === payload.assetId);
  if (!asset) {
    throw new Error("Reference narration asset not found.");
  }

  asset.title = payload.title.trim() || asset.title;
  asset.notes = payload.notes.trim();
  asset.assetType = normaliseReferenceAssetType(payload.assetType);
  asset.voiceSource = payload.voiceSource?.trim() ?? asset.voiceSource;
  asset.permissionStatus = payload.permissionStatus ?? asset.permissionStatus;
  asset.permissionNotes = payload.permissionNotes?.trim() ?? asset.permissionNotes;
  asset.intendedUse = payload.intendedUse?.trim() ?? asset.intendedUse;
  asset.assignedCharacterId = payload.assignedCharacterId ?? asset.assignedCharacterId;
  asset.analysis = {
    ...asset.analysis,
    manualStyleSummary: payload.manualStyleSummary.trim(),
    estimatedAveragePaceNote: payload.estimatedAveragePaceNote.trim(),
    referenceTags: payload.referenceTags.map((item) => item.trim()).filter(Boolean),
  };

  if (payload.markPrimaryStyleReference) {
    project.primaryReferenceAssetId = asset.id;
    asset.assetType = "style-reference";
  } else if (
    project.primaryReferenceAssetId === asset.id &&
    payload.assetType !== "style-reference"
  ) {
    project.primaryReferenceAssetId = null;
  }

  await saveProject(project);
  return project;
}

async function readManuscriptFromUpload(formData: FormData) {
  const manuscriptText = String(formData.get("manuscriptText") ?? "");
  if (manuscriptText.trim()) {
    return manuscriptText;
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return "";
  }

  const extension = path.extname(file.name).toLowerCase();
  const buffer = Buffer.from(await file.arrayBuffer());

  if (extension === ".docx") {
    const result = await mammoth.extractRawText({ buffer });
    return result.value;
  }

  return buffer.toString("utf8");
}

export async function parseProjectManuscript(projectId: string, formData: FormData) {
  const project = await getProject(projectId);
  const manuscriptText = await readManuscriptFromUpload(formData);
  project.manuscriptText = manuscriptText;
  project.chapters = parseManuscriptToChapters(
    manuscriptText,
    project.narrator.defaultPace,
    project.narrator.defaultPauseMs,
    project.narrator.defaultDeliveryPreset,
  );
  syncSpeakerAssignments(project);
  rebuildScenes(project);
  project.annotatedScript = {
    ...createEmptyAnnotatedScript(project.id),
    updatedAt: nowIso(),
    sourceManuscriptUpdatedAt: project.updatedAt,
    generationNotes: [
      "Generate a new annotated script after importing or changing the manuscript.",
      "Dialogue attribution remains approximate until you review it.",
    ],
  };
  clearAudio(project);
  await saveProject(project);
  return project;
}

export async function generateProjectAnnotatedScript(projectId: string) {
  const project = await getProject(projectId);
  project.annotatedScript = generateAnnotatedScript(project);
  await saveProject(project);
  return project;
}

export async function saveProjectAnnotatedScript(projectId: string, annotatedScript: AnnotatedScript) {
  const project = await getProject(projectId);
  project.annotatedScript = normaliseAnnotatedScript(projectId, {
    ...annotatedScript,
    projectId,
    updatedAt: nowIso(),
    sourceManuscriptUpdatedAt: project.updatedAt,
  });
  await saveProject(project);
  return project;
}

function estimateExpectedDurationSeconds(project: ProjectRecord, chapterId: string, lineId: string | null) {
  const chapter = project.annotatedScript.lines.filter((line) => line.chapterId === chapterId);
  const targetLines = lineId ? chapter.filter((line) => line.id === lineId) : chapter;
  const targetText = targetLines
    .filter((line) => line.lineType !== "sfx" && line.lineType !== "note")
    .map((line) => line.performanceText.trim())
    .join(" ");
  if (!targetText) {
    return null;
  }

  const wordCount = targetText.split(/\s+/).filter(Boolean).length;
  const wordsPerMinute = 138 * Math.max(project.narrator.defaultPace, 0.75);
  return Number(((wordCount / wordsPerMinute) * 60).toFixed(1));
}

export async function saveRecordingTake(
  projectId: string,
  payload: {
    chapterId: string;
    lineId: string | null;
    name: string;
    mimeType: string;
    notes: string;
    durationSeconds: number | null;
    peakLevel: number | null;
    rmsLevel: number | null;
    silenceDurationSeconds: number | null;
    buffer: Buffer;
  },
) {
  if (payload.buffer.byteLength > MAX_RECORDING_BYTES) {
    throw new Error("Booth recordings are limited to 500 MB per take.");
  }

  const project = await getProject(projectId);
  const chapter = locateChapter(project, payload.chapterId);
  const relatedLine =
    payload.lineId ? project.annotatedScript.lines.find((line) => line.id === payload.lineId) ?? null : null;
  const extension =
    payload.mimeType.includes("webm")
      ? ".webm"
      : payload.mimeType.includes("mp4") || payload.mimeType.includes("m4a")
        ? ".m4a"
        : payload.mimeType.includes("mpeg")
          ? ".mp3"
          : ".wav";
  const relativePath = path.posix.join(
    "recordings",
    `${new Date().toISOString().replace(/[:.]/g, "-")}-${sanitizeFileSegment(payload.name || chapter.title)}${extension}`,
  );
  await writeBufferFile(safeProjectPath(project.id, relativePath), payload.buffer);

  const expectedDurationSeconds = estimateExpectedDurationSeconds(project, chapter.id, payload.lineId);
  const pacingDeltaSeconds =
    expectedDurationSeconds !== null && payload.durationSeconds !== null
      ? Number((payload.durationSeconds - expectedDurationSeconds).toFixed(1))
      : null;

  const take: RecordingTake = {
    id: randomUUID(),
    chapterId: chapter.id,
    chapterTitle: chapter.title,
    lineId: payload.lineId,
    lineOrder: relatedLine?.lineOrder ?? null,
    name: payload.name.trim() || `${chapter.title} take ${project.recordingWorkspace.takes.length + 1}`,
    filePath: relativePath,
    mimeType: payload.mimeType || "audio/webm",
    durationSeconds: payload.durationSeconds,
    peakLevel: payload.peakLevel,
    rmsLevel: payload.rmsLevel,
    silenceDurationSeconds: payload.silenceDurationSeconds,
    recordedAt: nowIso(),
    notes: payload.notes.trim(),
    feedback: {
      expectedDurationSeconds,
      pacingDeltaSeconds,
      pacingNote:
        pacingDeltaSeconds === null
          ? "Estimated pacing unavailable."
          : Math.abs(pacingDeltaSeconds) <= 2
            ? "Close to the estimated pacing."
            : pacingDeltaSeconds > 0
              ? "Longer than the estimated pacing. This may be intentional."
              : "Shorter than the estimated pacing. Check clarity on the read.",
      silenceTooLong: (payload.silenceDurationSeconds ?? 0) >= 2.5,
      clippingRisk:
        (payload.peakLevel ?? 0) >= 0.97 ? "high" : (payload.peakLevel ?? 0) >= 0.9 ? "medium" : "low",
      lowVolumeWarning: (payload.rmsLevel ?? 0) > 0 && (payload.rmsLevel ?? 0) < 0.035,
      noiseWarning: (payload.rmsLevel ?? 0) > 0.14 && (payload.peakLevel ?? 0) < 0.55,
    },
  };

  project.recordingWorkspace.takes.unshift(take);
  await saveProject(project);
  return project;
}

function locateChapter(project: ProjectRecord, chapterId: string) {
  const chapter = project.chapters.find((item) => item.id === chapterId);
  if (!chapter) {
    throw new Error("Chapter not found");
  }
  return chapter;
}

function locateSentence(chapter: ChapterItem, sentenceId: string) {
  const sentence = chapter.sentences.find((item) => item.id === sentenceId);
  if (!sentence) {
    throw new Error("Sentence not found");
  }
  return sentence;
}

export async function saveSentence(
  projectId: string,
  payload: {
    chapterId: string;
    sentenceId: string;
    text: string;
    pace: number;
    pauseMs: number;
    deliveryPreset: SentenceItem["deliveryPreset"];
    pronunciationLines: string;
  } & Partial<SentenceItem>,
) {
  const project = await getProject(projectId);
  const chapter = locateChapter(project, payload.chapterId);
  const sentence = locateSentence(chapter, payload.sentenceId);
  sentence.text = payload.text;
  sentence.originalText = payload.text;
  sentence.pace = payload.pace;
  sentence.pauseMs = payload.pauseMs;
  sentence.deliveryPreset = payload.deliveryPreset;
  sentence.pronunciationOverrides = parseDictionaryInput(payload.pronunciationLines);
  sentence.speakerCharacterId = payload.speakerCharacterId ?? sentence.speakerCharacterId;
  sentence.speakerName =
    project.characters.find((character) => character.id === sentence.speakerCharacterId)?.name ??
    payload.speakerName ??
    sentence.speakerName;
  sentence.emotion = payload.emotion ?? sentence.emotion;
  sentence.performancePace = payload.performancePace ?? sentence.performancePace;
  sentence.pitch = payload.pitch ?? sentence.pitch;
  sentence.energy = payload.energy ?? sentence.energy;
  sentence.pauseBeforeMs = payload.pauseBeforeMs ?? sentence.pauseBeforeMs;
  sentence.pauseAfterMs = payload.pauseAfterMs ?? sentence.pauseAfterMs;
  sentence.emphasisWords = payload.emphasisWords ?? sentence.emphasisWords;
  sentence.stageDirections = payload.stageDirections ?? sentence.stageDirections;
  sentence.ambienceTags = payload.ambienceTags ?? sentence.ambienceTags;
  sentence.audioPath = null;
  sentence.generationStatus = "idle";
  chapter.previewAudioPath = null;
  rebuildScenes(project);
  project.exportStatus.lastBundleExportAt = null;
  project.exportStatus.lastChapterExportAt = null;
  await saveProject(project);
  return project;
}

async function ensureSentenceAudio(project: ProjectRecord, chapter: ChapterItem, sentence: SentenceItem) {
  const relativePath = sentence.sfxTag
    ? path.posix.join("assets", `${sanitizeFileSegment(sentence.sfxTag)}.wav`)
    : path.posix.join("audio", "sentences", `${sentence.id}.wav`);
  const outputPath = safeProjectPath(project.id, relativePath);

  if (sentence.sfxTag) {
    if (!(await pathExists(outputPath))) {
      await writeBufferFile(outputPath, createSfxWav(sentence.sfxTag));
    }
    sentence.audioPath = relativePath;
    return relativePath;
  }

  if (!sentence.text.trim()) {
    throw new Error("Sentence text is empty");
  }

  const character = sentence.speakerCharacterId
    ? project.characters.find((item) => item.id === sentence.speakerCharacterId)
    : null;
  const voiceProfile = character?.assignedVoiceId
    ? project.voiceProfiles.find((profile) => profile.id === character.assignedVoiceId)
    : null;
  const engine = getVoiceEngine(voiceProfile?.engineId ?? project.voiceEngineSettings.defaultEngineId);
  if (voiceProfile?.mode === "cloned-local") {
    if (!project.voiceEngineSettings.enableLocalCloning) throw new GatewayError("ENGINE_UNAVAILABLE", "Local cloning is disabled for this project.");
    if (!voiceProfile.cloneVoiceId || voiceProfile.enrollmentStatus !== "ready") throw new GatewayError("VOICE_NOT_FOUND", "This character has no ready enrolled clone.");
    const assets = voiceProfile.referenceAssetIds.map((assetId) => project.referenceNarrationAssets.find((asset) => asset.id === assetId)).filter((asset): asset is ReferenceNarrationAsset => Boolean(asset));
    assertEligibleForClone(project, voiceProfile, assets, "synthesis");
    const gateway = new VoiceGatewayClient(project.voiceEngineSettings.localVoiceServerUrl);
    const capabilities = await gateway.capabilities();
    const controls = {
      emotion: capabilities.supportsEmotion ? sentence.emotion : null,
      pace: capabilities.supportsPace ? sentence.performancePace : null,
      pitch: capabilities.supportsPitch ? sentence.pitch : null,
      energy: capabilities.supportsEnergy ? sentence.energy : null,
      stylePrompt: capabilities.supportsStylePrompt ? [voiceProfile.accentNotes, sentence.stageDirections, sentence.emphasisWords.length ? `Emphasise: ${sentence.emphasisWords.join(", ")}` : ""].filter(Boolean).join("\n") || null : null,
      guidePerformance: capabilities.supportsGuidePerformance ? false : null,
    };
    const appliedControls = Object.entries(controls).filter(([, value]) => value !== null).map(([key]) => key);
    const job = await gateway.submit({ requestId: randomUUID(), projectId: project.id, voiceId: voiceProfile.cloneVoiceId, text: sentence.text, language: project.voiceEngineSettings.gatewayLanguage, seed: 0, controls, output: { format: "wav", sampleRateHz: 24000, channels: 1, bitDepth: 16 } });
    sentence.gatewayJobId = job.jobId; sentence.gatewayJobStatus = job.status; sentence.gatewayProgress = job.progress.percent; sentence.gatewayError = null; sentence.appliedControls = appliedControls;
    let current = job;
    const deadline = Date.now() + 90_000;
    while (["queued", "running"].includes(current.status) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 350));
      current = await gateway.job(current.jobId);
      sentence.gatewayJobStatus = current.status; sentence.gatewayProgress = current.progress.percent;
    }
    if (current.status !== "succeeded") { sentence.gatewayError = current.error?.message ?? "Gateway job did not complete."; sentence.generationStatus = "failed"; throw new GatewayError(current.error?.code ?? "ENGINE_UNAVAILABLE", sentence.gatewayError, current.error?.retryable); }
    await writeBufferFile(outputPath, await gateway.audio(current.jobId));
  } else {
    // Windows narration is an explicit, separate non-cloning choice.
    await engine.synthesizeLine({ text: sentence.text, voiceId: voiceProfile?.systemVoiceName || project.narrator.voice, emotion: sentence.emotion, pace: sentence.performancePace, pitch: sentence.pitch, energy: sentence.energy, pauseBeforeMs: sentence.pauseBeforeMs, pauseAfterMs: sentence.pauseAfterMs, emphasisWords: sentence.emphasisWords, pronunciationDictionary: { ...project.narrator.pronunciationDictionary, ...voiceProfile?.pronunciationDictionary, ...sentence.pronunciationOverrides }, outputPath });
    sentence.appliedControls = ["pace", "pauses", "pronunciation"];
  }

  sentence.audioPath = relativePath;
  sentence.generationStatus = "generated";
  sentence.voiceEngineUsed = engine.id;
  sentence.generatedAt = nowIso();
  chapter.previewAudioPath = null;
  return relativePath;
}

export async function generateSentence(
  projectId: string,
  payload: {
    chapterId: string;
    sentenceId: string;
    text: string;
    pace: number;
    pauseMs: number;
    deliveryPreset: SentenceItem["deliveryPreset"];
    pronunciationLines: string;
  } & Partial<SentenceItem>,
) {
  const project = await getProject(projectId);
  const chapter = locateChapter(project, payload.chapterId);
  const sentence = locateSentence(chapter, payload.sentenceId);
  sentence.text = payload.text;
  sentence.originalText = payload.text;
  sentence.pace = payload.pace;
  sentence.pauseMs = payload.pauseMs;
  sentence.deliveryPreset = payload.deliveryPreset;
  sentence.pronunciationOverrides = parseDictionaryInput(payload.pronunciationLines);
  sentence.speakerCharacterId = payload.speakerCharacterId ?? sentence.speakerCharacterId;
  sentence.speakerName =
    project.characters.find((character) => character.id === sentence.speakerCharacterId)?.name ??
    payload.speakerName ??
    sentence.speakerName;
  sentence.emotion = payload.emotion ?? sentence.emotion;
  sentence.performancePace = payload.performancePace ?? sentence.performancePace;
  sentence.pitch = payload.pitch ?? sentence.pitch;
  sentence.energy = payload.energy ?? sentence.energy;
  sentence.pauseBeforeMs = payload.pauseBeforeMs ?? sentence.pauseBeforeMs;
  sentence.pauseAfterMs = payload.pauseAfterMs ?? sentence.pauseAfterMs;
  sentence.emphasisWords = payload.emphasisWords ?? sentence.emphasisWords;
  sentence.stageDirections = payload.stageDirections ?? sentence.stageDirections;
  sentence.ambienceTags = payload.ambienceTags ?? sentence.ambienceTags;
  try {
    await ensureSentenceAudio(project, chapter, sentence);
  } catch (error) {
    sentence.generationStatus = "failed";
    sentence.gatewayError = error instanceof Error ? error.message : "Generation failed";
    await saveProject(project);
    throw error;
  }
  rebuildScenes(project);
  await saveProject(project);
  return project;
}

export async function generateChapter(projectId: string, chapterId: string) {
  const project = await getProject(projectId);
  const chapter = locateChapter(project, chapterId);
  const clips: Buffer[] = [];

  for (const sentence of chapter.sentences) {
    if (!sentence.text.trim() && !sentence.sfxTag) {
      continue;
    }

    const clipPath = await ensureSentenceAudio(project, chapter, sentence);
    clips.push(await readFile(safeProjectPath(project.id, clipPath)));

    if (!sentence.sfxTag) {
      clips.push(createSilenceWav(sentence.pauseMs));
    }
  }

  if (clips.length === 0) {
    throw new Error("This chapter has no generated audio yet.");
  }

  const relativePath = path.posix.join("audio", "chapters", `${chapter.id}.wav`);
  await writeBufferFile(safeProjectPath(project.id, relativePath), concatWavFiles(clips));
  chapter.previewAudioPath = relativePath;
  await saveProject(project);
  return project;
}

export async function cancelSentenceGatewayJob(projectId: string, chapterId: string, sentenceId: string) {
  const project = await getProject(projectId);
  const chapter = locateChapter(project, chapterId);
  const sentence = locateSentence(chapter, sentenceId);
  if (!sentence.gatewayJobId || !["queued", "running"].includes(sentence.gatewayJobStatus ?? "")) {
    throw new GatewayError("JOB_NOT_FOUND", "This sentence has no active gateway job.");
  }
  const gateway = new VoiceGatewayClient(project.voiceEngineSettings.localVoiceServerUrl);
  const job = await gateway.cancel(sentence.gatewayJobId);
  sentence.gatewayJobStatus = job.status;
  sentence.gatewayProgress = job.progress.percent;
  sentence.gatewayError = job.status === "cancelled" ? "Generation cancelled. Edit or retry this sentence." : job.error?.message ?? null;
  sentence.generationStatus = "idle";
  await saveProject(project);
  return project;
}

export async function revokeVoiceProfile(projectId: string, profileId: string) {
  const project = await getProject(projectId);
  const profile = project.voiceProfiles.find((item) => item.id === profileId);
  if (!profile) throw new Error("Voice profile not found.");
  if (profile.mode !== "cloned-local" || !profile.cloneVoiceId) throw new GatewayError("VOICE_NOT_FOUND", "This profile has no enrolled clone to revoke.");
  const gateway = new VoiceGatewayClient(project.voiceEngineSettings.localVoiceServerUrl);
  const voice = await gateway.revoke(profile.cloneVoiceId);
  profile.consent = voice.consent as VoiceProfile["consent"];
  profile.consentStatus = "revoked";
  profile.enrollmentStatus = "revoked";
  profile.updatedAt = nowIso();
  await saveProject(project);
  return project;
}

export async function buildExport(projectId: string, chapterId?: string) {
  const project = await getProject(projectId);

  if (chapterId) {
    const chapter = locateChapter(project, chapterId);
    if (!chapter.previewAudioPath) {
      await generateChapter(projectId, chapterId);
    }

    const refreshed = await getProject(projectId);
    const latestChapter = locateChapter(refreshed, chapterId);
    if (!latestChapter.previewAudioPath) {
      throw new Error("Chapter export could not be created.");
    }

    refreshed.exportStatus.lastChapterExportAt = nowIso();
    await saveProject(refreshed);
    return {
      fileName: `${sanitizeFileSegment(refreshed.title)}-${sanitizeFileSegment(latestChapter.title)}.wav`,
      filePath: safeProjectPath(refreshed.id, latestChapter.previewAudioPath),
      contentType: "audio/wav",
    };
  }

  const zip = new JSZip();

  for (const chapter of project.chapters) {
    if (!chapter.previewAudioPath) {
      await generateChapter(projectId, chapter.id);
    }
  }

  const finalProject = await getProject(projectId);

  for (const chapter of finalProject.chapters) {
    if (!chapter.previewAudioPath) {
      continue;
    }

    const chapterBuffer = await readFile(safeProjectPath(finalProject.id, chapter.previewAudioPath));
    zip.file(
      `${String(chapter.index + 1).padStart(2, "0")}-${sanitizeFileSegment(chapter.title)}.wav`,
      chapterBuffer,
    );
  }

  zip.file(
    "metadata.json",
    JSON.stringify(
      {
        title: finalProject.title,
        author: finalProject.author,
        exportedAt: nowIso(),
        narrator: finalProject.narrator,
        chapters: finalProject.chapters.map((chapter) => ({
          title: chapter.title,
          sentences: chapter.sentences.length,
        })),
      },
      null,
      2,
    ),
  );
  zip.file("project.json", JSON.stringify(finalProject, null, 2));
  zip.file("cast.json", JSON.stringify(finalProject.characters, null, 2));
  zip.file("voice-profiles.json", JSON.stringify(finalProject.voiceProfiles, null, 2));
  zip.file(
    "generation-report.json",
    JSON.stringify(
      finalProject.chapters.flatMap((chapter) =>
        chapter.sentences.map((sentence) => ({
          lineId: sentence.id,
          speaker: sentence.speakerName,
          characterId: sentence.speakerCharacterId,
          voiceEngineUsed: sentence.voiceEngineUsed,
          voiceMode:
            finalProject.voiceProfiles.find(
              (profile) =>
                profile.id ===
                finalProject.characters.find((character) => character.id === sentence.speakerCharacterId)?.assignedVoiceId,
            )?.mode ?? "windows-system-speech",
          emotion: sentence.emotion,
          pace: sentence.performancePace,
          pitch: sentence.pitch,
          audioPath: sentence.audioPath,
          generatedAt: sentence.generatedAt,
        })),
      ),
      null,
      2,
    ),
  );
  zip.file(
    "consent-report.json",
    JSON.stringify(
      {
        projectConsentConfirmed: finalProject.consentConfirmedForVoiceReferences,
        referenceAssets: finalProject.referenceNarrationAssets.map((asset) => ({
          id: asset.id,
          title: asset.title,
          assetType: asset.assetType,
          voiceSource: asset.voiceSource,
          permissionStatus: asset.permissionStatus,
          intendedUse: asset.intendedUse,
        })),
      },
      null,
      2,
    ),
  );
  zip.file("sfx-report.json", JSON.stringify(finalProject.sfxLibrary, null, 2));

  const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });
  const bundlePath = safeProjectPath(
    finalProject.id,
    path.posix.join("exports", `${sanitizeFileSegment(finalProject.title)}-chapters.zip`),
  );
  await writeBufferFile(bundlePath, zipBuffer);
  finalProject.exportStatus.lastBundleExportAt = nowIso();
  await saveProject(finalProject);

  return {
    fileName: path.basename(bundlePath),
    filePath: bundlePath,
    contentType: "application/zip",
  };
}
