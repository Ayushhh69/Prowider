# Design: Prowider

The locked system. Every Hallmark run reads this first and pages share it. Change it on purpose; the file is the rule.

Re-locked on 2026-12-25. The earlier lock was the Furrow theme (manila paper, ink-headed cards, tangerine). The owner then asked, in their own words, for a design that is "aesthetic and minimalistic", which outranks a lock, so the system was dealt again and Ink replaced it.

## System
- Genre: editorial, built as app screens (every route shares one shell and one fixed type scale)
- Shape of the first page: app screen
- Theme: Ink, colourway `paper`
- Axes: light/grotesk-sans/chromatic-teal · posture: restrained

## Tokens
`src/app/tokens.css` is the source of truth. The roles:
```css
:root {
  --color-paper: oklch(99.5% 0.003 100);  --color-paper-2: oklch(97% 0.004 100);  --color-paper-3: oklch(94% 0.006 100);
  --color-ink: oklch(16% 0 0);  --color-ink-2: oklch(28% 0 0);  --color-muted: oklch(44% 0 0);  --color-rule: oklch(89% 0.004 100);
  --color-accent: oklch(50% 0.095 188);  --color-accent-ink: oklch(99.5% 0.003 100);  --color-accent-soft: oklch(93% 0.05 190);  --color-focus: oklch(50% 0.095 188);
  --color-error: oklch(52% 0.19 27);
  --font-display: "Epilogue", ui-sans-serif, system-ui, sans-serif;  --font-body: var(--font-display);  --font-outlier: "IBM Plex Mono", ui-monospace, monospace;
  --radius-card: 12px;  --radius-input: 10px;  --radius-pill: 999px;  --rule-hair: 1px;  --shadow-card: floating layers only;
  --control-h: 40px;  --control-h-s: 32px;  --page: 70rem;  --page-narrow: 42rem;
}
```
The spacing scale, the fixed app type scale (1.2 ratio, 16px body), the easings and the durations are the scaffold's and live in `tokens.css`.

## Type
- One family, Epilogue: 700 for heads and large figures, 600 for names, labels, links and buttons, 400 for everything read.
- IBM Plex Mono only in the test-tools activity log. Figures in tables use the body face with tabular numerals.
- Sentence case everywhere. No uppercase labels, no letter-spacing on small type.

## Controls
- Primary: ink fill with paper text · 10px · 40px (44px on touch screens). One per screen.
- Secondary: paper-2 with a 1px rule edge · same radius and height; a 32px size inside rows, with its hit area extended to 44px.
- Fields: label above, 1px muted edge, an inset focus ring in teal, a helper line that the error replaces.

## Surfaces
- Flat white paper. A list or a table opens on one 1px ink rule and continues on hairlines. No card borders and no resting shadows.
- One tinted well (paper-2, 12px) for the figures at the top of a screen and for an opened row.
- Teal means live, open or accepted: the Live tag, an applied or accepted pill, the chart's one series, the focus ring. It is never a surface and never running text. Out states are an outline, never red; red is kept for form errors.

## Motion
- Character: still; state changes only (a press, the quota meter, a skeleton), nothing on load; under reduced motion everything ends at once.

## Exports
`src/app/tokens.css` in this project. Tailwind, DTCG or shadcn blocks are added here on request.
