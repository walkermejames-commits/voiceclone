import { writeBufferFile } from "@/lib/server/storage";
import { createVoiceGatewayClient, getGatewayToken } from "@/lib/server/voice-gateway";
import { GatewayError } from "@/lib/server/voice-gateway/errors";
import { synthesisRequestId, synthesisSeed } from "@/lib/server/voice-gateway/request-id";
import type { GatewayCapabilities } from "@/lib/server/voice-gateway/schemas";
import type {
  VoiceEngine,
  VoiceEngineCapabilities,
  VoiceEngineContext,
} from "@/lib/server/voice-engines/types";
import { booleansFromCapabilities, selectSupportedControls, UNSUPPORTED_CAPABILITIES } from "@/lib/server/voice-engines/types";

const STATIC_CLONE_CAPABILITIES: VoiceEngineCapabilities = {
  ...UNSUPPORTED_CAPABILITIES,
  referenceVoice: "supported",
};

function capabilitiesFromGateway(live: GatewayCapabilities | null): VoiceEngineCapabilities {
  if (!live) {
    return STATIC_CLONE_CAPABILITIES;
  }
  return {
    cloning: live.supportsCloning ? "supported" : "unsupported",
    emotion: live.supportsEmotion ? "supported" : "unsupported",
    pitch: live.supportsPitch ? "supported" : "unsupported",
    pace: live.supportsPace ? "supported" : "unsupported",
    energy: live.supportsEnergy ? "supported" : "unsupported",
    stageDirection: "unsupported",
    streaming: live.supportsStreaming ? "supported" : "unsupported",
    diarization: live.supportsDiarization ? "supported" : "unsupported",
    guidePerformance: live.supportsGuidePerformance ? "supported" : "unsupported",
    referenceVoice: "supported",
  };
}

function clientFor(context?: VoiceEngineContext) {
  if (!context) {
    throw new GatewayError("ENGINE_DISABLED", "Local cloning requires project engine settings.", 400);
  }
  if (!context.settings.enableLocalCloning) {
    throw new GatewayError("ENGINE_DISABLED", "Local cloning is disabled in project settings.", 400);
  }
  return createVoiceGatewayClient({
    baseUrl: context.settings.gatewayUrl,
    token: getGatewayToken(),
  });
}

async function probe(context?: VoiceEngineContext) {
  const checkedAt = new Date().toISOString();
  if (!context) {
    return {
      ok: false as const,
      state: "disabled" as const,
      message: "Local cloning uses saved project settings. Open a project to test the configured gateway.",
      resolvedUrl: null,
      lastCheckedAt: checkedAt,
      capabilities: STATIC_CLONE_CAPABILITIES,
    };
  }
  if (!context.settings.enableLocalCloning) {
    return {
      ok: false as const,
      state: "disabled" as const,
      message: "Local cloning is disabled in project settings.",
      resolvedUrl: context.settings.gatewayUrl,
      lastCheckedAt: checkedAt,
      capabilities: STATIC_CLONE_CAPABILITIES,
    };
  }

  try {
    const client = createVoiceGatewayClient({
      baseUrl: context.settings.gatewayUrl,
      token: getGatewayToken(),
    });
    const health = await client.getHealth();
    const live = await client.getCapabilities().catch(() => null);
    const capabilities = capabilitiesFromGateway(live);
    return {
      ok: health.ok,
      state: health.ok ? ("available" as const) : ("configured-offline" as const),
      message: health.ok
        ? `Local voice gateway ready${live?.engineKind ? ` (${live.engineKind})` : ""}.`
        : "Local voice gateway responded but is not ready.",
      resolvedUrl: context.settings.gatewayUrl,
      lastCheckedAt: checkedAt,
      capabilities,
    };
  } catch (error) {
    return {
      ok: false as const,
      state: "configured-offline" as const,
      message:
        error instanceof Error ? error.message : "Local voice gateway is enabled but unreachable.",
      resolvedUrl: context.settings.gatewayUrl,
      lastCheckedAt: checkedAt,
      capabilities: STATIC_CLONE_CAPABILITIES,
    };
  }
}

export const localClonePlaceholderEngine: VoiceEngine = {
  id: "local-clone-placeholder",
  displayName: "Local clone engine",
  mode: "cloned-local",
  ...booleansFromCapabilities(STATIC_CLONE_CAPABILITIES),
  capabilities: STATIC_CLONE_CAPABILITIES,
  notes:
    "Typed client for the versioned local /v1 voice gateway. Capabilities come from the gateway when it is reachable. Unsupported controls are not sent. This adapter does not download models.",
  async isAvailable(context) {
    const result = await probe(context);
    return {
      ok: result.ok,
      message: result.message,
      state: result.state,
      resolvedUrl: result.resolvedUrl,
      lastCheckedAt: result.lastCheckedAt,
    };
  },
  async listVoices() {
    return [];
  },
  async synthesizeLine(params, context) {
    const probed = await probe(context);
    if (probed.state === "disabled") {
      throw new GatewayError("ENGINE_DISABLED", probed.message, 400);
    }
    if (!probed.ok) {
      throw new GatewayError("ENGINE_OFFLINE", probed.message, 503);
    }
    if (!params.voiceId) {
      throw new GatewayError(
        "VALIDATION_ERROR",
        "Enroll this voice profile with the local gateway before generating cloned audio.",
        400,
      );
    }

    const client = clientFor(context);
    const controls = selectSupportedControls(probed.capabilities, {
      emotion: params.emotion,
      pace: params.pace,
      pitch: params.pitch,
      energy: params.energy,
    });
    const request = {
      projectId: params.projectId,
      voiceId: params.voiceId,
      text: params.text,
      language: "en",
      seed: synthesisSeed(params.projectId, params.sentenceId ?? params.outputPath, params.text),
      controls,
    };
    const { audio } = await client.synthesizeToWav({
      ...request,
      requestId: synthesisRequestId(request),
      output: { format: "wav", sampleRate: 24000, channels: 1 },
    });
    await writeBufferFile(params.outputPath, audio);
  },
};

export const localTtsPlaceholderEngine: VoiceEngine = {
  ...localClonePlaceholderEngine,
  id: "local-tts-placeholder",
  displayName: "Local synthetic TTS engine",
  mode: "synthetic-local",
  ...booleansFromCapabilities(UNSUPPORTED_CAPABILITIES),
  capabilities: UNSUPPORTED_CAPABILITIES,
  notes: "Scaffold for future non-cloned local synthetic voices. It does not generate audio yet.",
  async isAvailable() {
    return {
      ok: false,
      message: "Local synthetic TTS engine is not configured.",
      state: "unsupported",
      resolvedUrl: null,
      lastCheckedAt: new Date().toISOString(),
    };
  },
  async synthesizeLine() {
    throw new GatewayError("CAPABILITY_UNSUPPORTED", "Local synthetic TTS engine is not configured.", 400);
  },
};

export async function discoverLocalCloneCapabilities(context?: VoiceEngineContext): Promise<VoiceEngineCapabilities> {
  return (await probe(context)).capabilities;
}
