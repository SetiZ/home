import { isRecord, type FetchLike } from "./util.js";

// reached: Jean answered with a JSON body. up: that answer is a healthy 2xx with ok === true.
export type JeanHealth = { reached: boolean; up: boolean };

export async function checkJean(url: string, fetchFn: FetchLike, timeoutMs: number): Promise<JeanHealth> {
  try {
    const res = await fetchFn(`${url}/healthz`, { signal: AbortSignal.timeout(timeoutMs) });
    const body: unknown = await res.json();
    return { reached: true, up: res.ok && isRecord(body) && body.ok === true };
  } catch {
    return { reached: false, up: false };
  }
}
