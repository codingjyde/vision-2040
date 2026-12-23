# Erwin UI kit — Design

Erwin is "Your Vision 2040 project assistant". Tagline: "Find the information. Move the work forward."

Web only, responsive, tested at mobile (360px) and desktop (1280px). Calm, editorial, institutional. Reference standards: GOV.UK Design System (layout clarity, plain English, accessible tables, restrained styling) and shadcn/ui (component APIs, keyboard and focus patterns, ARIA). Only components useful for Erwin are included.

Rules: WCAG AA contrast everywhere, 44px minimum touch targets, `prefers-reduced-motion` respected, no emoji, no heavy shadows, British English copy.

## Colour tokens (exact)

| Token | CSS variable | Value | Use |
|-------|--------------|-------|-----|
| Erwin Ink | `--erwin-ink` | `#29283F` | Primary text, shell header, primary buttons, user Request bubbles |
| Rhema Earth | `--erwin-earth` | `#8A604D` | Headings, active tabs, secondary button border and text, restrained accents on light surfaces |
| Paper Grey | `--erwin-paper` | `#F3F3F1` | Page background, Erwin Response panels |
| Clear White | `--erwin-white` | `#FFFFFF` | Cards, main surfaces, text on Erwin Ink |
| Line | `--erwin-line` | `#D8D7D3` | Decorative hairlines and separators only. Not used alone to identify a control |
| Muted | `--erwin-muted` | `#545363` | Secondary text, helper text |

Status tokens (always colour plus a text label, never colour alone):

| Status | Text | Background |
|--------|------|------------|
| Approved | `#22543D` | `#E8F2EB` |
| Proposed / Draft | `#7A4F00` | `#F8EEDB` |
| Blocked | `#8D2F32` | `#F8E9E8` |

Contrast (measured):
- Ink on White 14.3:1; Ink on Paper 12.9:1
- Earth on White 5.4:1; Earth on Paper 4.9:1
- Muted on White 7.5:1; Muted on Paper 6.8:1
- Approved, Proposed and Blocked text on their backgrounds 6.2:1 to 7.6:1

Restrictions: Rhema Earth is never used for text on Erwin Ink (2.6:1). On Ink surfaces, focus rings are White.

Focus: `:focus-visible` shows a 3px solid outline in Rhema Earth with a 2px offset on light surfaces, and a White outline on Ink surfaces (`.erwin-on-ink`).

## Typography

- Wordmark: Adobe Garamond Pro Regular, letter-spacing `0.055em`, fallback `Georgia, serif`. Clear space equals the height of the "E".
- Interface: Manrope. Regular (400) for body and chat, SemiBold (600) for buttons and labels, Bold (700) for headings. Fallback `Arial, sans-serif`.
- Manrope is self-hosted from `public/fonts/Manrope-Variable.ttf` (SIL Open Font Licence).
- Adobe Garamond Pro web licence is confirmed. Regular and Bold are shipped at `public/fonts/garamond/` (`AGaramondPro-Regular.otf`, `AGaramondPro-Bold.otf`) as family "Erwin Wordmark", with Georgia as the fallback.

Scale (rem, base 16px): xs 0.8125 (13) · sm 0.875 (14) · base 1 (16) · lg 1.125 (18) · xl 1.375 (22) · 2xl 1.75 (28) · 3xl 2.25 (36). Body line-height 1.6. Headings line-height 1.2.

## Spacing, radii, sizing

- Spacing (4px base): `--space-1` 4px · `--space-2` 8px · `--space-3` 12px · `--space-4` 16px · `--space-5` 24px · `--space-6` 32px · `--space-7` 48px · `--space-8` 64px
- Radii (restrained): `--radius-sm` 4px · `--radius-md` 8px · `--radius-lg` 12px
- Touch target minimum: `--touch-min` 44px
- Content max width: 1120px. Mobile gutter 16px, desktop gutter 32px.
- Breakpoint: 768px (`--bp-md`). Below it, the sidebar becomes a disclosure and tabs scroll horizontally. From 768px it sits as a fixed column.

## Components in section 1

- Wordmark and Shell Header: Erwin Ink bar, White wordmark left, account info right.
- Navigation Tabs: Dashboard, Conversations, Tasks. Active tab has a Rhema Earth underline and `aria-current="page"`.
- Breadcrumb, Separator, Scroll Area.
- Sidebar (workspace navigation).

Sections 2 to 6 (forms, AI elements, data and charts, cards, showcase) are later builds.

## Data

Showcase content is illustrative. Every example on the page is labelled "Example". No KPI is displayed as `0` when unmeasured. Show `Not measured` instead.

## Motion

Only transitions on hover, focus and tab underline, 150ms. All motion is removed under `prefers-reduced-motion: reduce`.
