import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app.js";
import type { Config } from "../src/config.js";
import { cronIsFailing, localDay, mapCron, mapPending, mapSessions, mapUsage } from "../src/hermes.js";
import { createStatusService } from "../src/status.js";
import type { FetchLike } from "../src/util.js";

const load = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8"));

// Matches the capture time of the fixtures: 1798561200 s = Dec 29 2026 16:20 UTC.
const NOW = 1_798_561_200_000;

const HERMES = "http://hermes.test:9120";
const TOKEN = "tok-test-7f3a9c";

const config = (overrides: Partial<Config> = {}): Config => ({
  port: 8080,
  arcaneUrl: "http://arcane.test",
  arcaneKey: null,
  jeanUrl: "http://jean.test",
  hermesUrl: HERMES,
  hermesToken: TOKEN,
  hostRoot: join(tmpdir(), "home-test-no-such-host-root"),
  mock: false,
  ...overrides,
});

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// Every upstream except Hermes is unreachable, so Arcane and Jean stay false.
const hermesOnly = (respond: (url: string, init?: RequestInit) => Promise<Response>) => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    if (!url.startsWith(HERMES)) throw new TypeError("fetch failed");
    calls.push({ url, init });
    return respond(url, init);
  };
  return { fetchFn, calls };
};

const happyHermes = async (url: string): Promise<Response> => {
  if (url.endsWith("/api/status")) return json({ version: "test", gateway_running: true });
  if (url.includes("/api/sessions")) return json(load("hermes-sessions.json"));
  if (url.includes("/api/cron/jobs")) return json(load("hermes-cron.json"));
  if (url.includes("/api/memory/pending")) return json(load("hermes-pending.json"));
  if (url.includes("/api/analytics/usage")) return json(load("hermes-usage.json"));
  return json({}, 404);
};

const rejectAuth = async (url: string): Promise<Response> =>
  url.endsWith("/api/status") ? json({ version: "test", gateway_running: true }) : json({ error: "bad token" }, 401);

test("cronIsFailing: enabled job with a bad status or error", () => {
  const job = (fields: Record<string, unknown>) => ({ enabled: true, ...fields });
  assert.equal(cronIsFailing(job({ last_status: "error" })), true);
  assert.equal(cronIsFailing(job({ last_status: "cancelled" })), true);
  assert.equal(cronIsFailing(job({ last_status: "ok", last_error: "timeout" })), true);
  assert.equal(cronIsFailing(job({ last_status: "success", last_delivery_error: "smtp 550" })), true);
});

test("cronIsFailing: healthy, empty, or disabled jobs are not failing", () => {
  const job = (fields: Record<string, unknown>) => ({ enabled: true, ...fields });
  assert.equal(cronIsFailing(job({ last_status: "ok", last_error: null })), false);
  assert.equal(cronIsFailing(job({ last_status: "success" })), false);
  assert.equal(cronIsFailing(job({ last_status: "running" })), false);
  assert.equal(cronIsFailing(job({ last_status: null })), false);
  assert.equal(cronIsFailing(job({ last_status: "" })), false);
  assert.equal(cronIsFailing(job({ last_status: "ok", last_error: "" })), false);
  assert.equal(cronIsFailing({ enabled: false, last_status: "error", last_error: "boom" }), false);
  assert.equal(cronIsFailing({ last_status: "error" }), false, "missing enabled counts as disabled");
});

test("mapSessions: last24h counts the 24 h boundary inclusively", () => {
  const sessions = mapSessions(load("hermes-sessions.json"), NOW);
  // in: 120 s, 3600 s, exactly 86400 s, 7200 s ago. out: 86401 s and 173200 s ago.
  assert.equal(sessions?.last24h, 4);
  assert.equal(sessions?.active, 1);
});

test("mapSessions: recent is the top 3 by last_active, with untitled fallback", () => {
  const sessions = mapSessions(load("hermes-sessions.json"), NOW);
  assert.deepEqual(
    sessions?.recent.map((s) => [s.title, s.is_active, s.last_active]),
    [
      ["Fix nginx config", true, 1_798_561_080_000],
      ["(untitled)", false, 1_798_557_600_000],
      ["(untitled)", false, 1_798_554_000_000],
    ],
  );
});

test("mapSessions: null when the sessions array is missing", () => {
  assert.equal(mapSessions({}, NOW), null);
  assert.equal(mapSessions(null, NOW), null);
});

test("mapCron: failing jobs first, then by name, with totals", () => {
  const cron = mapCron(load("hermes-cron.json"));
  assert.equal(cron?.total, 6);
  assert.equal(cron?.failing, 3);
  assert.deepEqual(
    cron?.items.map((j) => j.name),
    ["nightly-backup", "sync-notes", "weekly-report", "disabled-digest", "feed-refresh", "jobs-ok"],
  );
  assert.equal(cron?.items[0]?.last_status, "error");
});

test("mapCron: at most 10 items, failing count still exact", () => {
  const jobs = Array.from({ length: 12 }, (_, i) => ({
    name: `job-${String(i).padStart(2, "0")}`,
    enabled: true,
    last_status: "error",
  }));
  const cron = mapCron(jobs);
  assert.equal(cron?.total, 12);
  assert.equal(cron?.failing, 12);
  assert.equal(cron?.items.length, 10);
});

test("mapCron: null when the body is not an array", () => {
  assert.equal(mapCron({ jobs: [] }), null);
});

test("mapPending: counts approval items", () => {
  assert.equal(mapPending(load("hermes-pending.json")), 2);
  assert.equal(mapPending({ write_approval: true }), null);
});

test("mapUsage: today is the daily row for the server's local date", () => {
  const body = structuredClone(load("hermes-usage.json")) as { daily: { day: string }[] };
  const last = body.daily[body.daily.length - 1];
  if (last) last.day = localDay(NOW);
  const usage = mapUsage(body, NOW);
  assert.deepEqual(usage?.today, { cost_estimated: 1.87, input_tokens: 400000, output_tokens: 123000 });
});

test("mapUsage: today is null when no daily row matches", () => {
  const usage = mapUsage(load("hermes-usage.json"), NOW + 2 * 86_400_000);
  assert.equal(usage?.today, null);
});

test("mapUsage: totals map to the v2 field names", () => {
  const usage = mapUsage(load("hermes-usage.json"), NOW);
  assert.deepEqual(
    {
      days: usage?.days,
      tokens_in: usage?.tokens_in,
      tokens_out: usage?.tokens_out,
      cache_read: usage?.cache_read,
      reasoning: usage?.reasoning,
      cost_estimated: usage?.cost_estimated,
      cost_actual: usage?.cost_actual,
      api_calls: usage?.api_calls,
    },
    {
      days: 7,
      tokens_in: 1_200_000,
      tokens_out: 345_000,
      cache_read: 2_100_000,
      reasoning: 4_000,
      cost_estimated: 12.3456,
      cost_actual: 4.2,
      api_calls: 412,
    },
  );
});

test("mapUsage: by_model keeps the top 3 by estimated cost and drops zero cost", () => {
  const usage = mapUsage(load("hermes-usage.json"), NOW);
  assert.deepEqual(
    usage?.by_model.map((m) => [m.model, m.estimated_cost]),
    [
      ["claude-sonnet-4.5", 6.1],
      ["gpt-5", 3.2],
      ["claude-haiku-4.5", 2.05],
    ],
  );
});

test("mapUsage: null when totals are missing", () => {
  assert.equal(mapUsage({ daily: [] }, NOW), null);
});

test("localDay: formats the local date as YYYY-MM-DD", () => {
  assert.equal(localDay(new Date(2026, 11, 29, 12).getTime()), "2026-12-29");
  assert.equal(localDay(new Date(2027, 0, 5, 12).getTime()), "2027-01-05");
});

test("HERMES_TOKEN unset: no Hermes call, hermes null, sources.hermes false", async () => {
  const { fetchFn, calls } = hermesOnly(happyHermes);
  const status = await createStatusService({
    config: config({ hermesToken: null }),
    fetch: fetchFn,
    now: () => NOW,
  }).get();

  assert.equal(calls.length, 0);
  assert.equal(status.hermes, null);
  assert.equal(status.sources.hermes, false);
});

test("401 on authenticated calls: up stays true, lists null, sources.hermes false", async () => {
  const { fetchFn, calls } = hermesOnly(rejectAuth);
  const status = await createStatusService({ config: config(), fetch: fetchFn, now: () => NOW }).get();

  assert.deepEqual(status.hermes, {
    up: true,
    sessions: null,
    cron: null,
    pending: null,
    usage: null,
  });
  assert.equal(status.sources.hermes, false);

  const publicCall = calls.find((c) => c.url.endsWith("/api/status"));
  assert.equal(new Headers(publicCall?.init?.headers).get("authorization"), null);
  const authed = calls.filter((c) => !c.url.endsWith("/api/status"));
  assert.equal(authed.length, 4);
  for (const call of authed) {
    assert.equal(new Headers(call.init?.headers).get("authorization"), `Bearer ${TOKEN}`);
  }
});

test("authenticated calls map the fixtures and set sources.hermes true", async () => {
  const { fetchFn } = hermesOnly(happyHermes);
  const status = await createStatusService({ config: config(), fetch: fetchFn, now: () => NOW }).get();

  assert.equal(status.hermes?.up, true);
  assert.equal(status.hermes?.sessions?.last24h, 4);
  assert.equal(status.hermes?.cron?.failing, 3);
  assert.equal(status.hermes?.pending, 2);
  assert.equal(status.hermes?.usage?.days, 7);
  assert.equal(status.sources.hermes, true);
});

test("the token never appears in the /api/status response", async () => {
  const { fetchFn } = hermesOnly(happyHermes);
  const publicDir = mkdtempSync(join(tmpdir(), "home-hermes-public-"));
  const service = createStatusService({ config: config(), fetch: fetchFn, now: () => NOW });
  const app = createApp({ getStatus: () => service.get(), publicDir });

  const res = await app.request("/api/status");
  const text = await res.text();
  assert.equal(res.status, 200);
  assert.equal(text.includes(TOKEN), false);
  assert.equal(JSON.stringify([...res.headers.entries()]).includes(TOKEN), false);
});

test("an unreachable Hermes gives up false and sources.hermes false without throwing", async () => {
  const { fetchFn } = hermesOnly(async () => {
    throw new TypeError("fetch failed");
  });
  const status = await createStatusService({ config: config(), fetch: fetchFn, now: () => NOW }).get();

  assert.deepEqual(status.hermes, { up: false, sessions: null, cron: null, pending: null, usage: null });
  assert.equal(status.sources.hermes, false);
});

test("hung Hermes calls are cut off at the timeout and do not fail the request", async () => {
  const hang = (_url: string, init?: RequestInit): Promise<Response> =>
    new Promise((_resolve, reject) => {
      // AbortSignal.timeout() is unref'd, so keep the event loop alive until it fires.
      const keepAlive = setTimeout(() => {}, 1000);
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(keepAlive);
        reject(init.signal?.reason);
      });
    });
  const { fetchFn } = hermesOnly(hang);
  const started = Date.now();
  const status = await createStatusService({
    config: config(),
    fetch: fetchFn,
    now: () => NOW,
    timeoutMs: 20,
  }).get();

  assert.ok(Date.now() - started < 1000);
  assert.deepEqual(status.hermes, { up: false, sessions: null, cron: null, pending: null, usage: null });
  assert.equal(status.sources.hermes, false);
});
