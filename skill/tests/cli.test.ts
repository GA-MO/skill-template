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

test("several pairs in one call print one block each", () => {
  const r = run("#777", "#fff", "#fff", "#3b82f6");
  expect(r.code).toBe(0);
  expect(r.out.split("\n\n")).toHaveLength(2);
  expect(r.out).toContain("#ffffff on #3b82f6: 3.68:1");
});

test("--json prints one object per pair, one per line", () => {
  const lines = run("--json", "#000", "#fff", "#fff", "#000").out.trim().split("\n");
  expect(lines.map((l) => JSON.parse(l).ratio)).toEqual(["21.00:1", "21.00:1"]);
});

test.each([[[]], [["#fff"]], [["#fff", "#000", "#123"]], [["--json"]]])("an odd or empty colour count %p exits 2 with usage", (args) => {
  const r = run(...args);
  expect(r.code).toBe(2);
  expect(r.err).toContain("Usage:");
});

test("every bad colour is named, and nothing is measured", () => {
  const r = run("#fff", "nope", "#000", "#12");
  expect(r.code).toBe(2);
  expect(r.err).toContain('"nope" is not a colour');
  expect(r.err).toContain('"#12" is not a colour');
  expect(r.out).toBe("");
});
