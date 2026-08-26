# Voice Clone Research, Code Review, and Delivery Roadmap

Research date: 2026-08-26

## Executive decision

Do not rewrite the Next.js application. Keep it as the project, cast, script, consent, and review surface. Recode the speech layer as a versioned Python inference service with explicit adapters for cloning, performance transfer, diarization, audio analysis, and mixing.

The correct product is not a single "voice clone" button. It is a measured pipeline:

1. Capture consented reference audio.
2. Validate and clean the references without silently changing identity.
3. identify speakers and map them to characters.
4. Create a reusable voice profile.
5. Compile direction controls into engine-specific parameters.
6. Generate multiple deterministic candidates.
7. Measure likeness, intelligibility, timing, and artifacts.
8. Let a human approve the take.
9. Mix dialogue, effects, ambience, and room tone.
10. Export a provenance report with the audio.

The current app is a useful V1 studio shell. Windows System.Speech generation works. Real cloning, audio diarization, expressive performance transfer, and production mixing do not yet work end to end and must not be presented as complete.

## Current capability review

| Area | Current state | Usability assessment |
| --- | --- | --- |
| Project creation and local persistence | Working on Windows | Useful for one local user; not transaction-safe |
| Manuscript import | Working for text, Markdown, and DOCX | Good starting point; speaker syntax is heuristic |
| Character detection | Speaker tags such as `DUCK:`, `[Duck]`, and `@Duck` | Helpful for written scripts; this is not audio diarization |
| Cast management | Character records, roles, defaults, and voice assignment | Useful scaffold; needs validation, edit history, and bulk tools |
| Voice Lab | Consent flag, reference metadata, and voice profiles | Good information architecture; no server enrollment workflow |
| Windows speech | Generates sentence and chapter WAV files | Working fallback; most expressive controls are unsupported |
| Local cloning | Adapter and UI placeholder | Not working end to end |
| Performance controls | Emotion, pace, pitch, energy, pauses, emphasis, directions | Mostly stored metadata; engine capability mapping is incomplete |
| Scenes | Chapter-derived line order and sequential export | Useful review view; not a multitrack scene editor |
| Effects and ambience | Script tags and generated placeholder effects | No upload/edit workflow and no real ambience-bed mixer |
| Booth recording | Local recording and basic level/pacing feedback | Useful guide-track foundation; no voice-conversion handoff |
| Export | WAV/ZIP plus project and consent reports | Good audit foundation; needs final mix, stems, loudness, and provenance |
| Tests | Doctor and source-level workflow verifier | Insufficient for API, UI, audio quality, and model regression |

## Findings ordered by severity

### P0: the bundled clone path has incompatible contracts

`lib/server/voice-engines/local-clone-placeholder.ts` calls `POST /api/tts` and expects either a WAV body or JSON with an output path. `services/xtts_server/app.py` exposes `POST /generate`, expects a server-owned `voice_id`, and returns headerless PCM bytes. The UI can store a clone ID but cannot enroll its uploaded reference assets with the service.

Impact: enabling the current local-cloning flag cannot produce a valid sentence WAV through the bundled server.

Required fix:

- Define one OpenAPI contract under `services/voice_server/openapi.yaml`.
- Add `POST /v1/voices`, `POST /v1/generations`, `GET /v1/jobs/{id}`, and `GET /healthz`.
- Return a real WAV/FLAC file or an authenticated artifact URL, never ambiguous raw PCM.
- Store server voice IDs and model revisions in `VoiceProfile`.
- Add Voice Lab actions for enroll, test phrase, compare, deactivate, and delete.
- Add a contract test that starts a fake server and generates a parseable WAV.

### P0: settings in the UI are not the settings used by the adapter

Project settings persist `localVoiceServerUrl` and `enableLocalCloning`, but the adapter and health page read process environment variables. A user can save settings that have no effect on generation.

Required fix:

- Pass a typed `VoiceEngineContext` into availability and synthesis calls.
- Make project settings the source of truth, with environment variables only as initial defaults.
- Keep secrets outside project JSON and resolve them through a local secret provider.
- Show the resolved endpoint, engine revision, device, and last health-check time.

### P0: consent is a partial gate, not an enforceable record

Generation checks the project-wide checkbox but does not require confirmed consent on the chosen voice profile or every linked cloning source. Reference uploads can be marked confirmed, denied, or reference-only, but those states are not enforced during synthesis.

Required fix:

- Require project consent, voice-profile consent, and confirmed permission on each cloning source.
- Record who confirmed consent, when, evidence location, allowed uses, expiry, and revocation.
- Block generation after revocation and mark existing outputs as affected.
- Hash references and outputs so the consent ledger can identify derived artifacts.
- Add an audible or metadata disclosure option and signed provenance on export.

### P0: the controls overstate current engine behavior

Windows System.Speech supports pace and limited SSML presets. Pitch, energy, stage direction, emphasis arrays, and most emotions are stored but ignored. The placeholder cloning adapter advertises emotion and pitch support without a proven engine contract.

Required fix:

- Add a capability matrix per engine and disable or label unsupported controls.
- Record the exact controls accepted, approximated, or ignored for every generation.
- Add a direction compiler that maps structured controls to each model.
- Never label an output "cloned", "emotional", or "matched" unless that engine actually produced and verified it.

### P1: reference quality assessment is too shallow

The current check only considers duration, MP3 bitrate, and empty files. It does not detect multiple speakers, music, room echo, clipping, low SNR, long silence, codec damage, or inconsistent microphones.

Required fix:

- Decode with FFmpeg to canonical mono PCM while retaining the original.
- Run VAD and calculate active speech duration.
- Measure peak, RMS/LUFS, clipping, DC offset, silence ratio, and estimated SNR.
- Run diarization and reject mixed-speaker cloning samples until manually split.
- Offer optional DeepFilterNet cleanup as a derived file, never overwrite the source.
- Rank 3-15 second clean segments and let the user audition the selected prompt.

### P1: there is no audio speaker diarization

The parser finds speaker labels in written manuscripts. It does not answer "who spoke when" in imported recordings.

Required fix:

- Use pyannote Community-1 locally as the first benchmark because exclusive diarization simplifies word alignment.
- Benchmark NVIDIA NeMo Sortformer for recordings with up to four speakers.
- Combine diarization with word timestamps from WhisperX or another forced-alignment pipeline.
- Store anonymous clusters separately from named characters.
- Map clusters to characters only after voiceprint comparison and human confirmation.
- Provide a timeline correction UI; diarization is probabilistic and must be editable.

### P1: no high-fidelity performance path exists

Text-to-speech controls alone often fail to preserve precise acting choices. For dramatic dialogue, a guide performance converted to the target timbre is often more controllable than asking TTS to infer every pause, breath, and emphasis.

Required fix:

- Add two generation modes: directed TTS and performance transfer.
- Directed TTS: text plus emotion, pace, energy, pitch, pause, pronunciation, and style reference.
- Performance transfer: booth take or approved synthetic guide transformed with a voice-conversion adapter such as Seed-VC.
- Preserve timing, intonation, breaths, and emphasis from the guide while measuring target-speaker similarity.
- Keep guide audio, converted output, model revision, seed, and parameters linked as one take.

### P1: generation is synchronous and fragile

Long generation occurs inside request handling. There is no durable queue, cancellation, progress, retry policy, GPU admission control, or idempotency key.

Required fix:

- Create durable `GenerationJob` records with queued, running, completed, failed, and cancelled states.
- Run inference in a separate worker process.
- Allow one configurable GPU job at a time and expose progress through server-sent events.
- Use content-addressed cache keys from text, voice revision, model revision, controls, and seed.
- Make retries idempotent and preserve failure diagnostics.

### P1: file persistence can lose updates

Project JSON, script JSON, and recording JSON are written separately without an atomic rename or lock. Concurrent requests can overwrite each other or leave a partially updated project.

Required fix:

- Move metadata to SQLite with migrations and foreign keys.
- Store large audio artifacts on disk by content hash.
- Until migration, write to a temporary file, fsync, atomically rename, and use a per-project mutex.
- Add schema versions and migration tests for existing projects.

### P1: large uploads are buffered entirely in memory

Reference files up to 250 MB and recordings up to 500 MB are converted with `arrayBuffer()`. This can exhaust the Node process.

Required fix:

- Stream uploads to a quarantine path.
- Enforce limits while streaming.
- Inspect actual container/codec with FFprobe rather than trusting extensions.
- Move accepted files atomically into the project artifact store.

### P1: API input validation and exposure controls are incomplete

Most route bodies and form fields are cast directly to TypeScript unions. The XTTS service allows wildcard CORS, an empty authentication token by default, unbounded sample uploads, and synchronous model inference in an async endpoint.

Required fix:

- Validate all route inputs with Zod and all Python inputs with strict Pydantic constraints.
- Bind inference to loopback by default.
- Require a token for any non-loopback bind.
- Restrict CORS to the studio origin.
- Add text length, file count, file size, MIME, rate, and concurrency limits.
- Do not expose the Next app or inference server to a LAN until these controls pass review.

### P2: scene export is concatenation, not production mixing

The scene builder does not place tracks on a timeline, overlap ambience, duck music, crossfade effects, normalize dialogue, or export stems.

Required fix:

- Introduce a sample-accurate timeline model with dialogue, SFX, ambience, and music tracks.
- Render through FFmpeg or an audio DSP worker.
- Add fades, crossfades, loop regions, gain envelopes, pan, ducking, and room tone.
- Export dialogue/SFX/ambience stems and a final 48 kHz 24-bit WAV.
- Add loudness presets, including an audiobook target selected by the user.

### P2: usability needs a review-and-approve workflow

The new pages rely on full-page HTML forms and do not return friendly field errors. Voice profiles cannot be edited from Voice Lab, references cannot be auditioned there, and generation candidates cannot be compared.

Required fix:

- Add inline validation and persistent success/error notices.
- Add A/B candidate playback with synchronized seek and blind labels.
- Add take states: draft, shortlisted, approved, rejected.
- Show provenance and capability warnings beside each output.
- Add keyboard-friendly line navigation and batch generation.
- Preserve unsaved edits and warn before navigation.

### P2: test coverage does not protect the product promise

The verifier checks source structure, not behavior. There are no parser unit tests, route tests, migration tests, WAV integrity checks, Playwright flows, or model-quality regression tests.

Required fix:

- Unit-test parser syntax, normalization, consent policy, capability mapping, path safety, and cache keys.
- Integration-test every route against a temporary project store.
- Verify WAV headers, duration, sample rate, channel count, and non-silent samples.
- Add Playwright tests for project creation, cast assignment, reference upload, consent, generation, audition, and export.
- Build a small consented evaluation corpus and retain objective metrics plus human ratings per model revision.

## Recommended speech architecture

```text
Next.js studio
  -> typed API client
  -> local voice gateway (FastAPI)
       -> job queue and artifact store
       -> reference analysis
       -> diarization and alignment
       -> engine adapters
            -> CosyVoice 3 candidate
            -> Chatterbox candidate
            -> F5-TTS baseline
            -> IndexTTS2 evaluation-only until license approval
            -> XTTS compatibility fallback
       -> performance-transfer adapter (Seed-VC candidate)
       -> evaluation worker
       -> mix/render worker
```

Keep models out of the Next.js process. The gateway owns model downloads, CUDA selection, warmup, concurrency, seeds, audio conversion, and model-specific parameters. The web app owns user intent, project state, consent, review, and export requests.

## Model bake-off

Do not select a production engine from demo clips. Run the same consented English and character-performance test set through every candidate on the target Windows hardware.

| Candidate | Why test it | Main caution |
| --- | --- | --- |
| CosyVoice 3 | Zero-shot cross-language cloning, instruction controls for emotion/speed/volume, streaming, Apache-2.0 code | Confirm checkpoint terms, Windows/CUDA deployment, and English acting quality on this corpus |
| Chatterbox | MIT code, reference cloning, exaggeration/CFG controls, paralinguistic tags, built-in Perth watermark | Multilingual expressiveness has reported limitations; benchmark the exact model variant |
| F5-TTS | MIT code, strong zero-shot flow-matching baseline, straightforward local/Docker deployment | Less direct structured emotion control; reference transcript quality matters |
| IndexTTS2 | Independent timbre and eight-emotion controls plus duration control | Custom bilibili model license requires explicit product/legal review |
| XTTS v2 | Existing service and simple API; useful compatibility baseline | Older stack, limited performance controls, separate model license, and weaker long-term fit |
| Seed-VC | Preserves a guide performance while converting timbre; supports zero-shot and fine-tuning | GPL-3.0 code and GPU/latency implications require architecture and distribution review |

A likely practical result is two engines, not one: one directed TTS engine for script throughput and one performance-transfer engine for hero lines.

## Evaluation protocol

For each voice, use references recorded on at least two sessions and keep evaluation lines out of any fine-tuning set.

Measure:

- Intelligibility: WER/CER by transcribing generated speech with a fixed ASR model.
- Speaker likeness: cosine similarity from at least two speaker encoders, plus blinded human ABX tests.
- Naturalness: human MOS and a tracked automated MOS predictor, never automated MOS alone.
- Performance adherence: duration error, pause-boundary error, F0 contour correlation, energy contour correlation, and human direction ratings.
- Stability: truncation, repetition, hallucination, clicks, clipping, and non-speech rate across fixed seeds.
- Diarization: DER, JER, speaker count accuracy, and word-to-speaker attribution.
- Runtime: cold start, warm latency, real-time factor, VRAM, RAM, and maximum safe concurrency.
- Safety: consent-policy test, watermark/provenance presence, revocation behavior, and audit completeness.

Release gates:

- No silent control dropping.
- No output without a complete generation manifest.
- No cloned generation unless every consent check passes.
- No model promotion without blind comparison against the current baseline.
- No quality claim based on one speaker or one hand-picked sentence.
- No regression in WER, truncation, or artifact rate for a subjective likeness gain.

## Itemized delivery backlog

### Sprint 0: make the existing scaffold truthful and testable

- [ ] Freeze and document the `VoiceEngine` contract.
- [ ] Add capability-aware UI states.
- [ ] Reconcile the TypeScript adapter and Python service endpoints.
- [ ] Return valid WAV from the service.
- [ ] Make project engine settings drive health and synthesis.
- [ ] Enforce project, profile, and asset consent together.
- [ ] Add reference-to-profile linking.
- [ ] Add fake-engine integration tests.
- [ ] Add friendly error states to every new form.

Acceptance: a fake local engine can enroll one reference, generate one parseable WAV, and produce a manifest; denied consent blocks the request.

### Sprint 1: build the model evaluation harness

- [ ] Define a consented evaluation corpus and holdout lines.
- [ ] Implement engine adapters for CosyVoice 3, Chatterbox, F5-TTS, and the XTTS baseline.
- [ ] Add deterministic seeds and model revision capture.
- [ ] Add WER/CER, speaker similarity, duration, artifact, RTF, RAM, and VRAM metrics.
- [ ] Build a blind A/B listening page.
- [ ] Record license and hardware constraints per model.
- [ ] Select one directed-TTS candidate based on evidence.

Acceptance: one command produces comparable artifacts, metrics, and a human rating sheet for all candidates.

### Sprint 2: production reference pipeline

- [ ] Stream and quarantine uploads.
- [ ] Decode and inspect with FFmpeg/FFprobe.
- [ ] Add VAD, clipping, loudness, SNR, and multi-speaker checks.
- [ ] Add optional non-destructive cleanup.
- [ ] Add segment ranking and audition.
- [ ] Add voice enrollment, versioning, deactivation, and deletion.
- [ ] Add consent evidence and revocation records.

Acceptance: a user can turn clean consented audio into a versioned voice profile without using a terminal.

### Sprint 3: diarization and character mapping

- [ ] Integrate pyannote Community-1.
- [ ] Benchmark NeMo Sortformer on the same recordings.
- [ ] Add word-level alignment.
- [ ] Add speaker-cluster and character mapping models.
- [ ] Build correction UI for turns, overlaps, and names.
- [ ] Add DER/JER regression fixtures.

Acceptance: an imported multi-speaker recording yields editable turns and stable character assignments with measured accuracy.

### Sprint 4: performance control

- [ ] Implement the direction compiler and per-engine mappings.
- [ ] Add pronunciation, pause, emphasis, emotion, pitch, energy, and duration tests.
- [ ] Add multi-candidate generation and seed locking.
- [ ] Add booth-take performance transfer with Seed-VC or the selected alternative.
- [ ] Add line-level take approval and rollback.
- [ ] Display accepted, approximated, and ignored controls.

Acceptance: users can reproduce an approved take and can hear a measurable difference between control settings.

### Sprint 5: audio-play production

- [ ] Replace chapter concatenation with a multitrack timeline.
- [ ] Add uploaded and bundled SFX management.
- [ ] Add ambience loops, fades, ducking, pan, and room tone.
- [ ] Add loudness normalization and true-peak checks.
- [ ] Export stems, final WAV, cue sheet, transcript, consent report, and generation manifest.
- [ ] Embed a watermark and/or C2PA Content Credential where the chosen formats permit.

Acceptance: the final mix is repeatable from project data and passes automated audio integrity and loudness tests.

### Sprint 6: persistence, jobs, and release hardening

- [ ] Migrate metadata from JSON to SQLite.
- [ ] Add schema migrations and backups.
- [ ] Add durable generation jobs, cancellation, progress, and retries.
- [ ] Add content-addressed artifacts and cache invalidation.
- [ ] Add rate limits, local authentication, strict CORS, and secure defaults.
- [ ] Add Windows installer/startup scripts and GPU diagnostics.
- [ ] Add CI for TypeScript, Python, unit, integration, Playwright, and audio fixtures.

Acceptance: recovery from a process crash loses neither project state nor approved audio and CI blocks regressions.

## Immediate next implementation

The best next coding task is Sprint 0 as one narrow pull request: replace the placeholder contract with a fake-tested `/v1` voice gateway contract, wire project settings into it, and enforce profile/asset consent. That unlocks safe evaluation of better models without coupling the UI to any one model.

## Primary sources

- CosyVoice repository and current capabilities: https://github.com/FunAudioLLM/CosyVoice
- CosyVoice 2 paper: https://funaudiollm.github.io/pdf/CosyVoice_2.pdf
- Chatterbox repository, controls, and watermarking: https://github.com/resemble-ai/chatterbox
- F5-TTS official repository: https://github.com/SWivid/F5-TTS
- F5-TTS paper: https://aclanthology.org/2025.acl-long.313/
- IndexTTS2 official repository and license: https://github.com/index-tts/index-tts
- IndexTTS2 paper: https://arxiv.org/abs/2506.21619
- XTTS documentation: https://github.com/coqui-ai/TTS/blob/dev/docs/source/models/xtts.md
- Seed-VC repository: https://github.com/Plachtaa/seed-vc
- Seed-VC paper: https://arxiv.org/abs/2411.09943
- pyannote Community-1: https://github.com/pyannote/pyannote-audio
- pyannote model documentation: https://docs.pyannote.ai/models
- NVIDIA NeMo diarization documentation: https://docs.nvidia.com/nemo-framework/user-guide/latest/nemotoolkit/asr/speaker_diarization/intro.html
- WhisperX paper: https://arxiv.org/abs/2303.00747
- Silero VAD: https://github.com/snakers4/silero-vad
- DeepFilterNet: https://github.com/Rikorose/DeepFilterNet
- JiWER: https://github.com/jitsi/jiwer
- pyannote metrics: https://pyannote.github.io/pyannote-metrics/reference.html
- Perth audio watermarking: https://github.com/resemble-ai/Perth
- C2PA specifications: https://spec.c2pa.org/specifications/
