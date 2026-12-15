import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { firstSkill, judgePrompt, steps } from "./claude.ts";
import {
  enough,
  execute,
  exitCode,
  fileCache,
  grade,
  gradeTrigger,
  loadCases,
  parseArgs,
  plan,
  report,
  selectCases,
  type Context,
  type Job,
  type Outcome,
  type Runner,
  type Suites,
} from "./eval.ts";
import { ROOT } from "./pack.ts";

const SKILL_USE = JSON.stringify({
  type: "assistant",
  message: {
    model: "claude-opus-5-5",
    role: "assistant",
    content: [{ type: "tool_use", id: "toolu_1", name: "Skill", input: { skill: "skill:my-skill", args: "#777 #fff" }, caller: { type: "direct" } }],
  },
});
const THINKING = JSON.stringify({ type: "assistant", message: { content: [{ type: "thinking", thinking: "" }] } });
const RESULT_OK = JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "It is 4.48:1." });
const RESULT_BAD = JSON.stringify({ type: "result", subtype: "success", is_error: true, result: "Not logged in" });

describe("reading claude -p stream-json", () => {
  test("finds the first Skill call, ignores other lines, reads the end of a run", () => {
    expect(firstSkill(THINKING)).toBeNull();
    expect(firstSkill("not json")).toBeNull();
    expect(firstSkill(SKILL_USE)).toEqual({ kind: "skill", id: "skill:my-skill" });
    expect(firstSkill(RESULT_OK)).toEqual({ kind: "none" });
    expect(firstSkill(RESULT_BAD)).toMatchObject({ kind: "error" });
  });

  test("a Skill call without a skill name is an error, not a miss", () => {
    const line = JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Skill", input: {} }] } });
    expect(firstSkill(line)).toMatchObject({ kind: "error" });
  });

  test("collects tool calls and their output for the judge, clipped", () => {
    const output = JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content: [{ type: "text", text: "x".repeat(3000) }] }] } });
    expect(steps(SKILL_USE)).toEqual([{ kind: "call", tool: "Skill", input: '{"skill":"skill:my-skill","args":"#777 #fff"}' }]);
    const [out] = steps(output);
    expect(out?.kind).toBe("output");
    if (out?.kind === "output") expect(out.text).toEndWith("[1000 more characters]");
  });

  test("the judge prompt carries the criterion, the ask, the trail and the answer", () => {
    const text = judgePrompt("Is #777 ok?", "Says 4.48:1", { steps: [{ kind: "call", tool: "Bash", input: "node bin/contrast.ts" }], answer: "4.48:1, fails AA" });
    expect(text).toContain("Criterion: Says 4.48:1");
    expect(text).toContain("CALL Bash node bin/contrast.ts");
    expect(text).toEndWith("4.48:1, fails AA");
  });
});

describe("gradeTrigger", () => {
  test.each([
    [{ kind: "skill", id: "skill:my-skill" }, true, "pass"],
    [{ kind: "skill", id: "my-skill:my-skill" }, true, "pass"],
    [{ kind: "none" }, true, "fail"],
    [{ kind: "skill", id: "other:thing" }, true, "fail"],
    [{ kind: "none" }, false, "pass"],
    [{ kind: "skill", id: "other:thing" }, false, "pass"],
    [{ kind: "skill", id: "skill:my-skill" }, false, "fail"],
    [{ kind: "skill", id: "skill:my-skill-extra" }, true, "fail"],
    [{ kind: "error", detail: "timeout" }, true, "error"],
    [{ kind: "error", detail: "timeout" }, false, "error"],
  ] as const)("%p with expect %p is %p", (fired, expect_, kind) => {
    expect(gradeTrigger(fired, "my-skill", expect_).kind).toBe(kind);
  });
});

describe("parseArgs", () => {
  test("defaults to both suites, 3 jobs, opus", () => {
    expect(parseArgs([])).toEqual({ suites: ["triggers", "cases"], only: null, runs: null, jobs: 3, model: "opus", judge: "opus" });
  });

  test("reads suites, --only lists and numbers", () => {
    const o = parseArgs(["cases", "--only", "a,b", "--only", "c", "--runs", "3", "--jobs", "2", "--model", "sonnet"]);
    expect(o.suites).toEqual(["cases"]);
    expect([...(o.only ?? [])]).toEqual(["a", "b", "c"]);
    expect(o.runs).toBe(3);
    expect(o.model).toBe("sonnet");
  });

  test.each([
    [["--runs", "0"]],
    [["--runs", "11"]],
    [["--runs", "2.5"]],
    [["--runs", "-1"]],
    [["--runs", "three"]],
    [["--runs"]],
    [["--jobs", "99"]],
    [["--only", ""]],
    [["--only", "a,,b"]],
    [["--only", "--runs"]],
    [["--model"]],
    [["cases", "cases"]],
    [["--fast"]],
    [["all"]],
  ])("rejects %p before any model call", (argv) => {
    expect(() => parseArgs(argv)).toThrow();
  });
});

const ALL: Suites = {
  triggers: [
    { id: "t1", prompt: "check #777 on white", expect: true },
    { id: "t2", prompt: "convert a colour", expect: false },
  ],
  cases: [{ id: "c1", prompt: "is #777 ok", criterion: "says 4.48:1" }],
};

describe("selectCases", () => {
  test("--only picks across both files", () => {
    const s = selectCases(ALL, parseArgs(["--only", "t2,c1"]));
    expect(s.triggers.map((t) => t.id)).toEqual(["t2"]);
    expect(s.cases.map((c) => c.id)).toEqual(["c1"]);
  });

  test("names unknown ids, duplicates and an empty pick", () => {
    expect(() => selectCases(ALL, parseArgs(["--only", "nope"]))).toThrow(/unknown ids: nope/);
    expect(() => selectCases({ ...ALL, cases: [{ id: "t1", prompt: "x", criterion: "y" }] }, parseArgs([]))).toThrow(/unique.*t1/);
    expect(() => selectCases({ ...ALL, triggers: [...ALL.triggers, { id: "t3", prompt: "convert a colour", expect: true }] }, parseArgs([]))).toThrow(/share a prompt: t3/);
    expect(() => selectCases(ALL, parseArgs(["cases", "--only", "t1"]))).toThrow(/empty/);
  });

  test("the repo's own case files parse, with at least one trap among the triggers", () => {
    const s = loadCases(ROOT, parseArgs([]));
    if (s.triggers.length > 0) expect(s.triggers.some((t) => !t.expect)).toBe(true);
  });
});

const CTX: Context = { print: { triggers: "skill-md-a", cases: "skill-tree-a" }, claude: "2.1.340" };

describe("plan", () => {
  test("triggers run once and cases three times by default; --runs sets both", () => {
    expect(plan(ALL, parseArgs([]), CTX).map((j) => `${j.item.id}.${j.run}`)).toEqual(["t1.0", "t2.0", "c1.0", "c1.1", "c1.2"]);
    expect(plan(ALL, parseArgs(["--runs", "2"]), CTX)).toHaveLength(6);
  });

  test("a key changes with the skill, the case, the model, the claude version and the run, and nothing else", () => {
    const keys = (s: Suites, argv: string[], ctx: Context) => plan(s, parseArgs(argv), ctx).map((j) => j.key);
    const base = keys(ALL, [], CTX);
    expect(new Set(base).size).toBe(base.length);
    expect(keys(ALL, [], CTX)).toEqual(base);
    expect(keys(ALL, ["--jobs", "1"], CTX)).toEqual(base);
    expect(keys(ALL, [], { ...CTX, print: { ...CTX.print, triggers: "skill-md-b" } }).slice(0, 2)).not.toContain(base[0]);
    expect(keys(ALL, [], { ...CTX, print: { ...CTX.print, triggers: "skill-md-b" } }).slice(2)).toEqual(base.slice(2));
    expect(keys(ALL, ["--judge", "sonnet"], CTX).slice(0, 2)).toEqual(base.slice(0, 2));
    expect(keys(ALL, ["--judge", "sonnet"], CTX).slice(2)).not.toContain(base[2]);
    expect(keys(ALL, ["--model", "sonnet"], CTX).some((k) => base.includes(k))).toBe(false);
    expect(keys(ALL, [], { ...CTX, claude: "2.1.341" }).some((k) => base.includes(k))).toBe(false);
    expect(keys(ALL, ["--runs", "5"], CTX).filter((k) => base.includes(k))).toHaveLength(base.length);
  });
});

describe("execute with a cache", () => {
  test("a second run with nothing changed calls the model zero times; errors are retried", async () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-cache-"));
    try {
      const jobs = plan(ALL, parseArgs([]), CTX);
      let calls = 0;
      const flaky: Runner = async (job: Job): Promise<Outcome> => {
        calls++;
        return job.item.id === "c1" && job.run === 2 && calls < 10 ? { kind: "error", detail: "timeout" } : { kind: "pass", detail: "ok" };
      };
      const first = await execute(jobs, fileCache(dir), flaky, 2);
      expect(calls).toBe(5);
      expect(first.filter((r) => r.cached)).toHaveLength(0);

      calls = 0;
      const second = await execute(jobs, fileCache(dir), flaky, 2);
      expect(calls).toBe(1);
      expect(second.filter((r) => r.cached)).toHaveLength(4);

      calls = 100;
      await execute(jobs, fileCache(dir), flaky, 2);
      calls = 0;
      const third = await execute(jobs, fileCache(dir), flaky, 2);
      expect(calls).toBe(0);
      expect(report(grade(third), third)).toContain("Model runs: 0, from cache: 5.");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a cache file cut off mid-write is a miss that reruns, not a crash", () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-cache-"));
    try {
      writeFileSync(join(dir, "k.json"), '{"kind":"pa');
      expect(fileCache(dir).read("k")).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("grade", () => {
  test("a trigger has to pass every run, since a skill that misfires one time in three still misfires", () => {
    expect(enough("triggers", 3, 3)).toBe(true);
    expect(enough("triggers", 2, 3)).toBe(false);
  });

  const result = (id: string, run: number, kind: Outcome["kind"]) => ({
    job: { suite: "cases" as const, item: { id, prompt: "p", criterion: "c" }, run, key: `${id}${run}` },
    outcome: { kind, detail: kind },
    cached: false,
  });

  test("two of three is a pass, one of three a fail, and an infra error that could flip it is an error", () => {
    expect(enough("cases", 2, 3)).toBe(true);
    expect(enough("cases", 1, 3)).toBe(false);
    const grades = grade([
      result("a", 0, "pass"), result("a", 1, "fail"), result("a", 2, "pass"),
      result("b", 0, "pass"), result("b", 1, "fail"), result("b", 2, "fail"),
      result("c", 0, "pass"), result("c", 1, "error"), result("c", 2, "fail"),
      result("d", 0, "fail"), result("d", 1, "error"), result("d", 2, "fail"),
    ]);
    expect(grades.map((g) => [g.id, g.kind])).toEqual([["a", "pass"], ["b", "fail"], ["c", "error"], ["d", "fail"]]);
    expect(exitCode(grades)).toBe(1);
    expect(exitCode(grades.filter((g) => g.id !== "b" && g.id !== "d"))).toBe(2);
    expect(exitCode(grades.filter((g) => g.id === "a"))).toBe(0);
  });
});
