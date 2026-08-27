from __future__ import annotations

import re
import uuid
from pathlib import Path

from services.voice_server.errors import INVALID_REQUEST, GatewayError

VOICE_ID_RE = re.compile(r"^voice_[A-Za-z0-9_-]{8,128}$")
JOB_ID_RE = re.compile(r"^job_[A-Za-z0-9_-]{8,128}$")
HASH_RE = re.compile(r"^[a-f0-9]{64}$")
LANGUAGE_RE = re.compile(r"^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$")


def new_voice_id() -> str:
    return f"voice_{uuid.uuid4().hex}"


def new_job_id() -> str:
    return f"job_{uuid.uuid4().hex}"


def require_voice_id(voice_id: str) -> str:
    return _require_id(voice_id, VOICE_ID_RE, "voice")


def require_job_id(job_id: str) -> str:
    return _require_id(job_id, JOB_ID_RE, "job")


def _require_id(value: str, pattern: re.Pattern[str], kind: str) -> str:
    if (
        not pattern.fullmatch(value)
        or ".." in value
        or "/" in value
        or "\\" in value
        or Path(value).name != value
    ):
        raise GatewayError(INVALID_REQUEST, f"The {kind} id is invalid.")
    return value


def safe_child(root: Path, identity: str) -> Path:
    if Path(identity).name != identity or ".." in identity or "/" in identity or "\\" in identity:
        raise GatewayError(INVALID_REQUEST, "The identifier is invalid.")
    root = root.resolve()
    path = (root / identity).resolve()
    if path.parent != root:
        raise GatewayError(INVALID_REQUEST, "The identifier is invalid.")
    return path
