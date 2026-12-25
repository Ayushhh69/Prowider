# Design: Prowider

The locked system. Every Hallmark run reads this first and pages share it. Change it on purpose; the file is the rule.

## System
- Genre: modern-minimal
- Shape of the first page: app screen (all four routes are app screens)
- Theme: Furrow
- Axes: light/grotesk-sans/warm · posture: committed

## Tokens
`src/app/tokens.css` is the source of truth. The roles:
```css
:root {
  --color-paper: oklch(96% 0.011 85);  --color-paper-2: oklch(99.5% 0.005 85);  --color-paper-3: oklch(92% 0.016 85);
  --color-ink: oklch(18% 0.006 60);  --color-ink-2: oklch(28% 0.008 60);  --color-muted: oklch(44% 0.012 60);  --color-rule: oklch(88% 0.013 85);
  --color-accent: oklch(70% 0.19 40);  --color-accent-ink: oklch(18% 0.006 60);  --color-focus: oklch(60% 0.19 40);
  --color-green: oklch(48% 0.11 150);  --color-error: oklch(52% 0.19 27);
  --font-display: "Red Hat Display", "Red Hat Text", ui-sans-serif, sans-serif;  --font-body: "Red Hat Text", ui-sans-serif, system-ui, sans-serif;  --font-outlier: "Red Hat Mono", ui-monospace, monospace;
  --radius-card: 10px;  --radius-entry: 14px;  --radius-pill: 6px;  --radius-tag: 4px;  --rule-hair: 1px;
}
```
The spacing scale, the fixed app type scale (1.2 ratio), the easings and the durations are the scaffold's and live in `tokens.css`.

## Controls
- Primary: tangerine fill with ink text · 6px · 40px. One per screen.
- Secondary: white moulded key with a 1px border · same radius and height; a 32px size for controls inside a row.
- Fields: label above, 40px, 1px muted edge, an inset focus ring, a helper line that the error replaces.

## Surfaces
- White sheets with a hairline for forms, tables and the log; the ink-headed page (14px, 1px ink ring) only for a provider on the dashboard.
- Ink rules over lists, hairlines between rows. Tangerine is never type. Mono (Red Hat Mono) only for small figures: phones, times, references, keys, the log.

## Motion
- Character: still; state changes only (a press, the quota meter, a skeleton), nothing on load; under reduced motion everything ends at once.

## Exports
`src/app/tokens.css` in this project. Tailwind, DTCG or shadcn blocks are added here on request.
