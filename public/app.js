const REFRESH_MS = 30_000;
const TICK_MS = 1_000;
const STALE_MS = 90_000;
const ALERT_DISK_PCT = 85;
const ALERT_LOW_MEM_RATIO = 0.1;
const MAX_EXITED_NAMES = 3;
const MAX_CRON_NAMES = 3;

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

const money = (value) => `$${value.toFixed(2)}`;

const compactTokens = (n) => {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(n);
};

const relativeAgo = (ms) => {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
};

const LONG_UP = /^Up (\d+)\s+(hour|day)/i;

// "Up 2 hours" and anything in days count as long-running. "Up 1 hour" does not.
const isLongUp = (status) => {
  const match = LONG_UP.exec(status);
  if (!match) return false;
  return match[2].toLowerCase() === "day" || Number(match[1]) >= 2;
};

const shortImage = (image) => {
  const noDigest = image.split("@")[0];
  const colon = noDigest.lastIndexOf(":");
  return colon > noDigest.lastIndexOf("/") ? noDigest.slice(0, colon) : noDigest;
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

  const h = s.hermes;
  if (h !== null) {
    if (!h.up) alerts.push("Hermes unreachable");
    else if (!s.sources.hermes) alerts.push("Hermes token rejected");
    if (h.cron !== null && h.cron.failing > 0) {
      // Failing jobs sort first in cron.items, so the first `failing` entries are the failing ones.
      const names = h.cron.items.slice(0, Math.min(MAX_CRON_NAMES, h.cron.failing)).map((j) => j.name);
      alerts.push(`Cron failing: ${names.join(", ")}`);
    }
    if (h.pending !== null && h.pending > 0) alerts.push(`${h.pending} approvals waiting`);
  }

  const sandboxes = s.sandboxes ?? [];
  const exitedSandboxes = sandboxes.filter((sb) => sb.state !== "running").map((sb) => sb.project);
  if (exitedSandboxes.length > 0) {
    alerts.push(`Sandbox exited: ${exitedSandboxes.slice(0, MAX_EXITED_NAMES).join(", ")}`);
  }
  const longSandboxes = sandboxes.filter((sb) => isLongUp(sb.status)).map((sb) => sb.project);
  if (longSandboxes.length > 0) alerts.push(`Sandbox up long: ${longSandboxes.join(", ")}`);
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

const recentRow = (r) => {
  const item = document.createElement("li");
  const title = document.createElement("span");
  title.className = "recent-title";
  title.textContent = r.title;
  const when = document.createElement("span");
  when.className = "recent-time";
  when.textContent = relativeAgo(Date.now() - r.last_active);
  if (r.is_active) {
    const dot = document.createElement("span");
    dot.className = "dot ok small";
    dot.setAttribute("aria-label", "active");
    item.append(dot);
  }
  item.append(title, when);
  return item;
};

const renderAgents = (s) => {
  const h = s.hermes;
  const pill = $("hermes-pill");
  pill.className = h === null ? "pill" : h.up ? "pill up" : "pill down";
  pill.textContent = h === null ? "Not configured" : h.up ? "Up" : "Down";

  const message = $("hermes-msg");
  let text = "";
  if (h !== null && !h.up) text = "Hermes unreachable";
  else if (h !== null && !s.sources.hermes) text = "Hermes up — token rejected";
  message.textContent = text;
  message.hidden = text === "";

  const showBody = h !== null && h.up && s.sources.hermes;
  $("hermes-body").hidden = !showBody;
  if (!showBody) return;

  const { sessions, cron, pending } = h;
  $("hermes-sessions").textContent = sessions
    ? `${sessions.active} active · ${sessions.last24h} in 24 h`
    : "Sessions: —";
  $("hermes-cron").textContent = cron ? `Cron: ${cron.total} jobs · ${cron.failing} failing` : "Cron: —";
  $("hermes-cron").classList.toggle("bad", cron !== null && cron.failing > 0);
  $("hermes-pending").textContent = pending === null ? "Approvals: —" : `Approvals: ${pending}`;
  $("hermes-pending").classList.toggle("warn-text", pending !== null && pending > 0);
  $("hermes-recent").replaceChildren(...(sessions ? sessions.recent.map(recentRow) : []));
};

const modelRow = (m) => {
  const item = document.createElement("li");
  const name = document.createElement("span");
  name.className = "model-name";
  name.textContent = m.model;
  const cost = document.createElement("span");
  cost.className = "model-cost";
  cost.textContent = money(m.estimated_cost);
  item.append(name, cost);
  return item;
};

const renderUsage = (s) => {
  const u = s.hermes === null ? null : s.hermes.usage;
  $("usage-card").hidden = u === null;
  if (u === null) return;

  $("usage-cost").textContent = `${money(u.cost_estimated)} est.`;
  $("usage-actual").hidden = u.cost_actual <= 0;
  $("usage-actual").textContent = `${money(u.cost_actual)} actual`;
  $("usage-tokens").textContent =
    `${u.api_calls} calls · ${compactTokens(u.tokens_in)} in / ${compactTokens(u.tokens_out)} out · ${compactTokens(u.cache_read)} cached`;
  const empty = u.cost_estimated === 0 && u.api_calls === 0 && u.tokens_in === 0 && u.tokens_out === 0;
  $("usage-note").hidden = !empty;
  $("usage-today").hidden = u.today === null;
  if (u.today !== null) $("usage-today").textContent = `Today: ${money(u.today.cost_estimated)} est.`;
  $("usage-models").replaceChildren(...u.by_model.map(modelRow));
};

const sandboxRow = (sb) => {
  const link = document.createElement("a");
  link.href = URLS.arcane;
  link.target = "_blank";
  link.rel = "noopener";

  const dot = document.createElement("span");
  dot.className = `dot ${sb.state === "running" ? "ok" : "bad"}`;
  dot.setAttribute("aria-hidden", "true");

  const text = document.createElement("span");
  text.className = "text";
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = sb.project;
  const image = document.createElement("span");
  image.className = "image";
  image.textContent = shortImage(sb.image);
  text.append(name, image);

  const status = document.createElement("span");
  status.className = "status";
  status.textContent = sb.status;

  link.append(dot, text, status);
  const item = document.createElement("li");
  item.append(link);
  return item;
};

const renderSandboxes = (s) => {
  const sandboxes = s.sandboxes;
  $("sandbox-card").hidden = sandboxes === null || sandboxes.length === 0;
  if (sandboxes === null || sandboxes.length === 0) return;

  const running = sandboxes.filter((sb) => sb.state === "running").length;
  const pill = $("sandbox-pill");
  pill.className = running > 0 ? "pill up" : "pill";
  pill.textContent = `${running} running`;

  const rank = (sb) => (sb.state === "running" ? 0 : 1);
  const sorted = [...sandboxes].sort((a, b) => rank(a) - rank(b) || a.project.localeCompare(b.project));
  $("sandbox-list").replaceChildren(...sorted.map(sandboxRow));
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
  renderAgents(status);
  renderUsage(status);
  renderSandboxes(status);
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
