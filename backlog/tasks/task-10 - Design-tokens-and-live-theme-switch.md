---
id: TASK-10
title: Design tokens and live theme switch
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-26T13:19:08Z'
updated_date: '2026-11-26T14:55:30Z'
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
- [ ] #1 Tokens (colour, spacing, radius, typography, elevation) defined once as CSS variables and typed TS constants
- [ ] #2 Light and dark themes ship; switching updates the UI in place without page or map reload
- [ ] #3 Theme choice persists per browser and follows the system preference by default
- [ ] #4 Contrast of text and interactive tokens meets WCAG 2.2 AA, checked by a unit test
- [ ] #5 docs/design.md explains tokens and how a project theme will plug in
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
