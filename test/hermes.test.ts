import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cronIsFailing, localDay, mapCron, mapPending, mapSessions, mapUsage } from "../src/hermes.js";

const load = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8"));

// Matches the capture time of the fixtures: 1798561200 s = Dec 29 2026 16:20 UTC.
const NOW = 1_798_561_200_000;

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
