import { readFileSync, statfsSync } from "node:fs";
import { join } from "node:path";
import type { Status } from "./types.js";

export type HostStats = Omit<Status["host"], "ncpu">;

const kbField = (text: string, key: string): number | null => {
  const match = new RegExp(`^${key}:\\s+(\\d+)\\s+kB`, "m").exec(text);
  return match?.[1] === undefined ? null : Number(match[1]);
};

export function parseMeminfo(text: string): { mem_total_kb: number | null; mem_avail_kb: number | null } {
  return {
    mem_total_kb: kbField(text, "MemTotal"),
    mem_avail_kb: kbField(text, "MemAvailable"),
  };
}

export function parseLoad1(text: string): number | null {
  const first = text.trim().split(/\s+/)[0];
  if (!first) return null;
  const value = Number(first);
  return Number.isFinite(value) ? value : null;
}

const readText = (path: string): string | null => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
};

const readDisk = (root: string): HostStats["disk"] => {
  try {
    const fs = statfsSync(root);
    const size = fs.blocks * fs.bsize;
    const used = (fs.blocks - fs.bfree) * fs.bsize;
    return {
      used_bytes: used,
      size_bytes: size,
      pct: size > 0 ? Math.round((used / size) * 1000) / 10 : null,
    };
  } catch {
    return { used_bytes: null, size_bytes: null, pct: null };
  }
};

export function readHostStats(root: string): HostStats {
  const meminfo = readText(join(root, "proc/meminfo"));
  const loadavg = readText(join(root, "proc/loadavg"));
  return {
    ...(meminfo === null
      ? { mem_total_kb: null, mem_avail_kb: null }
      : parseMeminfo(meminfo)),
    load1: loadavg === null ? null : parseLoad1(loadavg),
    disk: readDisk(root),
  };
}
