# home

Read-only status dashboard for the `rocinante` host. It serves a mobile PWA and one JSON endpoint
(`/api/status`) that combines Arcane, Jean health, and host memory, load, and disk.
Auth is handled by the reverse proxy in front of the app, not by this app.

## Environment variables

Copy `.env_example` to `.env` to start from these values. Never commit `.env`.

| Name | Default | Notes |
|---|---|---|
| `PORT` | `8080` | Listen port. |
| `ARCANE_URL` | `http://arcane:3552` | No trailing slash. |
| `ARCANE_KEY` | *(unset)* | When unset or empty, Arcane counts as unavailable (`sources.arcane=false`). Never logged or returned. |
| `JEAN_URL` | `http://jean:3456` | No trailing slash. |
| `HOST_ROOT` | `/host` | Read-only bind mount of the host `/`. Used for `/proc/meminfo`, `/proc/loadavg`, and disk stats. |
| `MOCK` | *(unset)* | `1` serves `fixtures/status.json` from `/api/status`. For UI development only. |

## npm scripts

| Script | What it does |
|---|---|
| `npm run typecheck` | `tsc --noEmit` (strict). |
| `npm run build` | Typecheck, then bundle `src/server.ts` into `dist/server.js`. |
| `npm start` | `node dist/server.js`. |
| `npm test` | Bundle `test/*.test.ts` and run `node --test`. |

Development with a dummy key and the mock payload:

```sh
npm install
npm run build
MOCK=1 npm start
```

## Docker

```sh
docker build -t home:dev .
docker run --rm -p 8080:8080 -e ARCANE_KEY=x home:dev
```

For real host stats, also mount the host root read-only: `-v /:/host:ro`.
The image runs as the non-root user `app` (uid 10001) and listens on port 8080.

`compose.yaml` attaches the container to the external `proxy` network and mounts the host root read-only.
Create the network once, then start the app:

```sh
docker network create proxy
cp .env_example .env          # set ARCANE_KEY, then: chmod 600 .env
docker compose up -d --build
```

The app listens on `127.0.0.1:8088` on the host. Inside the proxy network it is `http://home:8080`.

## HTTP

| Path | Response |
|---|---|
| `GET /` | PWA shell (`public/index.html`). |
| `GET /api/status` | Status JSON, cached for 10 s. Each upstream has a 2.5 s timeout and never fails the request. |
| `GET /healthz` | `{"ok":true}` |
| other paths | `404 {"error":"not_found"}` |

`/api/*` and `/healthz` send `Cache-Control: no-store`.

## Notes

- Arcane container list items are mapped by `normalizeContainer` in `src/containers.ts`. The real item
  shape is not verified yet. `fixtures/containers.json` shows the expected shape.
