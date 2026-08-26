import assert from "node:assert/strict";
import { test } from "node:test";

import { GatewayConfigError } from "./errors";
import { validateGatewayUrl } from "./url";

test("accepts loopback http and https origins", () => {
  assert.equal(validateGatewayUrl("http://127.0.0.1:8090/"), "http://127.0.0.1:8090");
  assert.equal(validateGatewayUrl(" http://localhost:8090 "), "http://localhost:8090");
  assert.equal(validateGatewayUrl("https://[::1]:8090"), "https://[::1]:8090");
});

test("rejects unsupported protocols, credentials, paths, and non-loopback hosts", () => {
  assert.throws(() => validateGatewayUrl("file:///tmp/gateway"), GatewayConfigError);
  assert.throws(() => validateGatewayUrl("ftp://127.0.0.1:8090"), GatewayConfigError);
  assert.throws(() => validateGatewayUrl("javascript:alert(1)"), GatewayConfigError);
  assert.throws(() => validateGatewayUrl("http://user:secret@127.0.0.1:8090"), GatewayConfigError);
  assert.throws(() => validateGatewayUrl("http://8.8.8.8:8090"), GatewayConfigError);
  assert.throws(() => validateGatewayUrl("http://example.com"), GatewayConfigError);
  assert.throws(() => validateGatewayUrl("http://127.0.0.1:8090/admin"), GatewayConfigError);
  assert.throws(() => validateGatewayUrl("not a url"), GatewayConfigError);
});
