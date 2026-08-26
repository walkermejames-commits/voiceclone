from __future__ import annotations

from datetime import datetime, timezone

from services.voice_server.errors import (
    CONSENT_DENIED,
    CONSENT_EXPIRED,
    CONSENT_REQUIRED,
    CONSENT_REVOKED,
    GatewayError,
)
from services.voice_server.schemas import ConsentRecord

CLOCK_SKEW_SECONDS = 300


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def evaluate_consent(record: ConsentRecord, required_use: str) -> None:
    if record.status == "unknown":
        raise GatewayError(CONSENT_REQUIRED, "A confirmed consent record is required.")
    if record.status == "denied":
        raise GatewayError(CONSENT_DENIED, "Consent for this voice was denied.")
    if record.status == "reference-only":
        raise GatewayError(CONSENT_DENIED, "Reference-only recordings cannot be enrolled.")
    if record.status == "revoked" or record.revoked:
        raise GatewayError(CONSENT_REVOKED, "Consent for this voice has been revoked.")
    if record.status != "confirmed":
        raise GatewayError(CONSENT_REQUIRED, "A confirmed consent record is required.")
    if required_use not in record.allowedUses:
        raise GatewayError(
            CONSENT_DENIED,
            "The consent record does not allow the requested use.",
        )

    now = _now()
    confirmed_at = _as_utc(record.confirmedAt)
    if confirmed_at.timestamp() - now.timestamp() > CLOCK_SKEW_SECONDS:
        raise GatewayError(CONSENT_REQUIRED, "The consent timestamp is not valid.")
    if record.expiresAt is not None and _as_utc(record.expiresAt) <= now:
        raise GatewayError(CONSENT_EXPIRED, "The consent record has expired.")
    if record.revokedAt is not None:
        raise GatewayError(CONSENT_REVOKED, "Consent for this voice has been revoked.")
