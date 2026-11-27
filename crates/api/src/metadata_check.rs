// SPDX-License-Identifier: GPL-3.0-or-later
//! Check of the source metadata of a public view (docs/views.md, "Badges"):
//! the tests legacy MapX ran before showing its "metadata issue" badge
//! (`metadata/validation.js`), with its limits (`settings/validation.json`).
//! A test lists its reasons; the metadata is valid when every test is, and a
//! test of keywords stays valid with invalid keywords, as in legacy.

use serde::Serialize;
use serde_json::Value;

/// One test with at least one reason (legacy dictionary keys).
#[derive(Debug, Serialize, PartialEq, Eq)]
pub(crate) struct Issue {
    pub test: &'static str,
    pub reasons: Vec<&'static str>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub(crate) struct Check {
    pub valid: bool,
    pub issues: Vec<Issue>,
}

struct Outcome {
    test: &'static str,
    valid: bool,
    reasons: Vec<&'static str>,
}

impl Outcome {
    /// Valid when it has no reason.
    fn of(test: &'static str, reasons: Vec<&'static str>) -> Self {
        Self {
            test,
            valid: reasons.is_empty(),
            reasons,
        }
    }
}

fn at<'a>(v: &'a Value, path: &[&str]) -> &'a Value {
    path.iter().fold(v, |v, k| &v[*k])
}

/// A string whose trimmed length (in characters) is within `min..=max`.
fn in_range(v: &Value, min: usize, max: usize) -> bool {
    v.as_str()
        .is_some_and(|s| !s.is_empty() && (min..=max).contains(&s.trim().chars().count()))
}

fn list(v: &Value) -> &[Value] {
    v.as_array().map_or(&[], Vec::as_slice)
}

/// Legacy `isEmail`: an RFC 5322 local part and dotted host labels.
fn is_email(v: &Value) -> bool {
    let Some((local, host)) = v.as_str().and_then(|s| s.split_once('@')) else {
        return false;
    };
    let local_ok = !local.is_empty()
        && local
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || ".!#$%&'*+/=?^_`{|}~-".contains(c));
    let label_ok = |l: &str| {
        (1..=63).contains(&l.len())
            && l.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
            && !l.starts_with('-')
            && !l.ends_with('-')
    };
    local_ok && host.split('.').all(label_ok)
}

/// Legacy `isUrl`: parsed by a WHATWG URL parser.
fn is_url(v: &Value) -> bool {
    v.as_str().is_some_and(|s| reqwest::Url::parse(s).is_ok())
}

/// Legacy `isDateString`: starts with `YYYY-MM-DD` (or `/`), a real date.
fn is_date(v: &Value) -> bool {
    let Some(s) = v.as_str() else { return false };
    let b = s.as_bytes();
    if b.len() < 10 || !matches!(b[4], b'-' | b'/') || !matches!(b[7], b'-' | b'/') {
        return false;
    }
    let num = |r: std::ops::Range<usize>| {
        s.get(r.clone())
            .filter(|d| d.bytes().all(|c| c.is_ascii_digit()))
            .and_then(|d| d.parse::<i32>().ok())
    };
    let (Some(year), Some(month), Some(day)) = (num(0..4), num(5..7), num(8..10)) else {
        return false;
    };
    let (Ok(month), Ok(day)) = (u8::try_from(month), u8::try_from(day)) else {
        return false;
    };
    time::Month::try_from(month).is_ok_and(|m| time::Date::from_calendar_date(year, m, day).is_ok())
}

fn keywords(test: &'static str, keys: &Value) -> Outcome {
    let keys = list(keys);
    let mut reasons = Vec::new();
    if keys.is_empty() {
        reasons.push("validate_meta_no_keyword");
    }
    if !keys.iter().all(|k| in_range(k, 1, 30)) {
        reasons.push("validate_meta_invalid_keyword");
    }
    Outcome {
        test,
        valid: !keys.is_empty(),
        reasons,
    }
}

/// One-reason test: `reason` unless `ok`.
fn single(test: &'static str, ok: bool, reason: &'static str) -> Outcome {
    Outcome::of(test, if ok { vec![] } else { vec![reason] })
}

/// A non-empty list whose items all pass `item`.
fn listed(
    test: &'static str,
    items: &Value,
    item: impl Fn(&Value) -> bool,
    none: &'static str,
    invalid: &'static str,
) -> Outcome {
    let items = list(items);
    let mut reasons = Vec::new();
    if items.is_empty() {
        reasons.push(none);
    }
    if !items.iter().all(item) {
        reasons.push(invalid);
    }
    Outcome::of(test, reasons)
}

fn tests_of(meta: &Value) -> Vec<Outcome> {
    let issuance = at(meta, &["temporal", "issuance"]);
    let mut dates = Vec::new();
    if !in_range(&issuance["periodicity"], 3, usize::MAX) {
        dates.push("validate_meta_invalid_issuance_periodicity");
    }
    if !is_date(&issuance["released_at"]) {
        dates.push("validate_meta_invalid_issuance_released_at");
    }
    if !is_date(&issuance["modified_at"]) {
        dates.push("validate_meta_invalid_issuance_modified_at");
    }
    vec![
        single(
            "validate_meta_abstract",
            in_range(at(meta, &["text", "abstract", "en"]), 1, 5000),
            "validate_meta_invalid_abstract",
        ),
        single(
            "validate_meta_title",
            in_range(at(meta, &["text", "title", "en"]), 1, 300),
            "validate_meta_invalid_title",
        ),
        keywords(
            "validate_meta_keyword",
            at(meta, &["text", "keywords", "keys"]),
        ),
        keywords(
            "validate_meta_keyword_m49",
            at(meta, &["text", "keywords", "keys_m49"]),
        ),
        listed(
            "validate_meta_contact",
            at(meta, &["contact", "contacts"]),
            |c| is_email(&c["email"]),
            "validate_meta_no_contact",
            "validate_meta_invalid_contact_email",
        ),
        Outcome::of("validate_meta_issuance", dates),
        listed(
            "validate_meta_source",
            at(meta, &["origin", "source", "urls"]),
            |u| is_url(&u["url"]),
            "validate_meta_no_source",
            "validate_meta_invalid_source",
        ),
        listed(
            "validate_meta_license",
            at(meta, &["license", "licenses"]),
            |l| in_range(&l["text"], 1, 5000) && in_range(&l["name"], 1, 5000),
            "validate_meta_no_license",
            "validate_meta_invalid_license",
        ),
    ]
}

/// The check of `meta` (the `meta` document of the view's source; `Null`
/// when the source or its metadata is missing: every test then fails), with
/// the attribute test when the view styles an attribute.
pub(crate) fn check(meta: &Value, attribute: Option<&str>) -> Check {
    let mut tests = Vec::new();
    if let Some(attr) = attribute {
        let desc = at(meta, &["text", "attributes", attr, "en"]);
        tests.push(single(
            "validate_meta_attribute",
            !attr.is_empty() && in_range(desc, 1, 5000),
            "validate_meta_invalid_attribute",
        ));
    }
    tests.extend(tests_of(meta));
    Check {
        valid: tests.iter().all(|t| t.valid),
        issues: tests
            .into_iter()
            .filter(|t| !t.reasons.is_empty())
            .map(|t| Issue {
                test: t.test,
                reasons: t.reasons,
            })
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn complete() -> Value {
        json!({
            "text": {
                "title": { "en": "Protected areas" },
                "abstract": { "en": "Areas" },
                "keywords": { "keys": ["nature"], "keys_m49": ["m49_world"] },
                "attributes": { "iucn": { "en": "IUCN category" } }
            },
            "contact": { "contacts": [{ "email": "data@unep.org" }] },
            "temporal": { "issuance": { "periodicity": "annually", "released_at": "2020-01-31", "modified_at": "2021/02/28T10:00" } },
            "origin": { "source": { "urls": [{ "url": "https://www.protectedplanet.net" }] } },
            "license": { "licenses": [{ "name": "CC-BY", "text": "Attribution" }] }
        })
    }

    #[test]
    fn complete_metadata_is_valid() {
        assert_eq!(
            check(&complete(), Some("iucn")),
            Check {
                valid: true,
                issues: vec![]
            }
        );
    }

    #[test]
    fn missing_metadata_fails_every_test() {
        let c = check(&Value::Null, Some("x"));
        assert!(!c.valid);
        assert_eq!(c.issues.len(), 9);
        assert_eq!(
            c.issues[0],
            Issue {
                test: "validate_meta_attribute",
                reasons: vec!["validate_meta_invalid_attribute"]
            }
        );
    }

    #[test]
    fn each_rule_names_its_reason() {
        let mut m = complete();
        m["text"]["title"]["en"] = json!("   ");
        m["contact"]["contacts"] = json!([{ "email": "not an email" }]);
        m["temporal"]["issuance"]["released_at"] = json!("2021-02-30");
        m["origin"]["source"]["urls"] = json!([{ "url": "no url" }]);
        m["license"]["licenses"] = json!([]);
        let c = check(&m, None);
        assert!(!c.valid);
        let got: Vec<(&str, Vec<&str>)> = c
            .issues
            .iter()
            .map(|i| (i.test, i.reasons.clone()))
            .collect();
        assert_eq!(
            got,
            vec![
                ("validate_meta_title", vec!["validate_meta_invalid_title"]),
                (
                    "validate_meta_contact",
                    vec!["validate_meta_invalid_contact_email"]
                ),
                (
                    "validate_meta_issuance",
                    vec!["validate_meta_invalid_issuance_released_at"]
                ),
                ("validate_meta_source", vec!["validate_meta_invalid_source"]),
                ("validate_meta_license", vec!["validate_meta_no_license"]),
            ]
        );
    }

    #[test]
    fn invalid_keywords_are_said_but_keep_the_metadata_valid() {
        let mut m = complete();
        m["text"]["keywords"]["keys"] = json!(["a keyword far longer than thirty characters"]);
        let c = check(&m, None);
        assert!(c.valid);
        assert_eq!(
            c.issues,
            vec![Issue {
                test: "validate_meta_keyword",
                reasons: vec!["validate_meta_invalid_keyword"]
            }]
        );
    }

    #[test]
    fn emails_and_dates_as_legacy() {
        assert!(is_email(&json!("a.b+c@x-y.org")));
        assert!(!is_email(&json!("a@-x.org")));
        assert!(!is_email(&json!("a@x..org")));
        assert!(is_date(&json!("2024-02-29")));
        assert!(!is_date(&json!("2023-02-29")));
        assert!(!is_date(&json!("24-02-29")));
    }
}
