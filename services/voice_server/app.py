from __future__ import annotations

import hashlib
import json
import logging
import os
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from starlette.responses import FileResponse

from services.voice_server import __version__
from services.voice_server.audio import duration_within, parse_wav
from services.voice_server.config import Settings
from services.voice_server.consent import evaluate_consent
from services.voice_server.engine import FakeToneEngine
from services.voice_server.errors import (
    CAPABILITY_UNSUPPORTED,
    INVALID_AUDIO,
    ENGINE_UNAVAILABLE,
    JOB_NOT_CANCELLABLE,
    JOB_NOT_READY,
    LIMIT_EXCEEDED,
    VALIDATION_ERROR,
    GatewayError,
    error_response,
)
from services.voice_server.persistence import (
    Store,
    build_voice_record,
    new_id,
    sample_receipt,
    utcnow,
)
from services.voice_server.schemas import (
    ConsentRecord,
    HealthResponse,
    SynthesisRequest,
    VoiceDeleteResponse,
)
from services.voice_server.security import RequestLimitMiddleware, SafeAccessLogFilter, require_token
from services.voice_server.worker import JobRunner

logger = logging.getLogger("voice_server")
if not logger.handlers:
    handler = logging.StreamHandler()
    handler.addFilter(SafeAccessLogFilter())
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    settings.prepare()
    store = Store(settings.data_root)
    engine = FakeToneEngine(settings)
    engine.startup_check()
    runner = JobRunner(
        store=store,
        engine=engine,
        max_queue=settings.max_queue,
        timeout_seconds=settings.job_timeout_seconds,
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        for job_id in store.recover_jobs():
            try:
                runner.submit(job_id)
            except GatewayError:
                _fail_queued(store, job_id)
        runner.start()
        yield
        runner.stop()

    app = FastAPI(
        title="ChipVoice Voice Gateway",
        version=__version__,
        description="Sprint 0 local voice gateway with a deterministic fake engine.",
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    app.state.settings = settings
    app.state.store = store
    app.state.engine = engine
    app.state.runner = runner

    app.add_middleware(RequestLimitMiddleware, settings=settings)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.allow_origins),
        allow_credentials=True,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", settings.token_header, "X-Request-Id"],
        expose_headers=["X-Job-Id", "X-Request-Id"],
        max_age=600,
    )

    @app.exception_handler(GatewayError)
    async def gateway_error_handler(_request: Request, exc: GatewayError) -> JSONResponse:
        logger.info("gateway_error code=%s", exc.code)
        return error_response(exc.code, exc.message, exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def validation_handler(_request: Request, _exc: RequestValidationError) -> JSONResponse:
        logger.info("validation_error")
        return error_response(VALIDATION_ERROR, "The request was invalid.")

    @app.middleware("http")
    async def authenticate(request: Request, call_next):
        if request.method != "OPTIONS" and request.url.path.startswith("/v1/"):
            try:
                require_token(request, settings)
            except GatewayError as exc:
                return error_response(exc.code, exc.message, exc.status_code)
        return await call_next(request)

    def public_voice(payload: dict[str, Any]) -> dict[str, Any]:
        consent = payload["consent"]
        return {
            "voiceId": payload["voiceId"],
            "profileName": payload["profileName"],
            "status": payload["status"],
            "createdAt": payload["createdAt"],
            "updatedAt": payload["updatedAt"],
            "engineId": payload["engineId"],
            "engineKind": payload["engineKind"],
            "sampleCount": payload["sampleCount"],
            "sourceHashes": payload["sourceHashes"],
            "samples": payload["samples"],
            "consent": {
                "status": consent["status"],
                "allowedUses": consent["allowedUses"],
                "expiresAt": consent["expiresAt"],
                "revoked": consent["revoked"],
                "sourceHashes": consent["sourceHashes"],
            },
            "capabilities": payload["capabilities"],
        }

    def public_job(payload: dict[str, Any]) -> dict[str, Any]:
        result = payload.get("result")
        return {
            "jobId": payload["jobId"],
            "requestId": payload["requestId"],
            "projectId": payload["projectId"],
            "voiceId": payload["voiceId"],
            "status": payload["status"],
            "progress": payload["progress"],
            "createdAt": payload["createdAt"],
            "updatedAt": payload["updatedAt"],
            "startedAt": payload.get("startedAt"),
            "finishedAt": payload.get("finishedAt"),
            "error": payload.get("error"),
            "result": result,
        }

    @app.get("/v1/health", response_model=HealthResponse)
    def health() -> HealthResponse:
        ready = True
        return HealthResponse(
            ok=ready,
            status="ready" if ready else "unavailable",
            engine={
                "id": engine.id,
                "displayName": engine.display_name,
                "kind": engine.kind,
                "ready": True,
                "device": engine.device,
                "revision": engine.revision,
            },
            device=engine.device,
            queue={
                "depth": runner.queue_depth(),
                "running": runner.running_count(),
                "maxConcurrency": settings.max_concurrency,
                "maxDepth": settings.max_queue,
            },
            bind={"host": settings.host, "loopback": settings.loopback},
        )

    @app.get("/v1/capabilities")
    def capabilities() -> dict[str, Any]:
        return engine.capabilities().model_dump()

    @app.post("/v1/voices", status_code=201)
    async def enroll_voice(
        profileName: str = Form(...),
        consentRecord: str = Form(...),
        samples: list[UploadFile] = File(...),
    ) -> dict[str, Any]:
        name = profileName.strip()
        if not name or len(name) > 200:
            raise GatewayError(VALIDATION_ERROR, "The request was invalid.")
        try:
            consent = ConsentRecord.model_validate_json(consentRecord)
        except ValidationError as exc:
            logger.info("consent_parse_failed")
            raise GatewayError(VALIDATION_ERROR, "The consent record is invalid.") from exc
        evaluate_consent(consent, "enrollment")
        if not samples:
            raise GatewayError(VALIDATION_ERROR, "At least one sample is required.")
        if len(samples) > settings.max_samples:
            raise GatewayError(LIMIT_EXCEEDED, "Too many samples were uploaded.")

        voice_id = new_id()
        quarantined: list[Path] = []
        receipts: list[dict[str, Any]] = []
        total_bytes = 0
        try:
            for upload in samples:
                dest = store.quarantine_path()
                quarantined.append(dest)
                size = await _stream_upload(upload, dest, settings.max_sample_bytes)
                total_bytes += size
                if total_bytes > settings.max_upload_bytes:
                    raise GatewayError(LIMIT_EXCEEDED, "The total upload size is too large.")
                data = dest.read_bytes()
                info = parse_wav(data)
                duration_within(info, settings.min_sample_duration_ms, settings.max_sample_duration_ms)
                sample_id = new_id()
                store.promote_sample(dest, voice_id, sample_id)
                quarantined.remove(dest)
                receipts.append(sample_receipt(sample_id, info))
            record = build_voice_record(
                voice_id=voice_id,
                profile_name=name,
                consent=consent,
                samples=receipts,
                capabilities=engine.capabilities().model_dump(),
            )
            store.write_voice(record)
        except Exception:
            for path in quarantined:
                store.discard_quarantine(path)
            try:
                store.delete_voice(voice_id)
            except GatewayError:
                pass
            raise
        return public_voice(record)

    @app.get("/v1/voices/{voice_id}")
    def get_voice(voice_id: str) -> dict[str, Any]:
        payload = store.load_voice(voice_id)
        return public_voice(payload)

    @app.delete("/v1/voices/{voice_id}")
    def delete_voice(voice_id: str) -> dict[str, Any]:
        payload = store.delete_voice(voice_id)
        return VoiceDeleteResponse(
            voiceId=voice_id,
            deleted=True,
            status="deleted",
            deletedAt=datetime.fromisoformat(payload["deletedAt"]),
            sourceHashes=list(payload.get("sourceHashes", [])),
        ).model_dump(mode="json")

    @app.post("/v1/synthesis", status_code=202)
    def create_synthesis(body: SynthesisRequest) -> JSONResponse:
        if len(body.text) > settings.max_text_chars:
            raise GatewayError(LIMIT_EXCEEDED, "The text exceeds the configured limit.")
        _reject_hard_capabilities(body, settings)
        voice = store.load_voice(body.voiceId)
        consent = ConsentRecord.model_validate(voice["consent"]["raw"])
        evaluate_consent(consent, "synthesis")

        fingerprint = _fingerprint(body)
        job_id = new_id()
        now = utcnow()
        job = {
            "jobId": job_id,
            "requestId": body.requestId,
            "projectId": body.projectId,
            "voiceId": body.voiceId,
            "status": "queued",
            "progress": {"percent": 0, "stage": "queued", "message": "Waiting for the fake engine."},
            "createdAt": now.isoformat(),
            "updatedAt": now.isoformat(),
            "startedAt": None,
            "finishedAt": None,
            "error": None,
            "result": None,
            "request": body.model_dump(mode="json"),
        }
        job, replayed = store.create_job_idempotent(body.requestId, fingerprint, job)
        if not replayed:
            try:
                runner.submit(job["jobId"])
            except GatewayError:
                runner.fail(job["jobId"], ENGINE_UNAVAILABLE, "The synthesis queue is full.")
                raise
        return JSONResponse(status_code=202, content=public_job(job), headers={"X-Job-Id": job["jobId"]})

    @app.get("/v1/jobs/{job_id}")
    def get_job(job_id: str) -> dict[str, Any]:
        return public_job(store.load_job(job_id))

    @app.delete("/v1/jobs/{job_id}")
    def cancel_job(job_id: str) -> dict[str, Any]:
        job = store.load_job(job_id)
        status = job["status"]
        if status in {"succeeded", "failed"}:
            raise GatewayError(JOB_NOT_CANCELLABLE, "A finished job cannot be cancelled.")
        if status == "cancelled":
            return public_job(job)
        runner.request_cancel(job_id)
        now = utcnow()
        job["status"] = "cancelled"
        job["finishedAt"] = now.isoformat()
        job["updatedAt"] = now.isoformat()
        job["progress"] = {
            "percent": 100,
            "stage": "cancelled",
            "message": "The job was cancelled.",
        }
        job = store.commit_job_if(job_id, {"queued", "running"}, job)
        return public_job(job)

    @app.get("/v1/jobs/{job_id}/audio")
    def get_audio(job_id: str) -> FileResponse:
        job = store.load_job(job_id)
        if job["status"] != "succeeded":
            raise GatewayError(JOB_NOT_READY, "Audio is only available after a job succeeds.")
        path = store.audio_path(job_id)
        return FileResponse(
            path=path,
            media_type="audio/wav",
            filename=f"{job_id}.wav",
            headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
        )

    return app


async def _stream_upload(upload: UploadFile, dest: Path, max_bytes: int) -> int:
    dest.parent.mkdir(parents=True, exist_ok=True)
    written = 0
    try:
        with dest.open("wb") as handle:
            while True:
                chunk = await upload.read(64 * 1024)
                if not chunk:
                    break
                written += len(chunk)
                if written > max_bytes:
                    raise GatewayError(LIMIT_EXCEEDED, "A sample exceeds the per-file size limit.")
                handle.write(chunk)
            handle.flush()
            os.fsync(handle.fileno())
    except GatewayError:
        dest.unlink(missing_ok=True)
        raise
    except Exception as exc:
        dest.unlink(missing_ok=True)
        raise GatewayError(INVALID_AUDIO, "The audio file could not be stored.") from exc
    if written == 0:
        dest.unlink(missing_ok=True)
        raise GatewayError(INVALID_AUDIO, "The audio file is empty.")
    return written


def _reject_hard_capabilities(body: SynthesisRequest, settings: Settings) -> None:
    if body.language != "en":
        raise GatewayError(CAPABILITY_UNSUPPORTED, "The fake engine only accepts English text.")
    if body.output.format != "wav" or body.output.channels != 1:
        raise GatewayError(CAPABILITY_UNSUPPORTED, "The requested output format is not supported.")
    if body.output.sampleRate != settings.sample_rate:
        raise GatewayError(CAPABILITY_UNSUPPORTED, "The requested sample rate is not supported.")
    if body.controls.guidePerformance:
        raise GatewayError(CAPABILITY_UNSUPPORTED, "Guide-performance conversion is not supported.")


def _fingerprint(body: SynthesisRequest) -> str:
    payload = body.model_dump(mode="json")
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _fail_queued(store: Store, job_id: str) -> None:
    job = store.load_job(job_id)
    now = utcnow()
    job["status"] = "failed"
    job["finishedAt"] = now.isoformat()
    job["updatedAt"] = now.isoformat()
    job["error"] = {"code": "ENGINE_UNAVAILABLE", "message": "The synthesis queue is full."}
    job["progress"] = {"percent": 100, "stage": "failed", "message": "The synthesis queue is full."}
    store.write_job(job)
