import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

const ISOLATION = ["--setting-sources", "project,local", "--strict-mcp-config", "--permission-mode", "dontAsk", "--no-session-persistence"];

const Line = z.looseObject({
  type: z.string(),
  subtype: z.string().optional(),
  is_error: z.boolean().optional(),
  result: z.string().optional(),
  message: z.looseObject({ content: z.array(z.unknown()).optional() }).optional(),
});

const ToolUse = z.looseObject({ type: z.literal("tool_use"), name: z.string(), input: z.unknown() });
const ToolResult = z.looseObject({ type: z.literal("tool_result"), content: z.unknown() });
const SkillInput = z.looseObject({ skill: z.string() });

export type Fired = { readonly kind: "skill"; readonly id: string } | { readonly kind: "none" } | { readonly kind: "error"; readonly detail: string };

export type Step = { readonly kind: "call"; readonly tool: string; readonly input: string } | { readonly kind: "output"; readonly text: string };

export type Transcript = { readonly steps: readonly Step[]; readonly answer: string };

export type Acted = { readonly kind: "done"; readonly transcript: Transcript } | { readonly kind: "error"; readonly detail: string };

function parseLine(text: string): z.output<typeof Line> | null {
  try {
    const parsed = Line.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function resultError(line: z.output<typeof Line>): string | null {
  return line.is_error === true || line.subtype !== "success" ? `claude -p ended with ${line.subtype ?? "an error"}: ${line.result ?? ""}`.trim() : null;
}

export function firstSkill(text: string): Fired | null {
  const line = parseLine(text);
  if (line === null) return null;
  if (line.type === "result") {
    const error = resultError(line);
    return error === null ? { kind: "none" } : { kind: "error", detail: error };
  }
  if (line.type !== "assistant") return null;
  for (const item of line.message?.content ?? []) {
    const use = ToolUse.safeParse(item);
    if (!use.success || use.data.name !== "Skill") continue;
    const input = SkillInput.safeParse(use.data.input);
    return input.success ? { kind: "skill", id: input.data.skill } : { kind: "error", detail: "a Skill call had no skill name" };
  }
  return null;
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)} [${text.length - max} more characters]` : text;
}

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return JSON.stringify(content);
  return content.map((c) => z.looseObject({ text: z.string() }).safeParse(c).data?.text ?? "").join("\n");
}

export function steps(text: string): readonly Step[] {
  const line = parseLine(text);
  if (line === null || (line.type !== "assistant" && line.type !== "user")) return [];
  return (line.message?.content ?? []).flatMap((item): Step[] => {
    const use = ToolUse.safeParse(item);
    if (use.success) return [{ kind: "call", tool: use.data.name, input: clip(JSON.stringify(use.data.input), 600) }];
    const result = ToolResult.safeParse(item);
    return result.success ? [{ kind: "output", text: clip(resultText(result.data.content), 2000) }] : [];
  });
}

export type RunOptions = { readonly model: string; readonly timeoutMs: number };

function projectFolder(cwd: string): string {
  return join(process.env["CLAUDE_CONFIG_DIR"] ?? join(homedir(), ".claude"), "projects", realpathSync(cwd).replace(/[^a-zA-Z0-9]/g, "-"));
}

async function lines(args: readonly string[], prompt: string, timeoutMs: number, onLine: (line: string) => boolean): Promise<{ readonly timedOut: boolean; readonly stderr: string }> {
  const cwd = mkdtempSync(join(tmpdir(), "skill-eval-"));
  try {
    const proc = Bun.spawn(["claude", "-p", ...args], { cwd, stdin: new Blob([prompt]), stdout: "pipe", stderr: "pipe" });
    const stderrText = new Response(proc.stderr).text();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill("SIGKILL");
    }, timeoutMs);
    const decoder = new TextDecoder();
    let buffer = "";
    let stopped = false;
    for await (const chunk of proc.stdout) {
      buffer += decoder.decode(chunk, { stream: true });
      const parts = buffer.split("\n");
      buffer = parts.pop() ?? "";
      if (parts.some((part) => part.trim() !== "" && onLine(part))) {
        stopped = true;
        proc.kill("SIGKILL");
        break;
      }
    }
    if (!stopped && buffer.trim() !== "") onLine(buffer);
    const stderr = stopped ? "" : await stderrText;
    await proc.exited;
    clearTimeout(timer);
    return { timedOut, stderr: stderr.trim() };
  } finally {
    rmSync(projectFolder(cwd), { recursive: true, force: true });
    rmSync(cwd, { recursive: true, force: true });
  }
}

export async function probe(prompt: string, pluginDir: string, o: RunOptions): Promise<Fired> {
  let fired: Fired | null = null;
  const args = ["--model", o.model, "--plugin-dir", pluginDir, ...ISOLATION, "--tools", "Skill", "--max-turns", "2", "--output-format", "stream-json", "--verbose"];
  const run = await lines(args, prompt, o.timeoutMs, (line) => {
    fired = firstSkill(line);
    return fired !== null;
  });
  if (fired !== null) return fired;
  if (run.timedOut) return { kind: "error", detail: `no answer within ${o.timeoutMs / 1000} s` };
  return { kind: "error", detail: run.stderr || "claude -p ended without a result line" };
}

export async function act(prompt: string, pluginDir: string, o: RunOptions): Promise<Acted> {
  const collected: Step[] = [];
  let answer: string | null = null;
  let failed: string | null = null;
  const args = [
    "--model",
    o.model,
    "--plugin-dir",
    pluginDir,
    "--add-dir",
    pluginDir,
    ...ISOLATION,
    "--tools",
    "Skill,Bash,Read",
    "--allowedTools",
    "Skill,Read,Bash(node:*),Bash(bun:*)",
    "--max-turns",
    "12",
    "--output-format",
    "stream-json",
    "--verbose",
  ];
  const run = await lines(args, prompt, o.timeoutMs, (text) => {
    collected.push(...steps(text));
    const line = parseLine(text);
    if (line?.type === "result") {
      failed = resultError(line);
      answer = line.result ?? "";
    }
    return false;
  });
  if (failed !== null) return { kind: "error", detail: failed };
  if (answer === null) return { kind: "error", detail: run.timedOut ? `no answer within ${o.timeoutMs / 1000} s` : run.stderr || "claude -p ended without a result line" };
  return { kind: "done", transcript: { steps: collected, answer } };
}

export const Verdict = z.object({ pass: z.boolean(), why: z.string().min(1) });
export type Verdict = z.output<typeof Verdict>;

const { $schema: _drop, ...VERDICT_SCHEMA } = z.toJSONSchema(Verdict);
const JudgeOut = z.looseObject({ is_error: z.boolean().optional(), structured_output: z.unknown().optional(), result: z.string().optional() });

export function judgePrompt(prompt: string, criterion: string, t: Transcript): string {
  const trail = t.steps.length === 0 ? "(no tool calls)" : t.steps.map((s) => (s.kind === "call" ? `CALL ${s.tool} ${s.input}` : `OUTPUT ${s.text}`)).join("\n");
  return [
    "You grade one run of an AI agent that has a skill installed. Judge only against the criterion, and strictly: pass only when the criterion clearly holds.",
    "",
    `Criterion: ${criterion}`,
    "",
    "The person asked:",
    prompt,
    "",
    "What the agent did, in order:",
    trail,
    "",
    "The agent's final answer:",
    t.answer,
  ].join("\n");
}

export type Judged = { readonly kind: "verdict"; readonly verdict: Verdict } | { readonly kind: "error"; readonly detail: string };

export async function judge(prompt: string, criterion: string, t: Transcript, o: RunOptions): Promise<Judged> {
  let out = "";
  const args = ["--model", o.model, ...ISOLATION, "--tools", "", "--json-schema", JSON.stringify(VERDICT_SCHEMA), "--output-format", "json"];
  const run = await lines(args, judgePrompt(prompt, criterion, t), o.timeoutMs, (line) => {
    out += line;
    return false;
  });
  if (run.timedOut) return { kind: "error", detail: `judge gave no verdict within ${o.timeoutMs / 1000} s` };
  let json: unknown;
  try {
    json = JSON.parse(out);
  } catch {
    return { kind: "error", detail: `judge output was not JSON: ${clip(out || run.stderr, 300)}` };
  }
  const parsed = JudgeOut.safeParse(json);
  const verdict = Verdict.safeParse(parsed.data?.structured_output);
  if (parsed.data?.is_error === true || !verdict.success) return { kind: "error", detail: `judge gave no verdict: ${clip(parsed.data?.result ?? out, 300)}` };
  return { kind: "verdict", verdict: verdict.data };
}

export function claudeVersion(): string | null {
  try {
    const run = Bun.spawnSync(["claude", "--version"]);
    return run.exitCode === 0 ? run.stdout.toString().trim() : null;
  } catch {
    return null;
  }
}
