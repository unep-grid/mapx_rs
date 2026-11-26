---
id: TASK-12
title: i18n foundation and language switch
status: Done
assignee:
  - '@claude'
created_date: '2026-11-26T13:19:08Z'
updated_date: '2026-11-26T15:10:48Z'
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
- [x] #1 UI strings come from typed keys; a missing key fails typecheck or a test
- [x] #2 Language switch updates the UI in place and persists; fallback chain ends in English
- [x] #3 A script converts legacy dictionaries into per-language JSON bundles and reports missing translations as counts
- [x] #4 Right-to-left languages (Arabic) render with dir=rtl, checked by a test
- [x] #5 Only the active language bundle is loaded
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Codex review (GPT-6.2-Astra, medium): no blocker, 4 major (failed load cached and persisted; stale load won over later choice; unfiltered re-import dropped keys; same-file duplicate ids overwrote), 4 minor (prototype ids, legacy %s placeholders, lazy-load test too weak, CLI option parsing) — all fixed with tests (ea14075, 74aefb5).
Gate on rebased branch: all ok incl. web locale chunks and e2e, gate exit=0.
Legacy source dictionaries: 2279 keys; missing fr 587, es 817, zh 895, fa 1579, ps 1590, ru 1791, ar 1793, de 1857, bn 1875 (_built/ is complete via machine translation).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Typed i18n without new runtime deps in web/src/i18n: MessageKey from en.json (unknown keys fail typecheck), I18nProvider with persisted choice (mapx.language), chain saved -> browser -> en and key-level English fallback, latest-choice-wins switching, failed loads keep current language, html lang/dir (rtl for ar, fa, ps). English bundled eagerly as key source and fallback; other 9 languages are lazy chunks, enforced on the production build by scripts/i18n-chunks.mts (gate step "web locale chunks"). scripts/i18n-import.mts converts legacy dictionaries (data only) into per-language JSON, merges safely, normalises %s to {{n}}, reports missing and placeholder counts. Only keys the app uses are committed; docs/i18n.md documents pulling more. Verified: 15 import + 6 chunk + 12 i18n web tests, gate exit=0. Open: PLAN section 9 question on DB-editable translations remains; bundles are plain JSON so a DB/API source can produce the same shape.
<!-- SECTION:FINAL_SUMMARY:END -->
