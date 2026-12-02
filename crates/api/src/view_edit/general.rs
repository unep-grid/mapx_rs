// SPDX-License-Identifier: GPL-3.0-or-later
//! The General section of a view as sent, checked (title, abstract, projects, groups, editors).

use std::collections::BTreeSet;

use serde_json::{Map, Value};

/// Legacy `validation.json`: `viewTitle` 1–300, `viewAbstract` up to 5000.
pub(crate) const TITLE_MAX: usize = 300;
pub(crate) const ABSTRACT_MAX: usize = 5000;
/// Legacy views are shown in many projects (153 in the light dump): a bound, not a rule.
const MAX_PROJECTS: usize = 5000;
const MAX_EDITORS: usize = 500;
pub(super) const READER_GROUPS: [&str; 5] = ["self", "public", "members", "publishers", "admins"];
pub(super) const EDITOR_GROUPS: [&str; 3] = ["self", "publishers", "admins"];

/// The General section as sent, checked.
#[derive(Debug, PartialEq)]
pub(crate) struct General {
    pub version_id: i64,
    pub title: Map<String, Value>,
    pub abstract_: Map<String, Value>,
    pub projects: Vec<String>,
    pub readers: Vec<String>,
    pub editor_groups: Vec<String>,
    pub editors: Vec<i64>,
}

/// A language tag as stored in legacy documents (`en`, `zh`, `pt-BR`).
fn tag_ok(tag: &str) -> bool {
    let mut parts = tag.split('-');
    let first = parts.next().unwrap_or("");
    (2..=3).contains(&first.len())
        && first.chars().all(|c| c.is_ascii_lowercase())
        && parts.all(|p| (1..=8).contains(&p.len()) && p.chars().all(|c| c.is_ascii_alphanumeric()))
}

/// Text by language, kept as written (blank entries too: legacy forms stored
/// one per language, and a document read unchanged saves back equal), each
/// at most `max` characters; `Err` on a bad tag, a non-string
/// or a text too long.
fn i18n(v: &Value, max: usize) -> Result<Map<String, Value>, &'static str> {
    let Some(obj) = v.as_object() else {
        return if v.is_null() {
            Ok(Map::new())
        } else {
            Err("bad_text")
        };
    };
    let mut out = Map::new();
    for (tag, text) in obj {
        let text = text.as_str().ok_or("bad_text")?;
        if !tag_ok(tag) {
            return Err("bad_language");
        }
        if text.chars().count() > max {
            return Err("too_long");
        }
        out.insert(tag.clone(), Value::String(text.to_owned()));
    }
    Ok(out)
}

/// A set of strings from `allowed`, in that order; `Err` on any other entry.
fn groups(v: &Value, allowed: &[&str]) -> Result<Vec<String>, &'static str> {
    let list = v.as_array().ok_or("bad_groups")?;
    let mut set = BTreeSet::new();
    for g in list {
        let g = g
            .as_str()
            .filter(|g| allowed.contains(g))
            .ok_or("bad_groups")?;
        set.insert(g);
    }
    Ok(allowed
        .iter()
        .filter(|g| set.contains(*g))
        .map(|g| (*g).to_owned())
        .collect())
}

/// An id sent as a decimal string or a number.
pub(super) fn id(v: &Value) -> Option<i64> {
    v.as_i64()
        .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
        .filter(|n| *n > 0)
}

pub(crate) fn validate(body: &Value) -> Result<General, &'static str> {
    let version_id = id(&body["versionId"]).ok_or("bad_version")?;
    let title = i18n(&body["title"], TITLE_MAX)?;
    if title
        .get("en")
        .and_then(Value::as_str)
        .is_none_or(|t| t.trim().is_empty())
    {
        return Err("title_required");
    }
    let abstract_ = i18n(&body["abstract"], ABSTRACT_MAX)?;
    let list = body["projects"].as_array().ok_or("bad_projects")?;
    // In the given order (the stored one), once each; refused at the bound.
    let mut projects: Vec<String> = Vec::new();
    let mut seen: BTreeSet<&str> = BTreeSet::new();
    for p in list {
        let p = p
            .as_str()
            .filter(|p| !p.is_empty() && p.len() <= 64)
            .ok_or("bad_projects")?;
        if seen.insert(p) {
            if seen.len() > MAX_PROJECTS {
                return Err("too_many");
            }
            projects.push(p.to_owned());
        }
    }
    if projects.len() > MAX_PROJECTS {
        return Err("too_many");
    }
    let list = body["editors"].as_array().ok_or("bad_editors")?;
    let mut editors = BTreeSet::new();
    for e in list {
        editors.insert(id(e).ok_or("bad_editors")?);
    }
    if editors.len() > MAX_EDITORS {
        return Err("too_many");
    }
    Ok(General {
        version_id,
        title,
        abstract_,
        projects,
        readers: groups(&body["readers"], &READER_GROUPS)?,
        editor_groups: groups(&body["editorGroups"], &EDITOR_GROUPS)?,
        editors: editors.into_iter().collect(),
    })
}

#[cfg(test)]
mod tests {
    use super::validate;
    use serde_json::json;

    fn body() -> serde_json::Value {
        json!({
            "versionId": "12",
            "title": { "en": " Lakes ", "fr": "", "pt-BR": "Lagos" },
            "abstract": { "en": "About lakes" },
            "projects": ["Q", "Q"],
            "readers": ["public", "self"],
            "editorGroups": ["publishers"],
            "editors": ["7", 3],
        })
    }

    #[test]
    fn a_general_section_keeps_texts_as_written() {
        let g = validate(&body()).expect("valid");
        assert_eq!(g.version_id, 12);
        // As written, blank entries too (a document read unchanged saves back equal).
        assert_eq!(
            serde_json::Value::Object(g.title),
            json!({ "en": " Lakes ", "fr": "", "pt-BR": "Lagos" })
        );
        assert_eq!(g.projects, ["Q"]);
        assert_eq!(g.readers, ["self", "public"]);
        assert_eq!(g.editors, [3, 7]);
    }

    #[test]
    fn a_broken_general_section_is_refused() {
        let cases = [
            ("versionId", json!("x"), "bad_version"),
            ("title", json!({ "fr": "Lacs" }), "title_required"),
            (
                "title",
                json!({ "en": "  ", "fr": "Lacs" }),
                "title_required",
            ),
            ("title", json!({ "en": "x".repeat(301) }), "too_long"),
            ("title", json!({ "EN!": "x", "en": "y" }), "bad_language"),
            ("abstract", json!({ "en": 3 }), "bad_text"),
            ("readers", json!(["everyone"]), "bad_groups"),
            ("editorGroups", json!(["members"]), "bad_groups"),
            ("editors", json!(["-1"]), "bad_editors"),
            ("projects", json!([""]), "bad_projects"),
        ];
        for (key, value, code) in cases {
            let mut b = body();
            b[key] = value;
            assert_eq!(validate(&b).err(), Some(code), "{key}");
        }
        let mut b = body();
        b["abstract"] = json!(null);
        assert!(validate(&b).is_ok(), "an abstract may be absent");
    }
}
