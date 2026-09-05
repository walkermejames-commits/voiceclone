import assert from "node:assert/strict";
import { test } from "node:test";

import { environmentVoiceEngineSettings, resolveGatewaySettings } from "./settings";

test("environment values initialize defaults but saved project settings win later", () => {
  const previousUrl = process.env.LOCAL_VOICE_SERVER_URL;
  const previousClone = process.env.ENABLE_LOCAL_CLONING;
  process.env.LOCAL_VOICE_SERVER_URL = "http://127.0.0.1:1111";
  process.env.ENABLE_LOCAL_CLONING = "true";
  const created = environmentVoiceEngineSettings();
  assert.equal(created.localVoiceServerUrl, "http://127.0.0.1:1111");
  assert.equal(created.enableLocalCloning, true);

  process.env.LOCAL_VOICE_SERVER_URL = "http://127.0.0.1:2222";
  process.env.ENABLE_LOCAL_CLONING = "false";
  const resolved = resolveGatewaySettings({
    ...created,
    localVoiceServerUrl: "http://127.0.0.1:8020",
    enableLocalCloning: true,
  });
  assert.equal(resolved.gatewayUrl, "http://127.0.0.1:8020");
  assert.equal(resolved.enableLocalCloning, true);
  assert.equal(resolved.source, "project");

  if (previousUrl === undefined) delete process.env.LOCAL_VOICE_SERVER_URL;
  else process.env.LOCAL_VOICE_SERVER_URL = previousUrl;
  if (previousClone === undefined) delete process.env.ENABLE_LOCAL_CLONING;
  else process.env.ENABLE_LOCAL_CLONING = previousClone;
});
