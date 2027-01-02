import type { ListedContainer, Sandbox } from "./types.js";

const SANDBOX_PREFIX = "pi-sbx-";
const NOISE_PREFIX = "pi-test-";
const HASH_SUFFIX = /-[0-9a-f]{6,12}$/;

export const isSandbox = (name: string): boolean => name.startsWith(SANDBOX_PREFIX);

export const isNoise = (name: string): boolean => name.startsWith(NOISE_PREFIX);

export function parseSandbox(name: string): string {
  if (!isSandbox(name)) return name;
  const project = name.slice(SANDBOX_PREFIX.length).replace(HASH_SUFFIX, "");
  return project === "" ? name : project;
}

export function toSandboxes(items: ListedContainer[]): Sandbox[] {
  return items
    .filter(({ container }) => isSandbox(container.name))
    .map(({ container, status }) => ({
      name: container.name,
      project: parseSandbox(container.name),
      state: container.state,
      status,
      image: container.image,
    }));
}
