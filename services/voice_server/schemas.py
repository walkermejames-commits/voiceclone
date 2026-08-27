from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from services.voice_server import API_VERSION, ENGINE_DISPLAY_NAME, ENGINE_ID, ENGINE_REVISION
from services.voice_server.ids import HASH_RE, LANGUAGE_RE, VOICE_ID_RE

FeatureStatus = Literal["supported", "unsupported", "planned"]
EnrollmentState = Literal["pending", "ready", "failed", "revoked", "deleted"]
JobState = Literal["queued", "running", "succeeded", "failed", "cancelled"]
JobPhase = Literal[
    "queued",
    "validating",
    "loading-engine",
    "synthesizing",
    "encoding",
    "finalizing",
    "complete",
    "failed",
    "cancelled",
]
AllowedUse = Literal["local-synthesis", "evaluation", "performance-transfer", "export"]
RevocationState = Literal["active", "revoked"]
NEUTRAL_CONTROL_VALUES = {"", "neutral", "normal", "none", "default"}


class GatewayModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class FeatureSupport(GatewayModel):
    status: FeatureStatus
    notes: str | None = None


class EngineIdentity(GatewayModel):
    engineId: str
    revision: str


class QueueDepth(GatewayModel):
    queued: int
    running: int
    concurrencyLimit: int


class HealthResponse(GatewayModel):
    apiVersion: str
    serviceVersion: str
    ready: bool
    engineReady: bool
    engineId: str
    engineRevision: str | None = None
    device: str
    queue: QueueDepth
    serverTime: datetime


class FeatureMatrix(GatewayModel):
    cloning: FeatureSupport
    emotion: FeatureSupport
    pace: FeatureSupport
    pitch: FeatureSupport
    energy: FeatureSupport
    stylePrompt: FeatureSupport
    guidePerformance: FeatureSupport
    languages: list[str]
    streaming: FeatureSupport
    diarization: FeatureSupport
    extensions: dict[str, Any] | None = None


class EngineCapabilities(GatewayModel):
    engineId: str
    displayName: str
    revision: str | None = None
    ready: bool
    capabilities: FeatureMatrix


class CapabilitiesResponse(GatewayModel):
    apiVersion: str
    engines: list[EngineCapabilities]


class Revocation(GatewayModel):
    state: RevocationState
    revokedAt: datetime | None = None
    reason: str | None = None


class ConsentRecord(GatewayModel):
    subject: str = Field(min_length=1)
    confirmer: str = Field(min_length=1)
    confirmedAt: datetime
    evidenceReference: str = Field(min_length=1)
    allowedUses: list[AllowedUse] = Field(min_length=1)
    expiresAt: datetime
    revocation: Revocation
    sourceHashes: list[str] = Field(min_length=1)

    @field_validator("sourceHashes")
    @classmethod
    def validate_hashes(cls, value: list[str]) -> list[str]:
        for item in value:
            if not HASH_RE.fullmatch(item):
                raise ValueError("sourceHashes must be lowercase SHA-256 hex digests.")
        return value

    @field_validator("allowedUses")
    @classmethod
    def unique_uses(cls, value: list[AllowedUse]) -> list[AllowedUse]:
        if len(set(value)) != len(value):
            raise ValueError("allowedUses must not contain duplicates.")
        return value


class PauseControl(GatewayModel):
    afterText: str = Field(min_length=1, max_length=200)
    durationMs: int = Field(ge=0, le=10000)


class RequestedControls(GatewayModel):
    emotion: str
    pace: str
    pitch: str
    energy: str
    stylePrompt: str | None = Field(default=None, max_length=1000)
    pauses: list[PauseControl] | None = Field(default=None, max_length=100)
    emphasis: list[str] | None = Field(default=None, max_length=100)
    pronunciation: dict[str, str] | None = None


class OutputRequirements(GatewayModel):
    format: Literal["wav"]
    sampleRateHz: Literal[16000, 22050, 24000, 44100, 48000]
    channels: Literal[1, 2]
    bitDepth: Literal[16, 24]


class SynthesisRequest(GatewayModel):
    requestId: UUID
    projectId: str = Field(min_length=1, max_length=128)
    voiceId: str
    text: str = Field(min_length=1, max_length=10000)
    language: str
    seed: int = Field(ge=0, le=2_147_483_647)
    controls: RequestedControls
    output: OutputRequirements
    mode: Literal["directed-tts", "performance-transfer"] = "directed-tts"
    extensions: dict[str, Any] | None = None

    @field_validator("voiceId")
    @classmethod
    def validate_voice(cls, value: str) -> str:
        if not VOICE_ID_RE.fullmatch(value):
            raise ValueError("voiceId is not a valid voice identifier.")
        return value

    @field_validator("language")
    @classmethod
    def validate_language(cls, value: str) -> str:
        if not LANGUAGE_RE.fullmatch(value):
            raise ValueError("language must be a BCP-47 tag.")
        return value


class AppliedControls(GatewayModel):
    accepted: dict[str, Any]
    approximated: dict[str, Any]
    ignored: dict[str, Any]
    rejected: dict[str, Any]


class Timings(GatewayModel):
    queuedMs: int = Field(ge=0)
    executionMs: int = Field(ge=0)
    totalMs: int = Field(ge=0)


class OutputMetadata(GatewayModel):
    format: Literal["wav"]
    sampleRateHz: int
    channels: int
    bitDepth: int
    durationMs: int = Field(ge=0)
    sha256: str
    bytes: int = Field(ge=44)


class GenerationManifest(GatewayModel):
    engine: EngineIdentity
    sourceHashes: list[str]
    consentReference: str | None = None
    seed: int | None = None
    requestedControls: RequestedControls
    appliedControls: AppliedControls
    timings: Timings
    output: OutputMetadata
    createdAt: datetime


class JobProgress(GatewayModel):
    phase: JobPhase
    percent: int = Field(ge=0, le=100)
    message: str | None = None


class GatewayErrorModel(GatewayModel):
    code: str
    message: str
    retryable: bool
    details: dict[str, Any] | None = None


class JobResource(GatewayModel):
    jobId: str
    requestId: UUID
    state: JobState
    progress: JobProgress
    cancellationRequestedAt: datetime | None = None
    error: GatewayErrorModel | None = None
    manifest: GenerationManifest | None = None
    createdAt: datetime
    startedAt: datetime | None = None
    completedAt: datetime | None = None
    updatedAt: datetime


class VoiceResource(GatewayModel):
    voiceId: str
    profileName: str
    enrollmentState: EnrollmentState
    engine: EngineIdentity
    sourceHashes: list[str]
    consent: ConsentRecord
    capabilitySnapshot: EngineCapabilities | None = None
    createdAt: datetime
    updatedAt: datetime


class DeletionAudit(GatewayModel):
    voiceId: str
    outcome: Literal["deleted", "already-deleted"]
    revokedAt: datetime
    affectedJobIds: list[str]


def fake_feature_matrix() -> FeatureMatrix:
    unsupported = FeatureSupport(
        status="unsupported",
        notes="The fake engine records this control as ignored or rejects non-default optional values.",
    )
    return FeatureMatrix(
        cloning=FeatureSupport(status="unsupported", notes="Enrollment stores hashes; synthesis is a synthetic tone."),
        emotion=unsupported,
        pace=unsupported,
        pitch=unsupported,
        energy=unsupported,
        stylePrompt=FeatureSupport(status="unsupported", notes="Non-empty stylePrompt is rejected."),
        guidePerformance=FeatureSupport(status="planned", notes="Reserved for a later performance-transfer adapter."),
        languages=["en"],
        streaming=FeatureSupport(status="unsupported", notes="Jobs return complete WAV artifacts."),
        diarization=FeatureSupport(status="planned", notes="Reserved; not implemented in Sprint 0."),
    )


def fake_engine_capabilities(ready: bool = True) -> EngineCapabilities:
    return EngineCapabilities(
        engineId=ENGINE_ID,
        displayName=ENGINE_DISPLAY_NAME,
        revision=ENGINE_REVISION,
        ready=ready,
        capabilities=fake_feature_matrix(),
    )


def fake_capabilities_response(ready: bool = True) -> CapabilitiesResponse:
    return CapabilitiesResponse(apiVersion=API_VERSION, engines=[fake_engine_capabilities(ready)])
