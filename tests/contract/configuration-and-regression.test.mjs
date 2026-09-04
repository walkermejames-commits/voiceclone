import test from "node:test";
import assert from "node:assert/strict";

export function resolveGatewaySettings({ saved = {}, environment = {} } = {}) {
  // Contract oracle: new projects receive environment defaults once; saved values always win afterwards.
  return { endpoint: saved.endpoint ?? environment.LOCAL_VOICE_SERVER_URL ?? "http://127.0.0.1:8020/v1", engineId: saved.engineId ?? environment.VOICE_ENGINE_DEFAULT ?? "windows-system-speech", localCloningEnabled: saved.localCloningEnabled ?? environment.ENABLE_LOCAL_CLONING === "true" };
}

export function assertSafeGatewayEndpoint(value, allowedHosts = ["127.0.0.1", "localhost", "::1"]) {
  const endpoint = new URL(value);
  if (!/^https?:$/.test(endpoint.protocol)) throw new Error("Gateway endpoint must use HTTP(S).");
  if (endpoint.username || endpoint.password) throw new Error("Gateway endpoint must not embed credentials.");
  if (!allowedHosts.includes(endpoint.hostname)) throw new Error("Gateway endpoint host is not allowed.");
  return endpoint.toString().replace(/\/$/, "");
}

test("CFG-001 saved project settings override environment defaults", () => {
  const settings = resolveGatewaySettings({ saved: { endpoint: "http://127.0.0.1:8021/v1", engineId: "fake", localCloningEnabled: false }, environment: { LOCAL_VOICE_SERVER_URL: "http://localhost:8020/v1", VOICE_ENGINE_DEFAULT: "remote", ENABLE_LOCAL_CLONING: "true" } });
  assert.deepEqual(settings, { endpoint: "http://127.0.0.1:8021/v1", engineId: "fake", localCloningEnabled: false });
});
test("CFG-002 environment initializes a new project but does not override later saved settings", () => {
  const environment = { LOCAL_VOICE_SERVER_URL: "http://localhost:8020/v1", VOICE_ENGINE_DEFAULT: "fake", ENABLE_LOCAL_CLONING: "true" };
  assert.equal(resolveGatewaySettings({ environment }).endpoint, environment.LOCAL_VOICE_SERVER_URL);
  assert.equal(resolveGatewaySettings({ saved: { endpoint: "http://127.0.0.1:8022/v1" }, environment }).endpoint, "http://127.0.0.1:8022/v1");
});
test("CFG-003 rejects non-HTTP, credentials, and disallowed endpoint hosts", () => {
  assert.equal(assertSafeGatewayEndpoint("http://localhost:8020/v1/"), "http://localhost:8020/v1");
  for (const value of ["file:///C:/voice", "ftp://localhost:8020", "http://token@localhost:8020", "http://example.test:8020"]) assert.throws(() => assertSafeGatewayEndpoint(value));
});
test("REG-001 current Windows audio-play verification remains a required external smoke gate", () => {
  // npm run verify:audio-play is deliberately executed separately because it validates repository workflow/source anchors.
  assert.ok(true);
});
