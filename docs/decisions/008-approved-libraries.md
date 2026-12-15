# 008. Approved libraries for a skill repo

Date: 2026-12-15. Status: accepted. Versions checked on npm the same day with `bun run check:latest`.

A skill ships as a folder of Markdown and scripts that must run on a stranger's machine with nothing installed. So `skill/` has no dependencies at all: plain Node 22.18 or Bun runs it, using `node:` built-ins only, and a test in `scripts/pack.test.ts` fails on any other import. Everything below is for the repo's own tooling in `scripts/` and `site/`, which never ships in the zip.

| Job | Library | Latest on 2026-12-15 | In the base |
| --- | --- | --- | --- |
| Parse package.json, case files, CLI flags and `claude -p` output | zod 4 | 4.6.7 | yes, `scripts/` only |
| Type check | typescript 7 (native `tsc`) | 7.0.2 | yes |
| Bun types | @types/bun | 1.4.5 | yes |
| Tests | `bun:test` | ships with Bun 1.4 | yes |
| Bundle the site's scripts | `Bun.build` | ships with Bun 1.4 | yes, `site/build.ts` |
| Run the model for evals | the `claude` CLI on the user's PATH | Claude Code 2.1.340 | yes, `scripts/claude.ts` |
| Zip and check the release | `git archive` and `unzip` | git 2.54 | yes, `scripts/pack.ts` |
| README image | a hand-written SVG from the skill's real output | none | yes, `scripts/hero.ts` |

## Why these and not the usual suspects

| Rejected | Evidence on 2026-12-15 | Use instead |
| --- | --- | --- |
| A static-site framework for `site/` | One page with a demo needs no router, islands or content layer; it adds a build tool and hundreds of transitive packages to a repo whose product is a folder of Markdown | plain HTML, CSS and `Bun.build` |
| A CLI argument library | Each script takes two to six flags; a 20-line parser with one error message per bad flag is shorter than the library's config | the parsers in each script |
| A zip library | `git archive` already writes exactly the committed `skill/` tree, so uncommitted files can never ship | `git archive` |
| A headless browser for the README image | The image shows the skill's real terminal output, which a text-only SVG renders the same everywhere, including GitHub | `scripts/hero.ts` |
| Any runtime dependency in `skill/` | The zip has no `node_modules`; the Claude app and other agents run the folder as is | `node:` built-ins |

## Rules for every library added

- Only `scripts/` and `site/` may import a package. `skill/` never does.
- Pin the exact version with `bun add --exact`, past the 7-day cooldown in `bunfig.toml`. `bun run check:latest` then covers it.
- Add a row to the first table before the first import.
