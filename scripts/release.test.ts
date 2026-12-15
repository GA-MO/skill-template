import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseVersion } from "./pack.ts";
import { chooseVersion, disagreeing, nextVersion, parseArgs, setPackageVersion, siteCommit } from "./release.ts";

const v = parseVersion;

describe("parseArgs", () => {
  test("defaults to a patch, reads one bump and --dry", () => {
    expect(parseArgs([])).toEqual({ bump: "patch", dry: false });
    expect(parseArgs(["--dry", "minor"])).toEqual({ bump: "minor", dry: true });
  });

  test.each([[["minor", "major"]], [["--dryrun"]], [["1.2.3"]], [["Patch"]]])("rejects %p", (argv) => {
    expect(() => parseArgs(argv)).toThrow();
  });
});

describe("versions", () => {
  test("bumps reset the lower parts", () => {
    expect(nextVersion(v("1.2.3"), "patch")).toBe(v("1.2.4"));
    expect(nextVersion(v("1.2.3"), "minor")).toBe(v("1.3.0"));
    expect(nextVersion(v("1.2.3"), "major")).toBe(v("2.0.0"));
    expect(nextVersion(v("0.9.9"), "patch")).toBe(v("0.9.10"));
  });

  test("an untagged version ships as is, so a release that stopped after its bump commit resumes", () => {
    expect(chooseVersion(v("0.1.0"), { all: new Set(), atHead: new Set() }, "minor")).toEqual({ version: v("0.1.0"), kind: "untagged" });
    expect(chooseVersion(v("0.1.0"), { all: new Set(["v0.1.0"]), atHead: new Set() }, "minor")).toEqual({ version: v("0.2.0"), kind: "bump" });
  });

  test("a release that stopped after tagging is finished, not bumped again", () => {
    expect(chooseVersion(v("0.1.1"), { all: new Set(["v0.1.0", "v0.1.1"]), atHead: new Set(["v0.1.1"]) }, "patch")).toEqual({ version: v("0.1.1"), kind: "resume" });
  });

  test("setPackageVersion changes only the version line and keeps the formatting", () => {
    const pkg = '{\n  "name": "x",\n  "version": "0.1.0",\n  "devDependencies": { "zod": "4.6.7" }\n}\n';
    expect(setPackageVersion(pkg, v("0.2.0"))).toBe(pkg.replace('"0.1.0"', '"0.2.0"'));
    expect(() => setPackageVersion('{ "name": "x" }', v("0.2.0"))).toThrow(/no "version"/);
  });

  test("disagreeing names every carrier off the target, missing ones included", () => {
    const rows = [
      { where: "package.json", version: "0.2.0" },
      { where: "marketplace", version: "0.1.0" },
      { where: "zip", version: null },
    ];
    expect(disagreeing(rows, v("0.2.0")).map((r) => r.where)).toEqual(["marketplace", "zip"]);
  });
});

test("siteCommit makes a commit of the built site without touching the branch, index or work tree", () => {
  const dir = mkdtempSync(join(tmpdir(), "pages-"));
  try {
    const repo = join(dir, "repo");
    const site = join(dir, "site");
    mkdirSync(repo);
    mkdirSync(join(site, "assets"), { recursive: true });
    const git = (...args: string[]) => Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd: repo }).stdout.toString().trim();
    git("init", "-q", "-b", "main");
    writeFileSync(join(repo, "a.txt"), "a\n");
    git("add", "-A");
    git("commit", "-qm", "a");
    writeFileSync(join(site, "index.html"), "<h1>hi</h1>\n");
    writeFileSync(join(site, "assets", "x.js"), "1\n");
    const head = git("rev-parse", "HEAD");
    const commit = siteCommit(repo, site, "Site for v1.0.0");
    expect(git("ls-tree", "-r", "--name-only", commit).split("\n")).toEqual(["assets/x.js", "index.html"]);
    expect(git("rev-parse", "HEAD")).toBe(head);
    expect(git("status", "--porcelain")).toBe("");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
