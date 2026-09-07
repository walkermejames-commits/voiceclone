import type {
  PerformanceEmotion,
  PerformanceEnergy,
  PerformancePace,
  PerformancePitch,
  VoiceMode,
} from "@/lib/shared/types";

export interface VoiceEngineLineParams {
  text: string;
  voiceId: string;
  outputPath: string;
  referenceAudioPath?: string | null;
  emotion: PerformanceEmotion;
  pace: PerformancePace;
  pitch: PerformancePitch;
  energy: PerformanceEnergy;
  pauseBeforeMs: number;
  pauseAfterMs: number;
  pronunciationDictionary: Record<string, string>;
  emphasisWords: string[];
}

export interface VoiceEngineAvailability {
  ok: boolean;
  message: string;
}

export interface VoiceEngine {
  id: string;
  displayName: string;
  mode: VoiceMode;
  supportsEmotion: boolean;
  supportsPitch: boolean;
  supportsPace: boolean;
  supportsReferenceVoice: boolean;
  supportsVoiceCloning: boolean;
  notes: string;
  isAvailable(): Promise<VoiceEngineAvailability>;
  listVoices(): Promise<string[]>;
  synthesizeLine(params: VoiceEngineLineParams): Promise<void>;
}
