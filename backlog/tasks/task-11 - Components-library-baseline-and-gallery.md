---
id: TASK-11
title: Components library baseline and gallery
status: Done
assignee:
  - '@claude'
created_date: '2026-11-26T13:19:08Z'
updated_date: '2026-11-26T17:14:07Z'
labels:
  - frontend
  - design
milestone: m-2
dependencies:
  - TASK-10
priority: high
ordinal: 11000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Every screen of MapX 2.0 composes the same components (decision-2, shadcn/ui on Radix + Tailwind). Before screens are built, the base set must exist, follow the tokens, and be inspectable in one place so reviewers and the team can judge the grammar without running a feature.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Base components available: button, icon button, input, select, checkbox, switch, tabs, dialog, popover, tooltip, toast, menu, panel, badge, slider
- [x] #2 A gallery route shows every component in every state in both themes
- [x] #3 Each component has a unit test and an automated accessibility check (axe) with no violations
- [x] #4 Components use tokens only: a lint or test fails on hard-coded colours in components
- [x] #5 shadcn-derived files keep MIT headers and provenance; notices check passes
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Worktree + branch feat/task-11-components.
2. shadcn/ui (new-york) components on radix-ui 1.8.1 in web/src/components/ui/, MIT header + provenance line each: button (exists), icon-button (button size icon + required aria-label), input, select, checkbox, switch, tabs, dialog, popover, tooltip, toast (Radix Toast, no new runtime dep), dropdown-menu (menu), badge, slider. Panel is MapX-own (GPL) in web/src/components/panel.tsx.
3. Tokens only: unit test scans components for hex/rgb/hsl/oklch literals, named colours and Tailwind palette classes (bg-red-500, text-white...) and alpha blends; fails on any.
4. Unit tests per component (testing-library) + axe-core in jsdom (dev dep, MPL-2.0): no violations.
5. Gallery at /gallery (lazy chunk, no router dependency): every component in every state (default, hover/focus forced via data attrs where possible, disabled, invalid, checked, open), rendered side by side in a light and a dark scope; theme switch on page.
6. E2E: gallery in both themes, @axe-core/playwright with colour-contrast, screenshot.
7. Notices check passes (npm licences step); docs/design.md components section.
8. Codex review, fix, gate exit=0, ff-merge.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Coder agent: 27 commits. Codex review (gpt-6.2-astra, medium): 8 major (unnamed slider thumb; no Radix DirectionProvider for RTL; switch thumb in forced-colors; dialog without height cap; colour detector gaps for paint attrs/style objects/arbitrary props/CSS; missing gallery states and weak inventory check; select axe rule disabled page-wide; toast e2e theme/locator), 3 minor (data-force-state leaking outside gallery; shadcn aliases not redeclared in nested themes; per-tooltip provider) — all fixed with tests (12 commits).
Deviations: menu non-modal by default (modal Radix menu trips aria-hidden-focus); open popups shown as inert static previews beside live triggers; gallery labels plain English (developer page).
Gate: gate exit=0 (unit 237, e2e incl. gallery in both themes).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Components library on shadcn/ui (radix-ui, MIT header + provenance) in web/src/components/ui/: input, select, checkbox (mixed), switch, tabs, badge, slider, popover, tooltip, dropdown menu, dialog, toast; button gains icon sizes. MapX-own (GPL): IconButton (aria-label required by type), Panel (collapsible titled region), Toaster + typed toast() queue, AppProviders (theme, Radix direction from language, single TooltipProvider). Tokens: scrim token; themes scope to any [data-theme] element incl. shadcn aliases. Gallery at /gallery (lazy chunk): every component state with data-state-id inventory (gallery/sections.ts), light and dark columns side by side. Tests: one unit test + jsdom axe per component, tokens-only detector with bad/good fixtures, provenance test; e2e axe (WCAG A/AA, contrast on) in both themes with popups open, forced-colors switch, short-viewport dialog, RTL keys. Verified: gate exit=0. Follow-ups: translate gallery labels if it becomes user-facing; app_notifications only in English.
<!-- SECTION:FINAL_SUMMARY:END -->
