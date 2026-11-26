# SPDX-License-Identifier: GPL-3.0-or-later
FROM node:24.22.0-trixie-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY web/package.json web/
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY web web
# Basemap URLs baked into the build (docs/map.md); empty = /basemap/ of the app.
ARG VITE_MAPX_BASEMAP_URL=
ARG VITE_MAPX_GLYPHS_URL=
RUN VITE_MAPX_BASEMAP_URL="$VITE_MAPX_BASEMAP_URL" VITE_MAPX_GLYPHS_URL="$VITE_MAPX_GLYPHS_URL" npm run build -w web

FROM nginxinc/nginx-unprivileged:1.31.7-alpine-slim
COPY docker/app/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/web/dist /usr/share/nginx/html
EXPOSE 8080
