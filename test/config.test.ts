import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";

test("defaults match the brief", () => {
  assert.deepEqual(loadConfig({}), {
    port: 8080,
    arcaneUrl: "http://arcane:3552",
    arcaneKey: null,
    jeanUrl: "http://jean:3456",
    hermesUrl: "http://hermes:9120",
    hermesToken: null,
    hostRoot: "/host",
    mock: false,
  });
});

test("empty or blank ARCANE_KEY counts as unset", () => {
  assert.equal(loadConfig({ ARCANE_KEY: "" }).arcaneKey, null);
  assert.equal(loadConfig({ ARCANE_KEY: "   " }).arcaneKey, null);
  assert.equal(loadConfig({ ARCANE_KEY: " abc " }).arcaneKey, "abc");
});

test("empty or blank HERMES_TOKEN counts as unset", () => {
  assert.equal(loadConfig({ HERMES_TOKEN: "" }).hermesToken, null);
  assert.equal(loadConfig({ HERMES_TOKEN: "   " }).hermesToken, null);
  assert.equal(loadConfig({ HERMES_TOKEN: " tok " }).hermesToken, "tok");
});

test("URLs lose trailing slashes and MOCK only enables on 1", () => {
  const config = loadConfig({
    ARCANE_URL: "http://arcane.test:3552///",
    JEAN_URL: "http://jean.test/",
    HERMES_URL: "http://hermes.test:9120/",
    MOCK: "true",
  });
  assert.equal(config.arcaneUrl, "http://arcane.test:3552");
  assert.equal(config.jeanUrl, "http://jean.test");
  assert.equal(config.hermesUrl, "http://hermes.test:9120");
  assert.equal(config.mock, false);
  assert.equal(loadConfig({ MOCK: "1" }).mock, true);
});

test("invalid PORT is rejected", () => {
  assert.throws(() => loadConfig({ PORT: "abc" }), /PORT/);
  assert.throws(() => loadConfig({ PORT: "70000" }), /PORT/);
  assert.equal(loadConfig({ PORT: "3000" }).port, 3000);
});
