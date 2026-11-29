# SPDX-License-Identifier: GPL-3.0-or-later
FROM rust:1.92.0-slim-trixie AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock clippy.toml ./
COPY crates ./crates
COPY migrations ./migrations
# Queries are checked against the committed cache, offline (docs/schema.md).
COPY .sqlx ./.sqlx
ENV SQLX_OFFLINE=true
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    cargo build --release --locked -p mapx-api \
 && cp target/release/mapx-api /mapx-api

FROM debian:trixie-20261104-slim
# CA roots: the asset proxy reads the MapX store over TLS.
# GDAL (ogrinfo, ogr2ogr): uploads (docs/uploads.md).
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates gdal-bin \
 && rm -rf /var/lib/apt/lists/*
RUN useradd --system --uid 10001 --no-create-home mapx \
 && mkdir -p /data/uploads && chown 10001 /data/uploads
COPY --from=build /mapx-api /usr/local/bin/mapx-api
USER 10001
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/mapx-api"]
