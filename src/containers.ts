import type { Container } from "./types.js";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const firstString = (...values: unknown[]): string | null => {
  for (const value of values) {
    if (typeof value === "string" && value.trim() !== "") return value;
  }
  return null;
};

// `status` from Docker is free text such as "Up 2 hours" or "Exited (0) 3 days ago".
const normalizeState = (value: string | null): string => {
  if (value === null) return "unknown";
  const word = value.trim().toLowerCase().split(/\s+/)[0] ?? "unknown";
  return word === "up" ? "running" : word;
};

export function normalizeContainer(raw: unknown): Container {
  const item = isRecord(raw) ? raw : {};
  const labels = isRecord(item.labels) ? item.labels : isRecord(item.Labels) ? item.Labels : {};

  return {
    name: firstString(item.name, item.Name) ?? "unknown",
    state: normalizeState(firstString(item.state, item.State, item.status)),
    image: firstString(item.image, item.Image) ?? "",
    project: firstString(labels["com.docker.compose.project"]),
  };
}
