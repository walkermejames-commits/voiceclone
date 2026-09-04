import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const read = (file) => readFile(path.join(root, file), "utf8");

test("Studio targets the versioned gateway without exposing local paths or a clone fallback", async () => {
  const [client, projects] = await Promise.all([read("lib/server/voice-gateway/client.ts"), read("lib/server/projects.ts")]);
  assert.match(client, /\$\{this\.base\}\/voices/);
  assert.match(client, /\$\{this\.base\}\/synthesis/);
  assert.match(client, /\$\{this\.base\}\/jobs/);
  assert.doesNotMatch(projects, /referenceAudioPath/);
  assert.doesNotMatch(projects, /\/api\/tts/);
  assert.match(projects, /enrollmentStatus !== "ready"/);
  assert.match(projects, /generationStatus = "failed"/);
});

test("The canonical contract has enrollment, async jobs, cancellation, and WAV retrieval", async () => {
  const openapi = await read("docs/voice-gateway/openapi.yaml");
  for (const endpoint of ["/voices:", "/synthesis:", "/jobs/{jobId}:", "/jobs/{jobId}/audio:"]) assert.match(openapi, new RegExp(endpoint.replace(/[{}]/g, "\\$&")));
  assert.match(openapi, /CONSENT_REVOKED/);
  assert.match(openapi, /CAPABILITY_UNSUPPORTED/);
});

test("The persisted model retains assignments, versions, consent and gateway job state", async () => {
  const types = await read("lib/shared/types.ts");
  for (const field of ["assignedVoiceId", "profileVersion", "modelVersion", "enrollmentStatus", "permittedUse", "gatewayJobId", "gatewayJobStatus", "gatewayError"]) assert.match(types, new RegExp(field));
});
