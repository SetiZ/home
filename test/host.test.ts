import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseLoad1, parseMeminfo, readHostStats } from "../src/host.js";

const MEMINFO = `MemTotal:       16318068 kB
MemFree:         1024000 kB
MemAvailable:    9876543 kB
Buffers:          123456 kB
`;

test("parseMeminfo reads MemTotal and MemAvailable in kB", () => {
  assert.deepEqual(parseMeminfo(MEMINFO), { mem_total_kb: 16318068, mem_avail_kb: 9876543 });
});

test("parseMeminfo returns null for missing fields", () => {
  assert.deepEqual(parseMeminfo("MemFree: 1 kB\n"), { mem_total_kb: null, mem_avail_kb: null });
});

test("parseLoad1 reads the first loadavg field", () => {
  assert.equal(parseLoad1("0.52 0.58 0.59 1/345 1234\n"), 0.52);
  assert.equal(parseLoad1(""), null);
  assert.equal(parseLoad1("abc def"), null);
});

test("readHostStats reads proc files and disk under the root", () => {
  const root = mkdtempSync(join(tmpdir(), "home-host-"));
  mkdirSync(join(root, "proc"));
  writeFileSync(join(root, "proc/meminfo"), MEMINFO);
  writeFileSync(join(root, "proc/loadavg"), "1.25 0.9 0.8 2/400 999\n");

  const stats = readHostStats(root);
  assert.equal(stats.mem_total_kb, 16318068);
  assert.equal(stats.mem_avail_kb, 9876543);
  assert.equal(stats.load1, 1.25);
  assert.ok(stats.disk.size_bytes !== null && stats.disk.size_bytes > 0);
  assert.ok(stats.disk.pct !== null && stats.disk.pct >= 0 && stats.disk.pct <= 100);
});

test("readHostStats returns nulls when the root does not exist", () => {
  assert.deepEqual(readHostStats(join(tmpdir(), "home-missing-root-does-not-exist")), {
    mem_total_kb: null,
    mem_avail_kb: null,
    load1: null,
    disk: { used_bytes: null, size_bytes: null, pct: null },
  });
});
