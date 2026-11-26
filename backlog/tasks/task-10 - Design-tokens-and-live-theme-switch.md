---
id: TASK-10
title: Design tokens and live theme switch
status: Done
assignee:
  - '@claude'
created_date: '2026-11-26T13:19:08Z'
updated_date: '2026-11-26T15:14:13Z'
labels:
  - frontend
  - design
milestone: m-2
dependencies: []
references:
  - _design_ref
priority: high
ordinal: 10000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Legacy MapX lets users and projects pick colour themes (mx_themes, theme manager). Switching theme in legacy reloads map styles; MapX 2.0 must switch instantly without reloading the map. One token set must drive the components library, the map style colours and charts, so the UI grammar stays uniform (UI grammar over pixel parity; _design_ref/ inspires).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Tokens (colour, spacing, radius, typography, elevation) defined once as CSS variables and typed TS constants
- [x] #2 Light and dark themes ship; switching updates the UI in place without page or map reload
- [x] #3 Theme choice persists per browser and follows the system preference by default
- [x] #4 Contrast of text and interactive tokens meets WCAG 2.2 AA, checked by a unit test
- [x] #5 docs/design.md explains tokens and how a project theme will plug in
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Token source of truth in typed TS (web/src/theme/tokens.ts): colour, spacing, radius, typography, elevation for light and dark; CSS variables generated/kept in sync and checked by a test.
2. Palette inspired by _design_ref (colour, typography, themes boards), mapped onto shadcn semantic roles.
3. ThemeProvider: system preference by default, persisted choice in localStorage, applies via a data-theme attribute on <html> without reload; exposes current tokens for map style and charts (subscribe API).
4. WCAG 2.2 AA contrast unit test over all text/interactive token pairs in both themes.
5. Theme toggle in the shell; tests for persistence and in-place switch.
6. docs/design.md: tokens, usage, how a project theme plugs in.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Codex review (GPT-6.2-Astra, medium): no blocker, 4 major (translucent hover fill under 4.5:1; 50% focus ring 2.15:1; forced-colors lost focus/selection cues; wrong-theme flash before bundle), 3 minor (link variant used primary; shadcn vars removed; window access outside browser) — all fixed with tests (43ba9aa, 48840e2). Theme switch labels translated (937276c; only "Dark" had legacy text).
Gate on rebased branch: all ok incl. e2e and web locale chunks, gate exit=0.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Design tokens in web/src/theme/tokens.ts (colour incl. opaque hover/active states, map and chart colours, spacing, radius, typography, elevation) for light and dark; tokens.css generated from it (npm run tokens -w web), drift caught by a test, shadcn variable aliases kept. Theme controller + ThemeProvider/useTheme: light|dark|system, system by default, persisted (mapx:theme), follows OS live, switch sets data-theme/color-scheme only (no reload) and notifies subscribers with resolved tokens for the future map and charts; inline pre-paint script in index.html avoids a wrong-theme flash and is tested against the controller. Own WCAG contrast calc checks text 4.5:1 and non-text 3:1 pairs (buttons in all states, focus ring, inputs, charts, map labels) in both themes, and validates project overrides. Accessible translated toggle with forced-colors-safe cues. docs/design.md covers tokens, switching, contrast and project themes. Verified: gate exit=0. Follow-ups: runtime application of project overrides; self-hosted fonts; CSP hash for the boot script.
<!-- SECTION:FINAL_SUMMARY:END -->
