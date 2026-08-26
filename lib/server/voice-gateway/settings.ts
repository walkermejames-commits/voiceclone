import type { VoiceEngineSettings } from "../../shared/types";
import { GatewayConfigError } from "./errors";
import { defaultGatewayUrl, validateGatewayUrl } from "./url";

export interface ResolvedGatewaySettings {
  defaultEngineId: string;
  gatewayUrl: string;
  enableLocalCloning: boolean;
  enableExperimentalVoiceConversion: boolean;
  outputFormat: "wav";
  tokenConfigured: boolean;
  source: "project" | "environment-default";
}

export function getGatewayToken(): string | undefined {
  const token =
    process.env.VOICE_GATEWAY_TOKEN?.trim() ||
    process.env.LOCAL_TTS_SERVER_TOKEN?.trim() ||
    process.env.LOCAL_VOICE_SERVER_TOKEN?.trim() ||
    "";
  return token || undefined;
}

export function environmentVoiceEngineSettings(): VoiceEngineSettings {
  let gatewayUrl = defaultGatewayUrl();
  try {
    gatewayUrl = validateGatewayUrl(gatewayUrl);
  } catch {
    gatewayUrl = "http://127.0.0.1:8090";
  }

  return {
    defaultEngineId: process.env.VOICE_ENGINE_DEFAULT?.trim() || "windows-system-speech",
    localVoiceServerUrl: gatewayUrl,
    enableLocalCloning: process.env.ENABLE_LOCAL_CLONING === "true",
    enableExperimentalVoiceConversion: process.env.ENABLE_EXPERIMENTAL_VOICE_CONVERSION === "true",
    outputFormat: "wav",
  };
}

export function resolveGatewaySettings(
  projectSettings: VoiceEngineSettings,
  source: ResolvedGatewaySettings["source"] = "project",
): ResolvedGatewaySettings {
  const gatewayUrl = validateGatewayUrl(projectSettings.localVoiceServerUrl);
  const defaultEngineId = projectSettings.defaultEngineId?.trim() || "windows-system-speech";
  if (!defaultEngineId) {
    throw new GatewayConfigError("A default voice engine is required.");
  }

  return {
    defaultEngineId,
    gatewayUrl,
    enableLocalCloning: Boolean(projectSettings.enableLocalCloning),
    enableExperimentalVoiceConversion: Boolean(projectSettings.enableExperimentalVoiceConversion),
    outputFormat: "wav",
    tokenConfigured: Boolean(getGatewayToken()),
    source,
  };
}

export function resolveEnvironmentGatewaySettings(): ResolvedGatewaySettings {
  return resolveGatewaySettings(environmentVoiceEngineSettings(), "environment-default");
}
