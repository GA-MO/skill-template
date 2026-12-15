import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkNames, parseBanned } from "./names.ts";

describe("parseBanned", () => {
  test("one name per line, lower-cased, comments and blanks skipped, duplicates dropped", () => {
    expect(parseBanned("# clients\nZorblat\n\n  zorblat \nquuxly\n")).toEqual({ kind: "words", words: ["zorblat", "quuxly"] });
  });

  test("no file or no names is a skip, never a silent pass", () => {
    expect(parseBanned(null).kind).toBe("none");
    expect(parseBanned("# only a comment\n\n").kind).toBe("none");
  });

  test("refuses names so short they match everything", () => {
    expect(() => parseBanned("ab\nfine\n")).toThrow(/shorter than 3/);
  });
});

describe("checkNames on a real git repo", () => {
  const dir = mkdtempSync(join(tmpdir(), "names-"));
  const git = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: dir });
  git("init", "-q");
  writeFileSync(join(dir, ".gitignore"), ".banned-names\n");
  writeFileSync(join(dir, "README.md"), "Made for everyone.\n");
  git("add", "-A");
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test("skips without the list", () => {
    expect(checkNames(dir).kind).toBe("skipped");
  });

  test("passes, then fails on a name in content or a file name, then passes again", () => {
    writeFileSync(join(dir, ".banned-names"), "quuxly\nfoo.bar\n");
    expect(checkNames(dir)).toEqual({ kind: "ok", words: 2 });

    writeFileSync(join(dir, "README.md"), "Made for everyone.\nBuilt for QUUXLY.\n");
    writeFileSync(join(dir, "for-foo.bar.txt"), "plain\n");
    writeFileSync(join(dir, "fooxbar.txt"), "a dot is not a wildcard\n");
    git("add", "-A");
    const result = checkNames(dir);
    expect(result.kind).toBe("hits");
    if (result.kind === "hits") expect(result.hits.map((h) => h.where)).toEqual(["README.md:2", "for-foo.bar.txt"]);

    writeFileSync(join(dir, "README.md"), "Made for everyone.\n");
    git("rm", "-q", "--cached", "for-foo.bar.txt");
    expect(checkNames(dir).kind).toBe("ok");
  });

  test("refuses to run when the list itself is tracked", () => {
    git("add", "-f", ".banned-names");
    expect(() => checkNames(dir)).toThrow(/tracked by git/);
    git("rm", "-q", "--cached", ".banned-names");
  });
});
