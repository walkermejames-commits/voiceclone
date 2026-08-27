from __future__ import annotations

from typing import Any

from fastapi.responses import JSONResponse

CONSENT_REQUIRED = "CONSENT_REQUIRED"
CONSENT_REVOKED = "CONSENT_REVOKED"
CAPABILITY_UNSUPPORTED = "CAPABILITY_UNSUPPORTED"
INVALID_AUDIO = "INVALID_AUDIO"
VOICE_NOT_FOUND = "VOICE_NOT_FOUND"
JOB_NOT_FOUND = "JOB_NOT_FOUND"
JOB_NOT_READY = "JOB_NOT_READY"
JOB_TERMINAL = "JOB_TERMINAL"
ENGINE_UNAVAILABLE = "ENGINE_UNAVAILABLE"
REQUEST_ID_CONFLICT = "REQUEST_ID_CONFLICT"
INVALID_REQUEST = "INVALID_REQUEST"
PAYLOAD_TOO_LARGE = "PAYLOAD_TOO_LARGE"
INTERNAL_ERROR = "INTERNAL_ERROR"

STATUS_BY_CODE = {
    CONSENT_REQUIRED: 409,
    CONSENT_REVOKED: 409,
    CAPABILITY_UNSUPPORTED: 422,
    INVALID_AUDIO: 422,
    VOICE_NOT_FOUND: 404,
    JOB_NOT_FOUND: 404,
    JOB_NOT_READY: 409,
    JOB_TERMINAL: 409,
    ENGINE_UNAVAILABLE: 503,
    REQUEST_ID_CONFLICT: 409,
    INVALID_REQUEST: 400,
    PAYLOAD_TOO_LARGE: 413,
    INTERNAL_ERROR: 500,
}

RETRYABLE_BY_CODE = {
    CONSENT_REQUIRED: False,
    CONSENT_REVOKED: False,
    CAPABILITY_UNSUPPORTED: False,
    INVALID_AUDIO: False,
    VOICE_NOT_FOUND: False,
    JOB_NOT_FOUND: False,
    JOB_NOT_READY: False,
    JOB_TERMINAL: False,
    ENGINE_UNAVAILABLE: True,
    REQUEST_ID_CONFLICT: False,
    INVALID_REQUEST: False,
    PAYLOAD_TOO_LARGE: False,
    INTERNAL_ERROR: True,
}


class GatewayError(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        status_code: int | None = None,
        retryable: bool | None = None,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code or STATUS_BY_CODE.get(code, 400)
        self.retryable = RETRYABLE_BY_CODE.get(code, False) if retryable is None else retryable
        self.details = details


def error_body(
    code: str,
    message: str,
    retryable: bool | None = None,
    details: dict[str, Any] | None = None,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "error": {
            "code": code,
            "message": message,
            "retryable": RETRYABLE_BY_CODE.get(code, False) if retryable is None else retryable,
        }
    }
    if details:
        payload["error"]["details"] = details
    return payload


def error_response(
    code: str,
    message: str,
    status_code: int | None = None,
    retryable: bool | None = None,
    details: dict[str, Any] | None = None,
) -> JSONResponse:
    status = status_code or STATUS_BY_CODE.get(code, 400)
    return JSONResponse(
        status_code=status,
        content=error_body(code, message, retryable=retryable, details=details),
    )
