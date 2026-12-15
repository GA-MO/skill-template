---
name: skill-template
description: Measure the WCAG contrast ratio between a text or icon colour and its background, say which AA and AAA rules pass, and suggest the nearest colour that passes. Use only when the question is about contrast: someone asks whether a colour pair is readable, accessible or passes WCAG, gives two colours and asks about their contrast, or wants a darker or lighter shade that passes AA. Not for writing CSS or styling links and buttons, converting colour formats or editing photos, unless contrast is asked about.
---

# Contrast

Measure contrast with the script. Never estimate a ratio by eye or from memory: `#777` on white looks fine and fails AA.

## Run it

```sh
node <this skill's base directory>/bin/contrast.ts <foreground> <background>
```

`bun` runs it too. For several pairs, pass them all to one call, foreground then background each time: `contrast.ts '#fff' '#3b82f6' '#fff' '#22c55e'`. Run it as one plain command, not chained with `;` or `&&`. Add `--json` for one machine-readable line per pair.

- Colours are `#rgb`, `#rrggbb` or `rgb(r, g, b)`. Turn a CSS name into hex first (`white` is `#ffffff`).
- A colour with alpha has no single ratio. Flatten it onto its background first, then measure.
- Exit code 2 means the input was wrong. The message says which colour and why.

## Answer

1. The ratio, as the script prints it (`4.48:1`).
2. Which rules pass and fail: AA normal text 4.5, AA large text 3, AAA normal text 7, AAA large text 4.5, AA UI and graphics 3. Large text is 24 px, or 18.66 px bold.
3. When AA normal text fails, the nearest passing foreground the script suggests, with its ratio.

Keep it to those three. For several pairs, answer as a table with one row per pair.

See `examples/button.md` for a worked answer.
