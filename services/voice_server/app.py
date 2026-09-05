from __future__ import annotations

import hashlib
import json
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from starlette.responses import FileResponse

from services.voice_server import API_VERSION, ENGINE_ID, ENGINE_REVISION, __version__
from services.voice_server.audio import duration_within, parse_wav
from services.voice_server.config import Settings
from services.voice_server.consent import evaluate_consent
from services.voice_server.engine import CoquiXttsEngine
from services.voice_server.errors import (
    CAPABILITY_UNSUPPORTED,
    ENGINE_UNAVAILABLE,
    INVALID_AUDIO,
    INVALID_REQUEST,
    JOB_NOT_READY,
    JOB_TERMINAL,
    PAYLOAD_TOO_LARGE,
    GatewayError,
    error_response,
)
from services.voice_server.ids import new_job_id, new_voice_id, require_job_id, require_voice_id
from services.voice_server.persistence import Store, build_voice_record, utc_stamp, utcnow
from services.voice_server.schemas import ConsentRecord, EngineIdentity, SynthesisRequest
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
    engine = CoquiXttsEngine(settings)
    engine.startup_check()
    runner = JobRunner(
        store=store,
        engine=engine,
        max_queue=settings.max_queue,
        max_concurrency=settings.max_concurrency,
        timeout_seconds=settings.job_timeout_seconds,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        for job_id in store.recover_jobs():
            try:
                runner.submit(job_id)
            except GatewayError:
                _fail_queued(store, job_id)
        runner.start()
        yield
        runner.stop()

    app = FastAPI(
        title="ChipVoice Local Voice Gateway",
        version=API_VERSION,
        description="Cross-platform consent-gated Coqui XTTS v2 reference-cloning gateway.",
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
        expose_headers=["ETag", "Content-Length", "X-Job-Id"],
        max_age=600,
    )

    @app.exception_handler(GatewayError)
    async def gateway_error_handler(_request: Request, exc: GatewayError) -> JSONResponse:
        logger.info("gateway_error code=%s", exc.code)
        return error_response(
            exc.code,
            exc.message,
            exc.status_code,
            retryable=exc.retryable,
            details=exc.details,
        )

    @app.exception_handler(RequestValidationError)
    async def validation_handler(_request: Request, _exc: RequestValidationError) -> JSONResponse:
        logger.info("validation_error")
        return error_response(INVALID_REQUEST, "The request was invalid.")

    @app.middleware("http")
    async def authenticate(request: Request, call_next):
        path = request.url.path.rstrip("/") or "/"
        if request.method == "OPTIONS" or path == "/v1/health":
            return await call_next(request)
        if path.startswith("/v1/"):
            try:
                require_token(request, settings)
            except GatewayError as exc:
                return error_response(
                    exc.code,
                    exc.message,
                    exc.status_code,
                    retryable=exc.retryable,
                )
        return await call_next(request)

    def public_voice(payload: dict[str, Any]) -> dict[str, Any]:
        return {
            "voiceId": payload["voiceId"],
            "profileName": payload["profileName"],
            "enrollmentState": payload["enrollmentState"],
            "engine": payload["engine"],
            "sourceHashes": payload["sourceHashes"],
            "consent": payload["consent"],
            "capabilitySnapshot": payload.get("capabilitySnapshot"),
            "createdAt": payload["createdAt"],
            "updatedAt": payload["updatedAt"],
        }

    def public_job(payload: dict[str, Any]) -> dict[str, Any]:
        return {
            "jobId": payload["jobId"],
            "requestId": payload["requestId"],
            "state": payload["state"],
            "progress": payload["progress"],
            "cancellationRequestedAt": payload.get("cancellationRequestedAt"),
            "error": payload.get("error"),
            "manifest": payload.get("manifest"),
            "createdAt": payload["createdAt"],
            "startedAt": payload.get("startedAt"),
            "completedAt": payload.get("completedAt"),
            "updatedAt": payload["updatedAt"],
        }

    @app.get("/v1/health")
    def health() -> dict[str, Any]:
        engine_ready = engine.engine_capabilities().ready
        queued = runner.queue_depth()
        running = runner.running_count()
        ready = engine_ready and queued < settings.max_queue
        return {
            "apiVersion": API_VERSION,
            "serviceVersion": __version__,
            "ready": ready,
            "engineReady": engine_ready,
            "engineId": engine.id,
            "engineRevision": engine.revision,
            "device": engine.device,
            "queue": {
                "queued": queued,
                "running": running,
                "concurrencyLimit": settings.max_concurrency,
            },
            "serverTime": utc_stamp(),
        }

    @app.get("/v1/capabilities")
    def capabilities() -> dict[str, Any]:
        return engine.capabilities().model_dump(mode="json", exclude_none=True)

    @app.post("/v1/voices", status_code=201)
    async def enroll_voice(
        profileName: str = Form(...),
        consentRecord: str = Form(...),
        samples: list[UploadFile] = File(...),
        engineId: str | None = Form(default=None),
    ) -> dict[str, Any]:
        name = profileName.strip()
        if not name or len(name) > 120:
            raise GatewayError(INVALID_REQUEST, "The request was invalid.")
        if engineId and engineId != ENGINE_ID:
            raise GatewayError(CAPABILITY_UNSUPPORTED, "The requested engine is not available.")
        try:
            consent = ConsentRecord.model_validate_json(consentRecord)
        except ValidationError as exc:
            logger.info("consent_parse_failed")
            raise GatewayError(INVALID_REQUEST, "The consent record is invalid.") from exc
        evaluate_consent(consent, "local-synthesis")
        if not samples:
            raise GatewayError(INVALID_REQUEST, "At least one sample is required.")
        if len(samples) > settings.max_samples:
            raise GatewayError(PAYLOAD_TOO_LARGE, "Too many samples were uploaded.")

        voice_id = new_voice_id()
        quarantined: list[Path] = []
        validated: list[tuple[str, bytes, str]] = []
        total_bytes = 0
        try:
            for upload in samples:
                dest = store.quarantine_path()
                quarantined.append(dest)
                size = await _stream_upload(upload, dest, settings.max_sample_bytes)
                total_bytes += size
                if total_bytes > settings.max_upload_bytes:
                    raise GatewayError(PAYLOAD_TOO_LARGE, "The total upload size is too large.")
                data = dest.read_bytes()
                info = parse_wav(data)
                duration_within(info, settings.min_sample_duration_ms, settings.max_sample_duration_ms)
                sample_id = uuid4().hex
                validated.append((sample_id, data, info.sha256))
            computed_hashes = [item[2] for item in validated]
            if sorted(computed_hashes) != sorted(consent.sourceHashes):
                raise GatewayError(
                    INVALID_REQUEST,
                    "Consent source hashes must match the uploaded samples.",
                )
            record = build_voice_record(
                voice_id=voice_id,
                profile_name=name,
                consent=consent,
                source_hashes=computed_hashes,
                engine=EngineIdentity(engineId=ENGINE_ID, revision=ENGINE_REVISION),
                capability_snapshot=engine.engine_capabilities(),
            )
            store.commit_voice(voice_id, record, [(sample_id, data) for sample_id, data, _hash in validated])
        except Exception:
            for path in quarantined:
                store.discard_quarantine(path)
            staging = settings.data_root / "tmp" / f"enroll-{voice_id}"
            if staging.exists():
                import shutil

                shutil.rmtree(staging, ignore_errors=True)
            raise
        else:
            for path in quarantined:
                store.discard_quarantine(path)
        return public_voice(record)

    @app.get("/v1/voices/{voiceId}")
    def get_voice(voiceId: str) -> dict[str, Any]:
        payload = store.load_voice_or_missing(require_voice_id(voiceId))
        return public_voice(payload)

    @app.delete("/v1/voices/{voiceId}")
    def delete_voice(voiceId: str) -> dict[str, Any]:
        audit = store.delete_voice(require_voice_id(voiceId))
        for job_id in audit.get("affectedJobIds", []):
            runner.request_cancel(job_id)
        return audit

    @app.post("/v1/synthesis")
    def create_synthesis(body: SynthesisRequest) -> JSONResponse:
        if len(body.text) > settings.max_text_chars:
            raise GatewayError(PAYLOAD_TOO_LARGE, "The text exceeds the configured limit.")
        voice = store.load_voice(body.voiceId)
        consent = ConsentRecord.model_validate(voice["consent"])
        evaluate_consent(consent, "local-synthesis")
        from services.voice_server.engine import classify_controls

        classify_controls(body.controls)
        if body.mode != "directed-tts":
            raise GatewayError(CAPABILITY_UNSUPPORTED, "Performance-transfer mode is not supported.")
        if body.language != "en":
            raise GatewayError(CAPABILITY_UNSUPPORTED, "The fake engine only accepts the language tag 'en'.")

        fingerprint = _fingerprint(body)
        now = utc_stamp()
        job = {
            "jobId": new_job_id(),
            "requestId": str(body.requestId),
            "projectId": body.projectId,
            "voiceId": body.voiceId,
            "state": "queued",
            "progress": {"phase": "queued", "percent": 0, "message": "Waiting for the fake engine."},
            "cancellationRequestedAt": None,
            "createdAt": now,
            "updatedAt": now,
            "startedAt": None,
            "completedAt": None,
            "error": None,
            "manifest": None,
            "request": body.model_dump(mode="json"),
        }
        job, replayed = store.create_job_idempotent(str(body.requestId), fingerprint, job)
        if replayed:
            return JSONResponse(status_code=200, content=public_job(job))
        try:
            runner.submit(job["jobId"])
        except GatewayError:
            runner.fail(job["jobId"], ENGINE_UNAVAILABLE, "The synthesis queue is full.")
            raise
        return JSONResponse(status_code=202, content=public_job(job), headers={"X-Job-Id": job["jobId"]})

    @app.get("/v1/jobs/{jobId}")
    def get_job(jobId: str) -> dict[str, Any]:
        return public_job(store.load_job(require_job_id(jobId)))

    @app.delete("/v1/jobs/{jobId}")
    def cancel_job(jobId: str) -> JSONResponse:
        job_id = require_job_id(jobId)
        job = store.load_job(job_id)
        state = job["state"]
        if state in {"succeeded", "failed"}:
            raise GatewayError(JOB_TERMINAL, "A finished job cannot be cancelled.")
        if state == "cancelled":
            return JSONResponse(status_code=202, content=public_job(job))
        runner.request_cancel(job_id)
        now = utc_stamp()
        job["state"] = "cancelled"
        job["completedAt"] = now
        job["updatedAt"] = now
        job["cancellationRequestedAt"] = now
        job["progress"] = {"phase": "cancelled", "percent": 100, "message": "The job was cancelled."}
        job = store.commit_job_if(job_id, {"queued", "running"}, job)
        if job.get("state") in {"succeeded", "failed"}:
            raise GatewayError(JOB_TERMINAL, "A finished job cannot be cancelled.")
        return JSONResponse(status_code=202, content=public_job(job))

    @app.get("/v1/jobs/{jobId}/audio")
    def get_audio(jobId: str) -> FileResponse:
        job_id = require_job_id(jobId)
        job = store.load_job(job_id)
        if job.get("state") != "succeeded":
            raise GatewayError(JOB_NOT_READY, "Audio is only available after a job succeeds.")
        manifest = job.get("manifest") or {}
        sha = (manifest.get("output") or {}).get("sha256")
        path = store.audio_path(job_id)
        headers = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
        if sha:
            headers["ETag"] = f'"{sha}"'
        return FileResponse(
            path=path,
            media_type="audio/wav",
            filename=f"{job_id}.wav",
            headers=headers,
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
                    raise GatewayError(PAYLOAD_TOO_LARGE, "A sample exceeds the per-file size limit.")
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


def _fingerprint(body: SynthesisRequest) -> str:
    payload = body.model_dump(mode="json")
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _fail_queued(store: Store, job_id: str) -> None:
    job = store.load_job(job_id)
    now = utc_stamp()
    job["state"] = "failed"
    job["completedAt"] = now
    job["updatedAt"] = now
    job["error"] = {
        "code": ENGINE_UNAVAILABLE,
        "message": "The synthesis queue is full.",
        "retryable": True,
    }
    job["progress"] = {"phase": "failed", "percent": 100, "message": "The synthesis queue is full."}
    store.write_job(job)
