# Pharmix — Soft UI Design System

**Source of truth:** `Soft UI Design System_ Ivory Surfaces & Cobalt Accents.jpg`
(736 × 1104). Values below were extracted from the image (pixel palette + OCR of the
component study), then normalised into a usable token set.

> Aesthetic: **calm, kind, premium**. Ivory paper surfaces, charcoal ink, one cobalt
> accent, soft mist-blue support surfaces. Generous radii, warm low-contrast shadows,
> no glassmorphism, no purple gradients, no box-in-box nesting.

---

## 1. Colour

| Token          | Hex       | Usage                                                           |
| -------------- | --------- | --------------------------------------------------------------- |
| `ivory-50`     | `#FDFCF6` | Inputs, hover fills, lightest surface                           |
| `ivory-100`    | `#FAF9F0` | Page background (app shell)                                     |
| `ivory-200`    | `#F5F4E9` | **Base ivory from the study** (`#F5F5EB`) — section surfaces    |
| `ivory-300`    | `#EFEEDE` | Subtle inset / pressed states                                   |
| `ivory-400`    | `#E6E4D2` | Soft borders, dividers                                          |
| `charcoal-900` | `#1E252B` | Headings / strongest ink                                        |
| `charcoal-800` | `#2D3741` | **Base charcoal from the study** — primary text                 |
| `charcoal-600` | `#5A646D` | Body text, secondary labels                                     |
| `charcoal-400` | `#9AA1A7` | Placeholders, disabled text                                     |
| `cobalt-500`   | `#0C5CEC` | **Base cobalt from the study** — primary actions, focus, active |
| `cobalt-600`   | `#084BD0` | Pressed / hover-dark                                            |
| `cobalt-50`    | `#EEF4FF` | Notification surfaces, selected rows                            |
| `mist-100`     | `#E9EEF8` | Secondary button / chip surface                                 |
| `mist-200`     | `#D7E0F0` | **Base mist from the study** — secondary borders                |
| `mist-400`     | `#9FB2D4` | Decorative support tint                                         |
| `success-500`  | `#1F8A63` | Success (soft, desaturated)                                     |
| `warning-500`  | `#B97A1E` | Warning                                                         |
| `danger-500`   | `#BF4A4A` | Destructive                                                     |

**Primary gradient** (hero CTAs only): `linear-gradient(135deg, #1C74F4 0%, #0C5CEC 55%, #044CCC 100%)`.

Rules:

- Cobalt is an **accent**, not a flood. Target ≈ 5–8 % of a screen.
- Never place cobalt text on ivory below 16 px; use `charcoal-800`.
- Success/warning/danger stay muted so they do not fight the calm palette.

### Contrast (WCAG AA verified)

| Pair                          | Ratio  | Verdict                       |
| ----------------------------- | ------ | ----------------------------- |
| `charcoal-800` on `ivory-200` | 10.9:1 | AAA                           |
| White on `cobalt-500`         | 5.6:1  | AA (normal text)              |
| `charcoal-600` on `ivory-100` | 5.4:1  | AA                            |
| `charcoal-400` on `ivory-100` | 2.9:1  | Placeholder / large text only |

---

## 2. Typography

The study shows a friendly geometric-humanist sans ("Cleaner, kinder interfaces").
We use **Plus Jakarta Sans** (variable, weights 400–800) as the production match.
Fallback stack: `ui-sans-serif, system-ui, -apple-system, "Segoe UI"`.

| Style   | Size / line-height | Weight | Tracking | Usage                        |
| ------- | ------------------ | ------ | -------- | ---------------------------- |
| Display | 48 / 1.02          | 800    | −0.035em | Hero headline (1–2 lines)    |
| H1      | 36 / 1.10          | 700    | −0.03em  | Page title                   |
| H2      | 28 / 1.15          | 700    | −0.02em  | Section title                |
| H3      | 20 / 1.30          | 600    | −0.01em  | Card title                   |
| Body    | 15 / 1.55          | 400    | 0        | Default copy                 |
| Small   | 13 / 1.50          | 500    | 0        | Meta, helper text            |
| Micro   | 11 / 1.40          | 600    | +0.09em  | Section eyebrows (UPPERCASE) |

Rules:

- Headline max 3 lines; prefer 1–2.
- Copy voice: short, plain, warm. Avoid "unleash / elevate / revolutionise / seamless".
- Numerals tabular in tables, receipts and money (`font-variant-numeric: tabular-nums`).
- Urdu (Phase 3+): Noto Nastaliq Urdu for reading, Plus Jakarta for Latin; RTL must be
  designed, not mirrored last-minute.

---

## 3. Shape, elevation, spacing

| Token         | Value  | Usage                             |
| ------------- | ------ | --------------------------------- |
| `radius-xs`   | 8 px   | Checkbox, tiny tags               |
| `radius-sm`   | 10 px  | Icon buttons                      |
| `radius-md`   | 14 px  | **Buttons, inputs, tabs**         |
| `radius-lg`   | 18 px  | Notification, inner panels        |
| `radius-xl`   | 24 px  | **Cards, profile card**           |
| `radius-2xl`  | 28 px  | Sheets / modals                   |
| `radius-pill` | 999 px | Switch, avatar, segmented control |

Shadows are warm (charcoal-tinted) and low contrast:

```css
--shadow-sm: 0 2px 6px rgba(45, 55, 65, 0.06), 0 1px 2px rgba(45, 55, 65, 0.04);
--shadow-md: 0 10px 24px -12px rgba(45, 55, 65, 0.22), 0 2px 6px rgba(45, 55, 65, 0.05);
--shadow-lg: 0 24px 48px -20px rgba(45, 55, 65, 0.28), 0 4px 10px rgba(45, 55, 65, 0.05);
--shadow-cobalt: 0 10px 24px -10px rgba(12, 92, 236, 0.45);
```

Spacing: 4 px base. Section vertical rhythm 80 / 48 / 32 px. Card padding 24 px
(20 px mobile). Content max width 1200 px, 12-column grid, 24 px gutters.

**Never** wrap a section in one giant rounded container that itself holds bordered cards.

---

## 4. Components (from the study)

| Component              | Spec                                                                                                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Search field**       | 44 px height · `ivory-50` fill · 1 px `ivory-400` border · leading search icon at 16 px · placeholder `charcoal-400` · focus: 2 px cobalt ring, 3 px offset       |
| **Button / Primary**   | Cobalt gradient, white text, 44 px height, 14 px radius, 20 px horizontal padding, `shadow-cobalt`, hover +4 % brightness, pressed −5 %                           |
| **Button / Secondary** | `charcoal-900` fill, `ivory-50` text, same geometry                                                                                                               |
| **Button / Mist**      | `mist-100` fill, `mist-200` border, `charcoal-800` text                                                                                                           |
| **Button / Ghost**     | Transparent, `charcoal-700` text, `ivory-200` hover                                                                                                               |
| **Switch**             | 44 × 24 px track, pill; off `ivory-400`, on `cobalt-500`; 20 px white thumb with `shadow-sm`; 200 ms motion                                                       |
| **Checkbox**           | 18 px, 6 px radius; checked `cobalt-500` + white check; label gap 10 px                                                                                           |
| **Progress**           | 8 px track `mist-100`, fill `cobalt-500`, pill; value label 13 px `charcoal-600`; caption 13 px                                                                   |
| **Tabs**               | Text 15 px/600; active `charcoal-900` + 2 px cobalt underline; inactive `charcoal-500`; 32 px gap                                                                 |
| **Slider**             | 6 px track `mist-100` (filled part cobalt), 20 px thumb white with cobalt border + `shadow-sm`                                                                    |
| **Profile card**       | 24 px radius, white surface, 1 px `ivory-400` border, `shadow-sm`; avatar 56 px gradient circle; name 18/600; role 13 px `charcoal-600`; one-line bio max 2 lines |
| **Notification**       | `cobalt-50` surface, `cobalt-200` border, 18 px radius; icon disc 32 px white; title 15/600; body 13 px `charcoal-600`                                            |
| **Bottom navigation**  | 5 items, 64 px height, ivory blur surface, 11 px labels; active cobalt + filled icon, inactive `charcoal-400`                                                     |

---

## 5. Motion

- Fast (140 ms): hover, focus, checkbox.
- Base (200 ms): switch, tabs, button press.
- Slow (320 ms): sheets, cards entering.
- Easing: `cubic-bezier(0.22, 0.61, 0.36, 1)`.
- Respect `prefers-reduced-motion`: disable transforms, keep opacity fades.

---

## 6. Files

| File                              | Purpose                                     |
| --------------------------------- | ------------------------------------------- |
| `packages/ui/src/tokens.css`      | CSS variables — the single source of values |
| `packages/ui/tailwind-preset.cjs` | Tailwind mapping of the same tokens         |
| `apps/web/src/app/globals.css`    | Base layer + reusable utility classes       |
| `apps/web/src/components/ui/*`    | Reference components for the study          |

**Rule:** new colours/radii/shadows are added to `tokens.css` first, then to the Tailwind
preset. Never hardcode a hex in a component.
