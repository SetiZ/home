import { Hono, type Context, type MiddlewareHandler } from "hono";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export type AppOptions = {
  getStatus: () => Promise<unknown>;
  publicDir: string;
};

// Fixed whitelist: requests never map to arbitrary paths on disk.
const STATIC_FILES: Record<string, { file: string; type: string }> = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" },
  "/style.css": { file: "style.css", type: "text/css; charset=utf-8" },
  "/manifest.webmanifest": { file: "manifest.webmanifest", type: "application/manifest+json" },
  "/sw.js": { file: "sw.js", type: "text/javascript; charset=utf-8" },
  "/icon-192.png": { file: "icon-192.png", type: "image/png" },
  "/icon-512.png": { file: "icon-512.png", type: "image/png" },
};

const noStore: MiddlewareHandler = async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
};

const notFound = (c: Context) => c.json({ error: "not_found" }, 404);

export function createApp(options: AppOptions): Hono {
  const app = new Hono();

  app.use("/api/*", noStore);
  app.use("/healthz", noStore);

  app.get("/healthz", (c) => c.json({ ok: true }));
  app.get("/api/status", async (c) => c.json(await options.getStatus()));

  for (const [path, asset] of Object.entries(STATIC_FILES)) {
    app.get(path, async (c) => {
      try {
        const body = await readFile(join(options.publicDir, asset.file));
        return c.body(body, 200, { "Content-Type": asset.type, "Cache-Control": "no-cache" });
      } catch {
        return notFound(c);
      }
    });
  }

  app.notFound(notFound);
  return app;
}
