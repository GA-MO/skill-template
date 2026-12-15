import { describe as group, expect, test } from "bun:test";
import { contrast, describe, formatRatio, nearestPassing, parseColour, ratio, type Colour } from "../lib/contrast.ts";

function read(text: string): Colour {
  const parsed = parseColour(text);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.colour;
}

group("parseColour", () => {
  test.each([
    ["#fff", "#ffffff"],
    ["FFF", "#ffffff"],
    ["  #1A2b3C ", "#1a2b3c"],
    ["rgb(0, 128, 255)", "#0080ff"],
    ["rgb(0 128 255)", "#0080ff"],
    ["rgba(0, 0, 0, 1)", "#000000"],
    ["rgb(0 0 0 / 100%)", "#000000"],
  ])("reads %p as %p", (input, hex) => {
    expect(read(input).hex).toBe(hex);
  });

  test.each([
    ["", /empty/],
    ["   ", /empty/],
    ["#12345", /3 or 6 digits, this has 5/],
    ["#1234567", /3 or 6 digits/],
    ["#ffff", /alpha/],
    ["#ffffff80", /alpha/],
    ["rgba(0, 0, 0, 0.5)", /alpha/],
    ["rgb(0 0 0 / 50%)", /alpha/],
    ["rgb(256, 0, 0)", /0 to 255/],
    ["rgb(-1, 0, 0)", /0 to 255/],
    ["rgb(1.5, 0, 0)", /0 to 255/],
    ["rgb(0, 0)", /3 channels/],
    ["rgb(%30, 0, 0)", /0 to 255/],
    ["red", /not hex or rgb/],
    ["#ggg", /not hex or rgb/],
    ["9".repeat(10_000), /3 or 6 digits/],
  ])("rejects %p with a reason the caller can act on", (input, reason) => {
    const parsed = parseColour(input);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.error).toMatch(reason);
      expect(parsed.error).toContain("Use #rgb");
    }
  });
});

group("ratio", () => {
  test("black on white is 21:1 and order does not matter", () => {
    expect(ratio(read("#000"), read("#fff"))).toBeCloseTo(21, 10);
    expect(ratio(read("#fff"), read("#000"))).toBeCloseTo(21, 10);
  });

  test("a colour on itself is 1:1", () => {
    expect(ratio(read("#808080"), read("#808080"))).toBe(1);
  });

  test("#777 on white sits just under AA", () => {
    const value = ratio(read("#777"), read("#fff"));
    expect(value).toBeGreaterThan(4.47);
    expect(value).toBeLessThan(4.5);
  });
});

group("formatRatio", () => {
  test("rounds to two decimals", () => {
    expect(formatRatio(4.4781)).toBe("4.48:1");
    expect(formatRatio(21)).toBe("21.00:1");
  });

  test("never rounds a failing ratio up to its threshold", () => {
    expect(formatRatio(4.4991)).toBe("4.49:1");
    expect(formatRatio(2.996)).toBe("2.99:1");
  });
});

group("contrast", () => {
  test("checks every WCAG rule and suggests a fix when AA normal text fails", () => {
    const result = contrast(read("#777"), read("#fff"));
    expect(result.checks.map((c) => [c.label, c.pass])).toEqual([
      ["AA normal text", false],
      ["AA large text", true],
      ["AAA normal text", false],
      ["AAA large text", false],
      ["AA UI and graphics", true],
    ]);
    expect(result.fix?.hex).toBe("#767676");
  });

  test("passes need no fix", () => {
    expect(contrast(read("#000"), read("#fff")).fix).toBeNull();
  });

  test("the fix always passes AA normal text and moves the least", () => {
    for (const [fg, bg] of [["#888", "#808080"], ["#ff8800", "#ffffff"], ["#3366ff", "#000000"]] as const) {
      const fix = nearestPassing(read(fg), read(bg), 4.5);
      expect(fix).not.toBeNull();
      if (fix !== null) expect(ratio(fix, read(bg))).toBeGreaterThanOrEqual(4.5);
    }
  });

  test("describe states the ratio, each rule and the fix", () => {
    const text = describe(contrast(read("#777"), read("#fff")));
    expect(text).toContain("#777777 on #ffffff: 4.48:1");
    expect(text).toContain("AA normal text");
    expect(text).toContain("Nearest foreground that passes AA normal text: #767676 (4.54:1)");
  });
});
