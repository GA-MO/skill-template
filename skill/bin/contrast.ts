#!/usr/bin/env node
import { contrast, describe, formatRatio, parseColour, type Colour } from "../lib/contrast.ts";

const USAGE = [
  "Usage: node bin/contrast.ts <foreground> <background> [<foreground> <background> ...] [--json]",
  "Example: node bin/contrast.ts '#777' '#fff' '#fff' '#3b82f6'",
].join("\n");

function main(argv: readonly string[]): number {
  const json = argv.includes("--json");
  const texts = argv.filter((a) => a !== "--json");
  if (texts.length === 0 || texts.length % 2 !== 0) {
    console.error(`Expected colours in foreground and background pairs, got ${texts.length}.\n${USAGE}`);
    return 2;
  }
  const parsed = texts.map(parseColour);
  const errors = parsed.flatMap((p) => (p.ok ? [] : [p.error]));
  const colours = parsed.flatMap((p) => (p.ok ? [p.colour] : []));
  if (errors.length > 0) {
    console.error(errors.join("\n"));
    return 2;
  }
  const pairs = colours.flatMap((fg, i): [Colour, Colour][] => {
    const bg = colours[i + 1];
    return i % 2 === 0 && bg !== undefined ? [[fg, bg]] : [];
  });
  const results = pairs.map(([fg, bg]) => contrast(fg, bg));
  console.log(
    json
      ? results
          .map((r) => JSON.stringify({ foreground: r.foreground.hex, background: r.background.hex, ratio: formatRatio(r.ratio), checks: r.checks, fix: r.fix?.hex ?? null }))
          .join("\n")
      : results.map(describe).join("\n\n"),
  );
  return 0;
}

process.exitCode = main(process.argv.slice(2));
