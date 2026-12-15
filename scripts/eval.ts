import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { act, claudeVersion, judge, probe, type Fired } from "./claude.ts";
import { parseJson, ROOT, SKILL_MD, skillName } from "./pack.ts";

const Id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "use a-z, 0-9 and -");
const Trigger = z.strictObject({ id: Id, prompt: z.string().trim().min(1), expect: z.boolean() });
const Case = z.strictObject({ id: Id, prompt: z.string().trim().min(1), criterion: z.string().trim().min(1) });
export type Trigger = z.output<typeof Trigger>;
export type Case = z.output<typeof Case>;

export type Suite = "triggers" | "cases";
const SUITES: readonly Suite[] = ["triggers", "cases"];
const DEFAULT_RUNS: Record<Suite, number> = { triggers: 1, cases: 3 };
const TIMEOUT_MS: Record<Suite | "judge", number> = { triggers: 120_000, cases: 300_000, judge: 120_000 };

export type Options = {
  readonly suites: readonly Suite[];
  readonly only: ReadonlySet<string> | null;
  readonly runs: number | null;
  readonly jobs: number;
  readonly model: string;
  readonly judge: string;
};

export const USAGE = "Usage: bun run eval [triggers|cases] [--only id,id] [--runs 1-10] [--jobs 1-8] [--model opus] [--judge opus]";

function intFlag(name: string, value: string | undefined, min: number, max: number): number {
  const n = Number(value);
  if (value === undefined || !/^\d+$/.test(value) || n < min || n > max) throw new Error(`${name} takes a whole number from ${min} to ${max}, got "${value ?? ""}"`);
  return n;
}

export function parseArgs(argv: readonly string[]): Options {
  const suites: Suite[] = [];
  let only: Set<string> | null = null;
  let runs: number | null = null;
  let jobs = 3;
  let model = "opus";
  let judgeModel = "opus";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    const value = argv[i + 1];
    const take = (): string => {
      if (value === undefined || value.startsWith("--") || value.trim() === "") throw new Error(`${arg} needs a value`);
      i++;
      return value;
    };
    if (arg === "triggers" || arg === "cases") {
      if (suites.includes(arg)) throw new Error(`${arg} is named twice`);
      suites.push(arg);
    } else if (arg === "--only") {
      const ids = take().split(",").map((s) => s.trim());
      if (ids.some((s) => s === "")) throw new Error("--only takes ids separated by commas, with no empty ones");
      only = new Set([...(only ?? []), ...ids]);
    } else if (arg === "--runs") runs = intFlag("--runs", take(), 1, 10);
    else if (arg === "--jobs") jobs = intFlag("--jobs", take(), 1, 8);
    else if (arg === "--model") model = take();
    else if (arg === "--judge") judgeModel = take();
    else throw new Error(`unknown argument "${arg}"`);
  }
  return { suites: suites.length === 0 ? SUITES : suites, only, runs, jobs, model, judge: judgeModel };
}

function parseFile<T>(path: string, schema: z.ZodType<T>): readonly T[] {
  if (!existsSync(path)) return [];
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new Error(`${path} is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  const parsed = z.array(schema).safeParse(json);
  if (!parsed.success) throw new Error(`${path}: ${parsed.error.issues.map((i) => `[${i.path.join(".")}] ${i.message}`).join("; ")}`);
  return parsed.data;
}

export type Suites = { readonly triggers: readonly Trigger[]; readonly cases: readonly Case[] };

export function selectCases(all: Suites, o: Options): Suites {
  const ids = [...all.triggers, ...all.cases].map((c) => c.id);
  const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (twice.length > 0) throw new Error(`each id must be unique across triggers.json and cases.json: ${[...new Set(twice)].join(", ")}`);
  const prompts = all.triggers.map((t) => t.prompt);
  const samePrompt = all.triggers.filter((t, i) => prompts.indexOf(t.prompt) !== i);
  if (samePrompt.length > 0) throw new Error(`two triggers share a prompt: ${samePrompt.map((t) => t.id).join(", ")}`);
  const unknown = [...(o.only ?? [])].filter((id) => !ids.includes(id));
  if (unknown.length > 0) throw new Error(`--only names unknown ids: ${unknown.join(", ")}. Known: ${ids.join(", ")}`);
  const keep = <T extends { id: string }>(suite: Suite, list: readonly T[]) => (o.suites.includes(suite) ? list.filter((c) => o.only === null || o.only.has(c.id)) : []);
  const picked = { triggers: keep("triggers", all.triggers), cases: keep("cases", all.cases) };
  if (picked.triggers.length + picked.cases.length === 0) throw new Error("nothing to run: the selection is empty");
  return picked;
}

export function loadCases(root: string, o: Options): Suites {
  return selectCases(
    { triggers: parseFile(join(root, "evals", "triggers.json"), Trigger), cases: parseFile(join(root, "evals", "cases.json"), Case) },
    o,
  );
}

function sha(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function fingerprint(root: string, suite: Suite): string {
  if (suite === "triggers") return sha(readFileSync(join(root, SKILL_MD), "utf8"));
  const skill = join(root, "skill");
  const files = readdirSync(skill, { recursive: true, encoding: "utf8" })
    .filter((f) => !f.split("/").includes("node_modules") && statSync(join(skill, f)).isFile())
    .toSorted()
    .map((f) => [f, readFileSync(join(skill, f), "utf8")]);
  return sha(files);
}

export type Job =
  | { readonly suite: "triggers"; readonly item: Trigger; readonly run: number; readonly key: string }
  | { readonly suite: "cases"; readonly item: Case; readonly run: number; readonly key: string };

export type Context = { readonly print: Record<Suite, string>; readonly claude: string };

export function plan(s: Suites, o: Options, ctx: Context): readonly Job[] {
  const runs = (suite: Suite) => o.runs ?? DEFAULT_RUNS[suite];
  const key = (suite: Suite, item: Trigger | Case, run: number) =>
    sha({ suite, item: { prompt: item.prompt, ...("expect" in item ? { expect: item.expect } : { criterion: item.criterion }) }, print: ctx.print[suite], claude: ctx.claude, model: o.model, judge: suite === "cases" ? o.judge : null, run });
  return [
    ...s.triggers.flatMap((item) => Array.from({ length: runs("triggers") }, (_, run): Job => ({ suite: "triggers", item, run, key: key("triggers", item, run) }))),
    ...s.cases.flatMap((item) => Array.from({ length: runs("cases") }, (_, run): Job => ({ suite: "cases", item, run, key: key("cases", item, run) }))),
  ];
}

export type Outcome = { readonly kind: "pass" | "fail" | "error"; readonly detail: string };

export function isOurs(id: string, name: string): boolean {
  return id === name || id.endsWith(`:${name}`);
}

export function gradeTrigger(fired: Fired, name: string, expect: boolean): Outcome {
  switch (fired.kind) {
    case "error":
      return { kind: "error", detail: fired.detail };
    case "none":
      return { kind: expect ? "fail" : "pass", detail: "no skill fired" };
    case "skill":
      return { kind: isOurs(fired.id, name) === expect ? "pass" : "fail", detail: `fired ${fired.id}` };
  }
}

const Stored = z.object({ kind: z.enum(["pass", "fail"]), detail: z.string() });

export type Cache = { readonly read: (key: string) => Outcome | null; readonly write: (key: string, o: Outcome) => void };

export function fileCache(dir: string): Cache {
  return {
    read: (key) => {
      const file = join(dir, `${key}.json`);
      if (!existsSync(file)) return null;
      const parsed = Stored.safeParse(parseJson(readFileSync(file, "utf8")));
      return parsed.success ? parsed.data : null;
    },
    write: (key, o) => {
      if (o.kind === "error") return;
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${key}.json`), `${JSON.stringify(o)}\n`);
    },
  };
}

export type Result = { readonly job: Job; readonly outcome: Outcome; readonly cached: boolean };

export type Runner = (job: Job) => Promise<Outcome>;

export function claudeRunner(root: string, o: Options, name: string): Runner {
  const pluginDir = join(root, "skill");
  return async (job) => {
    try {
      if (job.suite === "triggers") return gradeTrigger(await probe(job.item.prompt, pluginDir, { model: o.model, timeoutMs: TIMEOUT_MS.triggers }), name, job.item.expect);
      const acted = await act(job.item.prompt, pluginDir, { model: o.model, timeoutMs: TIMEOUT_MS.cases });
      if (acted.kind === "error") return { kind: "error", detail: acted.detail };
      const judged = await judge(job.item.prompt, job.item.criterion, acted.transcript, { model: o.judge, timeoutMs: TIMEOUT_MS.judge });
      if (judged.kind === "error") return { kind: "error", detail: judged.detail };
      return { kind: judged.verdict.pass ? "pass" : "fail", detail: judged.verdict.why };
    } catch (e) {
      return { kind: "error", detail: e instanceof Error ? e.message : String(e) };
    }
  };
}

export async function execute(jobs: readonly Job[], cache: Cache, runner: Runner, parallel: number, onResult: (r: Result) => void = () => {}): Promise<readonly Result[]> {
  const results: Result[] = [];
  const queue = [...jobs];
  const worker = async () => {
    for (let job = queue.shift(); job !== undefined; job = queue.shift()) {
      const hit = cache.read(job.key);
      const outcome = hit ?? (await runner(job));
      if (hit === null) cache.write(job.key, outcome);
      const result = { job, outcome, cached: hit !== null };
      results.push(result);
      onResult(result);
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, jobs.length) }, worker));
  return results;
}

export type Grade = { readonly suite: Suite; readonly id: string; readonly kind: "pass" | "fail" | "error"; readonly passes: number; readonly runs: number; readonly details: readonly string[] };

export function enough(suite: Suite, passes: number, runs: number): boolean {
  return suite === "triggers" ? passes === runs : passes * 3 >= runs * 2;
}

export function grade(results: readonly Result[]): readonly Grade[] {
  const byId = Map.groupBy(results, (r) => `${r.job.suite}:${r.job.item.id}`);
  return [...byId.values()].flatMap((rs): Grade[] => {
    const first = rs[0];
    if (first === undefined) return [];
    const passes = rs.filter((r) => r.outcome.kind === "pass").length;
    const errors = rs.filter((r) => r.outcome.kind === "error").length;
    const kind = enough(first.job.suite, passes, rs.length) ? "pass" : enough(first.job.suite, passes + errors, rs.length) ? "error" : "fail";
    const details = [...new Set(rs.toSorted((a, b) => a.job.run - b.job.run).map((r) => `${r.outcome.kind}: ${r.outcome.detail}`))];
    return [{ suite: first.job.suite, id: first.job.item.id, kind, passes, runs: rs.length, details }];
  });
}

export function exitCode(grades: readonly Grade[]): 0 | 1 | 2 {
  if (grades.some((g) => g.kind === "fail")) return 1;
  return grades.some((g) => g.kind === "error") ? 2 : 0;
}

export function report(grades: readonly Grade[], results: readonly Result[]): string {
  const order = (g: Grade) => SUITES.indexOf(g.suite);
  const rows = grades.toSorted((a, b) => order(a) - order(b) || a.id.localeCompare(b.id));
  const width = Math.max(...rows.map((g) => g.id.length));
  const lines = rows.map((g) => `${g.kind.toUpperCase().padEnd(5)} ${g.suite.padEnd(8)} ${g.id.padEnd(width)} ${g.passes}/${g.runs}  ${g.details.join(" | ")}`);
  const tally = SUITES.flatMap((s) => {
    const of = rows.filter((g) => g.suite === s);
    return of.length === 0 ? [] : [`${s} ${of.filter((g) => g.kind === "pass").length}/${of.length} pass`];
  });
  const calls = results.filter((r) => !r.cached).length;
  return [...lines, "", `${tally.join(", ")}. Model runs: ${calls}, from cache: ${results.length - calls}.`].join("\n");
}

async function main(argv: readonly string[]): Promise<number> {
  let o: Options;
  let suites: Suites;
  try {
    o = parseArgs(argv);
    suites = loadCases(ROOT, o);
  } catch (e) {
    console.error(`${e instanceof Error ? e.message : String(e)}\n${USAGE}`);
    return 2;
  }
  const name = skillName(readFileSync(join(ROOT, SKILL_MD), "utf8"));
  const claude = claudeVersion();
  if (name === null || claude === null) {
    console.error(name === null ? `${SKILL_MD} has no name: line` : "claude is not on PATH. Install Claude Code and sign in first.");
    return 2;
  }
  const jobs = plan(suites, o, { print: { triggers: fingerprint(ROOT, "triggers"), cases: fingerprint(ROOT, "cases") }, claude });
  const started = Date.now();
  const results = await execute(jobs, fileCache(join(ROOT, ".evals", "cache")), claudeRunner(ROOT, o, name), o.jobs, (r) => {
    if (!r.cached) console.error(`${r.outcome.kind} ${r.job.suite} ${r.job.item.id} run ${r.job.run + 1}`);
  });
  const grades = grade(results);
  console.log(report(grades, results));
  console.log(`Took ${((Date.now() - started) / 1000).toFixed(1)} s with ${o.model} (judge ${o.judge}), ${claude}.`);
  return exitCode(grades);
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
