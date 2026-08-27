from __future__ import annotations

from datetime import datetime, timezone

from services.voice_server.errors import CONSENT_REQUIRED, CONSENT_REVOKED, GatewayError
from services.voice_server.schemas import ConsentRecord

CLOCK_SKEW_SECONDS = 300


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def evaluate_consent(record: ConsentRecord, required_use: str | None = "local-synthesis") -> None:
    if record.revocation.state == "revoked" or record.revocation.revokedAt is not None:
        raise GatewayError(CONSENT_REVOKED, "Consent for this voice has been revoked.")
    now = _now()
    confirmed_at = _as_utc(record.confirmedAt)
    if confirmed_at.timestamp() - now.timestamp() > CLOCK_SKEW_SECONDS:
        raise GatewayError(CONSENT_REQUIRED, "The consent timestamp is not valid.")
    if _as_utc(record.expiresAt) <= now:
        raise GatewayError(CONSENT_REQUIRED, "The consent record has expired.")
    if required_use and required_use not in record.allowedUses:
        raise GatewayError(CONSENT_REQUIRED, "The consent record does not allow the requested use.")
    if not record.subject.strip() or not record.confirmer.strip() or not record.evidenceReference.strip():
        raise GatewayError(CONSENT_REQUIRED, "A complete consent record is required.")
    if not record.sourceHashes:
        raise GatewayError(CONSENT_REQUIRED, "Consent must name the enrolled source hashes.")
