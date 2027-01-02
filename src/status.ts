import { fetchArcane } from "./arcane.js";
import type { Config } from "./config.js";
import { readHostStats } from "./host.js";
import { fetchHermes } from "./hermes.js";
import { checkJean } from "./jean.js";
import { isNoise, toSandboxes } from "./sandbox.js";
import type { Status } from "./types.js";
import type { FetchLike } from "./util.js";

const UPSTREAM_TIMEOUT_MS = 2500;
const CACHE_TTL_MS = 10_000;

export type StatusServiceOptions = {
  config: Config;
  fetch?: FetchLike;
  now?: () => number;
  timeoutMs?: number;
};

export function createStatusService(options: StatusServiceOptions) {
  const { config } = options;
  const fetchFn: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? UPSTREAM_TIMEOUT_MS;

  // Never rejects: each upstream helper catches its own failures.
  const build = async (): Promise<Status> => {
    const [arcane, jean, hermes] = await Promise.all([
      fetchArcane({ url: config.arcaneUrl, key: config.arcaneKey, fetch: fetchFn, timeoutMs }),
      checkJean(config.jeanUrl, fetchFn, timeoutMs),
      config.hermesToken === null
        ? null
        : fetchHermes({
            url: config.hermesUrl,
            token: config.hermesToken,
            fetch: fetchFn,
            timeoutMs,
            now: now(),
          }),
    ]);

    const listed = (arcane.containers ?? []).map((item) => item.container);
    const runningFromList = listed.filter((c) => c.state === "running").length;
    const counts = arcane.info
      ? { running: arcane.info.running, stopped: arcane.info.stopped, total: arcane.info.total }
      : arcane.containers
        ? {
            running: runningFromList,
            stopped: listed.length - runningFromList,
            total: listed.length,
          }
        : { running: null, stopped: null, total: null };

    return {
      ts: now(),
      host: { ncpu: arcane.info?.ncpu ?? null, ...readHostStats(config.hostRoot) },
      counts,
      containers: listed.filter((c) => !isNoise(c.name)),
      sandboxes: arcane.containers === null ? null : toSandboxes(arcane.containers),
      jean: { up: jean.up },
      hermes: hermes?.hermes ?? null,
      sources: {
        arcane: arcane.containers !== null || arcane.info !== null,
        jean: jean.reached,
        hermes: hermes?.authenticated ?? false,
      },
    };
  };

  let cache: { at: number; status: Status } | null = null;
  let inflight: Promise<Status> | null = null;

  return {
    get(): Promise<Status> {
      if (cache && now() - cache.at < CACHE_TTL_MS) return Promise.resolve(cache.status);
      inflight ??= build()
        .then((status) => {
          cache = { at: now(), status };
          return status;
        })
        .finally(() => {
          inflight = null;
        });
      return inflight;
    },
  };
}
