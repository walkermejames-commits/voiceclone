from __future__ import annotations

from dataclasses import dataclass

from services.voice_server import ENGINE_DISPLAY_NAME, ENGINE_ID, ENGINE_REVISION
from services.voice_server.audio import WavInfo, synthesize_tone
from services.voice_server.config import Settings
from services.voice_server.errors import CAPABILITY_UNSUPPORTED, GatewayError
from services.voice_server.schemas import (
    AppliedControls,
    CapabilitiesResponse,
    EngineCapabilities,
    RequestedControls,
    SynthesisRequest,
    fake_capabilities_response,
    fake_engine_capabilities,
)


@dataclass(frozen=True)
class EngineOutput:
    wav: WavInfo
    revision: str
    device: str
    applied: AppliedControls


class FakeToneEngine:
    id = ENGINE_ID
    kind = "fake"
    revision = ENGINE_REVISION
    device = "cpu"
    display_name = ENGINE_DISPLAY_NAME

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def startup_check(self) -> None:
        probe = synthesize_tone("startup", seed=0, sample_rate=24000, max_duration_ms=400)
        if probe.channels != 1 or probe.sample_width != 2:
            raise RuntimeError("Fake engine failed its WAV self-check.")

    def capabilities(self) -> CapabilitiesResponse:
        return fake_capabilities_response(ready=True)

    def engine_capabilities(self) -> EngineCapabilities:
        return fake_engine_capabilities(ready=True)

    def synthesize(self, request: SynthesisRequest) -> EngineOutput:
        if request.language != "en":
            raise GatewayError(CAPABILITY_UNSUPPORTED, "The fake engine only accepts the language tag 'en'.")
        if request.mode != "directed-tts":
            raise GatewayError(CAPABILITY_UNSUPPORTED, "Performance-transfer mode is not supported.")
        applied = classify_controls(request.controls)
        wav = synthesize_tone(
            request.text,
            seed=request.seed,
            sample_rate=request.output.sampleRateHz,
            max_duration_ms=self._settings.max_output_ms,
            channels=request.output.channels,
            bit_depth=request.output.bitDepth,
        )
        return EngineOutput(wav=wav, revision=self.revision, device=self.device, applied=applied)


def classify_controls(controls: RequestedControls) -> AppliedControls:
    ignored: dict[str, object] = {
        "emotion": controls.emotion,
        "pace": controls.pace,
        "pitch": controls.pitch,
        "energy": controls.energy,
    }
    extras: list[str] = []
    if controls.stylePrompt and controls.stylePrompt.strip():
        extras.append("stylePrompt")
    if controls.pauses:
        extras.append("pauses")
    if controls.emphasis:
        extras.append("emphasis")
    if controls.pronunciation:
        extras.append("pronunciation")
    if extras:
        raise GatewayError(
            CAPABILITY_UNSUPPORTED,
            "The fake engine does not support one or more requested controls.",
            details={"unsupported": extras},
        )
    return AppliedControls(accepted={}, approximated={}, ignored=ignored, rejected={})
