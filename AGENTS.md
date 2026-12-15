# AGENTS.md

One Agent Skill per repo: `skill/` is the skill as it ships, everything else builds, tests, evaluates and releases it. Bun, strict TypeScript, zod at the edges. English only, no client or vendor names.

## Map

| Path | What lives there |
| --- | --- |
| `package.json` | The one place the name, version, description and author are typed. `bun run sync` renders them everywhere else. |
| `skill/SKILL.md` | The skill's instructions. Its `name:` line is rendered from `package.json`; the description and body are yours. |
| `skill/lib/`, `skill/bin/` | Code the skill runs. Plain Node 22.18 runs it: relative imports end in `.ts`, only `node:` built-ins, no `Bun.`, no packages. A test fails otherwise. |
| `skill/tests/`, `skill/examples/` | Tests of the skill's code, and worked examples a test keeps true. |
| `evals/triggers.json` | Prompts and whether the skill should fire. Include traps that must not fire it. |
| `evals/cases.json` | Prompts and one pass criterion each, judged by a model. |
| `.claude-plugin/marketplace.json` | Rendered. The plugin manifest Claude Code reads from git. Never edit by hand. |
| `scripts/pack.ts` | Renders the manifest, the SKILL.md name and README install blocks from `package.json`, and builds the zip. |
| `scripts/eval.ts`, `scripts/claude.ts` | The evals. `claude.ts` is the only code that runs `claude -p`. |
| `scripts/release.ts` | Bump, check, zip, tag, GitHub release, Pages. |
| `scripts/names.ts` | Fails on any name from the gitignored `.banned-names` in files git tracks or would add. |
| `site/` | Optional showcase: `index.html`, `style.css`, `site.ts`, and the sample's `demo.ts`. `build.ts` fills `{{name}}`-style placeholders. |
| `docs/design.md` | What this skill is for, who uses it and how it works. Keep it current. |
| `docs/decisions/` | Why a library or approach was picked. |

## Rules

- No comments in code. A why that the code cannot show goes in `docs/decisions/`.
- No `any`, no `as` except `as const`. Parse unknown data with zod at the boundary and trust the types inside.
- Every input a caller controls (CLI arguments, case files, colours, flags) is rejected with a message that says what to send instead. Never return a silent default.
- Never edit `.claude-plugin/marketplace.json` or the `name:` line of `skill/SKILL.md` by hand. Change `package.json`, then `bun run sync`.
- A change to `skill/` is not done until `bun run eval` passes: every trigger, and each case in at least 2 of 3 runs.
- Every number in the README says how it was measured, with the command.
- Add dependencies with `bun add --exact`. `bunfig.toml` holds new versions back 7 days. Add a row to `docs/decisions/008-approved-libraries.md` first.
- Publishing (a public repo, a release, Pages, a marketplace listing) waits for the owner's yes. `bun run release --dry` is always fine.

## Commands

| Command | Does |
| --- | --- |
| `bun install` | Installs, then renders names from `package.json` (postinstall). |
| `bun run check` | `tsc`, `bun test` and the banned-names check. Run it before every commit. |
| `bun run sync` | Re-renders the manifest, SKILL.md name and README install blocks. |
| `bun run eval [triggers\|cases] [--only a,b] [--runs 3]` | Real runs through `claude -p`. Cached: an unchanged case never runs twice. |
| `bun run zip` | `dist/<name>.zip` from the committed `skill/`, checked. |
| `bun run release --dry` | Every release check, nothing written or published. |
| `bun run check:latest` | Pinned versions against npm, with the 7-day cooldown. |
| `bun run hero` | Rewrites `docs/hero.svg` from the skill's real output. |
| `bun run site:dev` | Builds the site and serves it on `PORT` (default 4300). |
