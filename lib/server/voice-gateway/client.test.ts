import assert from "node:assert/strict";
import { test } from "node:test";

import { createVoiceGatewayClient } from "./client";
import { GatewayError } from "./errors";
import { synthesisRequestId } from "./request-id";

function wav() {
  const pcm = Buffer.alloc(480, 2);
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

test("idempotent request ids are stable for the same payload", () => {
  const identity = {
    projectId: "proj",
    voiceId: "voice",
    text: "Hello",
    language: "en",
    seed: 9,
    controls: {},
  };
  assert.equal(synthesisRequestId(identity), synthesisRequestId(identity));
  assert.notEqual(synthesisRequestId(identity), synthesisRequestId({ ...identity, text: "Hello there" }));
});

test("malformed gateway JSON is rejected", async () => {
  const client = createVoiceGatewayClient({
    baseUrl: "http://127.0.0.1:8090",
    fetchImpl: async () => new Response("not-json", { status: 200, headers: { "content-type": "application/json" } }),
  });
  await assert.rejects(() => client.getHealth(), GatewayError);
});

test("timeouts surface a bounded gateway error", async () => {
  const client = createVoiceGatewayClient({
    baseUrl: "http://127.0.0.1:8090",
    connectTimeoutMs: 20,
    fetchImpl: () => new Promise((_, reject) => {
      setTimeout(() => {
        const error = new Error("Aborted");
        error.name = "AbortError";
        reject(error);
      }, 5);
    }),
  });
  await assert.rejects(() => client.getHealth(), (error: unknown) => {
    assert.ok(error instanceof GatewayError);
    assert.equal(error.code, "GATEWAY_TIMEOUT");
    return true;
  });
});

test("invalid audio from a succeeded job is rejected", async () => {
  const client = createVoiceGatewayClient({
    baseUrl: "http://127.0.0.1:8090",
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.endsWith("/audio")) {
        return new Response(JSON.stringify({ outputPath: "/secret/file.wav" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ jobId: "job1", status: "succeeded" }), { status: 200 });
    },
  });
  await assert.rejects(() => client.getJobAudio("job1"), GatewayError);
});

test("synthesis replays the same request id through the client", async () => {
  const seen: string[] = [];
  const audio = wav();
  const client = createVoiceGatewayClient({
    baseUrl: "http://127.0.0.1:8090",
    sleep: async () => undefined,
    fetchImpl: async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/synthesis")) {
        const body = JSON.parse(String(init?.body)) as { requestId: string };
        seen.push(body.requestId);
        return new Response(JSON.stringify({ jobId: "job-1", requestId: body.requestId, status: "succeeded" }), {
          status: 202,
        });
      }
      if (url.endsWith("/audio")) {
        return new Response(audio, { status: 200, headers: { "content-type": "audio/wav" } });
      }
      return new Response("{}", { status: 404 });
    },
  });
  const requestId = synthesisRequestId({
    projectId: "p1",
    voiceId: "v1",
    text: "Line",
    language: "en",
    seed: 1,
    controls: {},
  });
  await client.synthesizeToWav({
    requestId,
    projectId: "p1",
    voiceId: "v1",
    text: "Line",
    language: "en",
    seed: 1,
    controls: {},
    output: { format: "wav", sampleRate: 24000, channels: 1 },
  });
  await client.synthesizeToWav({
    requestId,
    projectId: "p1",
    voiceId: "v1",
    text: "Line",
    language: "en",
    seed: 1,
    controls: {},
    output: { format: "wav", sampleRate: 24000, channels: 1 },
  });
  assert.deepEqual(seen, [requestId, requestId]);
});
