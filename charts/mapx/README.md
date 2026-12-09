# MapX 2.0 Helm Chart (Demo / Staging)

Minimal Helm chart to deploy **MapX 2.0** (`mapx-api` + `mapx-app`) in Kubernetes with:
- **External PostgreSQL + PostGIS 3** (`mapx-api` runs SQLx migrations automatically on startup).
- **In-cluster Meilisearch, SeaweedFS (S3) and Mailpit** by default — each can be disabled (`enabled: false`) to point at an external service instead.
- **Traefik Ingress** (`ingress.className: traefik`). WebSockets (`/api/projects/*/sources/*/edit/ws`) and chunked uploads (`/api/projects/*/uploads`) are proxied through `app` on the same origin so session cookies stay first-party.

## Prerequisites

1. A PostgreSQL 16–18 database with the **PostGIS 3** extension enabled (e.g. `mapx_v2_staging` on your staging Postgres instance):
   ```sql
   CREATE DATABASE mapx_v2_staging;
   \c mapx_v2_staging
   CREATE EXTENSION IF NOT EXISTS postgis;
   ```
2. A Kubernetes Secret (recommended) holding the credentials, or inline values for a throwaway demo:
   ```sh
   kubectl -n mapx-v2-staging create secret generic mapx-secrets \
     --from-literal=database-url='postgres://USER:PASS@POSTGRES_HOST:5432/mapx_v2_staging' \
     --from-literal=auth-secret="$(openssl rand -hex 32)" \
     --from-literal=search-key="$(openssl rand -hex 24)" \
     --from-literal=s3-access-key='mapx-staging' \
     --from-literal=s3-secret-key="$(openssl rand -hex 24)"
   ```

## Example `values-staging.yaml`

```yaml
api:
  image:
    repository: ghcr.io/<org>/mapx-api
    tag: main
  env:
    cookieSecure: "1"
    projectDefault: "MX-3ZK-82N-DY8-WU2-IGF"
    rootIds: "[1]"

app:
  image:
    repository: ghcr.io/<org>/mapx-app
    tag: main

database:
  existingSecret: mapx-secrets

auth:
  existingSecret: mapx-secrets

search:
  enabled: true
  existingSecret: mapx-secrets

s3:
  enabled: true
  existingSecret: mapx-secrets

mail:
  # Keep Mailpit enabled for demo OTP codes, or set enabled: false + externalSmtpUrl.
  enabled: true

ingress:
  enabled: true
  className: traefik
  hosts:
    app: app.v2.staging.mapx.org
    mail: mail.v2.staging.mapx.org
  tls:
    - secretName: mapx-v2-staging-tls
      hosts:
        - app.v2.staging.mapx.org
        - mail.v2.staging.mapx.org
```

## Install / Upgrade

From a checkout of this repository:

```sh
helm upgrade --install mapx ./charts/mapx \
  -n mapx-v2-staging --create-namespace \
  -f values-staging.yaml
```

Or from the published OCI chart on GHCR (tagged releases):

```sh
helm upgrade --install mapx oci://ghcr.io/<org>/charts/mapx \
  --version 0.1.0 \
  -n mapx-v2-staging --create-namespace \
  -f values-staging.yaml
```

## Notes

- **Nginx DNS resolver**: `app.nginxResolver` defaults to `kube-dns.kube-system.svc.cluster.local`. Override it if your cluster uses a different CoreDNS Service name or IP.
- **Map assets**: the CI `mapx-app` image leaves `VITE_MAPX_ASSET_BASE_URL` empty, defaulting to `https://api.mapx.org/s3`.
- **Database seed**: for an empty staging DB without a legacy dump, you can load `docker/db/dev/seed.sql` into `mapx_v2_staging` after the first `mapx-api` boot (once migrations have run).
