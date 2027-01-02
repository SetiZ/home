import type { Container } from "./types.js";
import { isRecord } from "./util.js";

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

// Arcane list items carry names as ["/jean"], with a Docker-style leading slash.
const nameOf = (item: Record<string, unknown>): string | null => {
  const names = Array.isArray(item.names) ? item.names : [];
  const fromNames = firstString(...names)?.replace(/^\//, "") ?? "";
  return firstString(item.name, item.Name) ?? (fromNames || null);
};

// Arcane's human status string, e.g. "Up 9 seconds". Empty when absent.
export function containerStatus(raw: unknown): string {
  const item = isRecord(raw) ? raw : {};
  return firstString(item.status, item.Status) ?? "";
}

export function normalizeContainer(raw: unknown): Container {
  const item = isRecord(raw) ? raw : {};
  const labels = isRecord(item.labels) ? item.labels : isRecord(item.Labels) ? item.Labels : {};

  return {
    name: nameOf(item) ?? "unknown",
    state: normalizeState(firstString(item.state, item.State, item.status)),
    image: firstString(item.image, item.Image) ?? "",
    project: firstString(labels["com.docker.compose.project"]),
  };
}
