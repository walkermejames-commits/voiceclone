import { getNarratorStatus, listInstalledVoices, synthesizeToWav } from "@/lib/server/narrator";
import type { VoiceEngine } from "@/lib/server/voice-engines/types";

function paceToNumber(pace: string) {
  if (pace === "very-slow") return 0.75;
  if (pace === "slow") return 0.88;
  if (pace === "fast") return 1.12;
  if (pace === "very-fast") return 1.25;
  return 1;
}

export const windowsSystemSpeechEngine: VoiceEngine = {
  id: "windows-system-speech",
  displayName: "Windows System.Speech",
  mode: "windows-system-speech",
  supportsEmotion: false,
  supportsPitch: false,
  supportsPace: true,
  supportsReferenceVoice: false,
  supportsVoiceCloning: false,
  notes:
    "Working V1 backend. Pace and pauses map to SSML. Emotion, pitch, and energy are stored for future expressive engines.",
  async isAvailable() {
    const status = await getNarratorStatus();
    return { ok: status.ok, message: status.message };
  },
  async listVoices() {
    return listInstalledVoices();
  },
  async synthesizeLine(params) {
    await synthesizeToWav({
      text: params.text,
      voice: params.voiceId,
      pace: paceToNumber(params.pace),
      pauseMs: params.pauseAfterMs,
      preset: params.emotion === "warm" ? "warm" : params.emotion === "commanding" ? "dramatic" : "neutral",
      pronunciationDictionary: params.pronunciationDictionary,
      outputPath: params.outputPath,
    });
  },
};
