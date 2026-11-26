---
id: TASK-11
title: Components library baseline and gallery
status: To Do
assignee: []
created_date: '2026-11-26T13:19:08Z'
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
- [ ] #1 Base components available: button, icon button, input, select, checkbox, switch, tabs, dialog, popover, tooltip, toast, menu, panel, badge, slider
- [ ] #2 A gallery route shows every component in every state in both themes
- [ ] #3 Each component has a unit test and an automated accessibility check (axe) with no violations
- [ ] #4 Components use tokens only: a lint or test fails on hard-coded colours in components
- [ ] #5 shadcn-derived files keep MIT headers and provenance; notices check passes
<!-- AC:END -->
