export type GatewayErrorCode =
  | "GATEWAY_UNREACHABLE"
  | "GATEWAY_TIMEOUT"
  | "GATEWAY_INVALID_RESPONSE"
  | "INVALID_AUDIO"
  | "JOB_NOT_READY"
  | "JOB_FAILED"
  | "UNAUTHORIZED"
  | "CAPABILITY_UNSUPPORTED"
  | "ENGINE_DISABLED"
  | "ENGINE_OFFLINE"
  | "VALIDATION_ERROR"
  | "UNKNOWN";

export class PublicError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "PublicError";
    this.code = code;
    this.status = status;
  }
}

export class GatewayError extends PublicError {
  constructor(code: GatewayErrorCode | string, message: string, status = 502) {
    super(code, message, status);
    this.name = "GatewayError";
  }
}

export class GatewayConfigError extends PublicError {
  constructor(message: string) {
    super("VALIDATION_ERROR", message, 400);
    this.name = "GatewayConfigError";
  }
}

export function publicErrorBody(error: unknown): { error: string; code?: string } {
  if (error instanceof PublicError) {
    return { error: error.message, code: error.code };
  }
  if (error instanceof Error) {
    return { error: error.message };
  }
  return { error: "Request failed" };
}

export function publicErrorStatus(error: unknown): number {
  if (error instanceof PublicError) {
    return error.status;
  }
  return 400;
}
