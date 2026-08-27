import { GatewayConfigError } from "./errors";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

export function validateGatewayUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new GatewayConfigError("A local voice gateway URL is required.");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new GatewayConfigError("The local voice gateway URL is not valid.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new GatewayConfigError("The local voice gateway URL must use http or https.");
  }

  if (parsed.username || parsed.password) {
    throw new GatewayConfigError("The local voice gateway URL must not include credentials.");
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!LOOPBACK_HOSTS.has(hostname)) {
    throw new GatewayConfigError("The local voice gateway URL must point at a loopback address.");
  }

  parsed.hash = "";
  parsed.search = "";
  parsed.pathname = parsed.pathname.replace(/\/+$/, "") || "/";
  if (parsed.pathname !== "/") {
    throw new GatewayConfigError("The local voice gateway URL must not include a path. Use the origin only.");
  }

  const normalized = parsed.toString().replace(/\/+$/, "");
  return normalized;
}

export function defaultGatewayUrl() {
  return process.env.LOCAL_VOICE_SERVER_URL?.trim() || "http://127.0.0.1:8090";
}
