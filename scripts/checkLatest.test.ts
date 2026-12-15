import { describe, expect, test } from "bun:test";
import { classify, isFailure, newestAllowed, readPins, renderTable, type Packument } from "./checkLatest.ts";

const NOW = new Date("2026-12-10T12:00:00Z");

function packument(latest: string, published: Record<string, string>): Packument {
  return { "dist-tags": { latest }, time: { created: "2020-01-01T00:00:00Z", ...published } };
}

describe("readPins", () => {
  test("reads exact pins and npm aliases", () => {
    expect(readPins({ dependencies: { zod: "4.6.7" }, devDependencies: { ts: "npm:typescript@7.0.2" } })).toEqual([
      { name: "ts", registryName: "typescript", pinned: "7.0.2" },
      { name: "zod", registryName: "zod", pinned: "4.6.7" },
    ]);
  });

  test.each(["^4.6.7", "~1.0.0", "latest", "*", "workspace:*", "", "npm:typescript@^7.0.2"])("rejects the range %p", (spec) => {
    expect(() => readPins({ dependencies: { zod: spec }, devDependencies: {} })).toThrow(/exact version/);
  });

  test.each([null, {}, { dependencies: {} }, { dependencies: [], devDependencies: {} }])("rejects a malformed manifest %p", (manifest) => {
    expect(() => readPins(manifest)).toThrow(/must list dependencies/);
  });
});

describe("newestAllowed", () => {
  test("returns latest when it is older than the cooldown", () => {
    expect(newestAllowed(packument("2.1.0", { "2.1.0": "2026-11-01T00:00:00Z" }), NOW)).toBe("2.1.0");
  });

  test("steps back to the newest release in the same major that passed the cooldown", () => {
    const doc = packument("2.1.2", {
      "1.9.9": "2026-12-01T00:00:00Z",
      "2.0.0": "2026-11-01T00:00:00Z",
      "2.1.1": "2026-12-02T00:00:00Z",
      "2.1.2": "2026-12-08T00:00:00Z",
      "2.2.0-beta.1": "2026-11-20T00:00:00Z",
    });
    expect(newestAllowed(doc, NOW)).toBe("2.1.1");
  });

  test("ignores versions above latest", () => {
    expect(newestAllowed(packument("2.0.0", { "2.0.0": "2026-11-01T00:00:00Z", "2.0.9": "2026-11-02T00:00:00Z" }), NOW)).toBe("2.0.0");
  });

  test("falls back to the previous major while the whole newest major is inside the cooldown", () => {
    expect(newestAllowed(packument("3.0.0", { "2.9.0": "2026-06-01T00:00:00Z", "3.0.0": "2026-12-09T00:00:00Z" }), NOW)).toBe("2.9.0");
  });

  test("allows nothing when every release is inside the cooldown", () => {
    expect(newestAllowed(packument("1.0.0", { "1.0.0": "2026-12-09T00:00:00Z" }), NOW)).toBeNull();
  });

  test("refuses a prerelease latest tag", () => {
    expect(() => newestAllowed(packument("3.0.0-rc.1", {}), NOW)).toThrow(/not a release/);
  });
});

describe("classify", () => {
  test.each([
    ["2.1.1", "2.1.1", "2.1.1", "latest"],
    ["2.1.1", "2.1.2", "2.1.1", "cooldown"],
    ["2.1.0", "2.1.2", "2.1.1", "patch-behind"],
    ["2.1.2", "2.1.2", "2.1.1", "too-new"],
    ["1.9.9", "2.1.2", "2.1.1", "major-behind"],
    ["1.0.0", "1.0.0", null, "too-new"],
    ["3.0.0", "3.0.0", "2.9.0", "too-new"],
    ["2.9.0", "3.0.0", "2.9.0", "cooldown"],
    ["2.4.0", "3.0.0", "2.9.0", "patch-behind"],
    ["1.9.0", "3.0.0", "2.9.0", "major-behind"],
  ] as const)("pinned %s with latest %s and allowed %s is %s", (pinned, latest, allowed, kind) => {
    expect(classify(pinned, latest, allowed).kind).toBe(kind);
  });

  test("fails only for a major behind or a pin inside the cooldown", () => {
    expect(isFailure({ kind: "major-behind", allowed: "2.0.0" })).toBe(true);
    expect(isFailure({ kind: "too-new", allowed: "2.0.0" })).toBe(true);
    expect(isFailure({ kind: "patch-behind", allowed: "2.0.1" })).toBe(false);
    expect(isFailure({ kind: "cooldown", latest: "2.0.1" })).toBe(false);
  });

  test("refuses versions it cannot compare", () => {
    expect(() => classify("next", "2.0.0", "2.0.0")).toThrow(/cannot compare/);
  });
});

test("renderTable names the version and status of every package", () => {
  const table = renderTable(
    [
      { name: "zod", registryName: "zod", pinned: "4.6.7", latest: "4.6.7", allowed: "4.6.7", status: { kind: "latest" } },
      { name: "typescript", registryName: "typescript", pinned: "6.0.0", latest: "7.0.2", allowed: "7.0.1", status: { kind: "major-behind", allowed: "7.0.1" } },
    ],
    "2026-12-10",
  );
  expect(table).toContain("| zod | 4.6.7 | 4.6.7 | latest |");
  expect(table).toContain("| typescript | 6.0.0 | 7.0.2 | major behind 7.0.1 |");
  expect(table).toContain("2026-12-10");
});
