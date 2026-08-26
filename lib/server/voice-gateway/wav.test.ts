import assert from "node:assert/strict";
import { test } from "node:test";

import { GatewayError } from "./errors";
import { assertParseableWav } from "./wav";

function pcmWav() {
  const pcm = Buffer.alloc(480, 1);
  const buffer = Buffer.alloc(44 + pcm.length);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + pcm.length, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(24000, 24);
  buffer.writeUInt32LE(48000, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(pcm.length, 40);
  pcm.copy(buffer, 44);
  return buffer;
}

test("accepts a parseable 16-bit PCM WAV", () => {
  assert.doesNotThrow(() => assertParseableWav(pcmWav(), "audio/wav"));
});

test("rejects JSON, truncated, and headerless payloads", () => {
  assert.throws(() => assertParseableWav(Buffer.from('{"ok":true}'), "application/json"), GatewayError);
  assert.throws(() => assertParseableWav(pcmWav().subarray(0, 20), "audio/wav"), GatewayError);
  const pcm = Buffer.alloc(100, 7);
  assert.throws(() => assertParseableWav(pcm, "application/octet-stream"), GatewayError);
});
