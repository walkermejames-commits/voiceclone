from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

from services.voice_server import ENGINE_ID, ENGINE_REVISION
from services.voice_server.audio import WavInfo, synthesize_tone
from services.voice_server.config import Settings
from services.voice_server.errors import CAPABILITY_UNSUPPORTED, GatewayError
from services.voice_server.schemas import (
    CapabilitiesResponse,
    SynthesisRequest,
    default_capabilities,
    requested_control_names,
)


@dataclass(frozen=True)
class EngineOutput:
    wav: WavInfo
    revision: str
    device: str


class VoiceEngine(Protocol):
    id: str
    kind: str
    revision: str
    device: str
    display_name: str

    def startup_check(self) -> None: ...
    def capabilities(self) -> CapabilitiesResponse: ...
    def synthesize(self, request: SynthesisRequest) -> EngineOutput: ...


class FakeToneEngine:
    id = ENGINE_ID
    kind = "fake"
    revision = ENGINE_REVISION
    device = "cpu"
    display_name = "Deterministic fake tone engine"

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def startup_check(self) -> None:
        probe = synthesize_tone("startup", seed=0, sample_rate=self._settings.sample_rate, max_duration_ms=400)
        if probe.channels != 1 or probe.sample_width != 2:
            raise RuntimeError("Fake engine failed its WAV self-check.")

    def capabilities(self) -> CapabilitiesResponse:
        return default_capabilities(self._settings.sample_rate)

    def synthesize(self, request: SynthesisRequest) -> EngineOutput:
        if request.language != "en":
            raise GatewayError(CAPABILITY_UNSUPPORTED, "The fake engine only accepts English text.")
        if request.output.format != "wav":
            raise GatewayError(CAPABILITY_UNSUPPORTED, "The fake engine only returns WAV audio.")
        if request.output.sampleRate != self._settings.sample_rate:
            raise GatewayError(CAPABILITY_UNSUPPORTED, "The requested sample rate is not supported.")
        if request.output.channels != 1:
            raise GatewayError(CAPABILITY_UNSUPPORTED, "The fake engine only returns mono audio.")
        if request.controls.guidePerformance:
            raise GatewayError(CAPABILITY_UNSUPPORTED, "Guide-performance conversion is not supported.")
        wav = synthesize_tone(
            request.text,
            seed=request.seed,
            sample_rate=self._settings.sample_rate,
            max_duration_ms=self._settings.max_output_ms,
        )
        return EngineOutput(wav=wav, revision=self.revision, device=self.device)


def control_report(request: SynthesisRequest) -> tuple[dict[str, object], dict[str, object], list[str]]:
    requested = request.controls.model_dump(exclude_none=True)
    ignored = requested_control_names(request.controls)
    return requested, {}, ignored
