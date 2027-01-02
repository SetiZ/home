import { containerStatus, normalizeContainer } from "./containers.js";
import type { ListedContainer } from "./types.js";
import { getJson, isRecord, type FetchLike } from "./util.js";

export type ArcaneInfo = { ncpu: number; running: number; stopped: number; total: number };

// null means that call failed or returned an unexpected body.
export type ArcaneSnapshot = {
  containers: ListedContainer[] | null;
  info: ArcaneInfo | null;
};

export type ArcaneOptions = {
  url: string;
  key: string | null;
  fetch: FetchLike;
  timeoutMs: number;
};

const toNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const parseInfo = (body: unknown): ArcaneInfo | null => {
  const info = isRecord(body) && isRecord(body.data) ? body.data : body;
  if (!isRecord(info)) return null;
  const ncpu = toNumber(info.NCPU);
  const running = toNumber(info.ContainersRunning);
  const stopped = toNumber(info.ContainersStopped);
  const total = toNumber(info.Containers);
  if (ncpu === null || running === null || stopped === null || total === null) return null;
  return { ncpu, running, stopped, total };
};

const parseContainers = (body: unknown): ListedContainer[] | null => {
  if (!isRecord(body) || !Array.isArray(body.data)) return null;
  return body.data.map((raw) => ({ container: normalizeContainer(raw), status: containerStatus(raw) }));
};

export async function fetchArcane(options: ArcaneOptions): Promise<ArcaneSnapshot> {
  const { url, key, fetch: fetchFn, timeoutMs } = options;
  if (key === null) return { containers: null, info: null };

  const headers = { "X-Api-Key": key };
  const [containers, info] = await Promise.all([
    getJson(
      fetchFn,
      `${url}/api/agents/0/containers?limit=200&includeInternal=false&includeHidden=false`,
      timeoutMs,
      headers,
    )
      .then(parseContainers)
      .catch(() => null),
    getJson(fetchFn, `${url}/api/agents/0/system/docker/info`, timeoutMs, headers)
      .then(parseInfo)
      .catch(() => null),
  ]);
  return { containers, info };
}
