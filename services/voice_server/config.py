from __future__ import annotations

import ipaddress
import os
from dataclasses import dataclass, field
from pathlib import Path

from services.voice_server import ENGINE_ID

MAX_CONCURRENCY_CAP = 32
MAX_SAMPLES_CAP = 10


def _env(name: str, default: str) -> str:
    value = os.environ.get(name)
    return default if value is None or value == "" else value


def _env_int(name: str, default: int) -> int:
    raw = _env(name, str(default))
    try:
        return int(raw)
    except ValueError as exc:
        raise ValueError(f"{name} must be an integer.") from exc


def is_loopback_host(host: str) -> bool:
    normalized = host.strip().lower()
    if normalized in {"localhost", "127.0.0.1", "::1"}:
        return True
    if normalized.startswith("[") and normalized.endswith("]"):
        normalized = normalized[1:-1]
    try:
        return ipaddress.ip_address(normalized).is_loopback
    except ValueError:
        return False


def parse_origins(raw: str) -> tuple[str, ...]:
    return tuple(origin.strip().rstrip("/") for origin in raw.split(",") if origin.strip())


@dataclass(frozen=True)
class Settings:
    host: str = "127.0.0.1"
    port: int = 8020
    token: str = ""
    token_header: str = "X-ChipVoice-Token"
    allow_origins: tuple[str, ...] = ("http://localhost:3000", "http://127.0.0.1:3000")
    data_root: Path = field(default_factory=lambda: Path("services/voice_server/data"))
    engine_id: str = ENGINE_ID
    max_text_chars: int = 10000
    max_samples: int = 10
    max_sample_bytes: int = 25 * 1024 * 1024
    max_upload_bytes: int = 100 * 1024 * 1024
    max_request_bytes: int = 100 * 1024 * 1024
    max_queue: int = 8
    max_concurrency: int = 1
    job_timeout_seconds: float = 30.0
    keep_alive_seconds: int = 5
    max_output_ms: int = 3000
    min_sample_duration_ms: int = 100
    max_sample_duration_ms: int = 60_000
    log_level: str = "INFO"

    @classmethod
    def from_env(cls) -> Settings:
        default_root = Path(__file__).resolve().parent / "data"
        return cls(
            host=_env("VOICE_SERVER_HOST", "127.0.0.1"),
            port=_env_int("VOICE_SERVER_PORT", 8020),
            token=_env("VOICE_SERVER_TOKEN", ""),
            token_header=_env("VOICE_SERVER_TOKEN_HEADER", "X-ChipVoice-Token"),
            allow_origins=parse_origins(
                _env(
                    "VOICE_SERVER_ALLOW_ORIGINS",
                    "http://localhost:3000,http://127.0.0.1:3000",
                )
            ),
            data_root=Path(_env("VOICE_SERVER_DATA_ROOT", str(default_root))).expanduser(),
            engine_id=_env("VOICE_SERVER_ENGINE", ENGINE_ID),
            max_text_chars=_env_int("VOICE_SERVER_MAX_TEXT_CHARS", 10000),
            max_samples=_env_int("VOICE_SERVER_MAX_SAMPLES", 10),
            max_sample_bytes=_env_int("VOICE_SERVER_MAX_SAMPLE_BYTES", 25 * 1024 * 1024),
            max_upload_bytes=_env_int("VOICE_SERVER_MAX_UPLOAD_BYTES", 100 * 1024 * 1024),
            max_request_bytes=_env_int("VOICE_SERVER_MAX_REQUEST_BYTES", 100 * 1024 * 1024),
            max_queue=_env_int("VOICE_SERVER_MAX_QUEUE", 8),
            max_concurrency=_env_int("VOICE_SERVER_MAX_CONCURRENCY", 1),
            job_timeout_seconds=float(_env("VOICE_SERVER_JOB_TIMEOUT_SECONDS", "30")),
            max_output_ms=_env_int("VOICE_SERVER_MAX_OUTPUT_MS", 3000),
            min_sample_duration_ms=_env_int("VOICE_SERVER_MIN_SAMPLE_DURATION_MS", 100),
            max_sample_duration_ms=_env_int("VOICE_SERVER_MAX_SAMPLE_DURATION_MS", 60_000),
            log_level=_env("VOICE_SERVER_LOG_LEVEL", "INFO").upper(),
        )

    @classmethod
    def for_test(cls, data_root: Path, **overrides: object) -> Settings:
        values: dict[str, object] = {
            "host": "127.0.0.1",
            "port": 8020,
            "token": "",
            "allow_origins": ("http://localhost:3000", "http://127.0.0.1:3000"),
            "data_root": Path(data_root),
            "engine_id": ENGINE_ID,
            "max_text_chars": 4000,
            "max_samples": 3,
            "max_sample_bytes": 256 * 1024,
            "max_upload_bytes": 512 * 1024,
            "max_request_bytes": 600 * 1024,
            "max_queue": 4,
            "max_concurrency": 1,
            "job_timeout_seconds": 5.0,
            "max_output_ms": 3000,
            "min_sample_duration_ms": 50,
            "max_sample_duration_ms": 5000,
            "log_level": "ERROR",
        }
        values.update(overrides)
        return cls(**values)  # type: ignore[arg-type]

    @property
    def loopback(self) -> bool:
        return is_loopback_host(self.host)

    def validate_startup(self) -> None:
        if self.engine_id != ENGINE_ID:
            raise SystemExit(
                f"Unknown engine {self.engine_id!r}. This gateway supports only {ENGINE_ID!r}."
            )
        if not self.loopback and not self.token:
            raise SystemExit(
                "Non-loopback VOICE_SERVER_HOST requires VOICE_SERVER_TOKEN. Refusing to start."
            )
        if not self.allow_origins:
            raise SystemExit("VOICE_SERVER_ALLOW_ORIGINS must list at least one studio origin.")
        if any(origin == "*" for origin in self.allow_origins):
            raise SystemExit("Wildcard CORS origins are not allowed.")
        if self.max_concurrency < 1:
            raise SystemExit("VOICE_SERVER_MAX_CONCURRENCY must be at least 1.")
        if self.max_concurrency > MAX_CONCURRENCY_CAP:
            raise SystemExit(
                f"VOICE_SERVER_MAX_CONCURRENCY cannot exceed {MAX_CONCURRENCY_CAP}; "
                "refusing to advertise capacity the process cannot provide."
            )
        if self.max_queue < 1:
            raise SystemExit("VOICE_SERVER_MAX_QUEUE must be at least 1.")
        if self.max_samples < 1:
            raise SystemExit("VOICE_SERVER_MAX_SAMPLES must be at least 1.")
        if self.max_samples > MAX_SAMPLES_CAP:
            raise SystemExit(f"VOICE_SERVER_MAX_SAMPLES cannot exceed the contract cap of {MAX_SAMPLES_CAP}.")

    def prepare(self) -> None:
        self.validate_startup()
        root = self.data_root
        root.mkdir(parents=True, exist_ok=True)
        for name in ("voices", "jobs", "quarantine", "tmp", "audit", "requests", "tombstones"):
            (root / name).mkdir(parents=True, exist_ok=True)
        probe = root / "tmp" / ".write-probe"
        probe.write_bytes(b"ok")
        probe.unlink(missing_ok=True)
