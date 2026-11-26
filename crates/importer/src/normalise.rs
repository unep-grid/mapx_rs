// SPDX-License-Identifier: GPL-3.0-or-later
//! Pure normalisation of legacy values into the MapX 2.0 shapes.
//!
//! Legacy JSON fields have several shapes (doc-2, finding 6). Each function
//! returns one canonical shape. Trivial forms (empty array for an empty
//! object, empty object for "no value") are converted; any other unexpected
//! value is kept under the `_legacy` key of the document, keyed by its path,
//! so nothing is lost and the anomaly is counted.

use serde_json::{Map, Value};

/// Languages of the legacy translation columns and i18n objects.
pub const LANGUAGES: [&str; 10] = ["en", "fr", "es", "ru", "zh", "de", "bn", "fa", "ps", "ar"];

/// Access groups of legacy `readers` / `editors` arrays, in canonical order.
pub const ACCESS_GROUPS: [&str; 5] = ["public", "members", "publishers", "admins", "self"];

/// Key under which unexpected legacy values are preserved.
pub const LEGACY_KEY: &str = "_legacy";

/// A legacy user reference: a JSON number or a decimal string, positive.
#[must_use]
pub fn user_ref(value: &Value) -> Option<i64> {
    let id = match value {
        Value::Number(n) => n.as_i64(),
        Value::String(s) => {
            let s = s.trim_matches(' ');
            if s.is_empty() || !s.bytes().all(|b| b.is_ascii_digit()) {
                None
            } else {
                s.parse().ok()
            }
        }
        _ => None,
    }?;
    (id > 0).then_some(id)
}

/// Legacy access list split into groups and user ids.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct Access {
    /// Known groups, deduplicated, in [`ACCESS_GROUPS`] order.
    pub groups: Vec<String>,
    /// User ids, deduplicated and sorted.
    pub user_ids: Vec<i64>,
    /// Elements that are neither a known group nor a user id.
    pub invalid: usize,
}

/// Split a legacy `readers` / `editors` array (mixed numbers and strings).
#[must_use]
pub fn access(value: Option<&Value>) -> Access {
    let mut out = Access::default();
    let items: &[Value] = match value {
        None | Some(Value::Null) => &[],
        Some(Value::Array(items)) => items,
        Some(_) => {
            out.invalid = 1;
            return out;
        }
    };
    let mut groups = [false; ACCESS_GROUPS.len()];
    for item in items {
        if let Some(i) = item
            .as_str()
            .and_then(|s| ACCESS_GROUPS.iter().position(|g| *g == s))
        {
            groups[i] = true;
        } else if let Some(id) = user_ref(item) {
            out.user_ids.push(id);
        } else {
            out.invalid += 1;
        }
    }
    out.groups = ACCESS_GROUPS
        .iter()
        .zip(groups)
        .filter(|(_, on)| *on)
        .map(|(g, _)| (*g).to_owned())
        .collect();
    out.user_ids.sort_unstable();
    out.user_ids.dedup();
    out
}

/// Project role, ordered from the least to the most privileged.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum ProjectRole {
    Member,
    Publisher,
    Admin,
}

impl ProjectRole {
    /// Name of the role in the `project_role` enum.
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Member => "member",
            Self::Publisher => "publisher",
            Self::Admin => "admin",
        }
    }
}

/// Project memberships derived from the legacy role arrays.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct Members {
    /// One entry per user with the highest role, sorted by user id.
    pub members: Vec<(i64, ProjectRole)>,
    /// Contact user ids, deduplicated and sorted.
    pub contacts: Vec<i64>,
    /// Elements that are not user ids.
    pub invalid: usize,
}

fn user_ids(value: Option<&Value>, invalid: &mut usize) -> Vec<i64> {
    match value {
        None | Some(Value::Null) => Vec::new(),
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|item| {
                let id = user_ref(item);
                if id.is_none() {
                    *invalid += 1;
                }
                id
            })
            .collect(),
        Some(_) => {
            *invalid += 1;
            Vec::new()
        }
    }
}

/// Merge legacy `admins`, `publishers`, `members` and `contacts` arrays.
#[must_use]
pub fn project_members(
    admins: Option<&Value>,
    publishers: Option<&Value>,
    members: Option<&Value>,
    contacts: Option<&Value>,
) -> Members {
    let mut out = Members::default();
    let mut roles: std::collections::BTreeMap<i64, ProjectRole> = std::collections::BTreeMap::new();
    for (list, role) in [
        (members, ProjectRole::Member),
        (publishers, ProjectRole::Publisher),
        (admins, ProjectRole::Admin),
    ] {
        for id in user_ids(list, &mut out.invalid) {
            let entry = roles.entry(id).or_insert(role);
            *entry = (*entry).max(role);
        }
    }
    out.members = roles.into_iter().collect();
    out.contacts = user_ids(contacts, &mut out.invalid);
    out.contacts.sort_unstable();
    out.contacts.dedup();
    out
}

/// An i18n object keeping only string values; the count of dropped entries.
#[must_use]
pub fn i18n(value: Option<&Value>) -> (Value, usize) {
    match value {
        None | Some(Value::Null) => (Value::Object(Map::new()), 0),
        Some(Value::Array(a)) if a.is_empty() => (Value::Object(Map::new()), 0),
        Some(Value::Object(map)) => {
            let kept: Map<String, Value> = map
                .iter()
                .filter(|(_, v)| v.is_string())
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect();
            let dropped = map.len() - kept.len();
            (Value::Object(kept), dropped)
        }
        Some(_) => (Value::Object(Map::new()), 1),
    }
}

/// A list of strings from a JSON array of strings; non-strings are counted.
#[must_use]
pub fn string_list(value: Option<&Value>) -> (Vec<String>, usize) {
    match value {
        None | Some(Value::Null) => (Vec::new(), 0),
        Some(Value::Array(items)) => {
            let list: Vec<String> = items
                .iter()
                .filter_map(|v| v.as_str().map(str::to_owned))
                .collect();
            let invalid = items.len() - list.len();
            (list, invalid)
        }
        Some(_) => (Vec::new(), 1),
    }
}

/// A normalised JSON document and what was changed.
#[derive(Debug, Clone, PartialEq)]
pub struct Normalised {
    /// The document in its canonical shape.
    pub value: Value,
    /// Fields converted from a trivial alternative shape.
    pub converted: usize,
    /// Unexpected values moved under [`LEGACY_KEY`].
    pub preserved: usize,
}

/// Outcome of one field rule.
enum Rule {
    Keep,
    Replace(Value),
    Remove,
    /// Move the value under `_legacy`; put the replacement, or remove if `None`.
    Preserve(Option<Value>),
}

struct Doc {
    root: Map<String, Value>,
    legacy: Map<String, Value>,
    converted: usize,
    preserved: usize,
}

impl Doc {
    fn new(value: Value) -> Self {
        let (root, preserved) = match value {
            Value::Object(map) => (map, 0),
            Value::Null => (Map::new(), 0),
            other => {
                let mut legacy = Map::new();
                legacy.insert(String::new(), other);
                let mut root = Map::new();
                root.insert(LEGACY_KEY.to_owned(), Value::Object(legacy));
                (root, 1)
            }
        };
        let legacy = match root.get(LEGACY_KEY) {
            Some(Value::Object(m)) => m.clone(),
            _ => Map::new(),
        };
        Self {
            root,
            legacy,
            converted: 0,
            preserved,
        }
    }

    /// Apply `rule` to the value at `path` (object keys), if present.
    fn apply(&mut self, path: &[&str], rule: impl Fn(&Value) -> Rule) {
        let Some((last, parents)) = path.split_last() else {
            return;
        };
        let mut node = &mut self.root;
        for key in parents {
            match node.get_mut(*key) {
                Some(Value::Object(child)) => node = child,
                _ => return,
            }
        }
        let Some(current) = node.get(*last) else {
            return;
        };
        match rule(current) {
            Rule::Keep => {}
            Rule::Replace(v) => {
                node.insert((*last).to_owned(), v);
                self.converted += 1;
            }
            Rule::Remove => {
                node.remove(*last);
                self.converted += 1;
            }
            Rule::Preserve(v) => {
                let old = match v {
                    Some(v) => node.insert((*last).to_owned(), v),
                    None => node.remove(*last),
                };
                if let Some(old) = old {
                    self.legacy.insert(path.join("."), old);
                }
                self.preserved += 1;
            }
        }
    }

    fn finish(mut self) -> Normalised {
        if self.legacy.is_empty() {
            self.root.remove(LEGACY_KEY);
        } else {
            self.root
                .insert(LEGACY_KEY.to_owned(), Value::Object(self.legacy));
        }
        Normalised {
            value: Value::Object(self.root),
            converted: self.converted,
            preserved: self.preserved,
        }
    }
}

fn empty_object() -> Value {
    Value::Object(Map::new())
}

/// Object field: `[]` becomes `{}`, any other non-object is preserved.
fn object_rule(v: &Value) -> Rule {
    match v {
        Value::Object(_) => Rule::Keep,
        Value::Array(a) if a.is_empty() => Rule::Replace(empty_object()),
        _ => Rule::Preserve(Some(empty_object())),
    }
}

/// String-list field: `"a"` becomes `["a"]`, `""` becomes `[]`.
fn list_rule(v: &Value) -> Rule {
    match v {
        Value::Array(items) if items.iter().all(Value::is_string) => Rule::Keep,
        Value::String(s) if s.is_empty() => Rule::Replace(Value::Array(Vec::new())),
        Value::String(s) => Rule::Replace(Value::Array(vec![Value::String(s.clone())])),
        Value::Array(items) => Rule::Preserve(Some(Value::Array(
            items.iter().filter(|i| i.is_string()).cloned().collect(),
        ))),
        _ => Rule::Preserve(Some(Value::Array(Vec::new()))),
    }
}

/// Optional string field: `{}` means no value; other non-strings preserved.
fn optional_string_rule(v: &Value) -> Rule {
    match v {
        Value::String(_) => Rule::Keep,
        Value::Object(m) if m.is_empty() => Rule::Remove,
        _ => Rule::Preserve(None),
    }
}

/// Boolean flag: `{}` (unknown) becomes `false`, the least privilege.
fn flag_rule(v: &Value) -> Rule {
    match v {
        Value::Bool(_) => Rule::Keep,
        Value::Object(m) if m.is_empty() => Rule::Replace(Value::Bool(false)),
        _ => Rule::Preserve(Some(Value::Bool(false))),
    }
}

/// Normalise `mx_views.data`.
#[must_use]
pub fn view_data(data: Value) -> Normalised {
    let mut doc = Doc::new(data);
    doc.apply(&["abstract"], object_rule);
    doc.apply(&["style"], object_rule);
    doc.apply(&["classes"], list_rule);
    doc.apply(&["collections"], list_rule);
    doc.apply(&["projects"], list_rule);
    doc.apply(&["source", "allowDownload"], flag_rule);
    doc.apply(&["attribute", "type"], optional_string_rule);
    doc.finish()
}

/// Normalise `mx_sources.data`.
#[must_use]
pub fn source_data(data: Value) -> Normalised {
    let mut doc = Doc::new(data);
    doc.apply(&["md5"], optional_string_rule);
    doc.finish()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn user_ref_accepts_numbers_and_digit_strings() {
        assert_eq!(user_ref(&json!(12)), Some(12));
        assert_eq!(user_ref(&json!("12")), Some(12));
        assert_eq!(user_ref(&json!(" 7 ")), Some(7));
        assert_eq!(user_ref(&json!("-3")), None);
        assert_eq!(user_ref(&json!(0)), None);
        assert_eq!(user_ref(&json!("self")), None);
        assert_eq!(user_ref(&json!(1.5)), None);
        assert_eq!(user_ref(&json!(null)), None);
    }

    #[test]
    fn access_splits_groups_and_users() {
        let a = access(Some(&json!([
            "self",
            "publishers",
            "12",
            3,
            "12",
            "bogus",
            "public"
        ])));
        assert_eq!(a.groups, vec!["public", "publishers", "self"]);
        assert_eq!(a.user_ids, vec![3, 12]);
        assert_eq!(a.invalid, 1);
    }

    #[test]
    fn access_handles_missing_and_wrong_types() {
        assert_eq!(access(None), Access::default());
        assert_eq!(access(Some(&json!(null))), Access::default());
        assert_eq!(access(Some(&json!("public"))).invalid, 1);
    }

    #[test]
    fn project_members_keep_highest_role() {
        let m = project_members(
            Some(&json!([1])),
            Some(&json!([1, "2"])),
            Some(&json!([1, 2, 3, "x"])),
            Some(&json!([2, 2, 9])),
        );
        assert_eq!(
            m.members,
            vec![
                (1, ProjectRole::Admin),
                (2, ProjectRole::Publisher),
                (3, ProjectRole::Member)
            ]
        );
        assert_eq!(m.contacts, vec![2, 9]);
        assert_eq!(m.invalid, 1);
    }

    #[test]
    fn i18n_keeps_strings_only() {
        assert_eq!(
            i18n(Some(&json!({"en": "a", "fr": 1}))),
            (json!({"en": "a"}), 1)
        );
        assert_eq!(i18n(Some(&json!([]))), (json!({}), 0));
        assert_eq!(i18n(None), (json!({}), 0));
        assert_eq!(i18n(Some(&json!("x"))), (json!({}), 1));
    }

    #[test]
    fn string_list_counts_non_strings() {
        assert_eq!(
            string_list(Some(&json!(["a", 1, "b"]))),
            (vec!["a".into(), "b".into()], 1)
        );
        assert_eq!(string_list(None), (Vec::new(), 0));
        assert_eq!(string_list(Some(&json!("a"))), (Vec::new(), 1));
    }

    #[test]
    fn view_data_converts_trivial_shapes() {
        let n = view_data(json!({
            "abstract": [],
            "style": [],
            "classes": "rsk",
            "collections": "",
            "projects": ["p1"],
            "source": {"allowDownload": {}},
            "attribute": {"type": {}},
            "title": {"en": "t"}
        }));
        assert_eq!(
            n.value,
            json!({
                "abstract": {},
                "style": {},
                "classes": ["rsk"],
                "collections": [],
                "projects": ["p1"],
                "source": {"allowDownload": false},
                "attribute": {},
                "title": {"en": "t"}
            })
        );
        assert_eq!(n.converted, 6);
        assert_eq!(n.preserved, 0);
    }

    #[test]
    fn view_data_keeps_canonical_shapes() {
        let input = json!({
            "abstract": {"en": "a"},
            "style": {"rules": []},
            "classes": ["a"],
            "source": {"allowDownload": true},
            "attribute": {"type": "number"}
        });
        let n = view_data(input.clone());
        assert_eq!(n.value, input);
        assert_eq!((n.converted, n.preserved), (0, 0));
    }

    #[test]
    fn view_data_preserves_unexpected_values() {
        let n = view_data(json!({
            "abstract": ["x"],
            "classes": [1, "a"],
            "attribute": {"type": 3}
        }));
        assert_eq!(
            n.value,
            json!({
                "abstract": {},
                "classes": ["a"],
                "attribute": {},
                "_legacy": {
                    "abstract": ["x"],
                    "classes": [1, "a"],
                    "attribute.type": 3
                }
            })
        );
        assert_eq!(n.preserved, 3);
    }

    #[test]
    fn view_data_is_idempotent() {
        let once = view_data(json!({"abstract": ["x"], "classes": "a", "attribute": {"type": 3}}));
        let twice = view_data(once.value.clone());
        assert_eq!(twice.value, once.value);
        assert_eq!((twice.converted, twice.preserved), (0, 0));
    }

    #[test]
    fn non_object_documents_are_preserved() {
        let n = view_data(json!([1]));
        assert_eq!(n.value, json!({"_legacy": {"": [1]}}));
        assert_eq!(n.preserved, 1);
        assert_eq!(view_data(json!(null)).value, json!({}));
    }

    #[test]
    fn source_data_md5_is_a_string_or_absent() {
        assert_eq!(source_data(json!({"md5": {}})).value, json!({}));
        assert_eq!(
            source_data(json!({"md5": "abc"})).value,
            json!({"md5": "abc"})
        );
        let n = source_data(json!({"md5": 5}));
        assert_eq!(n.value, json!({"_legacy": {"md5": 5}}));
    }
}
