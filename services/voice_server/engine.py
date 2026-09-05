from __future__ import annotations
"""Optional real Coqui XTTS-v2 reference-cloning adapter; never emits fake audio."""
from dataclasses import dataclass
from pathlib import Path
from tempfile import NamedTemporaryFile
from services.voice_server import API_VERSION, ENGINE_DISPLAY_NAME, ENGINE_ID, ENGINE_REVISION
from services.voice_server.audio import WavInfo, parse_wav
from services.voice_server.config import Settings
from services.voice_server.errors import CAPABILITY_UNSUPPORTED, ENGINE_UNAVAILABLE, GatewayError
from services.voice_server.schemas import AppliedControls, CapabilitiesResponse, EngineCapabilities, FeatureMatrix, FeatureSupport, RequestedControls, SynthesisRequest

@dataclass(frozen=True)
class EngineOutput:
    wav: WavInfo
    revision: str
    device: str
    applied: AppliedControls

class CoquiXttsEngine:
    id, kind, revision, display_name = ENGINE_ID, "reference-cloning", ENGINE_REVISION, ENGINE_DISPLAY_NAME
    def __init__(self, settings: Settings) -> None:
        self._tts = None; self._error = None; self.device = "unavailable"
    def startup_check(self) -> None:
        try:
            import torch
            from TTS.api import TTS
            self.device = "cuda" if torch.cuda.is_available() else "cpu"
            self._tts = TTS(self.revision, progress_bar=False).to(self.device)
        except Exception as exc: self._error = str(exc)
    def engine_capabilities(self) -> EngineCapabilities:
        ready = self._tts is not None
        support = lambda status, notes: FeatureSupport(status=status, notes=notes)
        return EngineCapabilities(engineId=self.id, displayName=self.display_name, revision=self.revision, ready=ready, capabilities=FeatureMatrix(
            cloning=support("supported" if ready else "planned", "XTTS v2 zero-shot reference cloning; it is not model fine-tuning."),
            emotion=support("unsupported", "Not exposed."), pace=support("unsupported", "Not exposed."), pitch=support("unsupported", "Not exposed."), energy=support("unsupported", "Not exposed."), stylePrompt=support("unsupported", "Not exposed."), guidePerformance=support("planned", "Fine-tuning is a separate future job."), languages=["en"], streaming=support("unsupported", "Completed WAV jobs only."), diarization=support("unsupported", "Not synthesis.")))
    def capabilities(self) -> CapabilitiesResponse: return CapabilitiesResponse(apiVersion=API_VERSION, engines=[self.engine_capabilities()])
    def synthesize(self, request: SynthesisRequest, reference_wavs: list[Path]) -> EngineOutput:
        if self._tts is None: raise GatewayError(ENGINE_UNAVAILABLE, "Coqui XTTS v2 is not ready. Install dependencies/model first. " + (self._error or ""))
        if request.language.split("-")[0] != "en": raise GatewayError(CAPABILITY_UNSUPPORTED, "This first XTTS stage exposes English only.")
        if not reference_wavs: raise GatewayError("CONSENT_REQUIRED", "An enrolled consented WAV reference is required.")
        unsupported = [k for k,v in {"stylePrompt":request.controls.stylePrompt,"pauses":request.controls.pauses,"emphasis":request.controls.emphasis,"pronunciation":request.controls.pronunciation}.items() if v]
        if unsupported: raise GatewayError(CAPABILITY_UNSUPPORTED, "XTTS controls are not implemented.", details={"unsupported":unsupported})
        with NamedTemporaryFile(suffix=".wav", delete=False) as f: output = Path(f.name)
        try:
            self._tts.tts_to_file(text=request.text, speaker_wav=[str(p) for p in reference_wavs], language="en", file_path=str(output))
            wav = parse_wav(output.read_bytes())
        except GatewayError: raise
        except Exception as exc: raise GatewayError(ENGINE_UNAVAILABLE, f"XTTS synthesis failed: {exc}") from exc
        finally: output.unlink(missing_ok=True)
        return EngineOutput(wav, self.revision, self.device, AppliedControls(accepted={}, approximated={}, ignored={"emotion":request.controls.emotion,"pace":request.controls.pace,"pitch":request.controls.pitch,"energy":request.controls.energy}, rejected={}))
