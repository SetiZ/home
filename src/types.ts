export type Container = {
  name: string;
  state: string;
  image: string;
  project: string | null;
};

export type ListedContainer = { container: Container; status: string };

export type Sandbox = {
  name: string;
  project: string;
  state: string;
  status: string;
  image: string;
};

export type HermesSession = { title: string; last_active: number; is_active: boolean };

export type HermesCronItem = {
  name: string;
  enabled: boolean;
  last_status: string | null;
  last_run_at: string | null;
  next_run_at: string | null;
};

export type HermesModelUsage = {
  model: string;
  estimated_cost: number;
  input_tokens: number;
  output_tokens: number;
};

export type Hermes = {
  up: boolean;
  sessions: { last24h: number; active: number; recent: HermesSession[] } | null;
  cron: { total: number; failing: number; items: HermesCronItem[] } | null;
  pending: number | null;
  usage: {
    days: 7;
    tokens_in: number;
    tokens_out: number;
    cache_read: number;
    reasoning: number;
    cost_estimated: number;
    cost_actual: number;
    api_calls: number;
    today: { cost_estimated: number; input_tokens: number; output_tokens: number } | null;
    by_model: HermesModelUsage[];
  } | null;
};

export type Status = {
  ts: number;
  host: {
    ncpu: number | null;
    mem_total_kb: number | null;
    mem_avail_kb: number | null;
    load1: number | null;
    disk: { used_bytes: number | null; size_bytes: number | null; pct: number | null };
  };
  counts: { running: number | null; stopped: number | null; total: number | null };
  containers: Container[];
  sandboxes: Sandbox[] | null;
  jean: { up: boolean };
  hermes: Hermes | null;
  sources: { arcane: boolean; jean: boolean; hermes: boolean };
};
