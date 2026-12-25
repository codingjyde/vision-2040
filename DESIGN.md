---
name: "Erwin — Corporate Transformation Assistant"
description: "An executive light-mode design system pairing a crisp cool-ivory canvas, deep navy (#001F3F) primary actions, and slate structure for a PMO AI project assistant."
---

## Overview

Erwin is an AI-powered project assistant built for Project Management Office (PMO) leads and workstream members navigating a Corporate Transformation Project. The interface embodies the persona of Erwin himself: a seasoned, approachable executive advisor who brings calm clarity to complex multi-stream programs.

The visual direction blends **Crisp Executive** minimalism with a **Hybrid Sheet** layout: a clean, low-glare cool-ivory canvas (`#FAF9FC`) paired with elevated pure-white workstream sheets (`#FFFFFF`), deep navy primary actions (`#001F3F`) echoing Erwin's tailored suit, and cool slate structural accents (`#565F6E`).

## Colors

The palette pairs a high-contrast deep navy primary (`#001F3F`) with cool editorial neutrals and restrained semantic status accents.

- **Primary (Deep Navy `#001F3F`):** Anchors primary calls to action, active navigation states, and Erwin prompt triggers.
- **Secondary (Cool Slate):** Grounds workstream tags, secondary controls, and analytical structure.
- **Semantic Status:** Green (`success`), amber-ochre (`warning`), and crimson (`error`) are reserved strictly for workstream health and milestone status—never used decoratively.

```yaml
colors:
  success: "#166534"
  on-success: "#FFFFFF"
  success-container: "#DCFCE7"
  on-success-container: "#14532D"
  warning: "#92400E"
  on-warning: "#FFFFFF"
  warning-container: "#FEF3C7"
  on-warning-container: "#78350F"
  light:
    primary: "#001F3F"
    on-primary: "#FFFFFF"
    primary-container: "#163152"
    on-primary-container: "#D4E3FF"
    secondary: "#565F6E"
    on-secondary: "#FFFFFF"
    secondary-container: "#D7E0F2"
    on-secondary-container: "#131C29"
    tertiary: "#87513A"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#391303"
    on-tertiary-container: "#FFDBCE"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#FAF9FC"
    on-background: "#1A1C1E"
    surface: "#FAF9FC"
    surface-dim: "#DBD9DD"
    surface-bright: "#FAF9FC"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F4F3F6"
    surface-container: "#EFEDF0"
    surface-container-high: "#E9E7EB"
    surface-container-highest: "#E3E2E5"
    on-surface: "#1A1C1E"
    surface-variant: "#E0E2EB"
    on-surface-variant: "#43474E"
    outline: "#74777F"
    outline-variant: "#C4C6CF"
    inverse-surface: "#2F3033"
    inverse-on-surface: "#F2F0F3"
    inverse-primary: "#AFC8F0"
  dark:
    primary: "#AFC8F0"
    on-primary: "#163152"
    primary-container: "#001F3F"
    on-primary-container: "#D4E3FF"
    secondary: "#BEC7D9"
    on-secondary: "#28313F"
    secondary-container: "#3E4756"
    on-secondary-container: "#ADB5C7"
    tertiary: "#FDB69A"
    on-tertiary: "#4F2411"
    tertiary-container: "#391303"
    on-tertiary-container: "#FFDBCE"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#121316"
    on-background: "#E3E2E5"
    surface: "#121316"
    surface-dim: "#121316"
    surface-bright: "#38393C"
    surface-container-lowest: "#0D0E11"
    surface-container-low: "#1A1C1E"
    surface-container: "#1F2022"
    surface-container-high: "#292A2C"
    surface-container-highest: "#343537"
    on-surface: "#E3E2E5"
    surface-variant: "#43474E"
    on-surface-variant: "#C4C6CF"
    outline: "#8E9198"
    outline-variant: "#43474E"
    inverse-surface: "#E3E2E5"
    inverse-on-surface: "#2F3033"
    inverse-primary: "#476083"
```

## Typography

A single-font **Manrope** system unifies display headings, section titles, dense workstream tables, and conversational briefs, paired with **Red Hat Mono** for tabular deliverable IDs and dates. **Adobe Garamond Pro** (using the licensed `.otf` files in `docs/brand/fonts/`) is reserved exclusively for the **Erwin** / **Erwin Host** application wordmark.

```yaml
typography:
  wordmark:
    fontFamily: "Adobe Garamond Pro"
    fontSize: 24px
    fontWeight: 400
    lineHeight: 28px
    letterSpacing: 0.055em
    fallback: "Georgia, serif"
  display-lg:
    fontFamily: "Manrope"
    fontSize: 36px
    fontWeight: 600
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Manrope"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Manrope"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Manrope"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.1px
  headline-sm:
    fontFamily: "Manrope"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  title-lg:
    fontFamily: "Manrope"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  title-md:
    fontFamily: "Manrope"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Manrope"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-md:
    fontFamily: "Manrope"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Manrope"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Manrope"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Manrope"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Manrope"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.2px
  mono-sm:
    fontFamily: "Red Hat Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

The desktop workspace uses a **Top Bar + Two-Column Bento** grid (1280px max-width, 24px outer margins, 20px column gap) with a 2/3 primary workstream command surface and a 1/3 docked Erwin advisor panel. Density is tuned for **Compact PMO Grid** scannability: 12px vertical row padding in tables and action queues, paired with 24px breathing room around major sheet headers.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 24px
```

## Elevation & Depth

The system follows a **Hybrid Sheet** depth model:

- **Base Canvas:** Flat warm ivory (`surface`) with zero shadows.
- **Workstream Sheets:** Pure white (`surface-container-lowest`) cards and tables separated by crisp `1px` hairline borders (`outline-variant`).
- **Elevated AI Panel:** The docked Erwin assistant sheet uses a subtle warm ambient shadow (`0 8px 24px -4px rgba(34, 26, 20, 0.08)`) and a `1px` `outline-variant` border to distinguish live conversational guidance from static project data.

## Shapes

Outer sheets and bento panels use a `10px` (`md`) corner radius for structured warmth, while inner controls—buttons, inputs, table pills, and contextual "Ask Erwin" chips—step down to `6px` (`DEFAULT`) or `4px` (`sm`). Avatars and status dots use `9999px` (`full`).

```yaml
rounded:
  sm: 4px
  DEFAULT: 6px
  md: 10px
  lg: 12px
  xl: 16px
  full: 9999px
```

## Motion & Micro-interaction

Motion is crisp, purposeful, and understated. Hover and focus transitions on buttons, table rows, and prompt chips complete in `120ms`. Drawer and response expansions decelerate smoothly over `220ms`. Nothing loops or bounces.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Calm, direct, and collegial—like a trusted chief of staff. Never robotic ("Processing query..."), never hype-filled ("Revolutionize your workflow!").
- **Capitalisation:** Sentence case for all headings, table headers, navigation items, and button labels.
- **Terminology:** Use *Workstream* (not Track or Pillar), *Milestone* (not Deliverable), *Blocker* (not Issue), and *SteerCo* for executive steering committee updates.
- **Button labels:** Verb-first outcomes (*Draft SteerCo update*, *Ask Erwin*, *Log decision*, *Review blockers*).
- **Numbers & dates:** Always use `tabular-nums` (`Red Hat Mono` for IDs like `WS-04` and dates like `28 Dec`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
