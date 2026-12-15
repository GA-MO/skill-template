export type Colour = { readonly hex: string; readonly r: number; readonly g: number; readonly b: number };

export type Parsed = { readonly ok: true; readonly colour: Colour } | { readonly ok: false; readonly error: string };

export type Rule = { readonly label: string; readonly needs: number };

export type Check = Rule & { readonly pass: boolean };

export type Contrast = {
  readonly foreground: Colour;
  readonly background: Colour;
  readonly ratio: number;
  readonly checks: readonly Check[];
  readonly fix: Colour | null;
};

export const RULES: readonly Rule[] = [
  { label: "AA normal text", needs: 4.5 },
  { label: "AA large text", needs: 3 },
  { label: "AAA normal text", needs: 7 },
  { label: "AAA large text", needs: 4.5 },
  { label: "AA UI and graphics", needs: 3 },
];

const FORMS = "#rgb, #rrggbb or rgb(r, g, b) with 0-255 channels";

function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

function colour(r: number, g: number, b: number): Colour {
  return { hex: toHex(r, g, b), r, g, b };
}

function fail(input: string, why: string): Parsed {
  return { ok: false, error: `"${input}" is not a colour: ${why}. Use ${FORMS}.` };
}

export function parseColour(input: string): Parsed {
  const text = input.trim().toLowerCase();
  if (text === "") return fail(input, "it is empty");
  const hex = /^#?([0-9a-f]+)$/.exec(text)?.[1];
  if (hex !== undefined) {
    if (hex.length === 4 || hex.length === 8) return fail(input, "it has an alpha channel; flatten it onto its background first");
    if (hex.length !== 3 && hex.length !== 6) return fail(input, `a hex colour has 3 or 6 digits, this has ${hex.length}`);
    const full = hex.length === 3 ? [...hex].map((d) => d + d).join("") : hex;
    const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16));
    if (r === undefined || g === undefined || b === undefined) return fail(input, "it could not be read");
    return { ok: true, colour: colour(r, g, b) };
  }
  const rgb = /^rgba?\(\s*([^)]*)\)$/.exec(text)?.[1];
  if (rgb !== undefined) {
    const parts = rgb.split(/\s*[,/]\s*|\s+/).filter((p) => p !== "");
    if (parts.length === 4 && Number(parts[3]) !== 1 && parts[3] !== "100%") return fail(input, "it has an alpha channel; flatten it onto its background first");
    if (parts.length !== 3 && parts.length !== 4) return fail(input, `rgb() takes 3 channels, this has ${parts.length}`);
    const channels = parts.slice(0, 3).map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : Number.NaN));
    const [r, g, b] = channels;
    if (r === undefined || g === undefined || b === undefined || channels.some((c) => Number.isNaN(c) || c > 255)) {
      return fail(input, "each rgb() channel must be a whole number from 0 to 255");
    }
    return { ok: true, colour: colour(r, g, b) };
  }
  return fail(input, "it is not hex or rgb()");
}

function linear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function luminance(c: Colour): number {
  return 0.2126 * linear(c.r) + 0.7152 * linear(c.g) + 0.0722 * linear(c.b);
}

export function ratio(a: Colour, b: Colour): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function toward(c: Colour, end: number, step: number): Colour {
  const mix = (v: number) => Math.round(v + ((end - v) * step) / 255);
  return colour(mix(c.r), mix(c.g), mix(c.b));
}

export function nearestPassing(foreground: Colour, background: Colour, needs: number): Colour | null {
  if (ratio(foreground, background) >= needs) return foreground;
  const found = [0, 255].flatMap((end) => {
    for (let step = 1; step <= 255; step++) {
      const next = toward(foreground, end, step);
      if (ratio(next, background) >= needs) return [{ step, next }];
    }
    return [];
  });
  return found.sort((a, b) => a.step - b.step)[0]?.next ?? null;
}

export function contrast(foreground: Colour, background: Colour): Contrast {
  const value = ratio(foreground, background);
  return {
    foreground,
    background,
    ratio: value,
    checks: RULES.map((rule) => ({ ...rule, pass: value >= rule.needs })),
    fix: value >= 4.5 ? null : nearestPassing(foreground, background, 4.5),
  };
}

export function formatRatio(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const hidesFail = RULES.some((rule) => value < rule.needs && rounded >= rule.needs);
  return `${(hidesFail ? Math.floor(value * 100) / 100 : rounded).toFixed(2)}:1`;
}

export function describe(result: Contrast): string {
  const width = Math.max(...result.checks.map((c) => c.label.length));
  const lines = [
    `${result.foreground.hex} on ${result.background.hex}: ${formatRatio(result.ratio)}`,
    ...result.checks.map((c) => `${c.label.padEnd(width)}  needs ${String(c.needs).padEnd(3)}  ${c.pass ? "pass" : "fail"}`),
  ];
  if (result.fix !== null) lines.push(`Nearest foreground that passes AA normal text: ${result.fix.hex} (${formatRatio(ratio(result.fix, result.background))})`);
  if (result.ratio < 4.5 && result.fix === null) lines.push("No foreground in this hue passes AA normal text on this background; change the background.");
  return lines.join("\n");
}
