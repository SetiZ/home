# home

Read-only status dashboard for the `rocinante` host. It serves a mobile PWA and one JSON endpoint
(`/api/status`) that combines Arcane, Jean health, and host memory, load, and disk.
Auth is handled by the reverse proxy in front of the app, not by this app.

## Environment variables

| Name | Default | Notes |
|---|---|---|
| `PORT` | `8080` | Listen port. |
| `ARCANE_URL` | `http://arcane:3552` | No trailing slash. |
| `ARCANE_KEY` | *(unset)* | When unset or empty, Arcane counts as unavailable (`sources.arcane=false`). Never logged or returned. |
| `JEAN_URL` | `http://jean:3456` | No trailing slash. |
| `HERMES_URL` | `http://hermes:9120` | No trailing slash. v2. |
| `HERMES_TOKEN` | *(unset)* | Bearer token for Hermes. When unset or empty, Hermes is not called and `hermes` is `null`. Never logged or returned. v2. |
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

The operator writes `compose.yaml`, which attaches the container to the external `proxy` network.
This repository does not contain `compose.yaml`.

## HTTP

| Path | Response |
|---|---|
| `GET /` | PWA shell (`public/index.html`). |
| `GET /api/status` | Status JSON, cached for 10 s. Each upstream has a 2.5 s timeout and never fails the request. |
| `GET /healthz` | `{"ok":true}` |
| other paths | `404 {"error":"not_found"}` |

`/api/*` and `/healthz` send `Cache-Control: no-store`.

## v2: Hermes agents and AI usage

Read-only. The dashboard calls Hermes on the `proxy` network and shows:

- **Agents**: Hermes up or down, active and recent sessions, cron jobs with failing count, and pending approvals.
- **AI usage · 7 days**: estimated and actual cost, tokens, cached tokens, today's estimated cost, and the top 3 models by cost.
- **Alerts**: Hermes unreachable or token rejected, and cron failing (up to 3 names). Pending approvals show in the Agents card, not in the alert bar.

Field mapping for Hermes lives only in `src/hermes.ts`.
Calls: `GET /api/status` (no auth) for `hermes.up`, then four bearer-authenticated calls for sessions, cron, pending approvals, and 7-day usage.
Each call has a 2.5 s timeout. A `401` or `403` gives `sources.hermes: false` with the lists set to `null`.
"Today" uses the container's local date. Set `TZ` if you need a different day boundary.

## v3: Pi sandboxes

The **Sandboxes** card lists `pi-sbx-*` containers from the existing Arcane container list. It has no new upstream calls and no new env vars.
The card is hidden when there are none. Running sandboxes sort first. Tapping a row opens Arcane.

- `sandboxes` in `/api/status`: `name`, `project` (parsed from the name), `state`, `status` (Arcane's status text), and `image`. It is `null` when Arcane is unavailable.
- `containers` no longer lists `pi-test-*` containers. Other containers and their fields are unchanged. `counts` still come from Arcane's numbers.
- Alerts: `Sandbox exited: <project>` for any sandbox not running, and `Sandbox up long: <project>` for "Up N hours" with N ≥ 2, or any "Up N days".

## Notes

- Arcane container list items are mapped by `normalizeContainer` in `src/containers.ts`. The real item
  shape is not verified yet. `fixtures/containers.json` shows the expected shape.
