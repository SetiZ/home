import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Config } from "../src/config.js";
import { createStatusService } from "../src/status.js";

const fixture = JSON.parse(
  readFileSync(new URL("../fixtures/containers.json", import.meta.url), "utf8"),
) as { data: unknown[] };

const KEY = "dummy-key-for-tests";

const config = (overrides: Partial<Config> = {}): Config => ({
  port: 8080,
  arcaneUrl: "http://arcane.test",
  arcaneKey: KEY,
  jeanUrl: "http://jean.test",
  hermesUrl: "http://hermes.test:9120",
  hermesToken: null,
  hostRoot: join(tmpdir(), "home-test-no-such-host-root"),
  mock: false,
  ...overrides,
});

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type Responder = (url: string, init?: RequestInit) => Promise<Response>;

const recording = (respond: Responder) => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchFn = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return respond(url, init);
  };
  return { fetchFn, calls };
};

const healthyUpstreams: Responder = async (url) => {
  if (url.includes("/api/agents/0/containers")) return json({ success: true, data: fixture.data });
  if (url.endsWith("/api/agents/0/system/docker/info")) {
    return json({ NCPU: 8, ContainersRunning: 3, ContainersStopped: 1, Containers: 4 });
  }
  if (url.endsWith("/healthz")) return json({ ok: true });
  throw new Error(`unexpected request ${url}`);
};

const unreachable = async (): Promise<Response> => {
  throw new TypeError("fetch failed");
};

test("happy path maps Arcane and Jean into the status shape", async () => {
  const { fetchFn } = recording(healthyUpstreams);
  const status = await createStatusService({ config: config(), fetch: fetchFn }).get();

  assert.equal(status.host.ncpu, 8);
  assert.deepEqual(status.counts, { running: 3, stopped: 1, total: 4 });
  assert.equal(status.containers.length, 4);
  assert.equal(status.containers[1]?.name, "paperless-ngx");
  assert.deepEqual(status.jean, { up: true });
  assert.deepEqual(status.sources, { arcane: true, jean: true, hermes: false });
});

test("without ARCANE_KEY Arcane is not called and sources.arcane is false", async () => {
  const { fetchFn, calls } = recording(healthyUpstreams);
  const status = await createStatusService({
    config: config({ arcaneKey: null }),
    fetch: fetchFn,
  }).get();

  assert.equal(calls.some((c) => c.url.startsWith("http://arcane.test")), false);
  assert.deepEqual(status.sources, { arcane: false, jean: true, hermes: false });
  assert.deepEqual(status.counts, { running: null, stopped: null, total: null });
  assert.deepEqual(status.containers, []);
  assert.equal(status.host.ncpu, null);
});

test("unreachable Arcane yields nulls and sources.arcane false without throwing", async () => {
  const { fetchFn } = recording(async (url, init) =>
    url.startsWith("http://arcane.test") ? unreachable() : healthyUpstreams(url, init),
  );
  const status = await createStatusService({ config: config(), fetch: fetchFn }).get();

  assert.deepEqual(status.sources, { arcane: false, jean: true, hermes: false });
  assert.deepEqual(status.counts, { running: null, stopped: null, total: null });
  assert.deepEqual(status.containers, []);
});

test("a malformed Arcane list body counts as a failed call", async () => {
  const { fetchFn } = recording(async (url) => {
    if (url.includes("/api/agents/0/containers")) return json({ success: true });
    return healthyUpstreams(url);
  });
  const status = await createStatusService({ config: config(), fetch: fetchFn }).get();

  assert.deepEqual(status.containers, []);
  assert.equal(status.sources.arcane, true);
  assert.deepEqual(status.counts, { running: 3, stopped: 1, total: 4 });
});

test("counts fall back to the container list when docker/info fails", async () => {
  const { fetchFn } = recording(async (url) => {
    if (url.endsWith("/system/docker/info")) return json({}, 500);
    return healthyUpstreams(url);
  });
  const status = await createStatusService({ config: config(), fetch: fetchFn }).get();

  assert.deepEqual(status.counts, { running: 2, stopped: 2, total: 4 });
  assert.equal(status.host.ncpu, null);
  assert.equal(status.sources.arcane, true);
});

test("Jean reached but returning 503 is down, not unknown", async () => {
  const { fetchFn } = recording(async (url, init) =>
    url.endsWith("/healthz") ? json({ ok: true }, 503) : healthyUpstreams(url, init),
  );
  const status = await createStatusService({ config: config(), fetch: fetchFn }).get();

  assert.deepEqual(status.jean, { up: false });
  assert.deepEqual(status.sources, { arcane: true, jean: true, hermes: false });
});

test("unreachable Jean is unknown: up false and sources.jean false", async () => {
  const { fetchFn } = recording(async (url, init) =>
    url.endsWith("/healthz") ? unreachable() : healthyUpstreams(url, init),
  );
  const status = await createStatusService({ config: config(), fetch: fetchFn }).get();

  assert.deepEqual(status.jean, { up: false });
  assert.equal(status.sources.jean, false);
});

test("a hanging upstream is cut off by the timeout", async () => {
  const hang: Responder = (_url, init) =>
    new Promise((_resolve, reject) => {
      // AbortSignal.timeout() is unref'd, so keep the event loop alive until it fires.
      const keepAlive = setTimeout(() => {}, 1000);
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(keepAlive);
        reject(init.signal?.reason);
      });
    });
  const { fetchFn } = recording(hang);
  const started = Date.now();
  const status = await createStatusService({
    config: config(),
    fetch: fetchFn,
    timeoutMs: 20,
  }).get();

  assert.ok(Date.now() - started < 1000);
  assert.deepEqual(status.sources, { arcane: false, jean: false, hermes: false });
});

test("the status is cached for 10 seconds", async () => {
  const { fetchFn, calls } = recording(healthyUpstreams);
  let clock = 1_000_000;
  const service = createStatusService({ config: config(), fetch: fetchFn, now: () => clock });

  await service.get();
  const firstRound = calls.length;
  clock += 9_999;
  await service.get();
  assert.equal(calls.length, firstRound);

  clock += 1;
  await service.get();
  assert.equal(calls.length, firstRound * 2);
});

test("concurrent requests share one upstream round", async () => {
  const { fetchFn, calls } = recording(healthyUpstreams);
  const service = createStatusService({ config: config(), fetch: fetchFn });

  await Promise.all([service.get(), service.get(), service.get()]);
  assert.equal(calls.length, 3);
});

test("the Arcane key is sent as X-Api-Key and never appears in the status", async () => {
  const { fetchFn, calls } = recording(healthyUpstreams);
  const status = await createStatusService({ config: config(), fetch: fetchFn }).get();

  const arcaneCalls = calls.filter((c) => c.url.startsWith("http://arcane.test"));
  assert.equal(arcaneCalls.length, 2);
  for (const call of arcaneCalls) {
    assert.equal(new Headers(call.init?.headers).get("x-api-key"), KEY);
  }
  assert.equal(JSON.stringify(status).includes(KEY), false);
});
