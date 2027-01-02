import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Config } from "../src/config.js";
import { createStatusService } from "../src/status.js";
import type { FetchLike } from "../src/util.js";

const fixture = JSON.parse(
  readFileSync(new URL("../fixtures/containers-sandbox.json", import.meta.url), "utf8"),
) as { data: unknown[] };

const config = (overrides: Partial<Config> = {}): Config => ({
  port: 8080,
  arcaneUrl: "http://arcane.test",
  arcaneKey: "dummy-key-for-tests",
  jeanUrl: "http://jean.test",
  hermesUrl: "http://hermes.test:9120",
  hermesToken: null,
  hostRoot: join(tmpdir(), "home-test-no-such-host-root"),
  mock: false,
  ...overrides,
});

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const arcaneWithList: FetchLike = async (url) => {
  if (url.includes("/api/agents/0/containers")) return json({ success: true, data: fixture.data });
  if (url.endsWith("/system/docker/info")) return json({}, 500);
  if (url.endsWith("/healthz")) return json({ ok: true });
  throw new TypeError("fetch failed");
};

test("pi-test-* containers are removed from containers, pi-sbx-* stay", async () => {
  const status = await createStatusService({ config: config(), fetch: arcaneWithList }).get();
  assert.deepEqual(
    status.containers.map((c) => c.name),
    ["pi-sbx-home-9f3a1c", "pi-sbx-sandbox-test-451b77", "pi-sbx-old-aaaaaa"],
  );
});

test("containers keep the v1 fields only; status is exposed for sandboxes only", async () => {
  const status = await createStatusService({ config: config(), fetch: arcaneWithList }).get();
  for (const c of status.containers) {
    assert.deepEqual(Object.keys(c).sort(), ["image", "name", "project", "state"]);
  }
});

test("sandboxes lists pi-sbx-* containers with parsed project and Arcane status", async () => {
  const status = await createStatusService({ config: config(), fetch: arcaneWithList }).get();
  assert.deepEqual(status.sandboxes, [
    {
      name: "pi-sbx-home-9f3a1c",
      project: "home",
      state: "running",
      status: "Up 2 hours",
      image: "thegreataxios/pi-sandbox:latest",
    },
    {
      name: "pi-sbx-sandbox-test-451b77",
      project: "sandbox-test",
      state: "running",
      status: "Up 9 seconds",
      image: "thegreataxios/pi-sandbox:latest",
    },
    {
      name: "pi-sbx-old-aaaaaa",
      project: "old",
      state: "exited",
      status: "Exited (0) 3 days ago",
      image: "registry.local/pi-sandbox:dev",
    },
  ]);
});

test("counts still come from the unfiltered Arcane list when docker/info fails", async () => {
  const status = await createStatusService({ config: config(), fetch: arcaneWithList }).get();
  // Includes the pi-test-* container, as before: running 3 (incl. pi-test), stopped 1.
  assert.deepEqual(status.counts, { running: 3, stopped: 1, total: 4 });
});

test("sandboxes is null when the Arcane list fails", async () => {
  const failing: FetchLike = async (url, init) =>
    url.includes("/api/agents/0/containers") ? json({}, 500) : arcaneWithList(url, init);
  const status = await createStatusService({ config: config(), fetch: failing }).get();
  assert.equal(status.sandboxes, null);
  assert.deepEqual(status.containers, []);
  assert.equal(status.sources.arcane, false);
});

test("sandboxes is null without an Arcane key", async () => {
  const status = await createStatusService({
    config: config({ arcaneKey: null }),
    fetch: arcaneWithList,
  }).get();
  assert.equal(status.sandboxes, null);
});
