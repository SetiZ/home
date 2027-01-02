import { test } from "node:test";
import assert from "node:assert/strict";
import { isNoise, isSandbox, parseSandbox, toSandboxes } from "../src/sandbox.js";

test("parseSandbox strips the prefix and the hash suffix", () => {
  assert.equal(parseSandbox("pi-sbx-sandbox-test-451b77"), "sandbox-test");
  assert.equal(parseSandbox("pi-sbx-home-9f3a1c"), "home");
});

test("parseSandbox keeps the whole remainder when there is no hash suffix", () => {
  assert.equal(parseSandbox("pi-sbx-sandbox-test"), "sandbox-test");
  assert.equal(parseSandbox("pi-sbx-home-9f3a1"), "home-9f3a1");
});

test("parseSandbox falls back to the full name when nothing is left", () => {
  assert.equal(parseSandbox("pi-sbx--abc123"), "pi-sbx--abc123");
  assert.equal(parseSandbox("pi-sbx-"), "pi-sbx-");
});

test("parseSandbox returns non-sandbox names unchanged", () => {
  assert.equal(parseSandbox("jellyfin-451b77"), "jellyfin-451b77");
});

test("isSandbox and isNoise match by prefix only", () => {
  assert.equal(isSandbox("pi-sbx-home-9f3a1c"), true);
  assert.equal(isSandbox("my-pi-sbx-x"), false);
  assert.equal(isNoise("pi-test-91a8164a"), true);
  assert.equal(isNoise("pi-sbx-home-9f3a1c"), false);
});

test("toSandboxes keeps pi-sbx containers with their Arcane status", () => {
  const listed = [
    {
      container: { name: "pi-sbx-home-9f3a1c", state: "running", image: "img:latest", project: null },
      status: "Up 2 hours",
    },
    {
      container: { name: "pi-test-91a8164a", state: "running", image: "debian:13.4-slim", project: null },
      status: "Up 2 seconds",
    },
    {
      container: { name: "jellyfin", state: "running", image: "jellyfin", project: null },
      status: "Up 3 days",
    },
  ];
  assert.deepEqual(toSandboxes(listed), [
    { name: "pi-sbx-home-9f3a1c", project: "home", state: "running", status: "Up 2 hours", image: "img:latest" },
  ]);
});
