import { describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  checkZip,
  drift,
  MARKETPLACE,
  marketplace,
  parseIdentity,
  parseVersion,
  render,
  ROOT,
  setInstallBlock,
  setSkillName,
  SKILL_MD,
  skillName,
  sync,
  withVersion,
  zip,
  type Identity,
} from "./pack.ts";

const PKG = {
  name: "my-skill",
  version: "1.2.3",
  description: "Does one thing well",
  author: { name: "Someone", url: "https://github.com/someone" },
  license: "MIT",
  keywords: ["one"],
};
const ID: Identity = parseIdentity(PKG);
const SKILL = "---\nname: old-name\ndescription: Use when x. name: not this one\n---\n\n# Body\nname: stays\n";

describe("parseIdentity", () => {
  test("derives owner and repo from the GitHub profile", () => {
    expect(ID.owner).toBe("someone");
    expect(ID.repo).toBe("https://github.com/someone/my-skill");
  });

  test.each([
    [{ ...PKG, name: "My-Skill" }, /name/],
    [{ ...PKG, name: "a" }, /name/],
    [{ ...PKG, name: "-skill" }, /name/],
    [{ ...PKG, name: "x".repeat(65) }, /name/],
    [{ ...PKG, name: "my-skill-" }, /name/],
    [{ ...PKG, name: "my--skill" }, /name/],
    [{ ...PKG, version: "1.0" }, /version/],
    [{ ...PKG, version: "v1.0.0" }, /version/],
    [{ ...PKG, version: "1.0.0-beta.1" }, /version/],
    [{ ...PKG, description: "   " }, /description/],
    [{ ...PKG, author: { name: "x", url: "https://gitlab.com/x" } }, /GitHub profile/],
    [{ ...PKG, author: { name: "x", url: "https://github.com/x/repo" } }, /GitHub profile/],
    [{ ...PKG, keywords: "one" }, /keywords/],
    [null, /root/],
    [[], /root/],
  ])("rejects %p", (json, why) => {
    expect(() => parseIdentity(json)).toThrow(why);
  });

  test("parseVersion rejects what release would mis-tag", () => {
    expect(() => parseVersion("1.2")).toThrow();
    expect(parseVersion("1.2.10")).toBe(parseVersion("1.2.10"));
  });
});

describe("render", () => {
  test("setSkillName changes only the frontmatter name line", () => {
    const out = setSkillName(SKILL, ID.name);
    expect(skillName(out)).toBe("my-skill");
    expect(out).toContain("description: Use when x. name: not this one");
    expect(out).toContain("# Body\nname: stays");
  });

  test("setSkillName refuses a SKILL.md without frontmatter", () => {
    expect(() => setSkillName("# no frontmatter\n", ID.name)).toThrow(/frontmatter/);
  });

  test("the root marketplace points at ./skill and the zip's at ./, both with the version", () => {
    const root = JSON.parse(marketplace(ID, "./skill"));
    const inZip = JSON.parse(marketplace(withVersion(ID, parseVersion("2.0.0")), "./"));
    expect(root.plugins[0]).toMatchObject({ name: "my-skill", source: "./skill", version: "1.2.3", strict: false, skills: ["./"] });
    expect(inZip.plugins[0]).toMatchObject({ source: "./", version: "2.0.0" });
  });

  test("the install block lands between the markers and nowhere else", () => {
    const md = "# Title\n\n<!-- install:start -->\nstale\n<!-- install:end -->\n\n## Use\n";
    const out = setInstallBlock(md, ID);
    expect(out).toContain("npx skills add someone/my-skill");
    expect(out).toContain("https://github.com/someone/my-skill/releases/latest/download/my-skill.zip");
    expect(out).not.toContain("stale");
    expect(out.endsWith("<!-- install:end -->\n\n## Use\n")).toBe(true);
    expect(setInstallBlock(out, ID)).toBe(out);
    expect(setInstallBlock("# no markers\n", ID)).toBe("# no markers\n");
    expect(() => setInstallBlock("<!-- install:end -->\n<!-- install:start -->\n", ID)).toThrow(/needs a line/);
    expect(() => setInstallBlock("<!-- install:start -->\nno end\n", ID)).toThrow(/needs a line/);
    const prose = "Keep the `<!-- install:start -->` block in your README.\n";
    expect(setInstallBlock(prose, ID)).toBe(prose);
  });

  test("render is stable: rendering its own output changes nothing", () => {
    const files = new Map([["skill/SKILL.md", SKILL], ["README.md", "<!-- install:start --><!-- install:end -->"]]);
    const once = render(ID, (p) => files.get(p) ?? null, ["README.md", "gone.md"]);
    const again = render(ID, (p) => once.find((r) => r.path === p)?.content ?? null, ["README.md"]);
    expect(again).toEqual(once);
    expect(once.map((r) => r.path)).toEqual([".claude-plugin/marketplace.json", "skill/SKILL.md", "README.md"]);
  });

  test("this repo has no drift from package.json", () => {
    expect(drift()).toEqual([]);
  });
});

describe("checkZip", () => {
  const good = new Map([
    ["my-skill/SKILL.md", setSkillName(SKILL, ID.name)],
    ["my-skill/.claude-plugin/marketplace.json", marketplace(ID, "./")],
  ]);
  const read = (files: Map<string, string>) => (e: string) => files.get(e) ?? null;

  test("a zip with only the skill folder, its SKILL.md and manifest passes", () => {
    expect(checkZip([...good.keys(), "my-skill/lib/"], read(good), ID)).toEqual([]);
  });

  test("names every problem", () => {
    const bad = new Map(good);
    bad.set("my-skill/SKILL.md", SKILL);
    bad.set("my-skill/.claude-plugin/marketplace.json", marketplace(withVersion(ID, parseVersion("9.9.9")), "./"));
    expect(checkZip(["stray.txt", ...bad.keys()], read(bad), ID).map((p) => p.kind)).toEqual(["outside-folder", "wrong-name", "wrong-version"]);
    expect(checkZip([], () => null, ID).map((p) => p.kind)).toEqual(["missing", "missing"]);
    const broken = new Map(good);
    broken.set("my-skill/.claude-plugin/marketplace.json", "{ not json");
    expect(checkZip([...broken.keys()], read(broken), ID).map((p) => p.kind)).toEqual(["unreadable"]);
  });
});

describe("zip", () => {
  test("builds from the committed skill/ and installs as a marketplace folder", () => {
    const dir = mkdtempSync(join(tmpdir(), "pack-"));
    try {
      cpSync(join(ROOT, "skill"), join(dir, "skill"), { recursive: true });
      writeFileSync(join(dir, "skill", "SKILL.md"), setSkillName(readFileSync(join(ROOT, "skill", "SKILL.md"), "utf8"), ID.name));
      for (const args of [["init", "-q"], ["add", "-A"], ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "t"]]) {
        expect(Bun.spawnSync(["git", ...args], { cwd: dir }).exitCode).toBe(0);
      }
      const made = zip(dir, ID);
      expect(made.path).toBe(join(dir, "dist", "my-skill.zip"));
      expect(made.entries).toBeGreaterThan(3);
      expect(Bun.spawnSync(["unzip", "-q", made.path, "-d", join(dir, "out")]).exitCode).toBe(0);
      expect(readdirSync(join(dir, "out"))).toEqual(["my-skill"]);
      expect(JSON.parse(readFileSync(join(dir, "out", "my-skill", ".claude-plugin", "marketplace.json"), "utf8")).plugins[0].source).toBe("./");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("sync before the first commit", () => {
  test("renders a README that git does not track yet, and skips ignored ones", () => {
    const dir = mkdtempSync(join(tmpdir(), "fresh-"));
    try {
      expect(Bun.spawnSync(["git", "init", "-q"], { cwd: dir }).exitCode).toBe(0);
      const block = "<!-- install:start -->\nold\n<!-- install:end -->\n";
      writeFileSync(join(dir, "package.json"), JSON.stringify(PKG));
      cpSync(join(ROOT, "skill", "SKILL.md"), join(dir, "skill", "SKILL.md"), { recursive: true });
      writeFileSync(join(dir, "README.md"), block);
      writeFileSync(join(dir, ".gitignore"), "notes.md\n");
      writeFileSync(join(dir, "notes.md"), block);
      expect(sync(dir).toSorted()).toEqual([MARKETPLACE, "README.md", SKILL_MD]);
      expect(readFileSync(join(dir, "README.md"), "utf8")).toContain("my-skill");
      expect(readFileSync(join(dir, "notes.md"), "utf8")).toBe(block);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("skill/ runs on its own", () => {
  const scan = new Bun.Transpiler({ loader: "ts" });
  const shipped = readdirSync(join(ROOT, "skill"), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.split("/").includes("tests") && !f.split("/").includes("node_modules"))
    .map((f) => join("skill", f));

  for (const file of shipped) test(`${file} imports only node: and files inside skill/, with .ts extensions`, () => {
    const source = readFileSync(join(ROOT, file), "utf8");
    for (const { path } of scan.scanImports(source.replace(/^#!.*\n/, ""))) {
      const ok = path.startsWith("node:") || (path.startsWith(".") && path.endsWith(".ts") && join(file, "..", path).startsWith("skill/"));
      expect(ok ? path : `bad import ${path}`).toBe(path);
    }
    expect(source).not.toMatch(/\bBun\./);
  });
});
