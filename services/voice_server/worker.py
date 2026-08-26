from __future__ import annotations

import logging
import queue
import threading
import time
from typing import Any

from services.voice_server.audio import sha256_hex
from services.voice_server.consent import evaluate_consent
from services.voice_server.engine import FakeToneEngine, control_report
from services.voice_server.errors import ENGINE_UNAVAILABLE, VOICE_NOT_FOUND, GatewayError
from services.voice_server.persistence import Store, utcnow
from services.voice_server.schemas import ConsentRecord, SynthesisRequest

logger = logging.getLogger("voice_server")


class JobRunner:
    def __init__(self, store: Store, engine: FakeToneEngine, max_queue: int, timeout_seconds: float) -> None:
        self._store = store
        self._engine = engine
        self._timeout = timeout_seconds
        self._queue: queue.Queue[str] = queue.Queue(maxsize=max_queue)
        self._stop = threading.Event()
        self._pause = threading.Event()
        self._running_id: str | None = None
        self._cancel_running = threading.Event()
        self._thread = threading.Thread(target=self._loop, name="voice-gateway-worker", daemon=True)
        self._started = False
        self._lock = threading.Lock()

    def start(self) -> None:
        if self._started:
            return
        self._started = True
        self._thread.start()

    def stop(self, timeout: float = 5.0) -> None:
        self._stop.set()
        self._pause.clear()
        if self._thread.is_alive():
            self._thread.join(timeout=timeout)

    def pause(self) -> None:
        self._pause.set()

    def unpause(self) -> None:
        self._pause.clear()

    def queue_depth(self) -> int:
        return self._queue.qsize()

    def running_count(self) -> int:
        return 1 if self._running_id else 0

    def submit(self, job_id: str) -> None:
        try:
            self._queue.put_nowait(job_id)
        except queue.Full as exc:
            raise GatewayError(ENGINE_UNAVAILABLE, "The synthesis queue is full.") from exc

    def request_cancel(self, job_id: str) -> None:
        with self._lock:
            if self._running_id == job_id:
                self._cancel_running.set()

    def _loop(self) -> None:
        while not self._stop.is_set():
            if self._pause.is_set():
                time.sleep(0.01)
                continue
            try:
                job_id = self._queue.get(timeout=0.05)
            except queue.Empty:
                continue
            try:
                self._run_job(job_id)
            except Exception:
                logger.exception("Job worker failed")
                self._fail_job(job_id, ENGINE_UNAVAILABLE, "The synthesis engine failed.")

    def _run_job(self, job_id: str) -> None:
        job = self._store.load_job(job_id)
        if job.get("status") != "queued":
            return

        with self._lock:
            self._running_id = job_id
            self._cancel_running.clear()

        created = job.get("createdAt")
        started = utcnow()
        job["status"] = "running"
        job["startedAt"] = started.isoformat()
        job["updatedAt"] = started.isoformat()
        job["progress"] = {"percent": 10, "stage": "running", "message": "Generating fake audio."}
        job = self._store.commit_job_if(job_id, {"queued"}, job)
        if job.get("status") != "running":
            return

        try:
            if self._cancel_running.is_set():
                self._mark_cancelled(job)
                return

            request = SynthesisRequest.model_validate(job["request"])
            voice = self._store.load_voice(request.voiceId)
            consent = ConsentRecord.model_validate(voice["consent"]["raw"])
            evaluate_consent(consent, "synthesis")

            deadline = time.monotonic() + self._timeout
            infer_started = time.perf_counter()
            output = self._engine.synthesize(request)
            inference_ms = max(0, int((time.perf_counter() - infer_started) * 1000))
            if time.monotonic() > deadline:
                raise GatewayError(ENGINE_UNAVAILABLE, "The synthesis job timed out.")
            if self._cancel_running.is_set():
                self._mark_cancelled(job)
                return

            self._store.write_audio(job_id, output.wav.container)
            finished = utcnow()
            queue_ms = _elapsed_ms(created, job["startedAt"])
            requested, applied, ignored = control_report(request)
            job["status"] = "succeeded"
            job["finishedAt"] = finished.isoformat()
            job["updatedAt"] = finished.isoformat()
            job["progress"] = {"percent": 100, "stage": "complete", "message": "Audio is ready."}
            job["error"] = None
            job["result"] = {
                "engineId": self._engine.id,
                "engineKind": self._engine.kind,
                "engineRevision": output.revision,
                "modelName": self._engine.id,
                "modelRevision": output.revision,
                "device": output.device,
                "seed": request.seed,
                "language": request.language,
                "textSha256": sha256_hex(request.text.encode("utf-8")),
                "sourceHashes": list(voice.get("sourceHashes", [])),
                "output": {
                    "format": "wav",
                    "codec": "pcm_s16le",
                    "sampleRate": output.wav.sample_rate,
                    "channels": output.wav.channels,
                    "sampleWidth": output.wav.sample_width,
                    "durationMs": output.wav.duration_ms,
                    "sha256": output.wav.sha256,
                    "byteLength": output.wav.byte_length,
                },
                "controls": {
                    "requested": requested,
                    "applied": applied,
                    "ignored": ignored,
                },
                "timings": {
                    "queueMs": queue_ms,
                    "inferenceMs": inference_ms,
                    "totalMs": queue_ms + inference_ms,
                },
                "consent": {
                    "status": voice["consent"]["status"],
                    "allowedUses": voice["consent"]["allowedUses"],
                    "expiresAt": voice["consent"]["expiresAt"],
                    "revoked": voice["consent"]["revoked"],
                    "sourceHashes": voice["consent"]["sourceHashes"],
                },
            }
            self._store.commit_job_if(job_id, {"running"}, job)
        except GatewayError as exc:
            if exc.code == VOICE_NOT_FOUND:
                self._fail_job(job_id, VOICE_NOT_FOUND, "The requested voice profile was not found.")
            else:
                self._fail_job(job_id, exc.code, exc.message)
        except Exception:
            logger.exception("Synthesis failed")
            self._fail_job(job_id, ENGINE_UNAVAILABLE, "The synthesis engine failed.")
        finally:
            with self._lock:
                if self._running_id == job_id:
                    self._running_id = None
                    self._cancel_running.clear()

    def _mark_cancelled(self, job: dict[str, Any]) -> None:
        now = utcnow()
        job["status"] = "cancelled"
        job["finishedAt"] = now.isoformat()
        job["updatedAt"] = now.isoformat()
        job["progress"] = {"percent": 100, "stage": "cancelled", "message": "The job was cancelled."}
        job["error"] = None
        self._store.commit_job_if(job["jobId"], {"queued", "running"}, job)

    def fail(self, job_id: str, code: str, message: str) -> None:
        self._fail_job(job_id, code, message)

    def _fail_job(self, job_id: str, code: str, message: str) -> None:
        try:
            job = self._store.load_job(job_id)
        except GatewayError:
            return
        if job.get("status") in {"succeeded", "cancelled"}:
            return
        now = utcnow()
        job["status"] = "failed"
        job["finishedAt"] = now.isoformat()
        job["updatedAt"] = now.isoformat()
        job["error"] = {"code": code, "message": message}
        job["progress"] = {"percent": 100, "stage": "failed", "message": message}
        self._store.commit_job_if(job_id, {"queued", "running"}, job)


def _elapsed_ms(start_iso: str | None, end_iso: str | None) -> int:
    if not start_iso or not end_iso:
        return 0
    from datetime import datetime

    start = datetime.fromisoformat(start_iso)
    end = datetime.fromisoformat(end_iso)
    return max(0, int((end - start).total_seconds() * 1000))
