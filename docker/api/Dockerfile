# SPDX-License-Identifier: GPL-3.0-or-later
FROM rust:1.92.0-slim-trixie AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock clippy.toml ./
COPY crates ./crates
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    cargo build --release --locked -p mapx-api \
 && cp target/release/mapx-api /mapx-api

FROM debian:trixie-20261104-slim
RUN useradd --system --uid 10001 --no-create-home mapx
COPY --from=build /mapx-api /usr/local/bin/mapx-api
USER 10001
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/mapx-api"]
