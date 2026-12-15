import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { checkNames, type NamesResult } from "./names.ts";
import { afterSync, drift, MARKETPLACE, onDisk, parseJson, parseVersion, readIdentity, ROOT, sync, withVersion, zip, type Identity, type Version } from "./pack.ts";

export type Bump = "patch" | "minor" | "major";
const BUMPS: readonly Bump[] = ["patch", "minor", "major"];

export type Options = { readonly bump: Bump; readonly dry: boolean };

export function parseArgs(argv: readonly string[]): Options {
  let bump: Bump | null = null;
  let dry = false;
  for (const arg of argv) {
    if (arg === "--dry") dry = true;
    else if (BUMPS.some((b) => b === arg)) {
      if (bump !== null) throw new Error(`name one bump, got ${bump} and ${arg}`);
      bump = BUMPS.find((b) => b === arg) ?? null;
    } else throw new Error(`unknown argument "${arg}". Usage: bun run release [patch|minor|major] [--dry]`);
  }
  return { bump: bump ?? "patch", dry };
}

export function nextVersion(v: Version, bump: Bump): Version {
  const [major = 0, minor = 0, patch = 0] = v.split(".").map(Number);
  switch (bump) {
    case "major":
      return parseVersion(`${major + 1}.0.0`);
    case "minor":
      return parseVersion(`${major}.${minor + 1}.0`);
    case "patch":
      return parseVersion(`${major}.${minor}.${patch + 1}`);
  }
}

export type Target = { readonly version: Version; readonly kind: "untagged" | "resume" | "bump" };

export type Tags = { readonly all: ReadonlySet<string>; readonly atHead: ReadonlySet<string> };

export function chooseVersion(current: Version, tags: Tags, bump: Bump): Target {
  const tag = `v${current}`;
  if (!tags.all.has(tag)) return { version: current, kind: "untagged" };
  if (tags.atHead.has(tag)) return { version: current, kind: "resume" };
  return { version: nextVersion(current, bump), kind: "bump" };
}

export function describeTarget(t: Target, current: Version, bump: Bump): string {
  switch (t.kind) {
    case "untagged":
      return `v${current} is not tagged yet, so it ships as is`;
    case "resume":
      return `v${current} is tagged at HEAD, so this finishes that release`;
    case "bump":
      return `${bump} from ${current}`;
  }
}

export function setPackageVersion(packageJson: string, v: Version): string {
  const line = /^(\s*"version":\s*)"[^"]*"/m;
  if (!line.test(packageJson)) throw new Error('package.json has no "version" line');
  return packageJson.replace(line, `$1"${v}"`);
}

export type Carrier = { readonly where: string; readonly version: string | null };

export function disagreeing(carriers: readonly Carrier[], v: Version): readonly Carrier[] {
  return carriers.filter((c) => c.version !== v);
}

const VersionField = z.object({ version: z.string() });
const MarketplaceVersion = z.object({ plugins: z.tuple([z.object({ version: z.string() })]) });

function readJsonVersion(text: string | null, schema: "package" | "marketplace"): string | null {
  if (text === null) return null;
  const json = parseJson(text);
  return schema === "package" ? (VersionField.safeParse(json).data?.version ?? null) : (MarketplaceVersion.safeParse(json).data?.plugins[0].version ?? null);
}

type Run = { readonly code: number; readonly out: string };

function run(cmd: readonly string[], cwd = ROOT): Run {
  try {
    const r = Bun.spawnSync([...cmd], { cwd, stdout: "pipe", stderr: "pipe" });
    return { code: r.exitCode, out: `${r.stdout.toString()}${r.stderr.toString()}`.trim() };
  } catch (e) {
    return { code: 127, out: e instanceof Error ? e.message : String(e) };
  }
}

function must(cmd: readonly string[], cwd = ROOT): string {
  const r = run(cmd, cwd);
  if (r.code !== 0) throw new Error(`${cmd.join(" ")} failed:\n${r.out}`);
  return r.out;
}

export type Check = { readonly name: string; readonly kind: "ok" | "warn" | "fail"; readonly detail: string };

function gates(id: Identity, dry: boolean): readonly Check[] {
  const strict = (ok: boolean): Check["kind"] => (ok ? "ok" : dry ? "warn" : "fail");
  const branch = run(["git", "branch", "--show-current"]).out;
  const dirty = run(["git", "status", "--porcelain"]).out;
  const remote = run(["git", "remote", "get-url", "origin"]);
  const gh = run(["gh", "auth", "status"]);
  const names = checkNames(ROOT);
  const drifted = drift(ROOT, id);
  const tsc = run(["bunx", "tsc", "-p", "."]);
  const tests = run(["bun", "test"]);
  return [
    { name: "branch", kind: strict(branch === "main"), detail: branch === "main" ? "main" : `on ${branch || "a detached HEAD"}, releases go from main` },
    { name: "clean tree", kind: strict(dirty === ""), detail: dirty === "" ? "nothing uncommitted" : `uncommitted: ${dirty.split("\n").length} files` },
    { name: "origin", kind: strict(remote.code === 0), detail: remote.code === 0 ? remote.out : "no origin remote; create the GitHub repo first" },
    { name: "gh", kind: strict(gh.code === 0), detail: gh.code === 0 ? "signed in" : "gh is missing or signed out; run gh auth login" },
    namesCheck(names, strict),
    { name: "rendered files", kind: drifted.length === 0 ? "ok" : "fail", detail: drifted.length === 0 ? "match package.json" : `stale: ${drifted.map((d) => d.path).join(", ")}; run bun run sync` },
    { name: "typecheck", kind: tsc.code === 0 ? "ok" : "fail", detail: tsc.code === 0 ? "tsc passed" : tsc.out.split("\n").slice(0, 5).join(" / ") },
    { name: "tests", kind: tests.code === 0 ? "ok" : "fail", detail: /(\d+) pass/.exec(tests.out)?.[0] ?? tests.out.split("\n").slice(-3).join(" / ") },
  ];
}

function namesCheck(names: NamesResult, strict: (ok: boolean) => Check["kind"]): Check {
  switch (names.kind) {
    case "hits":
      return { name: "banned names", kind: "fail", detail: `${names.hits.length} hits; run bun run check:names` };
    case "invalid":
      return { name: "banned names", kind: "fail", detail: names.why };
    case "skipped":
      return { name: "banned names", kind: strict(false), detail: names.why };
    case "ok":
      return { name: "banned names", kind: "ok", detail: `${names.words} names, no hits` };
  }
}

function hasSite(root: string): boolean {
  return existsSync(join(root, "site", "build.ts"));
}

function buildSite(id: Identity, out: string): string {
  must(["bun", "site/build.ts", out, id.version]);
  return out;
}

function carriers(id: Identity, read: (path: string) => string | null, scratch: string, site: string | null): readonly Carrier[] {
  const made = zip(ROOT, id, join(scratch, `${id.name}.zip`));
  const inZip = run(["unzip", "-p", made.path, `${id.name}/${MARKETPLACE}`]);
  const list: Carrier[] = [
    { where: "package.json", version: readJsonVersion(read("package.json"), "package") },
    { where: MARKETPLACE, version: readJsonVersion(read(MARKETPLACE), "marketplace") },
    { where: `${id.name}.zip ${id.name}/${MARKETPLACE}`, version: readJsonVersion(inZip.code === 0 ? inZip.out : null, "marketplace") },
  ];
  if (site === null) return list;
  const page = readFileSync(join(site, "index.html"), "utf8");
  return [...list, { where: "site index.html", version: page.includes(`v${id.version}`) ? id.version : null }];
}

export function siteCommit(root: string, dir: string, message: string): string {
  const gitDir = must(["git", "rev-parse", "--absolute-git-dir"], root);
  const env = { ...process.env, GIT_DIR: gitDir, GIT_WORK_TREE: dir, GIT_INDEX_FILE: join(dir, "..", "pages-index") };
  const git = (args: readonly string[]) => {
    const r = Bun.spawnSync(["git", ...args], { cwd: dir, env, stdout: "pipe", stderr: "pipe" });
    if (r.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr.toString().trim()}`);
    return r.stdout.toString().trim();
  };
  git(["add", "-A"]);
  return git(["commit-tree", git(["write-tree"]), "-m", message]);
}

function pages(id: Identity, site: string): string {
  const commit = siteCommit(ROOT, site, `Site for v${id.version}`);
  must(["git", "push", "-f", "origin", `${commit}:refs/heads/gh-pages`]);
  const repo = `repos/${id.owner}/${id.name}/pages`;
  if (run(["gh", "api", repo]).code !== 0) must(["gh", "api", "-X", "POST", repo, "-f", "source[branch]=gh-pages", "-f", "source[path]=/"]);
  return `https://${id.owner.toLowerCase()}.github.io/${id.name}/`;
}

async function main(argv: readonly string[]): Promise<number> {
  let o: Options;
  try {
    o = parseArgs(argv);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    return 2;
  }
  const current = readIdentity();
  const list = (args: readonly string[]) => new Set(run(["git", "tag", "--list", ...args, "v*"]).out.split("\n").filter((t) => t !== ""));
  const tags: Tags = { all: list([]), atHead: list(["--points-at", "HEAD"]) };
  const target = chooseVersion(current.version, tags, o.bump);
  const id = withVersion(current, target.version);
  const packageFile = join(ROOT, "package.json");
  const packageJson = setPackageVersion(readFileSync(packageFile, "utf8"), id.version);
  console.log(`release ${id.name} ${id.version} (${describeTarget(target, current.version, o.bump)}), tag v${id.version}`);

  const checks = gates(current, o.dry);
  for (const c of checks) console.log(`  ${c.kind.padEnd(4)} ${c.name.padEnd(14)} ${c.detail}`);
  if (checks.some((c) => c.kind === "fail")) {
    console.error("Stopped: fix the failing checks above.");
    return 1;
  }

  const scratch = mkdtempSync(join(tmpdir(), "release-"));
  try {
    const site = hasSite(ROOT) ? buildSite(id, join(scratch, "site")) : null;
    const agree = (read: (path: string) => string | null): boolean => {
      const found = carriers(id, read, scratch, site);
      console.log(`version ${id.version} in every file that carries it:`);
      for (const c of found) console.log(`  ${(c.version ?? "missing").padEnd(10)} ${c.where}`);
      const off = disagreeing(found, id.version);
      if (off.length > 0) console.error(`Stopped: ${off.map((c) => c.where).join(", ")} disagree.${o.dry ? "" : " Undo the version change with: git checkout -- ."}`);
      return off.length === 0;
    };
    if (o.dry) {
      const planned = afterSync(ROOT, id);
      if (!agree((path) => (path === "package.json" ? packageJson : planned(path)))) return 1;
      console.log(`dry run: nothing written, tagged, pushed or published. Pages: ${site === null ? "no site/, skipped" : "site/ built, the same folder gh-pages would get"}.`);
      return 0;
    }
    if (target.kind === "bump") {
      writeFileSync(packageFile, packageJson);
      sync(ROOT, id);
    }
    if (!agree(onDisk(ROOT))) return 1;
    if (target.kind === "bump") {
      must(["git", "add", "-A"]);
      must(["git", "commit", "-m", `Release v${id.version}`]);
    }
    const made = zip(ROOT, id);
    if (!tags.all.has(`v${id.version}`)) must(["git", "tag", "-a", `v${id.version}`, "-m", `v${id.version}`]);
    must(["git", "push", "origin", "main", `v${id.version}`]);
    const exists = run(["gh", "release", "view", `v${id.version}`]).code === 0;
    if (exists) must(["gh", "release", "upload", `v${id.version}`, made.path, "--clobber"]);
    else must(["gh", "release", "create", `v${id.version}`, made.path, "--title", `v${id.version}`, "--generate-notes"]);
    console.log(`released v${id.version} with ${id.name}.zip (${made.bytes} bytes): ${id.repo}/releases/tag/v${id.version}`);
    if (site !== null) console.log(`site: ${pages(id, site)}`);
    return 0;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
