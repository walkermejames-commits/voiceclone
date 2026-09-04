import {
  discoverLocalCloneCapabilities,
  localClonePlaceholderEngine,
  localTtsPlaceholderEngine,
} from "@/lib/server/voice-engines/local-clone-placeholder";
import type { VoiceEngine, VoiceEngineContext } from "@/lib/server/voice-engines/types";
import { windowsSystemSpeechEngine } from "@/lib/server/voice-engines/windows-system-speech";

export const voiceEngines: VoiceEngine[] = [
  windowsSystemSpeechEngine,
  localClonePlaceholderEngine,
  localTtsPlaceholderEngine,
];

export function getVoiceEngine(engineId: string) {
  return voiceEngines.find((engine) => engine.id === engineId) ?? windowsSystemSpeechEngine;
}

export async function getVoiceEngineSummaries(context?: VoiceEngineContext) {
  return Promise.all(
    voiceEngines.map(async (engine) => {
      const availability = await engine.isAvailable(context);
      const capabilities =
        engine.id === "local-clone-placeholder"
          ? await discoverLocalCloneCapabilities(context)
          : engine.capabilities;
      return {
        id: engine.id,
        displayName: engine.displayName,
        mode: engine.mode,
        supportsEmotion: capabilities.emotion === "supported",
        supportsPitch: capabilities.pitch === "supported",
        supportsPace: capabilities.pace === "supported",
        supportsReferenceVoice: capabilities.referenceVoice === "supported",
        supportsVoiceCloning: capabilities.cloning === "supported",
        capabilities,
        notes: engine.notes,
        availability,
      };
    }),
  );
}
