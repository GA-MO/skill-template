import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseIdentity } from "../scripts/pack.ts";
import { build, fill, replaceable } from "./build.ts";

const ID = parseIdentity({
  name: "my-skill",
  version: "1.0.0",
  description: 'Fast <b>"bold"</b> & safe',
  author: { name: "Someone", url: "https://github.com/someone" },
  license: "MIT",
  keywords: [],
});

test("fill escapes values and refuses a placeholder it does not know", () => {
  expect(fill("<h1>{{description}}</h1> v{{version}}", ID)).toBe("<h1>Fast &lt;b&gt;&quot;bold&quot;&lt;/b&gt; &amp; safe</h1> v1.0.0");
  expect(() => fill("{{nmae}}", ID)).toThrow(/\{\{nmae\}\}/);
});

test("build writes the page, its scripts and styles with the version", async () => {
  const out = mkdtempSync(join(tmpdir(), "site-"));
  try {
    await build(out, ID);
    const html = readFileSync(join(out, "index.html"), "utf8");
    expect(html).toContain("my-skill v1.0.0");
    expect(html).not.toContain("{{");
    for (const file of ["site.js", "style.css"]) expect(readFileSync(join(out, file), "utf8").length).toBeGreaterThan(0);
    for (const script of html.matchAll(/<script[^>]+src="([^"]+)"/g)) expect(readFileSync(join(out, script[1] ?? ""), "utf8").length).toBeGreaterThan(0);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the build only replaces a folder under dist/ or an empty one, never a folder with other files", async () => {
  const root = mkdtempSync(join(tmpdir(), "site-root-"));
  try {
    mkdirSync(join(root, "dist", "site"), { recursive: true });
    writeFileSync(join(root, "dist", "site", "index.html"), "old");
    writeFileSync(join(root, "dist", "my-skill.zip"), "zip");
    writeFileSync(join(root, "package.json"), "{}");
    mkdirSync(join(root, "empty"));
    expect(replaceable(join(root, "dist", "site"), root)).toBe(true);
    expect(replaceable(join(root, "dist", "nested", "site"), root)).toBe(true);
    expect(replaceable(join(root, "empty"), root)).toBe(true);
    expect(replaceable(join(root, "new-folder"), root)).toBe(true);
    expect(replaceable(root, root)).toBe(false);
    expect(replaceable(join(root, "dist"), root)).toBe(false);
    expect(replaceable(join(root, "dist", ".."), root)).toBe(false);
    await expect(build(root, ID)).rejects.toThrow(/has files in it/);
    expect(readFileSync(join(root, "package.json"), "utf8")).toBe("{}");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
