import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

export const ROOT = join(import.meta.dir, "..");

const Name = z
  .string()
  .min(2, "use 2 to 64 characters")
  .max(64, "use 2 to 64 characters")
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "use a-z and 0-9, words joined by single hyphens, no hyphen at either end")
  .brand<"Name">();
const Version = z.string().regex(/^\d+\.\d+\.\d+$/, "use MAJOR.MINOR.PATCH").brand<"Version">();
export type Name = z.output<typeof Name>;
export type Version = z.output<typeof Version>;

const PackageJson = z.object({
  name: Name,
  version: Version,
  description: z.string().trim().min(1),
  author: z.object({
    name: z.string().trim().min(1),
    url: z.string().regex(/^https:\/\/github\.com\/[A-Za-z0-9-]+$/, "must be your GitHub profile, https://github.com/<owner>"),
  }),
  license: z.string().trim().min(1),
  keywords: z.array(z.string()),
});

export type Identity = z.output<typeof PackageJson> & { readonly owner: string; readonly repo: string };

export function parseIdentity(json: unknown): Identity {
  const parsed = PackageJson.safeParse(json);
  if (!parsed.success) {
    throw new Error(`package.json: ${parsed.error.issues.map((i) => `${i.path.join(".") || "root"} ${i.message}`).join("; ")}`);
  }
  const owner = parsed.data.author.url.slice("https://github.com/".length);
  return { ...parsed.data, owner, repo: `https://github.com/${owner}/${parsed.data.name}` };
}

export function readIdentity(root = ROOT): Identity {
  return parseIdentity(JSON.parse(readFileSync(join(root, "package.json"), "utf8")));
}

export function parseVersion(text: string): Version {
  return Version.parse(text);
}

export function withVersion(id: Identity, version: Version): Identity {
  return { ...id, version };
}

export type Source = "./skill" | "./";

export const MARKETPLACE = ".claude-plugin/marketplace.json";
export const SKILL_MD = "skill/SKILL.md";
const INSTALL_START = "<!-- install:start -->";
const INSTALL_END = "<!-- install:end -->";

export function marketplace(id: Identity, source: Source): string {
  const owner = { name: id.author.name, url: id.author.url };
  const plugin = {
    name: id.name,
    source,
    description: id.description,
    version: id.version,
    author: owner,
    homepage: id.repo,
    repository: id.repo,
    license: id.license,
    keywords: id.keywords,
    strict: false,
    skills: ["./"],
  };
  return `${JSON.stringify({ name: id.name, description: id.description, owner, plugins: [plugin] }, null, 2)}\n`;
}

export function setSkillName(skillMd: string, name: Name): string {
  const front = /^---\n([\s\S]*?)\n---\n/.exec(skillMd);
  if (front?.[1] === undefined || !/^name:.*$/m.test(front[1])) throw new Error(`${SKILL_MD} needs frontmatter with a name: line`);
  return skillMd.replace(front[0], `---\n${front[1].replace(/^name:.*$/m, `name: ${name}`)}\n---\n`);
}

export function skillName(skillMd: string): string | null {
  const front = /^---\n([\s\S]*?)\n---\n/.exec(skillMd)?.[1];
  return front === undefined ? null : (/^name:\s*(.+?)\s*$/m.exec(front)?.[1] ?? null);
}

export function installBlock(id: Identity): string {
  const { owner, name } = id;
  return [
    "## Install",
    "",
    "```sh",
    `npx skills add ${owner}/${name}`,
    "```",
    "",
    `That is the whole install for most agents. The [skills CLI](https://www.npmjs.com/package/skills) finds the \`${name}\` skill in this repo, asks which of your agents should get it, and asks whether to install it for you (\`-g\`) or for the current project only. It needs Node 22.20 or later. Claude Code reads the skill from \`~/.claude/skills/${name}\`; most other agents read \`~/.agents/skills/${name}\`. Update with \`npx skills update\`.`,
    "",
    "### Claude Code plugin, if you want updates delivered",
    "",
    "```sh",
    `claude plugin install ${name} --marketplace ${owner}/${name}`,
    "```",
    "",
    `The skill is then \`/${name}:${name}\`. Claude Code leaves auto-update off for marketplaces you add yourself: turn it on in \`/plugin\` > Marketplaces > \`${name}\`, or run \`claude plugin update ${name}@${name}\`. Use either this or \`npx skills add\` in Claude Code, not both.`,
    "",
    "### Claude app (claude.ai and the desktop app)",
    "",
    "1. Turn on code execution: Settings > Capabilities > Code execution and file creation.",
    `2. Download [\`${name}.zip\`](${id.repo}/releases/latest/download/${name}.zip) from the latest release.`,
    `3. Open Customize > Skills, click \`+\`, then \`Upload a skill\`, and choose \`${name}.zip\`.`,
    "",
    "### Ask your agent to install it",
    "",
    "```text",
    `Install the ${name} skill from ${id.repo} with \`npx skills add ${owner}/${name} -g\`, then tell me how to use it.`,
    "```",
    "",
    "### By hand",
    "",
    "```sh",
    `git clone ${id.repo}.git`,
    "mkdir -p ~/.claude/skills",
    `ln -s "$PWD/${name}/skill" ~/.claude/skills/${name}`,
    "```",
  ].join("\n");
}

function markerLine(markdown: string, marker: string): number {
  return new RegExp(`^${marker}$`, "m").exec(markdown)?.index ?? -1;
}

export function setInstallBlock(markdown: string, id: Identity): string {
  const start = markerLine(markdown, INSTALL_START);
  const end = markerLine(markdown, INSTALL_END);
  if (start === -1 && end === -1) return markdown;
  if (start === -1 || end < start) throw new Error(`a line ${INSTALL_START} needs a line ${INSTALL_END} after it`);
  return `${markdown.slice(0, start + INSTALL_START.length)}\n${installBlock(id)}\n${markdown.slice(end)}`;
}

export type Rendered = { readonly path: string; readonly content: string };

export function render(id: Identity, read: (path: string) => string | null, markdown: readonly string[]): readonly Rendered[] {
  const skillMd = read(SKILL_MD);
  if (skillMd === null) throw new Error(`${SKILL_MD} is missing`);
  return [
    { path: MARKETPLACE, content: marketplace(id, "./skill") },
    { path: SKILL_MD, content: setSkillName(skillMd, id.name) },
    ...markdown.flatMap((path) => {
      const text = read(path);
      return text === null ? [] : [{ path, content: setInstallBlock(text, id) }];
    }),
  ];
}

function git(root: string, args: readonly string[]): string {
  const run = Bun.spawnSync(["git", ...args], { cwd: root });
  if (run.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr.toString().trim()}`);
  return run.stdout.toString();
}

function repoMarkdown(root: string): readonly string[] {
  if (!existsSync(join(root, ".git"))) return [];
  return git(root, ["ls-files", "--cached", "--others", "--exclude-standard", "--", "*.md"]).split("\n").filter((p) => p !== "" && !p.startsWith("skill/"));
}

function reader(root: string): (path: string) => string | null {
  return (path) => {
    const file = join(root, path);
    return existsSync(file) ? readFileSync(file, "utf8") : null;
  };
}

export type Drift = { readonly path: string };

export function afterSync(root: string, id: Identity): (path: string) => string | null {
  const disk = reader(root);
  const files = new Map(render(id, disk, repoMarkdown(root)).map((r) => [r.path, r.content]));
  return (path) => files.get(path) ?? disk(path);
}

export function onDisk(root: string): (path: string) => string | null {
  return reader(root);
}

export function drift(root = ROOT, id = readIdentity(root)): readonly Drift[] {
  const read = reader(root);
  return render(id, read, repoMarkdown(root)).filter((r) => read(r.path) !== r.content).map((r) => ({ path: r.path }));
}

export function sync(root = ROOT, id = readIdentity(root)): readonly string[] {
  const read = reader(root);
  const changed = render(id, read, repoMarkdown(root)).filter((r) => read(r.path) !== r.content);
  for (const r of changed) {
    mkdirSync(dirname(join(root, r.path)), { recursive: true });
    writeFileSync(join(root, r.path), r.content);
  }
  return changed.map((r) => r.path);
}

export type ZipProblem =
  | { readonly kind: "outside-folder"; readonly entry: string }
  | { readonly kind: "missing"; readonly entry: string }
  | { readonly kind: "wrong-name"; readonly file: string; readonly found: string | null }
  | { readonly kind: "wrong-version"; readonly found: string }
  | { readonly kind: "unreadable"; readonly file: string };

export function describeZipProblem(p: ZipProblem, id: Identity): string {
  switch (p.kind) {
    case "outside-folder":
      return `${p.entry} is outside ${id.name}/`;
    case "missing":
      return `${p.entry} is missing`;
    case "wrong-name":
      return `${p.file} names "${p.found ?? "nothing"}", expected "${id.name}". Commit skill/ after \`bun run sync\`.`;
    case "wrong-version":
      return `the zip's marketplace.json says ${p.found}, expected ${id.version}`;
    case "unreadable":
      return `${p.file} is not a marketplace manifest with one plugin whose source is "./"`;
  }
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function checkZip(entries: readonly string[], read: (entry: string) => string | null, id: Identity): readonly ZipProblem[] {
  const folder = `${id.name}/`;
  const manifestEntry = `${folder}${MARKETPLACE}`;
  const skillEntry = `${folder}SKILL.md`;
  const problems: ZipProblem[] = entries.filter((e) => !e.startsWith(folder)).map((entry) => ({ kind: "outside-folder", entry }));
  for (const entry of [skillEntry, manifestEntry]) if (!entries.includes(entry)) problems.push({ kind: "missing", entry });
  const skillMd = read(skillEntry);
  if (skillMd !== null && skillName(skillMd) !== id.name) problems.push({ kind: "wrong-name", file: skillEntry, found: skillName(skillMd) });
  const manifest = read(manifestEntry);
  if (manifest !== null) {
    const parsed = z
      .object({ name: z.string(), plugins: z.tuple([z.object({ name: z.string(), version: z.string(), source: z.literal("./") })]) })
      .safeParse(parseJson(manifest));
    if (!parsed.success) problems.push({ kind: "unreadable", file: manifestEntry });
    else {
      const plugin = parsed.data.plugins[0];
      if (parsed.data.name !== id.name || plugin.name !== id.name) problems.push({ kind: "wrong-name", file: manifestEntry, found: plugin.name });
      if (plugin.version !== id.version) problems.push({ kind: "wrong-version", found: plugin.version });
    }
  }
  return problems;
}

export type Zip = { readonly path: string; readonly entries: number; readonly bytes: number };

export function zip(root: string, id: Identity, out = join(root, "dist", `${id.name}.zip`)): Zip {
  mkdirSync(dirname(out), { recursive: true });
  git(root, [
    "archive",
    "--format=zip",
    `--prefix=${id.name}/`,
    `--add-virtual-file=${id.name}/${MARKETPLACE}:${marketplace(id, "./")}`,
    "-o",
    out,
    "HEAD:skill",
  ]);
  const list = Bun.spawnSync(["unzip", "-Z1", out]);
  if (list.exitCode !== 0) throw new Error(`unzip -Z1 ${out}: ${list.stderr.toString().trim()}`);
  const entries = list.stdout.toString().split("\n").filter((e) => e !== "");
  const read = (entry: string) => {
    const r = Bun.spawnSync(["unzip", "-p", out, entry]);
    return r.exitCode === 0 ? r.stdout.toString() : null;
  };
  const problems = checkZip(entries, read, id);
  if (problems.length > 0) throw new Error(`${out}:\n${problems.map((p) => `  ${describeZipProblem(p, id)}`).join("\n")}`);
  return { path: out, entries: entries.length, bytes: statSync(out).size };
}

export function dirtySkill(root = ROOT): boolean {
  return git(root, ["status", "--porcelain", "--", "skill"]).trim() !== "";
}

function main(argv: readonly string[]): number {
  const [verb, out] = argv;
  const id = readIdentity();
  switch (verb) {
    case "sync": {
      const changed = sync(ROOT, id);
      if (changed.length > 0) console.log(`rendered from package.json: ${changed.join(", ")}`);
      return 0;
    }
    case "check": {
      const off = drift(ROOT, id);
      if (off.length === 0) return 0;
      console.error(`out of date with package.json: ${off.map((d) => d.path).join(", ")}. Run \`bun run sync\`.`);
      return 1;
    }
    case "zip": {
      if (dirtySkill()) console.error("skill/ has uncommitted changes. The zip holds the last commit.");
      const made = zip(ROOT, id, out);
      console.log(`${made.path}: ${made.entries} entries under ${id.name}/, ${made.bytes} bytes`);
      return 0;
    }
    default:
      console.error("Usage: bun scripts/pack.ts sync | check | zip [out.zip]");
      return 2;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
