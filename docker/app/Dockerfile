# SPDX-License-Identifier: GPL-3.0-or-later
FROM node:24.22.0-trixie-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY web/package.json web/
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY web web
RUN npm run build -w web

FROM nginxinc/nginx-unprivileged:1.31.7-alpine-slim
COPY docker/app/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/web/dist /usr/share/nginx/html
EXPOSE 8080
