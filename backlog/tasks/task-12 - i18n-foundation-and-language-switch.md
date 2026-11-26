---
id: TASK-12
title: i18n foundation and language switch
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-26T13:19:08Z'
updated_date: '2026-11-26T14:55:31Z'
labels:
  - frontend
  - i18n
milestone: m-2
dependencies: []
ordinal: 12000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
MapX serves users in 192 countries; legacy keeps translations in mx_dict_translate (10 languages) and dictionaries. MapX 2.0 needs typed translation keys, a language switch, and a fallback chain, starting from the legacy dictionaries (data reuse is allowed, code is not). Whether translations stay editable in the DB is an open question in PLAN section 9; this task ships static bundles and keeps that door open.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 UI strings come from typed keys; a missing key fails typecheck or a test
- [ ] #2 Language switch updates the UI in place and persists; fallback chain ends in English
- [ ] #3 A script converts legacy dictionaries into per-language JSON bundles and reports missing translations as counts
- [ ] #4 Right-to-left languages (Arabic) render with dir=rtl, checked by a test
- [ ] #5 Only the active language bundle is loaded
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Choose a small i18n approach (own typed module or a vetted library); record as decision if a dependency is added.
2. Script scripts/i18n-import.mts: convert legacy dictionaries (_mapx dict) into web/src/i18n/locales/<lang>.json, report missing translation counts per language.
3. Typed keys derived from the English bundle; t() rejects unknown keys at typecheck.
4. I18nProvider: language switch in place, persisted, fallback chain lang -> en; html lang and dir (rtl for ar, fa, ps).
5. Lazy-load only the active bundle (dynamic import per language), tested.
6. Tests: missing key, fallback, rtl dir, persistence, lazy loading.
<!-- SECTION:PLAN:END -->
