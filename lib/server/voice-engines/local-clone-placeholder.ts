import { writeBufferFile } from "@/lib/server/storage";
import type { VoiceEngine } from "@/lib/server/voice-engines/types";

function enabled() {
  return process.env.ENABLE_LOCAL_CLONING === "true";
}

function serverUrl() {
  return process.env.LOCAL_VOICE_SERVER_URL || "http://localhost:7860";
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 4000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

export const localClonePlaceholderEngine: VoiceEngine = {
  id: "local-clone-placeholder",
  displayName: "Local clone engine",
  mode: "cloned-local",
  supportsEmotion: true,
  supportsPitch: true,
  supportsPace: true,
  supportsReferenceVoice: true,
  supportsVoiceCloning: true,
  notes:
    "Scaffold for an optional local clone server. It is disabled unless ENABLE_LOCAL_CLONING=true and the local server responds.",
  async isAvailable() {
    if (!enabled()) {
      return { ok: false, message: "Local clone engine not configured yet. Set ENABLE_LOCAL_CLONING=true to test it." };
    }

    try {
      const response = await fetchWithTimeout(`${serverUrl()}/health`, { method: "GET" });
      return {
        ok: response.ok,
        message: response.ok
          ? "Local clone server responded."
          : `Local clone server returned HTTP ${response.status}.`,
      };
    } catch {
      return { ok: false, message: "Local clone server is enabled but unreachable." };
    }
  },
  async listVoices() {
    return [];
  },
  async synthesizeLine(params) {
    if (!enabled()) {
      throw new Error("Local clone engine not configured yet.");
    }

    const response = await fetchWithTimeout(`${serverUrl()}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: params.text,
        voiceId: params.voiceId,
        referenceAudioPath: params.referenceAudioPath,
        emotion: params.emotion,
        pace: params.pace,
        pitch: params.pitch,
        energy: params.energy,
        outputFormat: "wav",
      }),
    }, 30000);

    if (!response.ok) {
      throw new Error(`Local clone server failed with HTTP ${response.status}.`);
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const result = await response.json();
      if (!result.outputPath) {
        throw new Error("Local clone server returned JSON without outputPath.");
      }
      return;
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    await writeBufferFile(params.outputPath, buffer);
  },
};

export const localTtsPlaceholderEngine: VoiceEngine = {
  ...localClonePlaceholderEngine,
  id: "local-tts-placeholder",
  displayName: "Local synthetic TTS engine",
  mode: "synthetic-local",
  supportsReferenceVoice: false,
  supportsVoiceCloning: false,
  notes: "Scaffold for future non-cloned local synthetic voices. It does not generate audio yet.",
  async isAvailable() {
    return { ok: false, message: "Local synthetic TTS engine not configured yet." };
  },
  async synthesizeLine() {
    throw new Error("Local synthetic TTS engine not configured yet.");
  },
};
