#!/usr/bin/env node
import { contrast, describe, formatRatio, parseColour } from "../lib/contrast.ts";

const USAGE = "Usage: node bin/contrast.ts <foreground> <background> [--json]\nExample: node bin/contrast.ts '#777' '#fff'";

function main(argv: readonly string[]): number {
  const json = argv.includes("--json");
  const [fgText, bgText, ...extra] = argv.filter((a) => a !== "--json");
  if (fgText === undefined || bgText === undefined || extra.length > 0) {
    console.error(`Expected 2 colours, got ${argv.filter((a) => a !== "--json").length}.\n${USAGE}`);
    return 2;
  }
  const fg = parseColour(fgText);
  const bg = parseColour(bgText);
  if (!fg.ok || !bg.ok) {
    console.error([fg, bg].flatMap((p) => (p.ok ? [] : [p.error])).join("\n"));
    return 2;
  }
  const result = contrast(fg.colour, bg.colour);
  console.log(
    json
      ? JSON.stringify({
          foreground: result.foreground.hex,
          background: result.background.hex,
          ratio: formatRatio(result.ratio),
          checks: result.checks,
          fix: result.fix?.hex ?? null,
        })
      : describe(result),
  );
  return 0;
}

process.exitCode = main(process.argv.slice(2));
