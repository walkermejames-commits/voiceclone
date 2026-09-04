import assert from "node:assert/strict";
import { test } from "node:test";

import { selectSupportedControls } from "./types";
import { windowsCapabilities } from "./windows-system-speech";
import { UNSUPPORTED_CAPABILITIES } from "./types";

test("unsupported controls are not selected for sending", () => {
  const sent = selectSupportedControls(UNSUPPORTED_CAPABILITIES, {
    emotion: "angry",
    pace: "fast",
    pitch: "high",
    energy: "intense",
    guidePerformance: true,
  });
  assert.deepEqual(sent, {});
});

test("windows speech only sends pace when it is actually supported", () => {
  const sent = selectSupportedControls(windowsCapabilities, {
    emotion: "angry",
    pace: "fast",
    pitch: "high",
    energy: "intense",
  });
  assert.deepEqual(sent, { pace: "fast" });
  assert.equal(windowsCapabilities.emotion, "approximated");
  assert.equal(windowsCapabilities.pitch, "unsupported");
  assert.equal(windowsCapabilities.cloning, "unsupported");
});
