import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { parseVersion, readIdentity, ROOT, withVersion, type Identity } from "../scripts/pack.ts";

const SITE = join(ROOT, "site");

function escape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export function fill(html: string, id: Identity): string {
  const values: Record<string, string> = { name: id.name, description: id.description, version: id.version, repo: id.repo, owner: id.owner, license: id.license };
  const filled = html.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    const value = values[key];
    if (value === undefined) throw new Error(`site/index.html uses ${match}, which build.ts does not know. Known: ${Object.keys(values).join(", ")}`);
    return escape(value);
  });
  return filled;
}

export function replaceable(out: string, root = ROOT): boolean {
  const inDist = relative(join(root, "dist"), resolve(out));
  if (inDist !== "" && !inDist.startsWith("..") && !isAbsolute(inDist)) return true;
  return !existsSync(out) || readdirSync(out).length === 0;
}

export async function build(out: string, id: Identity): Promise<string> {
  if (!replaceable(out)) throw new Error(`${out} has files in it, and the build replaces its folder. Build into a folder under dist/ (the default is dist/site) or a new empty folder.`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const entries = ["site.ts", "demo.ts"].map((f) => join(SITE, f)).filter((f) => existsSync(f));
  const bundled = await Bun.build({ entrypoints: entries, outdir: out, minify: true, target: "browser" });
  if (!bundled.success) throw new Error(bundled.logs.map(String).join("\n"));
  writeFileSync(join(out, "index.html"), fill(readFileSync(join(SITE, "index.html"), "utf8"), id));
  cpSync(join(SITE, "style.css"), join(out, "style.css"));
  return out;
}

if (import.meta.main) {
  const [outArg, versionArg] = process.argv.slice(2);
  const base = readIdentity();
  const id = versionArg === undefined ? base : withVersion(base, parseVersion(versionArg));
  try {
    const out = await build(resolve(outArg ?? join(ROOT, "dist", "site")), id);
    console.log(`site for ${id.name} v${id.version} in ${out}`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 2;
  }
}
