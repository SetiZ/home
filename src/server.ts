import { serve } from "@hono/node-server";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createStatusService } from "./status.js";

const config = loadConfig(process.env);
const publicDir = fileURLToPath(new URL("../public", import.meta.url));
const mockFile = fileURLToPath(new URL("../fixtures/status.json", import.meta.url));

const status = createStatusService({ config });
const getStatus = config.mock
  ? () => readFile(mockFile, "utf8").then((text): unknown => JSON.parse(text))
  : () => status.get();

const app = createApp({ getStatus, publicDir });

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`home listening on :${info.port}${config.mock ? " (MOCK)" : ""}`);
});
