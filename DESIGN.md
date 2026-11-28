# DESIGN.md - Sistem Informasi Kas & Inventaris Mushola Asy-Syifa

> Design Read: Civic/religious community treasury and asset management ERP web app for Mushola Asy-Syifa pengurus takmir and jamaah, built on white-with-subtle-green neutral surfaces and a warm teak-brown primary accent, dial ENERGY 1 / RHYTHM 2 / MOTION 1.

## 1. Visual System

- **Surface Ladder (White Canvas + Soft Green Info Cards)**:
  - Canvas: `#FFFFFF`
  - Rail: `#EEF4F0`
  - Info Cards / Sheets / Product Moment: `#E1EFE6` (table headers `#D1E5D8`, hover `#D7E9DE`)
  - Depth via surface steps and `8%` hairlines (`rgba(23, 27, 25, 0.08)`), zero glows.
- **One Product Accent (Warm Teak Brown)**:
  - Primary Button & Accent: `#6D4C2F` (hover `#563B23`, subtle wash `rgba(109, 76, 47, 0.08)`).
- **Solid Text**:
  - Primary Ink `#171B19`, Secondary `#505853`, On-Accent `#FFFFFF`.
- **One Font Family**:
  - `Plus Jakarta Sans` (`400`, `500`, `600`) across all UI, headings (`400`-`500`, sentence case), and `tabular-nums` financial ledgers.
- **Strict Spacing Scale**: `4, 8, 12, 16, 24, 32, 48, 64, 96` px only.
- **Radii**: `16px` for cards, sheets, dialogs, and the focal product moment; `8px` for buttons, inputs, nav links, and tags.
- **Motion**: Interaction-only transitions with one ease-out (`cubic-bezier(0.22, 1, 0.36, 1)`), 160ms, disabled under `prefers-reduced-motion`.
