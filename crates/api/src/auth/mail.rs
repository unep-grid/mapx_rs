// SPDX-License-Identifier: GPL-3.0-or-later
//! Login code mail: the MapX dictionary text (`mail_strings.json`, from the
//! legacy dictionary data) in the user language, sent over SMTP.

use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};

use lettre::message::{Mailbox, MultiPart};
use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};
use serde::Deserialize;

/// Interface languages (docs/i18n.md); anything else falls back to English.
pub const LANGUAGES: [&str; 10] = ["en", "fr", "es", "ru", "zh", "ar", "de", "bn", "fa", "ps"];

#[derive(Debug, Deserialize)]
struct Strings {
    subject: String,
    html: String,
}

static STRINGS: LazyLock<HashMap<String, Strings>> =
    LazyLock::new(|| serde_json::from_str(include_str!("mail_strings.json")).unwrap_or_default());

/// A language of [`LANGUAGES`], or `en`.
#[must_use]
pub fn language(requested: Option<&str>) -> &'static str {
    requested
        .and_then(|r| LANGUAGES.iter().find(|l| **l == r))
        .copied()
        .unwrap_or("en")
}

/// A mail as composed: kept by the [`Mailer::Outbox`] for tests.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mail {
    pub to: String,
    pub subject: String,
    pub text: String,
    pub html: String,
}

/// The login code mail for `to` in `lang`.
#[must_use]
pub fn code_mail(to: &str, code: &str, lang: &str) -> Mail {
    let s = STRINGS.get(lang).or_else(|| STRINGS.get("en"));
    let (subject, html) = s.map_or(("MapX".to_owned(), "{{password}}".to_owned()), |s| {
        (s.subject.clone(), s.html.clone())
    });
    // The code is capitals, digits and dashes: safe to place in HTML as is.
    let html = html.replace("{{password}}", code);
    Mail {
        to: to.to_owned(),
        subject,
        text: text_of(&html),
        html,
    }
}

/// The mail proving a new address of an account (docs/auth.md, "Account"):
/// the code, what it is for, how long it lasts. English only for now (no
/// legacy text exists).
#[must_use]
pub fn email_change_mail(to: &str, code: &str, ttl: std::time::Duration) -> Mail {
    let minutes = ttl.as_secs() / 60;
    // The code is capitals, digits and dashes: safe to place in HTML as is.
    let html = format!(
        "<div style='max-width:400px;padding:20px'>Hello,<br><br>To use this address for your MapX account, enter this code:<hr><span style='font-family:monospace;'>{code}</span><hr>It is valid once, for {minutes} minutes.<br>Best regards,<br><br>Your MapX team.<br><br><span style='opacity:0.5;font-size:0.8em'>If you did not ask for this change, ignore this mail: your address is not used.</span></div>"
    );
    Mail {
        to: to.to_owned(),
        subject: "Confirm your new MapX address".to_owned(),
        text: text_of(&html),
        html,
    }
}

/// The notice to the old address of an account whose address changed.
/// English only for now.
#[must_use]
pub fn email_changed_notice(old: &str, new: &str) -> Mail {
    let new = escape(new);
    let html = format!(
        "<div style='max-width:400px;padding:20px'>Hello,<br><br>The address of your MapX account is now <b>{new}</b>; this address is no longer used, and the other sessions of the account were closed.<br><br>If you did not make this change, contact the MapX team.<br><br>Your MapX team.</div>"
    );
    Mail {
        to: old.to_owned(),
        subject: "Your MapX address changed".to_owned(),
        text: text_of(&html),
        html,
    }
}

/// An address placed in HTML: `<`, `>`, `&`, quotes escaped.
fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

/// Plain-text alternative of the dictionary HTML: line breaks and rules kept,
/// other tags dropped.
#[must_use]
pub fn text_of(html: &str) -> String {
    let mut out = String::new();
    let mut rest = html;
    while let Some(start) = rest.find('<') {
        out.push_str(&rest[..start]);
        let Some(end) = rest[start..].find('>') else {
            rest = "";
            break;
        };
        let tag = rest[start + 1..start + end]
            .trim_start_matches('/')
            .to_ascii_lowercase();
        if tag.starts_with("br") {
            out.push('\n');
        } else if tag.starts_with("hr") {
            out.push_str("\n\n");
        }
        rest = &rest[start + end + 1..];
    }
    out.push_str(rest);
    let lines: Vec<String> = out
        .lines()
        .map(|l| l.split_whitespace().collect::<Vec<_>>().join(" "))
        .collect();
    let mut text = lines.join("\n");
    while text.contains("\n\n\n") {
        text = text.replace("\n\n\n", "\n\n");
    }
    text.trim().to_owned()
}

/// Error sending a mail.
#[derive(Debug)]
pub enum MailError {
    Address,
    Build(lettre::error::Error),
    Send(lettre::transport::smtp::Error),
}

impl std::fmt::Display for MailError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Address => write!(f, "invalid mail address"),
            Self::Build(e) => write!(f, "mail build: {e}"),
            Self::Send(e) => write!(f, "mail send: {e}"),
        }
    }
}

impl std::error::Error for MailError {}

/// Where mails go: an SMTP server, or an in-memory outbox (tests).
#[derive(Clone)]
pub enum Mailer {
    Smtp {
        transport: Box<AsyncSmtpTransport<Tokio1Executor>>,
        from: Mailbox,
    },
    Outbox(Arc<Mutex<Vec<Mail>>>),
}

impl std::fmt::Debug for Mailer {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Smtp { from, .. } => f
                .debug_struct("Smtp")
                .field("from", &from.to_string())
                .finish_non_exhaustive(),
            Self::Outbox(_) => f.write_str("Outbox"),
        }
    }
}

impl Mailer {
    /// SMTP from a URL (`smtp://host:port`, `smtps://…`, `?tls=required`).
    ///
    /// # Errors
    /// [`MailError`] for an unusable URL or sender address.
    pub fn smtp(url: &str, from: &str) -> Result<Self, MailError> {
        let transport = AsyncSmtpTransport::<Tokio1Executor>::from_url(url)
            .map_err(MailError::Send)?
            .build()
            .into();
        let from = from.parse().map_err(|_| MailError::Address)?;
        Ok(Self::Smtp { transport, from })
    }

    /// An outbox and its shared list of mails.
    #[must_use]
    pub fn outbox() -> (Self, Arc<Mutex<Vec<Mail>>>) {
        let sent = Arc::new(Mutex::new(Vec::new()));
        (Self::Outbox(sent.clone()), sent)
    }

    /// Send `mail`.
    ///
    /// # Errors
    /// [`MailError`] when the mail cannot be built or the server refuses it.
    pub async fn send(&self, mail: Mail) -> Result<(), MailError> {
        match self {
            Self::Outbox(sent) => {
                sent.lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                    .push(mail);
                Ok(())
            }
            Self::Smtp { transport, from } => {
                let to: Mailbox = mail.to.parse().map_err(|_| MailError::Address)?;
                let message = Message::builder()
                    .from(from.clone())
                    .to(to)
                    .subject(mail.subject)
                    .multipart(MultiPart::alternative_plain_html(mail.text, mail.html))
                    .map_err(MailError::Build)?;
                transport
                    .send(message)
                    .await
                    .map(drop)
                    .map_err(MailError::Send)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_language_has_the_code_mail() {
        for l in LANGUAGES {
            let m = code_mail("a@x.org", "GBB-28E-KZ4-C18-KH0", l);
            assert!(!m.subject.is_empty(), "{l}");
            assert!(
                m.html.contains("GBB-28E-KZ4-C18-KH0") && !m.html.contains("{{password}}"),
                "{l}"
            );
            assert!(
                m.text.contains("GBB-28E-KZ4-C18-KH0") && !m.text.contains('<'),
                "{l}"
            );
        }
    }

    #[test]
    fn unknown_language_falls_back_to_english() {
        assert_eq!(language(Some("xx")), "en");
        assert_eq!(language(None), "en");
        assert_eq!(language(Some("fr")), "fr");
        assert_eq!(
            code_mail("a@x.org", "1", "xx"),
            code_mail("a@x.org", "1", "en")
        );
    }

    #[test]
    fn text_keeps_breaks_and_drops_tags() {
        assert_eq!(
            text_of("<div>Hello, <br><br>code: <hr> <span style='x'>1</span><hr>Bye</div>"),
            "Hello,\n\ncode:\n\n1\n\nBye"
        );
    }
}
