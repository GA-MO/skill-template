<p align="center">
  <img src="docs/hero.svg" alt="The sample skill at work: asked whether #777 text on a white button is readable, it runs node bin/contrast.ts '#777' '#fff' and answers from the script's output, 4.48:1, which fails AA for normal text." width="720">
</p>

<h1 align="center">skill-template</h1>

<p align="center"><b>Start an AI skill or tool with its evals, packaging and release already done.</b><br>
One command gives you a repo with a sample skill, trigger and behaviour evals that run through <code>claude -p</code>, an open-source README, a checked zip and a release script.<br>
<a href="#start-a-new-skill">Start a new skill</a> · <a href="#whats-inside">What's inside</a> · <a href="#evals">Evals</a> · <a href="#release">Release</a> · <a href="#numbers">Numbers</a></p>

Every skill repo needs the same scaffolding: a plugin manifest that matches the skill, a zip the Claude app accepts, a way to prove the skill fires when it should and stays quiet when it shouldn't, and a release that bumps the version everywhere. This template has all of it, plus a small sample skill (`contrast`, a WCAG contrast checker) that exercises every part and deletes in one commit.

## Start a new skill

1. Create the repo from this template. It copies the committed tree, sets `name` in `package.json`, and commits.

   ```sh
   cd ~/Development/gamo && bun twin.ts new skill-template my-skill
   cd ~/Development/my-skill
   ```

   Without gamo: `git clone` this repo, delete `.git`, set `"name"` in `package.json`, then `git init && git add -A && git commit -m "Start from skill-template"`.

2. Install. The postinstall renders the name from `package.json` into `.claude-plugin/marketplace.json`, the `name:` line of `skill/SKILL.md` and the README install blocks. Commit what it changed.

   ```sh
   bun install
   git commit -am "Name the skill my-skill"
   bun run check
   ```

3. Fill in `package.json`: `description` (one line, shown in the plugin list), `keywords`, and `author.url` as your GitHub profile. The GitHub owner comes from that URL. Run `bun run sync` after.

4. Write the evals before the skill. They are the spec.
   - `evals/triggers.json`: prompts that should fire the skill (`"expect": true`) and traps that must not (`"expect": false`), such as nearby jobs it should leave to the agent.
   - `evals/cases.json`: prompts with one pass criterion each. Write what a correct answer contains and how the agent got it, for example "the trail shows a call to bin/my-tool.ts".

5. Delete the sample in one commit:

   ```sh
   git rm -r -q skill/lib skill/bin skill/tests skill/examples site/demo.ts
   ```

   Then delete everything between the `<!-- sample:start -->` and `<!-- sample:end -->` markers in `site/index.html` (or `git rm -r site` if you want no site), and set `ASK` and `COMMAND` in `scripts/hero.ts` to your skill's example. Skills with no script need no `skill/lib` or `skill/bin` at all.

6. Write `skill/SKILL.md`: the `description` decides when agents fire it, the body tells them what to do. Put code the skill runs in `skill/lib/` and `skill/bin/`, run with plain `node`. Then evaluate until it holds:

   ```sh
   bun run eval                      # every trigger, every case 3 times
   bun run eval --only my-case       # one case while you iterate
   ```

   Done means every trigger passes, traps included, and every case passes at least 2 of 3 runs. A rerun only calls the model for cases whose prompt, criterion or skill changed.

7. Write the README: `git mv -f README.skill.md README.md`, then rewrite its title, pitch, Use, What you get and Numbers. Keep the `<!-- install:start -->` block: `bun run sync` writes it. Run `bun run hero` for the image.

8. Put the names that must never appear in this repo (clients, companies, products you studied) in `.banned-names`, one per line. Git ignores the file. `bun run check:names` fails on any of them in a file or file name git would commit (tracked, or new and not ignored), and a release refuses to run without the list.

9. Release. Publishing is outside your machine, so ask the owner first. Create the GitHub repo (`gh repo create`), then:

   ```sh
   bun run release --dry             # every check, nothing written
   bun run release                   # or: release minor, release major
   ```

## What's inside

| Path | What it is |
| --- | --- |
| `skill/` | The skill exactly as it ships: `SKILL.md`, and the sample's `lib/`, `bin/`, `tests/`, `examples/`. It imports nothing outside itself and runs on plain Node 22.18. A test enforces both. |
| `evals/` | `triggers.json` and `cases.json`, the sample's 8 triggers (4 traps) and 3 behaviour cases. |
| `package.json` | The only place the name, version, description and author are typed. |
| `.claude-plugin/marketplace.json` | Rendered from `package.json`, so the repo installs as a Claude Code plugin marketplace. |
| `scripts/` | `pack.ts` (render, zip), `eval.ts` and `claude.ts` (evals), `release.ts`, `names.ts`, `checkLatest.ts`, `hero.ts`, each with its tests. |
| `site/` | Optional showcase: plain HTML and CSS, bundled by `Bun.build`. The sample's live contrast checker sits between sample markers. |
| `README.skill.md` | The skill's open-source README to start from: hero image, install for every agent, use, numbers with how they were measured. |
| `AGENTS.md`, `CLAUDE.md` | House rules and commands for agents working here. |
| `docs/design.md` | What the skill is for and how it works, in nine sections to fill in. |
| `docs/decisions/008-approved-libraries.md` | What the repo may depend on. `skill/` depends on nothing. |

## Evals

`bun run eval [triggers|cases] [--only id,id] [--runs 1-10] [--jobs 1-8] [--model opus] [--judge opus]`

- **Triggers** run `claude -p` with this repo's `skill/` loaded as a plugin (`--plugin-dir`) and only the `Skill` tool, and stop at the first skill the model calls. A case with `"expect": true` passes when that skill is ours. A trap passes when no skill fires or another one does. With `--runs`, a trigger has to pass every run.
- **Cases** let the agent work with `Skill`, `Read` and `Bash(node:*)` or `Bash(bun:*)`, then a second `claude -p` judges the answer and the trail of tool calls against the criterion, through a JSON schema. A case passes at 2 of 3 runs.
- **Isolation.** Every run starts in an empty temp folder with `--setting-sources project,local`, so your own skills, plugins and CLAUDE.md stay out of it, and nothing is written to this repo. The temp folder and the project folder Claude Code makes for it under `~/.claude/projects/` are deleted after the run.
- **Cache.** One file per case and run in `.evals/cache/`, keyed by the case, `SKILL.md` (triggers) or every file in `skill/` (cases), the model, the judge and the Claude Code version. Change none of them and a rerun makes no model calls. Failed runs (timeouts, a judge with no verdict) are not cached and are reported as `ERROR`, never as a fail.
- **Exit code.** 0 when everything passes, 1 when a case fails, 2 for an infrastructure error or bad arguments.

## Release

`bun run release [patch|minor|major] [--dry]` runs from `main`:

1. Checks the branch, a clean tree, the `origin` remote, `gh auth`, banned names, rendered files, `tsc` and `bun test`.
2. Picks the version. If the version in `package.json` has no tag yet, it ships as is (the first release, or one that stopped before tagging). If its tag points at `HEAD`, it finishes that release (one that stopped after tagging). Otherwise it bumps.
3. Writes the new version and re-renders, then reads it back out of every file that carries it: `package.json`, `.claude-plugin/marketplace.json`, the manifest inside the zip, and the built site. It stops if any disagree. `--dry` reads the files as the render would leave them and writes nothing.
4. Commits the bump, builds `dist/<name>.zip` from the committed `skill/` and checks that every entry sits under `<name>/` with `<name>/SKILL.md` and `<name>/.claude-plugin/marketplace.json`, tags `v<version>`, pushes, and creates the GitHub release with the zip.
5. When `site/build.ts` exists, builds the site and publishes it to the `gh-pages` branch, turning on Pages the first time.

`--dry` runs steps 1 to 3 and builds the zip in a temp folder. It writes, tags, pushes and publishes nothing.

The zip installs in the Claude app as an uploaded skill, and its folder is also a plugin marketplace: unzip it and run `claude plugin marketplace add ./<name>`.

## Numbers

Measured on 2026-12-15 on an Apple silicon Mac with Bun 1.4.4, Claude Code 2.1.340 and Opus 5.5 as both agent and judge, 3 parallel jobs.

| What | Value | How |
| --- | --- | --- |
| 8 trigger prompts and 3 behaviour cases, 3 runs each | 24 of 24 trigger runs right, 9 of 9 case runs pass, 33 model runs in 66.0 s (one run; it is bound by model latency, and single-suite runs took 30.5 to 33.5 s for triggers and 34.6 to 53.1 s for cases) | `bun run eval --runs 3` |
| The same eval again, nothing changed | 0 model calls, 33 results from cache | the last line of `bun run eval` |
| Unit tests | 166 tests, under 1 s | `bun test` |
| Sample zip | 8,742 bytes, 14 entries | `bun run zip` |

## Develop

```sh
bun install
bun run check                 # tsc, bun test, banned names
bun run check:latest          # pinned versions against npm, 7-day cooldown
bun run site:dev              # the site on PORT, default 4300
```

## License

MIT. See [LICENSE](LICENSE).
