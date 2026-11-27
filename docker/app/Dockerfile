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
COPY docker/app/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/web/dist /usr/share/nginx/html
EXPOSE 8080
