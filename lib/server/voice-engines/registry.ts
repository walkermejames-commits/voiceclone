import { localClonePlaceholderEngine, localTtsPlaceholderEngine } from "@/lib/server/voice-engines/local-clone-placeholder";
import type { VoiceEngine } from "@/lib/server/voice-engines/types";
import { windowsSystemSpeechEngine } from "@/lib/server/voice-engines/windows-system-speech";

export const voiceEngines: VoiceEngine[] = [
  windowsSystemSpeechEngine,
  localClonePlaceholderEngine,
  localTtsPlaceholderEngine,
];

export function getVoiceEngine(engineId: string) {
  return voiceEngines.find((engine) => engine.id === engineId) ?? windowsSystemSpeechEngine;
}

export async function getVoiceEngineSummaries() {
  return Promise.all(
    voiceEngines.map(async (engine) => ({
      id: engine.id,
      displayName: engine.displayName,
      mode: engine.mode,
      supportsEmotion: engine.supportsEmotion,
      supportsPitch: engine.supportsPitch,
      supportsPace: engine.supportsPace,
      supportsReferenceVoice: engine.supportsReferenceVoice,
      supportsVoiceCloning: engine.supportsVoiceCloning,
      notes: engine.notes,
      availability: await engine.isAvailable(),
    })),
  );
}
