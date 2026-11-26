# Dev stack

One command starts everything; one checks it; one stops it.

```sh
npm run stack:up     # build images, start, wait for health checks
npm run stack:smoke  # one line per check, ends with "smoke exit=<code>"
npm run stack:down   # stop and remove containers (volumes are kept)
```

Compose project `mapx-rs` (`docker/compose.yml`), always passed with `-p` so a
stray `COMPOSE_PROJECT_NAME` cannot redirect it. It never touches the legacy
stack (`*.mapx.localhost:8880`, compose project `mapx`).

## Hosts

The hosts resolve to 127.0.0.1 through `/etc/hosts`:

```
127.0.0.1 app.mapx.rs api.mapx.rs search.mapx.rs mail.mapx.rs traefik.mapx.rs
```

| URL                         | Service                              |
|-----------------------------|--------------------------------------|
| http://app.mapx.rs          | React app (nginx, SPA fallback)      |
| http://api.mapx.rs/health   | Rust API                             |
| http://search.mapx.rs       | Meilisearch                          |
| http://mail.mapx.rs         | Mailpit UI and API                   |
| http://traefik.mapx.rs      | Traefik dashboard                    |

Not routed through Traefik, published on 127.0.0.1 only:

| Port  | Service                                   |
|-------|-------------------------------------------|
| 5460  | PostgreSQL 18 + PostGIS 3 (decision-11)   |
| 8333  | SeaweedFS S3 gateway (decision-10)        |
| 1025  | Mailpit SMTP                              |

Bucket and key layout of the S3 store: [storage.md](storage.md).

Traefik uses a static file provider (`docker/traefik/dynamic.yml`); the Docker
socket is not mounted.

## Configuration

Every variable has a dev-only default in `docker/compose.yml`, so no env file is
needed. To override, copy `docker/.env.example` to `docker/.env` (gitignored)
and edit it. The defaults are not secrets: every port binds to 127.0.0.1.
Production credentials never go into this repository.

## Data

Named volumes `mapx-rs_db`, `mapx-rs_search`, `mapx-rs_s3` survive
`stack:down`. Removing them deletes local data:
`docker compose -p mapx-rs -f docker/compose.yml down -v`.

## Images

Third-party images are pinned to exact versions released at least two weeks
before adoption. `db`, `api` and `app` are built locally from `docker/*/Dockerfile`.
