---
id: TASK-14
title: Views panel skeleton with fixture data
status: Done
assignee:
  - '@claude'
created_date: '2026-11-26T13:19:08Z'
updated_date: '2026-11-26T18:23:16Z'
labels:
  - frontend
milestone: m-2
dependencies:
  - TASK-13
  - TASK-12
ordinal: 14000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The views panel (catalog list, categories, toggling a view on the map) is the main entry to data in legacy MapX. Building its skeleton on fixture data now lets M4 plug in the real API without redesigning the panel.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Panel lists views from a typed fixture grouped by category, with search by title
- [x] #2 Toggling a view adds or removes a placeholder layer on the map
- [x] #3 The list stays smooth with 1000 views (virtualised), checked by a test
- [x] #4 Keyboard navigation and screen reader labels work, checked by axe and an e2e test
- [x] #5 Fixture type mirrors the view shape documented in docs/schema.md (TASK-7)
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Worktree + branch feat/task-14-views-panel.
2. Typed fixture (web/src/views/fixture.ts) mirroring the view shape of docs/schema.md (id, type, title/abstract i18n maps, category/collections, source ref, dates); generator for N views (deterministic seed) for 1000-view tests.
3. Views panel in the left panel: search by title (current language with fallback), grouped by category with collapsible group headers, view rows with a toggle.
4. Virtualised list (@tanstack/react-virtual, MIT) over a flattened header/row model; test that DOM rows stay bounded with 1000 views and filtering stays fast.
5. Toggling adds/removes a placeholder layer (GeoJSON point/polygon from the fixture bbox) via useMap(); state lives in a typed store, map side in one module.
6. A11y: listbox/treegrid pattern with roving focus, arrow keys/Home/End/Enter/Space, labelled search, live count; axe unit + e2e keyboard test.
7. Docs, Codex review, gate exit=0, ff-merge.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Coder agent: 4 commits. Codex review (gpt-6.2-astra, medium): 1 blocker (documented view JSON contract stricter than the importer; panel crashed on {} / non-string titles), 6 major (title fallback limited to UI languages; search inside collapsed groups; tree items without parent ownership under virtualisation; ArrowDown re-entry focus; layer id collision a / a-outline; weak e2e asserts), 3 minor (Bengali marks stripped by folding; clipped title only on hover; bigint ids as JS numbers) — all fixed (2 commits, fix commits squashed so each commit builds).
ARIA: flat role=tree, groups own their rendered leaves via aria-owns on role=group, aria-setsize/posinset/level, aria-multiselectable, roving tabindex, RTL-mirrored Left/Right.
docs/schema.md gained a View shape section (columns verified against migrations; data keys optional and unchecked) — worth a human look.
Gate: gate exit=0 incl. e2e.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Views panel in the left shell panel: views from a typed fixture (21 hand-written incl. Italian-only and RTL titles, plus a seeded generator, ?views=1000 in dev/e2e) decoded from untrusted rows (decode.ts mirrors importer view_data edge cases), grouped by first collection (else Other views), searchable by title in the current language with fallback to any language tag, Latin-only accent folding. Virtualised with @tanstack/react-virtual (MIT) as an accessible role=tree (groups own leaves, roving focus, Home/End, Left/Right collapse, Space/Enter toggle, polite result count, clipped titles in a tooltip on focus/hover). Toggling adds/removes placeholder GeoJSON fill+line layers (mx-view-src/fill/line:<id>), coloured from tokens and recoloured on theme switch without style reload. Tests: decoder, model, store, map layers (collisions, theme), panel with axe; e2e keyboard-only search→toggle→layer on map→off, both themes, 400 px sheet, 1000 views with bounded DOM, exact last position, filter budget and scroll frame-time percentiles. Verified: gate exit=0. Follow-ups: M4 swaps the fixture source for the API; review the View shape section in docs/schema.md.
<!-- SECTION:FINAL_SUMMARY:END -->
