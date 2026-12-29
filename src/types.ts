export type Container = {
  name: string;
  state: string;
  image: string;
  project: string | null;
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
  jean: { up: boolean };
  sources: { arcane: boolean; jean: boolean };
};
