import { expect, test } from "bun:test";
import { join } from "node:path";

const BIN = join(import.meta.dir, "..", "bin", "contrast.ts");

function run(...args: string[]): { code: number; out: string; err: string } {
  const r = Bun.spawnSync(["node", BIN, ...args]);
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

test("prints the ratio and the rules under plain node", () => {
  const r = run("#777", "#fff");
  expect(r.code).toBe(0);
  expect(r.out).toContain("#777777 on #ffffff: 4.48:1");
});

test("--json gives one parseable object", () => {
  const r = run("--json", "#000", "#fff");
  expect(JSON.parse(r.out)).toMatchObject({ ratio: "21.00:1", fix: null });
});

test.each([[[]], [["#fff"]], [["#fff", "#000", "#123"]]])("wrong argument count %p exits 2 with usage", (args) => {
  const r = run(...args);
  expect(r.code).toBe(2);
  expect(r.err).toContain("Usage:");
});

test("a bad colour exits 2 and names it", () => {
  const r = run("#fff", "nope");
  expect(r.code).toBe(2);
  expect(r.err).toContain('"nope" is not a colour');
});
