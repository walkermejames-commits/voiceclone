from __future__ import annotations

from typing import Any

from fastapi.responses import JSONResponse

CONSENT_REQUIRED = "CONSENT_REQUIRED"
CONSENT_REVOKED = "CONSENT_REVOKED"
CONSENT_DENIED = "CONSENT_DENIED"
CONSENT_EXPIRED = "CONSENT_EXPIRED"
CAPABILITY_UNSUPPORTED = "CAPABILITY_UNSUPPORTED"
INVALID_AUDIO = "INVALID_AUDIO"
VOICE_NOT_FOUND = "VOICE_NOT_FOUND"
JOB_NOT_FOUND = "JOB_NOT_FOUND"
JOB_NOT_READY = "JOB_NOT_READY"
JOB_NOT_CANCELLABLE = "JOB_NOT_CANCELLABLE"
ENGINE_UNAVAILABLE = "ENGINE_UNAVAILABLE"
UNAUTHORIZED = "UNAUTHORIZED"
VALIDATION_ERROR = "VALIDATION_ERROR"
LIMIT_EXCEEDED = "LIMIT_EXCEEDED"
IDEMPOTENCY_CONFLICT = "IDEMPOTENCY_CONFLICT"

STATUS_BY_CODE = {
    CONSENT_REQUIRED: 403,
    CONSENT_REVOKED: 403,
    CONSENT_DENIED: 403,
    CONSENT_EXPIRED: 403,
    CAPABILITY_UNSUPPORTED: 400,
    INVALID_AUDIO: 400,
    VOICE_NOT_FOUND: 404,
    JOB_NOT_FOUND: 404,
    JOB_NOT_READY: 409,
    JOB_NOT_CANCELLABLE: 409,
    ENGINE_UNAVAILABLE: 503,
    UNAUTHORIZED: 401,
    VALIDATION_ERROR: 422,
    LIMIT_EXCEEDED: 413,
    IDEMPOTENCY_CONFLICT: 409,
}


class GatewayError(Exception):
    def __init__(self, code: str, message: str, status_code: int | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code or STATUS_BY_CODE.get(code, 400)


def error_body(code: str, message: str) -> dict[str, Any]:
    return {"error": {"code": code, "message": message}}


def error_response(code: str, message: str, status_code: int | None = None) -> JSONResponse:
    status = status_code or STATUS_BY_CODE.get(code, 400)
    return JSONResponse(status_code=status, content=error_body(code, message))
