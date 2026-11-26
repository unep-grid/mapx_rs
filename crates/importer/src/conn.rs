// SPDX-License-Identifier: GPL-3.0-or-later
//! Connection settings of the legacy and target databases.

use std::fmt;

use url::Url;

use crate::Error;

/// URL query options the importer and its `postgres_fdw` bridge both honour.
const URL_OPTIONS: [&str; 2] = ["sslmode", "sslrootcert"];

/// A parsed `postgres://` URL; the password is never shown by `Debug`.
#[derive(Clone)]
pub struct DbUrl {
    url: Url,
}

impl fmt::Debug for DbUrl {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("DbUrl")
            .field("host", &self.host())
            .field("port", &self.port())
            .field("database", &self.database())
            .finish_non_exhaustive()
    }
}

impl DbUrl {
    /// Parse a `postgres://` or `postgresql://` URL with a host and database.
    ///
    /// # Errors
    /// When the URL is malformed or lacks a host or database name.
    pub fn parse(s: &str) -> Result<Self, Error> {
        let url = Url::parse(s).map_err(|_| Error::Config("invalid database URL".into()))?;
        if !matches!(url.scheme(), "postgres" | "postgresql") {
            return Err(Error::Config("database URL must use postgres://".into()));
        }
        if let Some((name, _)) = url
            .query_pairs()
            .find(|(k, _)| !URL_OPTIONS.contains(&k.as_ref()))
        {
            return Err(Error::Config(format!(
                "database URL option {name:?} is not supported (allowed: sslmode, sslrootcert)"
            )));
        }
        let out = Self { url };
        if out.host().is_none() || out.database().is_none() {
            return Err(Error::Config(
                "database URL needs a host and a database name".into(),
            ));
        }
        Ok(out)
    }

    /// Host name, lower-cased.
    #[must_use]
    pub fn host(&self) -> Option<String> {
        self.url.host_str().map(str::to_ascii_lowercase)
    }

    /// Port, 5432 when absent.
    #[must_use]
    pub fn port(&self) -> u16 {
        self.url.port().unwrap_or(5432)
    }

    /// Database name.
    #[must_use]
    pub fn database(&self) -> Option<String> {
        let path = self.url.path().trim_start_matches('/');
        (!path.is_empty()).then(|| decode(path))
    }

    /// User name, percent-decoded.
    #[must_use]
    pub fn user(&self) -> String {
        decode(self.url.username())
    }

    /// Password, percent-decoded.
    #[must_use]
    pub fn password(&self) -> Option<String> {
        self.url.password().map(decode)
    }

    /// A URL query option (`sslmode`, `sslrootcert`).
    #[must_use]
    pub fn option(&self, name: &str) -> Option<String> {
        self.url
            .query_pairs()
            .find(|(k, _)| k == name)
            .map(|(_, v)| v.into_owned())
    }

    /// The URL for sqlx.
    #[must_use]
    pub fn as_str(&self) -> &str {
        self.url.as_str()
    }

    /// Same server (host and port), whatever the database.
    #[must_use]
    pub fn same_server(&self, other: &Self) -> bool {
        let local = |h: Option<String>| match h.as_deref() {
            Some("localhost" | "127.0.0.1" | "::1" | "[::1]") => Some("localhost".to_owned()),
            _ => h,
        };
        local(self.host()) == local(other.host()) && self.port() == other.port()
    }
}

/// Percent-decode a URL component (`+` stays a plus sign).
fn decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = |b: u8| char::from(b).to_digit(16);
        if bytes[i] == b'%'
            && let (Some(h), Some(l)) = (
                bytes.get(i + 1).copied().and_then(hex),
                bytes.get(i + 2).copied().and_then(hex),
            )
        {
            // Two hex digits always fit in a byte.
            out.push(u8::try_from(h * 16 + l).unwrap_or_default());
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// How the target server reaches the legacy database through `postgres_fdw`.
#[derive(Clone, PartialEq, Eq)]
pub struct FdwTarget {
    /// Host seen from the target server; `None` for the local socket.
    pub host: Option<String>,
    /// Port seen from the target server; `None` with the local socket.
    pub port: Option<u16>,
    /// Legacy database name.
    pub dbname: String,
    /// Legacy role.
    pub user: String,
    /// Legacy password, if any.
    pub password: Option<String>,
    /// libpq `sslmode` forwarded from the legacy URL.
    pub sslmode: Option<String>,
    /// libpq `sslrootcert` (a path on the target server) from the legacy URL.
    pub sslrootcert: Option<String>,
}

impl fmt::Debug for FdwTarget {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("FdwTarget")
            .field("host", &self.host)
            .field("port", &self.port)
            .field("dbname", &self.dbname)
            .finish_non_exhaustive()
    }
}

/// Check that the two URLs differ and plan the `postgres_fdw` connection.
///
/// When both databases live on the same server, the target server reaches the
/// legacy one through its local socket (the published host port is not
/// reachable from inside a container). `host` / `port` override that.
///
/// # Errors
/// When the legacy and target URLs point at the same database.
pub fn plan_fdw(
    legacy: &DbUrl,
    target: &DbUrl,
    host: Option<String>,
    port: Option<u16>,
) -> Result<FdwTarget, Error> {
    let dbname = legacy.database().unwrap_or_default();
    if legacy.same_server(target) && legacy.database() == target.database() {
        return Err(Error::Config(
            "legacy and target URLs point at the same database".into(),
        ));
    }
    let (host, port) = if host.is_some() || port.is_some() {
        (host, port)
    } else if legacy.same_server(target) {
        (None, None)
    } else {
        (legacy.host(), Some(legacy.port()))
    };
    Ok(FdwTarget {
        host,
        port,
        dbname,
        user: legacy.user(),
        password: legacy.password(),
        sslmode: legacy.option("sslmode"),
        sslrootcert: legacy.option("sslrootcert"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(s: &str) -> DbUrl {
        DbUrl::parse(s).expect("valid url")
    }

    #[test]
    fn parses_parts_and_decodes() {
        let u = url("postgres://us%40r:p%2Fw@DB.example:5460/my_db");
        assert_eq!(u.host().as_deref(), Some("db.example"));
        assert_eq!(u.port(), 5460);
        assert_eq!(u.database().as_deref(), Some("my_db"));
        assert_eq!(u.user(), "us@r");
        assert_eq!(u.password().as_deref(), Some("p/w"));
        assert_eq!(url("postgres://a%2Bb+c:x@h/d").user(), "a+b+c");
        assert_eq!(url("postgresql://h/d").port(), 5432);
    }

    #[test]
    fn tls_options_are_kept_and_others_rejected() {
        let u = url("postgres://u@h/d?sslmode=verify-full&sslrootcert=/etc/ca.pem");
        assert_eq!(u.option("sslmode").as_deref(), Some("verify-full"));
        let fdw = plan_fdw(&u, &url("postgres://u@other/t"), None, None).expect("plan");
        assert_eq!(fdw.sslmode.as_deref(), Some("verify-full"));
        assert_eq!(fdw.sslrootcert.as_deref(), Some("/etc/ca.pem"));
        let err = DbUrl::parse("postgres://u@h/d?options=-csecret").expect_err("rejected");
        assert!(!err.to_string().contains("secret"));
    }

    #[test]
    fn rejects_incomplete_urls() {
        assert!(DbUrl::parse("postgres://host").is_err());
        assert!(DbUrl::parse("mysql://h/d").is_err());
        assert!(DbUrl::parse("not a url").is_err());
    }

    #[test]
    fn debug_hides_password() {
        let s = format!("{:?}", url("postgres://u:secret@h/d"));
        assert!(!s.contains("secret"));
    }

    #[test]
    fn same_database_is_refused() {
        let a = url("postgres://u@localhost:5460/x");
        let b = url("postgres://u@127.0.0.1:5460/x");
        assert!(plan_fdw(&a, &b, None, None).is_err());
    }

    #[test]
    fn same_server_uses_local_socket() {
        let legacy = url("postgres://u:pw@127.0.0.1:5460/mapx_legacy");
        let target = url("postgres://u@localhost:5460/mapx");
        let fdw = plan_fdw(&legacy, &target, None, None).expect("plan");
        assert_eq!((fdw.host, fdw.port), (None, None));
        assert_eq!(fdw.dbname, "mapx_legacy");
        assert_eq!(fdw.user, "u");
        assert_eq!(fdw.password.as_deref(), Some("pw"));
    }

    #[test]
    fn other_server_uses_legacy_host_or_override() {
        let legacy = url("postgres://u@legacy.example:5433/l");
        let target = url("postgres://u@target.example/t");
        let fdw = plan_fdw(&legacy, &target, None, None).expect("plan");
        assert_eq!(fdw.host.as_deref(), Some("legacy.example"));
        assert_eq!(fdw.port, Some(5433));
        let fdw = plan_fdw(&legacy, &target, Some("db".into()), Some(5432)).expect("plan");
        assert_eq!(fdw.host.as_deref(), Some("db"));
        assert_eq!(fdw.port, Some(5432));
    }
}
