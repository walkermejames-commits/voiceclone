from __future__ import annotations

import logging
import queue
import threading
import time
from typing import Any

from services.voice_server.consent import evaluate_consent
from services.voice_server.engine import CoquiXttsEngine
from services.voice_server.errors import ENGINE_UNAVAILABLE, RETRYABLE_BY_CODE, VOICE_NOT_FOUND, GatewayError
from services.voice_server.persistence import Store, utc_stamp, utcnow
from services.voice_server.schemas import ConsentRecord, EngineIdentity, SynthesisRequest

logger = logging.getLogger("voice_server")


class JobRunner:
    def __init__(
        self,
        store: Store,
        engine: CoquiXttsEngine,
        max_queue: int,
        max_concurrency: int,
        timeout_seconds: float,
    ) -> None:
        self._store = store
        self._engine = engine
        self._timeout = timeout_seconds
        self._max_concurrency = max_concurrency
        self._queue: queue.Queue[str] = queue.Queue(maxsize=max_queue)
        self._stop = threading.Event()
        self._pause = threading.Event()
        self._running: dict[str, threading.Event] = {}
        self._lock = threading.Lock()
        self._threads: list[threading.Thread] = []
        self._started = False
        self.run_delay_seconds = 0.0

    def start(self) -> None:
        if self._started:
            return
        self._started = True
        for index in range(self._max_concurrency):
            thread = threading.Thread(
                target=self._loop,
                name=f"voice-gateway-worker-{index}",
                daemon=True,
            )
            thread.start()
            self._threads.append(thread)

    def stop(self, timeout: float = 5.0) -> None:
        self._stop.set()
        self._pause.clear()
        for thread in self._threads:
            if thread.is_alive():
                thread.join(timeout=timeout)

    def pause(self) -> None:
        self._pause.set()

    def unpause(self) -> None:
        self._pause.clear()

    def queue_depth(self) -> int:
        return self._queue.qsize()

    def running_count(self) -> int:
        with self._lock:
            return len(self._running)

    def submit(self, job_id: str) -> None:
        try:
            self._queue.put_nowait(job_id)
        except queue.Full as exc:
            raise GatewayError(ENGINE_UNAVAILABLE, "The synthesis queue is full.") from exc

    def request_cancel(self, job_id: str) -> None:
        with self._lock:
            event = self._running.get(job_id)
            if event is not None:
                event.set()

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
        if job.get("state") != "queued":
            return

        cancel_event = threading.Event()
        with self._lock:
            self._running[job_id] = cancel_event

        created = job.get("createdAt")
        started = utcnow()
        job["state"] = "running"
        job["startedAt"] = utc_stamp(started)
        job["updatedAt"] = job["startedAt"]
        job["progress"] = {
            "phase": "synthesizing",
            "percent": 10,
            "message": "Generating reference-cloned audio with XTTS v2.",
        }
        job = self._store.commit_job_if(job_id, {"queued"}, job)
        if job.get("state") != "running":
            with self._lock:
                self._running.pop(job_id, None)
            return

        deadline = time.monotonic() + self._timeout
        try:
            if cancel_event.is_set():
                self._mark_cancelled(job)
                return
            self._cooperative_delay(cancel_event, deadline)
            if cancel_event.is_set() or time.monotonic() > deadline:
                if time.monotonic() > deadline:
                    raise GatewayError(ENGINE_UNAVAILABLE, "The synthesis job timed out.")
                self._mark_cancelled(job)
                return

            request = SynthesisRequest.model_validate(job["request"])
            voice = self._store.load_voice(request.voiceId)
            consent = ConsentRecord.model_validate(voice["consent"])
            evaluate_consent(consent, "local-synthesis")

            infer_started = time.perf_counter()
            output = self._engine.synthesize(
                request,
                sorted((self._store.voices_dir / request.voiceId / "samples").glob("*.wav")),
            )
            execution_ms = max(0, int((time.perf_counter() - infer_started) * 1000))
            if time.monotonic() > deadline:
                raise GatewayError(ENGINE_UNAVAILABLE, "The synthesis job timed out.")
            if cancel_event.is_set():
                self._mark_cancelled(job)
                return

            self._store.write_audio(job_id, output.wav.container)
            completed = utcnow()
            queued_ms = _elapsed_ms(created, job["startedAt"])
            job["state"] = "succeeded"
            job["completedAt"] = utc_stamp(completed)
            job["updatedAt"] = job["completedAt"]
            job["progress"] = {"phase": "complete", "percent": 100, "message": "Audio is ready."}
            job["error"] = None
            job["manifest"] = {
                "engine": EngineIdentity(engineId=self._engine.id, revision=output.revision).model_dump(),
                "sourceHashes": list(voice.get("sourceHashes", [])),
                "consentReference": voice["consent"].get("evidenceReference"),
                "seed": request.seed,
                "requestedControls": request.controls.model_dump(mode="json"),
                "appliedControls": output.applied.model_dump(mode="json"),
                "timings": {
                    "queuedMs": queued_ms,
                    "executionMs": execution_ms,
                    "totalMs": queued_ms + execution_ms,
                },
                "output": {
                    "format": "wav",
                    "sampleRateHz": output.wav.sample_rate,
                    "channels": output.wav.channels,
                    "bitDepth": output.wav.sample_width * 8,
                    "durationMs": output.wav.duration_ms,
                    "sha256": output.wav.sha256,
                    "bytes": output.wav.byte_length,
                },
                "createdAt": job["completedAt"],
            }
            self._store.commit_job_if(job_id, {"running"}, job)
        except GatewayError as exc:
            if exc.code == VOICE_NOT_FOUND:
                self._fail_job(job_id, VOICE_NOT_FOUND, "The requested voice profile was not found.")
            else:
                self._fail_job(job_id, exc.code, exc.message, retryable=exc.retryable)
        except Exception:
            logger.exception("Synthesis failed")
            self._fail_job(job_id, ENGINE_UNAVAILABLE, "The synthesis engine failed.")
        finally:
            with self._lock:
                self._running.pop(job_id, None)

    def _cooperative_delay(self, cancel_event: threading.Event, deadline: float) -> None:
        if self.run_delay_seconds <= 0:
            return
        end = min(time.monotonic() + self.run_delay_seconds, deadline)
        while time.monotonic() < end:
            if cancel_event.is_set() or self._stop.is_set():
                return
            time.sleep(0.01)

    def _mark_cancelled(self, job: dict[str, Any]) -> None:
        now = utc_stamp()
        job["state"] = "cancelled"
        job["completedAt"] = now
        job["updatedAt"] = now
        job["progress"] = {"phase": "cancelled", "percent": 100, "message": "The job was cancelled."}
        job["error"] = None
        self._store.commit_job_if(job["jobId"], {"queued", "running"}, job)

    def fail(self, job_id: str, code: str, message: str) -> None:
        self._fail_job(job_id, code, message)

    def _fail_job(self, job_id: str, code: str, message: str, retryable: bool | None = None) -> None:
        try:
            job = self._store.load_job(job_id)
        except GatewayError:
            return
        if job.get("state") in {"succeeded", "cancelled"}:
            return
        now = utc_stamp()
        job["state"] = "failed"
        job["completedAt"] = now
        job["updatedAt"] = now
        job["error"] = {
            "code": code,
            "message": message,
            "retryable": RETRYABLE_BY_CODE.get(code, False) if retryable is None else retryable,
        }
        job["progress"] = {"phase": "failed", "percent": 100, "message": message}
        self._store.commit_job_if(job_id, {"queued", "running"}, job)


def _elapsed_ms(start_iso: str | None, end_iso: str | None) -> int:
    if not start_iso or not end_iso:
        return 0
    from datetime import datetime

    start = datetime.fromisoformat(start_iso.replace("Z", "+00:00"))
    end = datetime.fromisoformat(end_iso.replace("Z", "+00:00"))
    return max(0, int((end - start).total_seconds() * 1000))
