from __future__ import annotations

import hashlib
import io
import math
import struct
import wave
from dataclasses import dataclass

from services.voice_server.errors import INVALID_AUDIO, GatewayError

PCM_FORMAT = 1
RIFF = b"RIFF"
WAVE = b"WAVE"


@dataclass(frozen=True)
class WavInfo:
    sample_rate: int
    channels: int
    sample_width: int
    frame_count: int
    duration_ms: int
    byte_length: int
    sha256: str
    pcm: bytes
    container: bytes


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def normalize_text(text: str) -> str:
    return " ".join(text.split())


def _fail(message: str) -> None:
    raise GatewayError(INVALID_AUDIO, message)


def parse_wav(data: bytes, *, require_16bit: bool = True) -> WavInfo:
    if len(data) < 12:
        _fail("The audio file is too small to be a WAV container.")
    if data[:4] != RIFF or data[8:12] != WAVE:
        _fail("The audio file is not a RIFF/WAVE container.")
    declared = struct.unpack_from("<I", data, 4)[0]
    if declared + 8 != len(data):
        _fail("The WAV container size does not match the file.")

    offset = 12
    fmt_payload: bytes | None = None
    pcm: bytes | None = None
    while offset + 8 <= len(data):
        chunk_id = data[offset : offset + 4]
        chunk_size = struct.unpack_from("<I", data, offset + 4)[0]
        start = offset + 8
        end = start + chunk_size
        if end > len(data):
            _fail("A WAV chunk is truncated.")
        if chunk_id == b"fmt ":
            fmt_payload = data[start:end]
        elif chunk_id == b"data":
            pcm = data[start:end]
        offset = end + (chunk_size % 2)

    if fmt_payload is None or pcm is None:
        _fail("The WAV file is missing a required fmt or data chunk.")
    if len(fmt_payload) < 16:
        _fail("The WAV fmt chunk is incomplete.")

    audio_format, channels, sample_rate, _byte_rate, block_align, bits_per_sample = struct.unpack(
        "<HHIIHH", fmt_payload[:16]
    )
    if audio_format != PCM_FORMAT:
        _fail("Only PCM WAV audio is accepted.")
    if require_16bit:
        if bits_per_sample != 16 or block_align != channels * 2:
            _fail("Only 16-bit PCM WAV audio is accepted.")
    elif bits_per_sample not in {16, 24} or block_align != channels * (bits_per_sample // 8):
        _fail("Only 16-bit or 24-bit PCM WAV audio is accepted.")
    if channels not in {1, 2}:
        _fail("WAV audio must be mono or stereo.")
    if sample_rate < 8000 or sample_rate > 48000:
        _fail("WAV sample rate is outside the accepted range.")
    if len(pcm) == 0 or len(pcm) % block_align != 0:
        _fail("The WAV data chunk is empty or misaligned.")
    if all(byte == 0 for byte in pcm):
        _fail("The audio file contains no usable PCM samples.")

    frame_count = len(pcm) // block_align
    duration_ms = int(round((frame_count / sample_rate) * 1000))
    return WavInfo(
        sample_rate=sample_rate,
        channels=channels,
        sample_width=bits_per_sample // 8,
        frame_count=frame_count,
        duration_ms=duration_ms,
        byte_length=len(data),
        sha256=sha256_hex(data),
        pcm=pcm,
        container=data,
    )


def wrap_pcm_wav(pcm: bytes, sample_rate: int, channels: int = 1, sample_width: int = 2) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as handle:
        handle.setnchannels(channels)
        handle.setsampwidth(sample_width)
        handle.setframerate(sample_rate)
        handle.writeframes(pcm)
    return buffer.getvalue()


def _pack_sample(value: int, sample_width: int) -> bytes:
    value = max(-32767, min(32767, value))
    if sample_width == 2:
        return struct.pack("<h", value)
    scaled = value * 256
    if scaled < 0:
        scaled += 1 << 24
    return bytes((scaled & 0xFF, (scaled >> 8) & 0xFF, (scaled >> 16) & 0xFF))


def synthesize_tone(
    text: str,
    seed: int,
    sample_rate: int = 24000,
    max_duration_ms: int = 3000,
    channels: int = 1,
    bit_depth: int = 16,
) -> WavInfo:
    sample_width = 3 if bit_depth == 24 else 2
    normalized = normalize_text(text)
    digest = hashlib.sha256(
        f"{seed}\n{normalized}\n{sample_rate}\n{channels}\n{bit_depth}".encode("utf-8")
    ).digest()
    duration_ms = 400 + (int.from_bytes(digest[:2], "big") % 800)
    duration_ms = min(duration_ms, max_duration_ms)
    frame_count = max(1, int(sample_rate * duration_ms / 1000))
    frequency = 220.0 + (int.from_bytes(digest[2:4], "big") % 440)
    amplitude = 9000 + (int.from_bytes(digest[4:6], "big") % 7000)
    fade = min(240, frame_count // 8) or 1

    pcm = bytearray()
    for index in range(frame_count):
        envelope = min(index / fade, (frame_count - 1 - index) / fade, 1.0)
        value = int(amplitude * envelope * math.sin(2.0 * math.pi * frequency * index / sample_rate))
        packed = _pack_sample(value, sample_width)
        pcm.extend(packed * channels)

    wav_bytes = wrap_pcm_wav(bytes(pcm), sample_rate=sample_rate, channels=channels, sample_width=sample_width)
    return parse_wav(wav_bytes, require_16bit=bit_depth == 16)


def duration_within(info: WavInfo, minimum_ms: int, maximum_ms: int) -> None:
    if info.duration_ms < minimum_ms or info.duration_ms > maximum_ms:
        _fail("The audio duration is outside the accepted range.")
