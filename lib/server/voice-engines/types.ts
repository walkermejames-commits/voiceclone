import type {
  PerformanceEmotion,
  PerformanceEnergy,
  PerformancePace,
  PerformancePitch,
  VoiceMode,
} from "@/lib/shared/types";
import type { ResolvedGatewaySettings } from "@/lib/server/voice-gateway";

export type ControlSupport = "supported" | "unsupported" | "approximated";
export type EngineRuntimeState = "available" | "configured-offline" | "disabled" | "unsupported";

export interface VoiceEngineCapabilities {
  cloning: ControlSupport;
  emotion: ControlSupport;
  pitch: ControlSupport;
  pace: ControlSupport;
  energy: ControlSupport;
  stageDirection: ControlSupport;
  streaming: ControlSupport;
  diarization: ControlSupport;
  guidePerformance: ControlSupport;
  referenceVoice: ControlSupport;
}

export interface VoiceEngineContext {
  projectId: string;
  settings: ResolvedGatewaySettings;
}

export interface VoiceEngineLineParams {
  text: string;
  voiceId: string;
  outputPath: string;
  projectId: string;
  sentenceId?: string;
  voiceProfileId?: string | null;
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
  state: EngineRuntimeState;
  resolvedUrl?: string | null;
  lastCheckedAt?: string;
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
  capabilities: VoiceEngineCapabilities;
  notes: string;
  isAvailable(context?: VoiceEngineContext): Promise<VoiceEngineAvailability>;
  listVoices(context?: VoiceEngineContext): Promise<string[]>;
  synthesizeLine(params: VoiceEngineLineParams, context?: VoiceEngineContext): Promise<void>;
}

export const UNSUPPORTED_CAPABILITIES: VoiceEngineCapabilities = {
  cloning: "unsupported",
  emotion: "unsupported",
  pitch: "unsupported",
  pace: "unsupported",
  energy: "unsupported",
  stageDirection: "unsupported",
  streaming: "unsupported",
  diarization: "unsupported",
  guidePerformance: "unsupported",
  referenceVoice: "unsupported",
};

export function booleansFromCapabilities(capabilities: VoiceEngineCapabilities) {
  return {
    supportsEmotion: capabilities.emotion === "supported",
    supportsPitch: capabilities.pitch === "supported",
    supportsPace: capabilities.pace === "supported",
    supportsReferenceVoice: capabilities.referenceVoice === "supported",
    supportsVoiceCloning: capabilities.cloning === "supported",
  };
}

export function selectSupportedControls(
  capabilities: VoiceEngineCapabilities,
  requested: {
    emotion: string;
    pace: string;
    pitch: string;
    energy: string;
    stylePrompt?: string;
    guidePerformance?: boolean;
  },
): Record<string, unknown> {
  const controls: Record<string, unknown> = {};
  const neutral = new Set(["", "neutral", "normal", "none", "default"]);
  if (capabilities.emotion === "supported" && requested.emotion && !neutral.has(requested.emotion)) {
    controls.emotion = requested.emotion;
  }
  if (capabilities.pace === "supported" && requested.pace && !neutral.has(requested.pace)) {
    controls.pace = requested.pace;
  }
  if (capabilities.pitch === "supported" && requested.pitch && !neutral.has(requested.pitch)) {
    controls.pitch = requested.pitch;
  }
  if (capabilities.energy === "supported" && requested.energy && !neutral.has(requested.energy)) {
    controls.energy = requested.energy;
  }
  if (capabilities.guidePerformance === "supported" && requested.guidePerformance) {
    controls.guidePerformance = true;
  }
  if (requested.stylePrompt && capabilities.emotion === "supported") {
    controls.stylePrompt = requested.stylePrompt;
  }
  return controls;
}
