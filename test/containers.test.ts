import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { containerStatus, normalizeContainer } from "../src/containers.js";

const fixture = JSON.parse(
  readFileSync(new URL("../fixtures/containers.json", import.meta.url), "utf8"),
) as { data: unknown[] };

test("maps every item of the Arcane fixture", () => {
  assert.deepEqual(fixture.data.map(normalizeContainer), [
    { name: "jellyfin", state: "running", image: "jellyfin/jellyfin:10.10.3", project: "media" },
    {
      name: "paperless-ngx",
      state: "exited",
      image: "ghcr.io/paperless-ngx/paperless-ngx:2.14.7",
      project: "docs",
    },
    { name: "uptime-kuma", state: "restarting", image: "louislam/uptime-kuma:1", project: null },
    {
      name: "arcane",
      state: "running",
      image: "ghcr.io/getarcaneapp/arcane:latest",
      project: "infra",
    },
  ]);
});

test("accepts Docker-style capitalised keys", () => {
  assert.deepEqual(
    normalizeContainer({
      Name: "redis",
      State: "running",
      Image: "redis:7",
      Labels: { "com.docker.compose.project": "cache" },
    }),
    { name: "redis", state: "running", image: "redis:7", project: "cache" },
  );
});

test("containerStatus reads status or Status and defaults to empty", () => {
  assert.equal(containerStatus({ status: "Up 9 seconds" }), "Up 9 seconds");
  assert.equal(containerStatus({ Status: "Exited (0) 2 days ago" }), "Exited (0) 2 days ago");
  assert.equal(containerStatus({ name: "x" }), "");
  assert.equal(containerStatus(null), "");
});

test("takes the name from names[] with the leading slash removed", () => {
  assert.equal(normalizeContainer({ names: ["/jean"], state: "running" }).name, "jean");
  assert.equal(normalizeContainer({ names: ["/a", "/b"] }).name, "a");
});

test("name and Name win over names[]", () => {
  assert.equal(normalizeContainer({ name: "direct", names: ["/other"] }).name, "direct");
  assert.equal(normalizeContainer({ Name: "docker", names: ["/other"] }).name, "docker");
});

test("reads state from free-text status when state is absent", () => {
  assert.equal(normalizeContainer({ name: "a", status: "Up 2 hours" }).state, "running");
  assert.equal(normalizeContainer({ name: "b", status: "Exited (137) 1 hour ago" }).state, "exited");
});

test("uses safe defaults for missing or invalid fields", () => {
  assert.deepEqual(normalizeContainer({}), {
    name: "unknown",
    state: "unknown",
    image: "",
    project: null,
  });
  assert.deepEqual(normalizeContainer(null), {
    name: "unknown",
    state: "unknown",
    image: "",
    project: null,
  });
  assert.equal(normalizeContainer({ name: 42, state: "" }).name, "unknown");
});
