import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createStatusService } from "../src/status.js";

const publicDir = mkdtempSync(join(tmpdir(), "home-public-"));
writeFileSync(
  join(publicDir, "index.html"),
  '<!doctype html><title>home</title><script src="/app.js?v=__ASSET_VERSION__"></script>',
);
writeFileSync(join(publicDir, "app.js"), "console.log('app');");
writeFileSync(join(publicDir, "style.css"), "body{}");

const app = createApp({
  getStatus: async () => ({ ts: 1, sources: { arcane: false, jean: false } }),
  publicDir,
});

test("/healthz returns ok and is not cached", async () => {
  const res = await app.request("/healthz");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(res.headers.get("cache-control"), "no-store");
});

test("/api/status returns the status JSON and is not cached", async () => {
  const res = await app.request("/api/status");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(await res.json(), { ts: 1, sources: { arcane: false, jean: false } });
});

test("unknown API paths are JSON 404 and not cached", async () => {
  const res = await app.request("/api/nope");
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(await res.json(), { error: "not_found" });
});

test("whitelisted static files are served with their content type", async () => {
  const index = await app.request("/");
  assert.equal(index.status, 200);
  assert.match(index.headers.get("content-type") ?? "", /^text\/html/);
  assert.match(await index.text(), /<title>home<\/title>/);

  const script = await app.request("/app.js");
  assert.equal(script.status, 200);
  assert.match(script.headers.get("content-type") ?? "", /^text\/javascript/);
});

test("static files must be revalidated, so stale CSS is not served from a cache", async () => {
  for (const path of ["/", "/app.js", "/style.css"]) {
    const res = await app.request(path);
    assert.equal(res.headers.get("cache-control"), "no-cache", path);
  }
});

test("index.html gets a per-start asset version in place of the placeholder", async () => {
  const html = await (await app.request("/")).text();
  assert.match(html, /\/app\.js\?v=[0-9a-z]+"/);
  assert.equal(html.includes("__ASSET_VERSION__"), false);
});

test("files outside the whitelist are JSON 404", async () => {
  for (const path of ["/index.html", "/package.json", "/%2e%2e/package.json", "/nope"]) {
    const res = await app.request(path);
    assert.equal(res.status, 404, path);
    assert.deepEqual(await res.json(), { error: "not_found" }, path);
  }
});

test("status degrades to HTTP 200 when Arcane has no key and Jean is unreachable", async () => {
  const config = loadConfig({ ARCANE_KEY: "", JEAN_URL: "http://jean.test" });
  const service = createStatusService({
    config,
    fetch: async () => {
      throw new TypeError("fetch failed");
    },
  });
  const degraded = createApp({ getStatus: () => service.get(), publicDir });

  const res = await degraded.request("/api/status");
  assert.equal(res.status, 200);
  const body = (await res.json()) as { sources: unknown };
  assert.deepEqual(body.sources, { arcane: false, jean: false, hermes: false });
});
