import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./pack.ts";

export const BANNED_FILE = ".banned-names";

export type Banned =
  | { readonly kind: "words"; readonly words: readonly string[] }
  | { readonly kind: "none"; readonly why: string }
  | { readonly kind: "invalid"; readonly why: string };

export function parseBanned(text: string | null): Banned {
  if (text === null) return { kind: "none", why: `no ${BANNED_FILE} file` };
  const words = [...new Set(text.split("\n").map((l) => l.trim().toLowerCase()).filter((l) => l !== "" && !l.startsWith("#")))];
  const short = words.filter((w) => w.length < 3);
  if (short.length > 0) return { kind: "invalid", why: `${BANNED_FILE}: names shorter than 3 characters match almost every file: ${short.join(", ")}` };
  return words.length === 0 ? { kind: "none", why: `${BANNED_FILE} lists no names` } : { kind: "words", words };
}

export type Hit = { readonly where: string; readonly text: string };

function git(root: string, args: readonly string[]): { code: number; out: string } {
  const run = Bun.spawnSync(["git", ...args], { cwd: root });
  if (run.exitCode > 1) throw new Error(`git ${args[0]}: ${run.stderr.toString().trim()}`);
  return { code: run.exitCode, out: run.stdout.toString() };
}

export function findHits(root: string, words: readonly string[]): readonly Hit[] {
  const grep = git(root, ["grep", "--untracked", "-n", "-I", "-i", "-F", ...words.flatMap((w) => ["-e", w])]);
  const inText = grep.out.split("\n").filter((l) => l !== "").map((l) => {
    const [file = "", line = "", ...rest] = l.split(":");
    return { where: `${file}:${line}`, text: rest.join(":").trim() };
  });
  const paths = git(root, ["ls-files", "--cached", "--others", "--exclude-standard"]).out.split("\n").filter((p) => words.some((w) => p.toLowerCase().includes(w)));
  return [...inText, ...paths.map((p) => ({ where: p, text: "(file name)" }))];
}

export function isTracked(root: string, path: string): boolean {
  return git(root, ["ls-files", "--error-unmatch", "--", path]).code === 0;
}

export type NamesResult =
  | { readonly kind: "ok"; readonly words: number }
  | { readonly kind: "skipped"; readonly why: string }
  | { readonly kind: "hits"; readonly hits: readonly Hit[] }
  | { readonly kind: "invalid"; readonly why: string };

export function checkNames(root = ROOT): NamesResult {
  if (isTracked(root, BANNED_FILE)) return { kind: "invalid", why: `${BANNED_FILE} is tracked by git, so the list itself would ship. Run: git rm --cached ${BANNED_FILE}` };
  const file = join(root, BANNED_FILE);
  if (existsSync(file) && git(root, ["check-ignore", "-q", BANNED_FILE]).code !== 0) return { kind: "invalid", why: `${BANNED_FILE} is not in .gitignore, so git add -A would ship the list. Add a line ${BANNED_FILE} to .gitignore` };
  const banned = parseBanned(existsSync(file) ? readFileSync(file, "utf8") : null);
  if (banned.kind === "invalid") return banned;
  if (banned.kind === "none") return { kind: "skipped", why: banned.why };
  const hits = findHits(root, banned.words);
  return hits.length === 0 ? { kind: "ok", words: banned.words.length } : { kind: "hits", hits };
}

function main(): number {
  const result = checkNames();
  switch (result.kind) {
    case "ok":
      console.log(`names ok (${result.words} names from ${BANNED_FILE})`);
      return 0;
    case "skipped":
      console.log(`names skipped: ${result.why}. Put one name per line in ${BANNED_FILE} (gitignored).`);
      return 0;
    case "hits":
      console.error(result.hits.map((h) => `${h.where}: ${h.text}`).join("\n"));
      console.error(`A name from ${BANNED_FILE} is in the files above. Remove it before committing.`);
      return 1;
    case "invalid":
      console.error(result.why);
      return 1;
  }
}

if (import.meta.main) process.exitCode = main();
