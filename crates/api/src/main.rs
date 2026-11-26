// SPDX-License-Identifier: GPL-3.0-or-later
//! MapX API server entry point.

use std::env::VarError;
use std::io::{Error, ErrorKind};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};

use tracing_subscriber::EnvFilter;

const DEFAULT_ADDR: SocketAddr = SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), 3000);

/// Listen address from `MAPX_API_ADDR`; the default applies only when unset.
fn listen_addr(var: Result<String, VarError>) -> std::io::Result<SocketAddr> {
    match var {
        Err(VarError::NotPresent) => Ok(DEFAULT_ADDR),
        Err(VarError::NotUnicode(_)) => Err(Error::new(
            ErrorKind::InvalidInput,
            "MAPX_API_ADDR is not valid Unicode",
        )),
        Ok(s) => s.parse().map_err(|e| {
            Error::new(
                ErrorKind::InvalidInput,
                format!("invalid MAPX_API_ADDR {s:?}: {e}"),
            )
        }),
    }
}

#[tokio::main]
async fn main() -> std::io::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();
    let listener =
        tokio::net::TcpListener::bind(listen_addr(std::env::var("MAPX_API_ADDR"))?).await?;
    let addr = listener.local_addr()?;
    tracing::info!(%addr, product = %mapx_core::product(), "listening");
    axum::serve(listener, mapx_api::router())
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::OsString;

    #[test]
    fn unset_addr_uses_default() {
        assert_eq!(
            listen_addr(Err(VarError::NotPresent)).expect("default"),
            DEFAULT_ADDR
        );
    }

    #[test]
    fn valid_addr_is_parsed() {
        let addr = listen_addr(Ok("0.0.0.0:8080".into())).expect("valid");
        assert_eq!(addr.port(), 8080);
    }

    #[test]
    fn malformed_addr_is_an_error() {
        let err = listen_addr(Ok("nope".into())).expect_err("malformed");
        assert_eq!(err.kind(), ErrorKind::InvalidInput);
    }

    #[test]
    fn non_unicode_addr_is_an_error() {
        let err = listen_addr(Err(VarError::NotUnicode(OsString::new()))).expect_err("non-unicode");
        assert_eq!(err.kind(), ErrorKind::InvalidInput);
    }
}
