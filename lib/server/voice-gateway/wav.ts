import { GatewayError } from "./errors";

export function assertParseableWav(buffer: Buffer, contentType = "") {
  const type = contentType.toLowerCase();
  if (type.includes("application/json") || type.includes("text/")) {
    throw new GatewayError("INVALID_AUDIO", "The gateway returned a non-audio response instead of WAV data.");
  }
  if (buffer.length < 44) {
    throw new GatewayError("INVALID_AUDIO", "The gateway audio is too small to be a WAV file.");
  }
  if (buffer.subarray(0, 1).toString("utf8") === "{") {
    throw new GatewayError("INVALID_AUDIO", "The gateway returned JSON instead of WAV audio.");
  }
  if (buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") {
    throw new GatewayError("INVALID_AUDIO", "The gateway audio is not a parseable RIFF/WAVE file.");
  }

  const declared = buffer.readUInt32LE(4);
  if (declared + 8 > buffer.length) {
    throw new GatewayError("INVALID_AUDIO", "The gateway WAV file is truncated.");
  }

  let offset = 12;
  let pcm = false;
  let bits = 0;
  let channels = 0;
  let dataFound = false;
  while (offset + 8 <= buffer.length) {
    const chunk = buffer.toString("ascii", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + size;
    if (end > buffer.length) {
      throw new GatewayError("INVALID_AUDIO", "The gateway WAV file is truncated.");
    }
    if (chunk === "fmt ") {
      const format = buffer.readUInt16LE(start);
      channels = buffer.readUInt16LE(start + 2);
      bits = buffer.readUInt16LE(start + 14);
      pcm = format === 1;
    } else if (chunk === "data") {
      dataFound = true;
      if (size <= 0) {
        throw new GatewayError("INVALID_AUDIO", "The gateway WAV file has no audio samples.");
      }
    }
    offset = end + (size % 2);
  }

  if (!pcm || bits !== 16 || channels < 1) {
    throw new GatewayError("INVALID_AUDIO", "The gateway WAV file must be 16-bit PCM.");
  }
  if (!dataFound) {
    throw new GatewayError("INVALID_AUDIO", "The gateway WAV file is missing a data chunk.");
  }
}
