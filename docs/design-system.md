# ORBIT Design System

Status: token architecture implemented in Phase 1 (`src/styles/{tokens,themes,tailwind,global}.css`) and verified by static checks (zero hardcoded hex colors outside `themes.css`, self-hosted `@fontsource/inter` OFL-1.1 latin `400`–`700`, zero external CDN requests); Phases 2–4 consume these semantic tokens exclusively. Dark values are approved initial defaults; provisional Light values await approved light-mode references or Phase 9 Theme Studio specifications in `design/reference/`. Do not build the full Theme Studio UI until its approved design exists.

## Architecture: centralized CSS Custom Properties
ORBIT uses **CSS Custom Properties** (defined under `src/styles/`, e.g., `tokens.css` and `themes.css`) as its single global design token source, mapped into Tailwind CSS:
- Components consume **semantic tokens only** — never scattered hardcoded hex values.
- Changing theme values updates CSS variables on `:root` / `[data-theme="..."]` directly, enabling instant live preview without broad React re-renders.
- Raw color values remain compatible with future HEX, RGB, and HSL conversion utilities for dynamic editing.

## Initial dark theme brand tokens
| Role | Semantic CSS variable (baseline) | Dark default |
|---|---|---|
| Background | `--color-bg` | `#0B1120` |
| Surface | `--color-surface` | `#151E30` |
| Elevated surface | `--color-surface-elevated` | `#25334B` |
| Primary accent | `--color-accent` | `#7597D8` |
| Secondary accent | `--color-accent-secondary` | `#A5B4FC` |
| Primary text | `--color-text-primary` | `#F1F5F9` |
| Secondary text | `--color-text-secondary` | `#94A3B8` |
| Muted text | `--color-text-muted` | `#64748B` |

*(Additional semantic categories to define when aligned with approved screenshots: borders/hairlines, focus ring, status colors `success`/`warning`/`danger`/`info`, elevation/shadows, radius scale, spacing scale, type scale, and z-index layers.)*

## Dark and light themes
- Theme switching uses a root attribute scope (`[data-theme="dark"]` default, `[data-theme="light"]` supported structurally).
- **Dark mode** uses the approved initial tokens above.
- **Light mode** token slots must be defined cleanly in the same semantic contract, with exact color values finalized only after approved light-mode references or Theme Studio specifications are provided (do not invent unapproved visual styling prematurely).

## Future Theme Studio compatibility
The CSS Custom Property architecture is designed to support all planned Theme Studio capabilities later without refactoring feature components:
- Dark and Light modes
- Preset themes
- Manual color editing (HEX, RGB, HSL)
- Dynamic palette generation
- Wallpaper-derived palettes
- Live preview (updating root CSS variables in place)
- Save, rename, duplicate, and delete custom themes (SQLite `themes` table and IPC commands implemented at backend/adapter layer in Phase 5; UI/Theme Studio and store hydration pending Phase 9)
- Import/export themes as structured JSON (`ThemeDefinition`)

## Typography
- Primary typeface: **Inter**
- Bundle only required weights locally (e.g., `400`, `500`, `600`, `700`) for offline-first desktop startup and zero external CDN requests.

## Performance and accessibility notes
- Target accessible contrast (WCAG AA for body and interactive text) across dark and future light themes.
- Favor solid elevated surfaces with subtle 1px borders over large real-time `backdrop-filter: blur()` surfaces to maintain smooth frame rates on Intel HD Graphics 530.
- Pair semantic tokens with clear hover, focus-visible, active, and disabled states.
