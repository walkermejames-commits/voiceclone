import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const docsOpenapi = await readFile(path.join(root, "docs/voice-gateway/openapi.yaml"), "utf8");
const implOpenapi = await readFile(path.join(root, "services/voice_server/openapi.yaml"), "utf8");
if (!docsOpenapi.includes("openapi: 3.1.0") || !implOpenapi.includes("openapi: 3.1.0")) {
  throw new Error("OpenAPI document is incomplete.");
}
if (!docsOpenapi.includes("retryable") || !implOpenapi.includes("retryable")) {
  throw new Error("GatewayError.retryable is missing from an OpenAPI document.");
}
const fixtureDir = path.join(root, "docs/voice-gateway/fixtures");
for (const name of await readdir(fixtureDir)) JSON.parse(await readFile(path.join(fixtureDir, name), "utf8"));
console.log("Voice gateway OpenAPI files and JSON fixtures are present and parseable");
