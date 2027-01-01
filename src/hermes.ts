import type { Hermes, HermesCronItem, HermesModelUsage, HermesSession } from "./types.js";
import { getJson, isRecord, type FetchLike } from "./util.js";

const DAY_MS = 86_400_000;
const OK_CRON_STATUSES = new Set(["ok", "success", "running"]);
const CRON_LIST_MAX = 10;
const RECENT_MAX = 3;
const TOP_MODELS_MAX = 3;

type Row = Record<string, unknown>;

const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const str = (value: unknown): string | null => (typeof value === "string" ? value : null);
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRecord) : []);

export function localDay(now: number): string {
  const d = new Date(now);
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function cronIsFailing(job: Row): boolean {
  if (job.enabled !== true) return false;
  const status = job.last_status;
  if (typeof status === "string" && status !== "" && !OK_CRON_STATUSES.has(status)) return true;
  return Boolean(job.last_error) || Boolean(job.last_delivery_error);
}

// last_active is epoch seconds upstream; output is epoch ms, like status.ts.
export function mapSessions(body: unknown, now: number): Hermes["sessions"] {
  if (!isRecord(body) || !Array.isArray(body.sessions)) return null;
  const sessions: HermesSession[] = rows(body.sessions).map((s) => ({
    title: str(s.title)?.trim() || "(untitled)",
    last_active: num(s.last_active) * 1000,
    is_active: s.is_active === true,
  }));
  const recent = [...sessions].sort((a, b) => b.last_active - a.last_active).slice(0, RECENT_MAX);
  return {
    last24h: sessions.filter((s) => now - s.last_active <= DAY_MS).length,
    active: sessions.filter((s) => s.is_active).length,
    recent,
  };
}

export function mapCron(body: unknown): Hermes["cron"] {
  if (!Array.isArray(body)) return null;
  const entries = rows(body).map((job) => ({
    failing: cronIsFailing(job),
    item: {
      name: str(job.name)?.trim() || "(unnamed)",
      enabled: job.enabled === true,
      last_status: str(job.last_status),
      last_run_at: str(job.last_run_at),
      next_run_at: str(job.next_run_at),
    } satisfies HermesCronItem,
  }));
  entries.sort((a, b) => Number(b.failing) - Number(a.failing) || a.item.name.localeCompare(b.item.name));
  return {
    total: entries.length,
    failing: entries.filter((e) => e.failing).length,
    items: entries.slice(0, CRON_LIST_MAX).map((e) => e.item),
  };
}

export function mapPending(body: unknown): number | null {
  if (!isRecord(body) || !Array.isArray(body.items)) return null;
  return body.items.length;
}

export type HermesSnapshot = { hermes: Hermes; authenticated: boolean };

export type FetchHermesOptions = {
  url: string;
  token: string;
  fetch: FetchLike;
  timeoutMs: number;
  now: number;
};

// Never rejects. A failed call gives null for its list; authenticated says whether any call got a body.
export async function fetchHermes(options: FetchHermesOptions): Promise<HermesSnapshot> {
  const { url, token, fetch: fetchFn, timeoutMs, now } = options;
  const headers = { Authorization: `Bearer ${token}` };
  const authed = (path: string): Promise<unknown> =>
    getJson(fetchFn, `${url}${path}`, timeoutMs, headers).catch(() => null);

  const [up, sessions, cron, pending, usage] = await Promise.all([
    getJson(fetchFn, `${url}/api/status`, timeoutMs).then(
      (body) => isRecord(body) && body.gateway_running === true,
      () => false,
    ),
    authed("/api/sessions?limit=100"),
    authed("/api/cron/jobs"),
    authed("/api/memory/pending"),
    authed("/api/analytics/usage?days=7"),
  ]);

  return {
    hermes: {
      up,
      sessions: mapSessions(sessions, now),
      cron: mapCron(cron),
      pending: mapPending(pending),
      usage: mapUsage(usage, now),
    },
    authenticated: [sessions, cron, pending, usage].some((body) => body !== null),
  };
}

export function mapUsage(body: unknown, now: number): Hermes["usage"] {
  if (!isRecord(body) || !isRecord(body.totals)) return null;
  const totals = body.totals;
  const day = localDay(now);
  const todayRow = rows(body.daily).find((r) => r.day === day);
  const byModel: HermesModelUsage[] = rows(body.by_model)
    .map((r) => ({
      model: str(r.model) ?? "(unknown)",
      estimated_cost: num(r.estimated_cost),
      input_tokens: num(r.input_tokens),
      output_tokens: num(r.output_tokens),
    }))
    .filter((m) => m.estimated_cost > 0)
    .sort((a, b) => b.estimated_cost - a.estimated_cost)
    .slice(0, TOP_MODELS_MAX);

  return {
    days: 7,
    tokens_in: num(totals.total_input),
    tokens_out: num(totals.total_output),
    cache_read: num(totals.total_cache_read),
    reasoning: num(totals.total_reasoning),
    cost_estimated: num(totals.total_estimated_cost),
    cost_actual: num(totals.total_actual_cost),
    api_calls: num(totals.total_api_calls),
    today: todayRow
      ? {
          cost_estimated: num(todayRow.estimated_cost),
          input_tokens: num(todayRow.input_tokens),
          output_tokens: num(todayRow.output_tokens),
        }
      : null,
    by_model: byModel,
  };
}
