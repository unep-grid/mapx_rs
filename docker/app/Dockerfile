# SPDX-License-Identifier: GPL-3.0-or-later
FROM node:24.22.0-trixie-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY web/package.json web/
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY web web
# Map asset base baked into the build (docs/map.md, D-14); compose passes the API proxy; empty = https://api.mapx.org/s3.
ARG VITE_MAPX_ASSET_BASE_URL=
RUN VITE_MAPX_ASSET_BASE_URL="$VITE_MAPX_ASSET_BASE_URL" npm run build -w web

FROM nginxinc/nginx-unprivileged:1.31.7-alpine-slim
# Defaults match Docker Compose; Kubernetes overrides them via Deployment env.
ENV MAPX_API_UPSTREAM=http://api:3000 \
    MAPX_NGINX_RESOLVER=127.0.0.11 \
    NGINX_ENVSUBST_FILTER=^MAPX_
COPY docker/app/nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /src/web/dist /usr/share/nginx/html
EXPOSE 8080
