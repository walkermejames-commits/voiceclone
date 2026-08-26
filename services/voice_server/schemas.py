from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from services.voice_server import ENGINE_ID, ENGINE_REVISION, SERVICE_NAME, __version__

SAFE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,128}$")
SAFE_PROJECT_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")
NEUTRAL_CONTROL_VALUES = {"", "neutral", "normal", "none", "default"}
JobStatus = Literal["queued", "running", "succeeded", "failed", "cancelled"]
ConsentStatus = Literal["confirmed", "denied", "revoked", "reference-only", "unknown"]
AllowedUse = Literal["enrollment", "synthesis", "evaluation", "export"]


class GatewayModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class ConsentRecord(GatewayModel):
    subjectName: str = Field(min_length=1, max_length=200)
    subjectRole: Literal["voice-owner", "performer"] = "voice-owner"
    confirmedBy: str = Field(min_length=1, max_length=200)
    confirmedAt: datetime
    evidenceReference: str = Field(min_length=1, max_length=500)
    allowedUses: list[AllowedUse] = Field(min_length=1, max_length=8)
    expiresAt: datetime | None = None
    status: ConsentStatus = "confirmed"
    revoked: bool = False
    revokedAt: datetime | None = None
    notes: str = Field(default="", max_length=1000)

    @field_validator("allowedUses")
    @classmethod
    def unique_uses(cls, value: list[AllowedUse]) -> list[AllowedUse]:
        if len(set(value)) != len(value):
            raise ValueError("allowedUses must not contain duplicates.")
        return value


class ConsentSnapshot(GatewayModel):
    status: ConsentStatus
    allowedUses: list[AllowedUse]
    expiresAt: datetime | None
    revoked: bool
    sourceHashes: list[str]


class SynthesisControls(GatewayModel):
    emotion: str | None = None
    pace: str | None = None
    pitch: str | None = None
    energy: str | None = None
    stylePrompt: str | None = None
    guidePerformance: bool | None = None


class OutputRequirements(GatewayModel):
    format: Literal["wav"] = "wav"
    sampleRate: int = 24000
    channels: Literal[1] = 1


class SynthesisRequest(GatewayModel):
    requestId: str = Field(min_length=8, max_length=128)
    projectId: str = Field(min_length=1, max_length=128)
    voiceId: str = Field(min_length=8, max_length=128)
    text: str = Field(min_length=1, max_length=4000)
    language: str = "en"
    seed: int = Field(ge=0, le=2_147_483_647)
    controls: SynthesisControls = Field(default_factory=SynthesisControls)
    output: OutputRequirements = Field(default_factory=OutputRequirements)

    @field_validator("requestId", "voiceId")
    @classmethod
    def validate_ids(cls, value: str) -> str:
        if not SAFE_ID_RE.fullmatch(value):
            raise ValueError("IDs must be 8-128 URL-safe characters.")
        return value

    @field_validator("projectId")
    @classmethod
    def validate_project(cls, value: str) -> str:
        if not SAFE_PROJECT_RE.fullmatch(value):
            raise ValueError("projectId contains unsupported characters.")
        return value


class QueueHealth(GatewayModel):
    depth: int
    running: int
    maxConcurrency: int
    maxDepth: int


class EngineHealth(GatewayModel):
    id: str
    displayName: str
    kind: str
    ready: bool
    device: str
    revision: str


class BindHealth(GatewayModel):
    host: str
    loopback: bool


class HealthResponse(GatewayModel):
    ok: bool
    status: Literal["ready", "degraded", "unavailable"]
    version: str = __version__
    service: str = SERVICE_NAME
    engine: EngineHealth
    device: str
    queue: QueueHealth
    bind: BindHealth


class OutputCapability(GatewayModel):
    formats: list[str]
    codec: str
    channels: int
    defaultSampleRate: int
    sampleRates: list[int]


class CapabilitiesResponse(GatewayModel):
    engineId: str
    engineKind: str
    engineRevision: str
    displayName: str
    description: str
    supportsCloning: bool
    supportsEmotion: bool
    supportsPace: bool
    supportsPitch: bool
    supportsEnergy: bool
    supportsStylePrompt: bool
    supportsGuidePerformance: bool
    supportsStreaming: bool
    supportsDiarization: bool
    languages: list[str]
    output: OutputCapability


class SampleReceipt(GatewayModel):
    sampleId: str
    sha256: str
    durationMs: int
    sampleRate: int
    channels: int
    byteLength: int


class VoiceResponse(GatewayModel):
    voiceId: str
    profileName: str
    status: Literal["ready", "deleted"]
    createdAt: datetime
    updatedAt: datetime
    engineId: str
    engineKind: str
    sampleCount: int
    sourceHashes: list[str]
    samples: list[SampleReceipt]
    consent: ConsentSnapshot
    capabilities: CapabilitiesResponse


class VoiceDeleteResponse(GatewayModel):
    voiceId: str
    deleted: bool
    status: Literal["deleted"]
    deletedAt: datetime
    sourceHashes: list[str]


class JobProgress(GatewayModel):
    percent: int = Field(ge=0, le=100)
    stage: str
    message: str


class JobError(GatewayModel):
    code: str
    message: str


class OutputManifest(GatewayModel):
    format: str
    codec: str
    sampleRate: int
    channels: int
    sampleWidth: int
    durationMs: int
    sha256: str
    byteLength: int


class ControlReport(GatewayModel):
    requested: dict[str, Any]
    applied: dict[str, Any]
    ignored: list[str]


class TimingReport(GatewayModel):
    queueMs: int
    inferenceMs: int
    totalMs: int


class JobResult(GatewayModel):
    engineId: str
    engineKind: str
    engineRevision: str
    modelName: str
    modelRevision: str
    device: str
    seed: int
    language: str
    textSha256: str
    sourceHashes: list[str]
    output: OutputManifest
    controls: ControlReport
    timings: TimingReport
    consent: ConsentSnapshot


class JobResponse(GatewayModel):
    jobId: str
    requestId: str
    projectId: str
    voiceId: str
    status: JobStatus
    progress: JobProgress
    createdAt: datetime
    updatedAt: datetime
    startedAt: datetime | None = None
    finishedAt: datetime | None = None
    error: JobError | None = None
    result: JobResult | None = None


def default_capabilities(sample_rate: int = 24000) -> CapabilitiesResponse:
    return CapabilitiesResponse(
        engineId=ENGINE_ID,
        engineKind="fake",
        engineRevision=ENGINE_REVISION,
        displayName="Deterministic fake tone engine",
        description=(
            "Contract-test engine that emits a synthetic PCM tone. "
            "It does not clone, imitate, or convert voices."
        ),
        supportsCloning=False,
        supportsEmotion=False,
        supportsPace=False,
        supportsPitch=False,
        supportsEnergy=False,
        supportsStylePrompt=False,
        supportsGuidePerformance=False,
        supportsStreaming=False,
        supportsDiarization=False,
        languages=["en"],
        output=OutputCapability(
            formats=["wav"],
            codec="pcm_s16le",
            channels=1,
            defaultSampleRate=sample_rate,
            sampleRates=[sample_rate],
        ),
    )


def requested_control_names(controls: SynthesisControls) -> list[str]:
    requested: list[str] = []
    for name in ("emotion", "pace", "pitch", "energy", "stylePrompt"):
        value = getattr(controls, name)
        if value is None:
            continue
        if isinstance(value, str) and value.strip().lower() in NEUTRAL_CONTROL_VALUES:
            continue
        requested.append(name)
    if controls.guidePerformance:
        requested.append("guidePerformance")
    return requested
