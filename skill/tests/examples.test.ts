import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SKILL = join(import.meta.dir, "..");
const PAIR = /```sh\nnode bin\/contrast\.ts '([^']+)' '([^']+)'\n```\n\n```text\n([\s\S]*?)\n```/g;

for (const file of readdirSync(join(SKILL, "examples")).filter((f) => f.endsWith(".md"))) {
  const text = readFileSync(join(SKILL, "examples", file), "utf8");
  const pairs = [...text.matchAll(PAIR)];

  test(`${file} shows at least one run`, () => {
    expect(pairs.length).toBeGreaterThan(0);
  });

  for (const [, fg = "", bg = "", shown = ""] of pairs) {
    test(`${file}: ${fg} on ${bg} matches what the script prints`, () => {
      const run = Bun.spawnSync(["node", join(SKILL, "bin", "contrast.ts"), fg, bg]);
      expect(run.stdout.toString().trim()).toBe(shown.trim());
    });
  }
}
