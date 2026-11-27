// SPDX-License-Identifier: GPL-3.0-or-later
//! Project mails (roles changed, invitations): texts from the legacy
//! dictionary (`project_mail_strings.json`), in the recipient's language,
//! English where a text is missing. Every inserted value is HTML-escaped.

use std::collections::HashMap;
use std::fmt::Write as _;
use std::sync::LazyLock;

use serde_json::Value;

use crate::auth::mail::{Mail, text_of};

static STRINGS: LazyLock<HashMap<String, HashMap<String, String>>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("project_mail_strings.json")).unwrap_or_default()
});

/// A dictionary text in `lang`, else English.
pub fn text(lang: &str, key: &str) -> String {
    STRINGS
        .get(lang)
        .and_then(|s| s.get(key))
        .or_else(|| STRINGS.get("en").and_then(|s| s.get(key)))
        .cloned()
        .unwrap_or_default()
}

#[must_use]
pub fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

/// The title of a project in `lang`, else English, else its id.
#[must_use]
pub fn project_name(title: &Value, lang: &str, id: &str) -> String {
    title
        .get(lang)
        .or_else(|| title.get("en"))
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(id)
        .to_owned()
}

/// `<base>/?project=<id>`, or empty without a base.
#[must_use]
pub fn project_url(base: Option<&str>, id: &str) -> String {
    base.map_or_else(String::new, |base| {
        let id: String = id
            .bytes()
            .map(|b| {
                if b.is_ascii_alphanumeric() || b == b'-' || b == b'_' {
                    (b as char).to_string()
                } else {
                    format!("%{b:02X}")
                }
            })
            .collect();
        format!("{base}/?project={id}")
    })
}

/// Roles one user gained and lost (`member`, `publisher`, `admin`, `contact`).
#[derive(Debug, Default, Clone)]
pub struct Diff {
    pub added: Vec<&'static str>,
    pub removed: Vec<&'static str>,
}

/// `✓ added: Admin, Publisher` and `✗ removed: Contact`, escaped.
fn diff_items(lang: &str, diff: &Diff) -> Vec<String> {
    let names = |roles: &[&str]| {
        roles
            .iter()
            .map(|r| escape(&text(lang, &format!("project_role_{r}"))))
            .collect::<Vec<_>>()
            .join(", ")
    };
    let mut out = Vec::new();
    if !diff.added.is_empty() {
        out.push(format!(
            "✓ {}: {}",
            escape(&text(lang, "role_added")),
            names(&diff.added)
        ));
    }
    if !diff.removed.is_empty() {
        out.push(format!(
            "✗ {}: {}",
            escape(&text(lang, "role_removed")),
            names(&diff.removed)
        ));
    }
    out
}

fn roles_mail_with(to: &str, lang: &str, name: &str, url: &str, list: &str) -> Mail {
    let html = text(lang, "project_roles_updated_mail_content")
        .replace("{{projectUrl}}", &escape(url))
        .replace("{{projectName}}", &escape(name))
        .replace("{{roleChangesList}}", list);
    let subject = text(lang, "project_roles_updated_mail_subject").replace("{{nameProject}}", name);
    Mail {
        to: to.to_owned(),
        subject,
        text: text_of(&html),
        html,
    }
}

/// The roles mail of one user (legacy `project_roles_updated_mail_*`).
#[must_use]
pub fn roles_mail(to: &str, lang: &str, name: &str, url: &str, diff: &Diff) -> Mail {
    let mut list = String::from("<ul>");
    for item in diff_items(lang, diff) {
        let _ = write!(list, "<li>{item}</li>");
    }
    list.push_str("</ul>");
    roles_mail_with(to, lang, name, url, &list)
}

/// The summary for the other admins: every user changed, with their roles.
#[must_use]
pub fn summary_mail(
    to: &str,
    lang: &str,
    name: &str,
    url: &str,
    changes: &[(String, Diff)],
) -> Mail {
    let mut list = String::from("<ul>");
    for (email, diff) in changes {
        let _ = write!(
            list,
            "<li>{}: {}</li>",
            escape(email),
            diff_items(lang, diff).join("; ")
        );
    }
    list.push_str("</ul>");
    roles_mail_with(to, lang, name, url, &list)
}
