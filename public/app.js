const REFRESH_MS = 30_000;
const TICK_MS = 1_000;
const STALE_MS = 90_000;
const ALERT_DISK_PCT = 85;
const ALERT_LOW_MEM_RATIO = 0.1;
const MAX_EXITED_NAMES = 3;

const URLS = {
  arcane: "https://arcane.setiz.dev",
  jean: "https://jean.setiz.dev",
};

const $ = (id) => document.getElementById(id);

let status = null;
let fetchedAt = null;
let failed = false;

const GIB_KB = 1024 * 1024;
const GIB_BYTES = 1024 * 1024 * 1024;

const kbToGb = (kb) => (kb / GIB_KB).toFixed(1);
const bytesToGb = (bytes) => (bytes / GIB_BYTES).toFixed(1);
const clampPct = (value) => Math.min(100, Math.max(0, value));

const formatAge = (ms) => {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  return `${Math.floor(seconds / 3600)}h`;
};

const computeAlerts = (s) => {
  const alerts = [];
  if (!s.jean.up) alerts.push("Jean is down");
  if (!s.sources.arcane) alerts.push("Arcane unreachable");
  const { pct } = s.host.disk;
  if (pct !== null && pct >= ALERT_DISK_PCT) alerts.push(`Disk ${Math.round(pct)}%`);
  const { mem_avail_kb: avail, mem_total_kb: total } = s.host;
  if (avail !== null && total !== null && avail < total * ALERT_LOW_MEM_RATIO) {
    alerts.push("Low memory");
  }
  const exited = s.containers.filter((c) => c.state === "exited").map((c) => c.name);
  if (exited.length > 0) alerts.push(`Exited: ${exited.slice(0, MAX_EXITED_NAMES).join(", ")}`);
  return alerts;
};

const dotClassFor = (state) => {
  if (state === "running") return "ok";
  if (state === "restarting" || state === "paused") return "warn";
  if (state === "exited" || state === "dead" || state === "stopped") return "bad";
  return "grey";
};

const renderHost = (s) => {
  const { host, counts } = s;
  $("load").textContent = host.load1 === null ? "—" : host.load1.toFixed(2);

  const { mem_avail_kb: avail, mem_total_kb: total } = host;
  if (avail !== null && total !== null && total > 0) {
    $("ram-label").textContent = `${kbToGb(avail)} / ${kbToGb(total)} GB`;
    $("ram-bar").style.width = `${clampPct((avail / total) * 100)}%`;
    $("ram-bar").classList.toggle("warn", avail < total * ALERT_LOW_MEM_RATIO);
  } else {
    $("ram-label").textContent = "—";
    $("ram-bar").style.width = "0%";
  }

  const { used_bytes: used, size_bytes: size, pct } = host.disk;
  if (used !== null && size !== null && pct !== null) {
    $("disk-label").textContent = `${bytesToGb(used)} / ${bytesToGb(size)} GB · ${Math.round(pct)}%`;
    $("disk-bar").style.width = `${clampPct(pct)}%`;
    $("disk-bar").classList.toggle("warn", pct >= ALERT_DISK_PCT);
  } else {
    $("disk-label").textContent = "—";
    $("disk-bar").style.width = "0%";
  }

  const runningText = counts.running === null ? "—" : counts.running;
  const totalText = counts.total === null ? "—" : counts.total;
  $("counts").textContent = `${runningText} running / ${totalText} containers`;
};

const renderCoding = (s) => {
  const state = !s.sources.jean ? "unknown" : s.jean.up ? "up" : "down";
  const pill = $("jean-pill");
  pill.className = state === "unknown" ? "pill" : `pill ${state}`;
  pill.textContent = { up: "Up", down: "Stopped", unknown: "Unknown" }[state];

  const button = $("open-btn");
  if (state === "up") {
    button.href = URLS.jean;
    button.textContent = "Open Jean";
  } else {
    button.href = URLS.arcane;
    button.textContent = "Open Arcane";
  }
};

const containerRow = (c) => {
  const link = document.createElement("a");
  link.href = URLS.arcane;
  link.target = "_blank";
  link.rel = "noopener";

  const dot = document.createElement("span");
  dot.className = `dot ${dotClassFor(c.state)}`;
  dot.setAttribute("aria-hidden", "true");

  const text = document.createElement("span");
  text.className = "text";
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = c.name;
  const image = document.createElement("span");
  image.className = "image";
  image.textContent = c.image || "—";
  text.append(name, image);

  link.append(dot, text);
  const item = document.createElement("li");
  item.append(link);
  return item;
};

const renderContainers = (s) => {
  const list = $("containers");
  if (s.containers.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "No containers";
    list.replaceChildren(empty);
    return;
  }
  const rank = (c) => (c.state === "running" ? 1 : 0);
  const sorted = [...s.containers].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  list.replaceChildren(...sorted.map(containerRow));
};

const renderAlerts = (messages, calm = false) => {
  const items = messages.map((text) => {
    const item = document.createElement("li");
    if (calm) item.className = "ok";
    item.textContent = text;
    return item;
  });
  $("alerts").replaceChildren(...items);
};

const render = () => {
  $("stale").hidden = !failed;
  if (status === null) {
    renderAlerts([failed ? "No data yet" : "Loading…"]);
    return;
  }
  renderHost(status);
  renderCoding(status);
  renderContainers(status);
  const alerts = computeAlerts(status);
  renderAlerts(alerts.length > 0 ? alerts : ["Nothing needs you"], alerts.length === 0);
};

const isStale = () => failed || status === null || Date.now() - fetchedAt > STALE_MS;

const tick = () => {
  $("updated").textContent = fetchedAt === null ? "not updated yet" : `updated ${formatAge(Date.now() - fetchedAt)} ago`;

  let dotClass = "grey";
  if (!isStale()) {
    dotClass = status !== null && computeAlerts(status).length > 0 ? "warn" : "ok";
  }
  $("dot").className = `dot ${dotClass}`;
};

const load = async () => {
  try {
    const res = await fetch("/api/status", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    status = await res.json();
    fetchedAt = Date.now();
    failed = false;
  } catch {
    failed = true;
  }
  render();
  tick();
};

$("refresh").addEventListener("click", load);

load();
setInterval(load, REFRESH_MS);
setInterval(tick, TICK_MS);

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}
