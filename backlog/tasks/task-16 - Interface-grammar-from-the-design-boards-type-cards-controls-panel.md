---
id: TASK-16
title: 'Interface grammar from the design boards: type, cards, controls, panel'
status: To Do
assignee: []
created_date: '2026-11-26T21:51:49Z'
labels:
  - frontend
  - design
milestone: m-2
dependencies:
  - TASK-15
priority: high
ordinal: 16000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Correction of TASK-11: components follow _design_ref/ (02 typography, 03 iconography, 04 components, 05 layout): Noto Sans self-hosted (fontsource, OFL), one weight 400, scale 18.77/14.44/14/13/12/11.7 px; soft borderless cards radius 10, shadow 0 0 14px --mx_ui_shadow, padding 5; inputs accented with --mx_ui_input_accent; circle map-control buttons (filled = active toggle); 40px r10 panel handles; view item with ring toggle, title, badge row. Gallery updated.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Typography: self-hosted Noto Sans (incl. Arabic, Bengali, SC) via fontsource, single weight, design scale as tokens
- [ ] #2 Cards, inputs, tabs, checkbox, select, buttons, modal (title bar, scroll body, footer actions) match the 04 components board grammar in all 8 themes
- [ ] #3 Map control circle button and 2-column control group, panel handle, view item (ring toggle, title, badges) components exist in the gallery
- [ ] #4 Gallery renders every component in a light and a dark theme; axe and token tests stay green
<!-- AC:END -->
