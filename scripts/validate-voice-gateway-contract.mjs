import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import yaml from "js-yaml";

const root = process.cwd();
const contract = yaml.load(await readFile(path.join(root, "docs/voice-gateway/openapi.yaml"), "utf8"));
if (contract?.openapi !== "3.1.0" || !contract.paths?.["/health"] || !contract.components?.schemas?.GatewayError?.required?.includes("retryable")) throw new Error("OpenAPI document is incomplete.");
const fixtureDir = path.join(root, "docs/voice-gateway/fixtures");
for (const name of await readdir(fixtureDir)) JSON.parse(await readFile(path.join(fixtureDir, name), "utf8"));
const success = JSON.parse(await readFile(path.join(fixtureDir, "job-success.json"), "utf8"));
const failure = JSON.parse(await readFile(path.join(fixtureDir, "job-failure.json"), "utf8"));
if (success.status !== "succeeded" || success.error !== null || failure.status !== "failed" || failure.error.retryable !== true) throw new Error("Job fixtures violate terminal-state rules.");
console.log("Voice gateway OpenAPI and JSON fixtures validated");
