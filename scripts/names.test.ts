import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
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
    const banned = parseBanned("ab\nfine\n");
    expect(banned.kind).toBe("invalid");
    if (banned.kind === "invalid") expect(banned.why).toContain("shorter than 3");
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
    unlinkSync(join(dir, "for-foo.bar.txt"));
    expect(checkNames(dir).kind).toBe("ok");
  });

  test("catches a name in a file that is not added yet, so the next commit cannot ship it", () => {
    writeFileSync(join(dir, "notes.md"), "draft for quuxly\n");
    writeFileSync(join(dir, "quuxly-plan.txt"), "plain\n");
    const result = checkNames(dir);
    expect(result.kind).toBe("hits");
    if (result.kind === "hits") expect(result.hits.map((h) => h.where)).toEqual(["notes.md:1", "quuxly-plan.txt"]);
    unlinkSync(join(dir, "notes.md"));
    unlinkSync(join(dir, "quuxly-plan.txt"));
    expect(checkNames(dir).kind).toBe("ok");
  });

  test("ignored files are not checked", () => {
    writeFileSync(join(dir, ".gitignore"), ".banned-names\nscratch.txt\n");
    writeFileSync(join(dir, "scratch.txt"), "quuxly\n");
    expect(checkNames(dir).kind).toBe("ok");
    unlinkSync(join(dir, "scratch.txt"));
  });

  test("refuses to run when the list is not gitignored, before it reports the list as its own hit", () => {
    writeFileSync(join(dir, ".gitignore"), "");
    const result = checkNames(dir);
    expect(result.kind).toBe("invalid");
    if (result.kind === "invalid") expect(result.why).toContain("not in .gitignore");
    writeFileSync(join(dir, ".gitignore"), ".banned-names\n");
  });

  test("refuses to run when the list itself is tracked", () => {
    git("add", "-f", ".banned-names");
    const result = checkNames(dir);
    expect(result.kind).toBe("invalid");
    if (result.kind === "invalid") expect(result.why).toContain("git rm --cached .banned-names");
    git("rm", "-q", "--cached", ".banned-names");
  });
});
