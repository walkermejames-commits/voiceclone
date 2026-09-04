import { getNarratorStatus, listInstalledVoices, synthesizeToWav } from "@/lib/server/narrator";
import type { VoiceEngine, VoiceEngineCapabilities } from "@/lib/server/voice-engines/types";

function paceToNumber(pace: string) {
  if (pace === "very-slow") return 0.75;
  if (pace === "slow") return 0.88;
  if (pace === "fast") return 1.12;
  if (pace === "very-fast") return 1.25;
  return 1;
}

export const windowsCapabilities: VoiceEngineCapabilities = {
  cloning: "unsupported",
  emotion: "approximated",
  pitch: "unsupported",
  pace: "supported",
  energy: "unsupported",
  stageDirection: "unsupported",
  streaming: "unsupported",
  diarization: "unsupported",
  guidePerformance: "unsupported",
  referenceVoice: "unsupported",
};

export const windowsSystemSpeechEngine: VoiceEngine = {
  id: "windows-system-speech",
  displayName: "Windows System.Speech",
  mode: "windows-system-speech",
  supportsEmotion: false,
  supportsPitch: false,
  supportsPace: true,
  supportsReferenceVoice: false,
  supportsVoiceCloning: false,
  capabilities: windowsCapabilities,
  notes:
    "Working V1 backend. Pace and pauses map to SSML. Warm and commanding map to delivery presets; other emotions, pitch, energy, streaming, diarization, and guide performance are not applied.",
  async isAvailable() {
    const status = await getNarratorStatus();
    return {
      ok: status.ok,
      message: status.message,
      state: status.ok ? "available" : "unsupported",
      resolvedUrl: null,
      lastCheckedAt: new Date().toISOString(),
    };
  },
  async listVoices() {
    return listInstalledVoices();
  },
  async synthesizeLine(params) {
    const preset =
      params.emotion === "warm" ? "warm" : params.emotion === "commanding" ? "dramatic" : "neutral";
    await synthesizeToWav({
      text: params.text,
      voice: params.voiceId,
      pace: paceToNumber(params.pace),
      pauseMs: params.pauseAfterMs,
      preset,
      pronunciationDictionary: params.pronunciationDictionary,
      outputPath: params.outputPath,
    });
  },
};
