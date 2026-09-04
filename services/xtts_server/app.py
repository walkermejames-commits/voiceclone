"""Consent-gated, real XTTS v2 voice gateway. It never generates test tones."""
from __future__ import annotations
import asyncio, hashlib, io, json, os, re, struct, uuid, wave
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional
from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field
from TTS.api import TTS

MODEL_NAME=os.getenv("XTTS_MODEL_NAME","tts_models/multilingual/multi-dataset/xtts_v2")
VOICE_ROOT=Path(os.getenv("XTTS_VOICE_ROOT",Path(__file__).resolve().parent/"voices")); AUTH_TOKEN=os.getenv("XTTS_SHARED_TOKEN",""); SAMPLE_RATE=24000
app=FastAPI(title="ChipVoice XTTS Gateway",version="1.0.0")
app.add_middleware(CORSMiddleware,allow_origins=[x.strip() for x in os.getenv("XTTS_ALLOW_ORIGINS","http://localhost:3000").split(",")],allow_credentials=True,allow_methods=["*"],allow_headers=["*"])
_tts:Optional[TTS]=None; voices:dict[str,dict[str,Any]]={}; jobs:dict[str,dict[str,Any]]={}; requests:dict[str,tuple[str,str]]={}; tasks:dict[str,asyncio.Task]={}
def now(): return datetime.now(timezone.utc).isoformat().replace("+00:00","Z")
def fail(code,msg,status=400,retryable=False): return JSONResponse(status_code=status,content={"error":{"code":code,"message":msg,"retryable":retryable}})
def auth(token):
    if AUTH_TOKEN and token!=AUTH_TOKEN: raise HTTPException(401,"Invalid or missing server token.")
def load_tts():
    global _tts
    if _tts is None: _tts=TTS(MODEL_NAME).to("cuda" if os.getenv("XTTS_DEVICE","auto") in ("auto","cuda") else "cpu")
    return _tts
def consent_ok(consent,use):
    if consent.get("status")=="revoked" or consent.get("revoked"): return "CONSENT_REVOKED"
    if consent.get("status")!="confirmed" or use not in consent.get("allowedUses",[]): return "CONSENT_REQUIRED"
    expiry=consent.get("expiresAt")
    try:
        if expiry and datetime.fromisoformat(expiry.replace("Z","+00:00"))<=datetime.now(timezone.utc): return "CONSENT_EXPIRED"
    except ValueError: return "CONSENT_REQUIRED"
    return None
def caps(): return {"engineId":"xtts-v2","engineKind":"coqui-xtts","engineRevision":MODEL_NAME,"displayName":"Coqui XTTS v2","description":"Real local XTTS voice cloning from consented reference audio.","supportsCloning":True,"supportsEmotion":False,"supportsPace":False,"supportsPitch":False,"supportsEnergy":False,"supportsStylePrompt":False,"supportsGuidePerformance":False,"supportsStreaming":False,"supportsDiarization":False,"languages":["en","es","fr","de","it","pt","pl","tr","ru","nl","cs","ar","zh-cn","ja","hu","ko"],"output":{"formats":["wav"],"codec":"pcm_s16le","channels":1,"bitDepth":16,"defaultSampleRateHz":SAMPLE_RATE,"sampleRatesHz":[SAMPLE_RATE]}}
def public_voice(v): return {k:v[k] for k in ("voiceId","profileName","status","createdAt","updatedAt","engineId","engineKind","sampleCount","sourceHashes","samples","consent")}|{"capabilities":caps()}
def public_job(j): return {k:j[k] for k in ("jobId","requestId","projectId","voiceId","status","progress","createdAt","updatedAt","startedAt","completedAt","error","manifest")}
def make_wav(samples):
    pcm=bytearray()
    for x in samples: pcm.extend(struct.pack("<h",max(-32768,min(32767,round(float(x)*32767)))))
    data=io.BytesIO()
    with wave.open(data,"wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SAMPLE_RATE); w.writeframes(pcm)
    return data.getvalue()

@app.get("/v1/health")
def health(): return {"apiVersion":"v1","serviceVersion":app.version,"ready":True,"engineReady":_tts is not None,"engineId":"xtts-v2","device":os.getenv("XTTS_DEVICE","auto"),"queue":{"active":sum(not t.done() for t in tasks.values())},"serverTime":now()}
@app.get("/v1/capabilities")
def capabilities(): return caps()
@app.post("/v1/voices")
async def enroll(profileName:str=Form(...),consentRecord:str=Form(...),samples:list[UploadFile]=File(...),x_chipvoice_token:Optional[str]=Header(None)):
    auth(x_chipvoice_token)
    try: consent=json.loads(consentRecord)
    except Exception: return fail("INVALID_REQUEST","consentRecord must be valid JSON.")
    code=consent_ok(consent,"enrollment")
    if code: return fail(code,"Consent does not permit enrollment.")
    if not samples: return fail("INVALID_AUDIO","At least one consented reference sample is required.")
    try: load_tts()
    except Exception as exc: return fail("ENGINE_UNAVAILABLE",f"XTTS model could not be loaded: {exc}",503,True)
    voice_id="voice_"+uuid.uuid4().hex; directory=VOICE_ROOT/voice_id; directory.mkdir(parents=True,exist_ok=False); hashes=[]; details=[]
    for index,sample in enumerate(samples):
        content=await sample.read()
        if len(content)<44: return fail("INVALID_AUDIO","Reference audio is empty or truncated.")
        digest=hashlib.sha256(content).hexdigest(); ext=Path(sample.filename or "sample.wav").suffix.lower() or ".wav"; name=re.sub(r"[^A-Za-z0-9._-]+","-",Path(sample.filename or "sample").stem)[:80] or "sample"; (directory/f"{index:02d}-{name}{ext}").write_bytes(content); hashes.append(digest); details.append({"sampleId":f"sample_{index+1}","sha256":digest,"durationMs":0,"sampleRateHz":0,"channels":0,"byteLength":len(content)})
    stamp=now(); voice={"voiceId":voice_id,"profileName":profileName,"status":"ready","createdAt":stamp,"updatedAt":stamp,"engineId":"xtts-v2","engineKind":"coqui-xtts","sampleCount":len(samples),"sourceHashes":hashes,"samples":details,"consent":consent,"directory":directory}; voices[voice_id]=voice
    return JSONResponse(status_code=201,content=public_voice(voice))

class Synth(BaseModel):
    requestId:str=Field(min_length=1); projectId:str=Field(min_length=1); voiceId:str=Field(min_length=1); text:str=Field(min_length=1); language:str="en"; seed:int=0; controls:dict[str,Any]={}; output:dict[str,Any]={}
async def run_job(job_id,request):
    job=jobs[job_id]; job.update(status="running",startedAt=now(),updatedAt=now(),progress={"percent":20,"stage":"synthesizing","message":"XTTS is generating WAV audio."})
    try:
        voice=voices[request.voiceId]; code=consent_ok(voice["consent"],"synthesis")
        if code: raise RuntimeError(code)
        reference=next(p for p in voice["directory"].iterdir() if p.is_file() and not p.name.startswith("job_"))
        output=await asyncio.to_thread(lambda:load_tts().tts(text=request.text,speaker_wav=str(reference),language=request.language,split_sentences=False))
        if job["status"]=="cancelled": return
        content=make_wav(output); digest=hashlib.sha256(content).hexdigest(); path=voice["directory"]/f"{job_id}.wav"; path.write_bytes(content)
        job.update(status="succeeded",completedAt=now(),updatedAt=now(),progress={"percent":100,"stage":"complete","message":"Real XTTS WAV is ready."},audioPath=path,manifest={"engine":"xtts-v2","output":{"format":"wav","sampleRateHz":SAMPLE_RATE,"channels":1,"bitDepth":16,"durationMs":round(len(output)*1000/SAMPLE_RATE),"bytes":len(content),"sha256":digest}})
    except asyncio.CancelledError:
        job.update(status="cancelled",completedAt=now(),updatedAt=now(),progress={"percent":0,"stage":"cancelled","message":"Synthesis was cancelled."}); raise
    except Exception as exc:
        code=str(exc) if str(exc) in {"CONSENT_REVOKED","CONSENT_EXPIRED","VOICE_NOT_FOUND"} else "SYNTHESIS_FAILED"; job.update(status="failed",completedAt=now(),updatedAt=now(),error={"code":code,"message":str(exc),"retryable":code=="SYNTHESIS_FAILED"},progress={"percent":0,"stage":"failed","message":"Synthesis failed."})
@app.post("/v1/synthesis")
async def synthesize(request:Synth,x_chipvoice_token:Optional[str]=Header(None)):
    auth(x_chipvoice_token); normalized=request.model_dump_json()
    if request.requestId in requests:
        job_id,old=requests[request.requestId]
        return fail("REQUEST_ID_CONFLICT","requestId was already used for a different request.",409) if old!=normalized else public_job(jobs[job_id])
    voice=voices.get(request.voiceId)
    if not voice: return fail("VOICE_NOT_FOUND","The enrolled voice was not found.",404)
    code=consent_ok(voice["consent"],"synthesis")
    if code: return fail(code,"Consent does not permit synthesis.")
    job_id="job_"+uuid.uuid4().hex; stamp=now(); job={"jobId":job_id,"requestId":request.requestId,"projectId":request.projectId,"voiceId":request.voiceId,"status":"queued","progress":{"percent":0,"stage":"queued","message":"Queued for real XTTS synthesis."},"createdAt":stamp,"updatedAt":stamp,"startedAt":None,"completedAt":None,"error":None,"manifest":None,"audioPath":None}; jobs[job_id]=job; requests[request.requestId]=(job_id,normalized); tasks[job_id]=asyncio.create_task(run_job(job_id,request)); return JSONResponse(status_code=202,content=public_job(job))
@app.get("/v1/jobs/{job_id}")
def job(job_id): return public_job(jobs[job_id]) if job_id in jobs else fail("JOB_NOT_FOUND","Synthesis job was not found.",404)
@app.delete("/v1/jobs/{job_id}")
def cancel(job_id):
    if job_id not in jobs: return fail("JOB_NOT_FOUND","Synthesis job was not found.",404)
    job=jobs[job_id]
    if job["status"] in ("succeeded","failed","cancelled"): return JSONResponse(status_code=409,content=public_job(job))
    job.update(status="cancelled",completedAt=now(),updatedAt=now(),progress={"percent":0,"stage":"cancelled","message":"Synthesis was cancelled."}); tasks[job_id].cancel(); return JSONResponse(status_code=202,content=public_job(job))
@app.get("/v1/jobs/{job_id}/audio")
def audio(job_id):
    job=jobs.get(job_id)
    if not job: return fail("JOB_NOT_FOUND","Synthesis job was not found.",404)
    if job["status"]!="succeeded": return fail("AUDIO_NOT_READY","Audio is available only after successful synthesis.",409,True)
    content=job["audioPath"].read_bytes(); return Response(content=content,media_type="audio/wav",headers={"ETag":hashlib.sha256(content).hexdigest()})
@app.post("/v1/voices/{voice_id}/revoke")
def revoke(voice_id,x_chipvoice_token:Optional[str]=Header(None)):
    auth(x_chipvoice_token); voice=voices.get(voice_id)
    if not voice: return fail("VOICE_NOT_FOUND","The enrolled voice was not found.",404)
    voice["consent"]={**voice["consent"],"status":"revoked","revoked":True,"revokedAt":now()}; voice["status"]="deleted"; voice["updatedAt"]=now()
    for job_id,item in jobs.items():
        if item["voiceId"]==voice_id and item["status"] in ("queued","running"): cancel(job_id)
    return public_voice(voice)
if __name__=="__main__":
    import uvicorn
    uvicorn.run("app:app",host=os.getenv("XTTS_SERVER_HOST","127.0.0.1"),port=int(os.getenv("XTTS_SERVER_PORT","8020")),reload=False)
