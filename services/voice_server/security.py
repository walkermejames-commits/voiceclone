from __future__ import annotations

import logging
from collections.abc import Callable

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

from services.voice_server.config import Settings
from services.voice_server.errors import INVALID_REQUEST, PAYLOAD_TOO_LARGE, GatewayError, error_response

logger = logging.getLogger("voice_server")


def require_token(request: Request, settings: Settings) -> None:
    if not settings.token:
        return
    provided = request.headers.get(settings.token_header)
    if provided is None:
        provided = request.headers.get(settings.token_header.lower())
    if provided != settings.token:
        raise GatewayError(
            INVALID_REQUEST,
            "Missing or invalid authentication token.",
            status_code=401,
            retryable=False,
        )


class RequestLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app: Callable, settings: Settings) -> None:
        super().__init__(app)
        self._settings = settings

    async def dispatch(self, request: Request, call_next: Callable) -> Response:
        length = request.headers.get("content-length")
        if length:
            try:
                size = int(length)
            except ValueError:
                return error_response(PAYLOAD_TOO_LARGE, "The request is too large.")
            if size > self._settings.max_request_bytes:
                return error_response(PAYLOAD_TOO_LARGE, "The request is too large.")
        return await call_next(request)


class SafeAccessLogFilter(logging.Filter):
    SENSITIVE = ("authorization", "cookie", "x-chipvoice-token", "token")

    def filter(self, record: logging.LogRecord) -> bool:
        message = str(record.getMessage()).lower()
        if any(name in message for name in self.SENSITIVE):
            record.msg = "[redacted]"
            record.args = ()
        return True
