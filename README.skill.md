<p align="center">
  <img src="docs/hero.svg" alt="Someone asks whether #777 text on a white button is readable. The skill runs node bin/contrast.ts '#777' '#fff', which prints 4.48:1, fail for AA normal text, pass for large text and UI, and #767676 at 4.54:1 as the nearest passing colour." width="720">
</p>

<h1 align="center">contrast</h1>

<p align="center"><b>Ask your agent whether two colours are readable. Get the real WCAG ratio, not a guess.</b><br>
An Agent Skill that measures contrast with a script, says which AA and AAA rules pass, and suggests the nearest colour that does.<br>
<a href="#install">Install</a> · <a href="#use">Use</a> · <a href="#what-you-get">What you get</a> · <a href="#numbers">Numbers</a></p>

Agents are confident about contrast and often wrong: `#777` on white looks fine and fails WCAG AA for body text at 4.48:1. This skill makes your agent measure instead. It runs `bin/contrast.ts`, a dependency-free script that plain Node or Bun runs, and answers with the ratio, the rules that pass and fail, and the nearest colour in the same hue that passes AA.

<!-- install:start -->
## Install

```sh
npx skills add GA-MO/skill-template
```

That is the whole install for most agents. The [skills CLI](https://www.npmjs.com/package/skills) finds the `skill-template` skill in this repo, asks which of your agents should get it, and asks whether to install it for you (`-g`) or for the current project only. It needs Node 22.20 or later. Claude Code reads the skill from `~/.claude/skills/skill-template`; most other agents read `~/.agents/skills/skill-template`. Update with `npx skills update`.

### Claude Code plugin, if you want updates delivered

```sh
claude plugin install skill-template --marketplace GA-MO/skill-template
```

The skill is then `/skill-template:skill-template`. Claude Code leaves auto-update off for marketplaces you add yourself: turn it on in `/plugin` > Marketplaces > `skill-template`, or run `claude plugin update skill-template@skill-template`. Use either this or `npx skills add` in Claude Code, not both.

### Claude app (claude.ai and the desktop app)

1. Turn on code execution: Settings > Capabilities > Code execution and file creation.
2. Download [`skill-template.zip`](https://github.com/GA-MO/skill-template/releases/latest/download/skill-template.zip) from the latest release.
3. Open Customize > Skills, click `+`, then `Upload a skill`, and choose `skill-template.zip`.

### Ask your agent to install it

```text
Install the skill-template skill from https://github.com/GA-MO/skill-template with `npx skills add GA-MO/skill-template -g`, then tell me how to use it.
```

### By hand

```sh
git clone https://github.com/GA-MO/skill-template.git
mkdir -p ~/.claude/skills
ln -s "$PWD/skill-template/skill" ~/.claude/skills/skill-template
```
<!-- install:end -->

## Use

Ask in plain words, for example:

> Is #777 text on a white button readable enough for body text?

> Which of these pass AA: white on #3b82f6, white on #22c55e, #111827 on #f59e0b?

The agent runs the script once for all the pairs and answers with a table. Run it yourself:

```sh
node skill/bin/contrast.ts '#777' '#fff' '#fff' '#3b82f6'
node skill/bin/contrast.ts --json '#777' '#fff'
```

Colours are `#rgb`, `#rrggbb` or `rgb(r, g, b)`. A colour with alpha is refused with a message, because its ratio depends on what is behind it.

## What you get

| Feature | What it does |
| --- | --- |
| The real ratio | WCAG 2 relative luminance, shown to two decimals and never rounded up past a threshold: 4.4991 shows as 4.49, not 4.50 |
| Every rule | AA and AAA for normal and large text, and AA for UI and graphics |
| A fix | The nearest foreground in the same hue that passes AA for normal text, with its ratio |
| Many pairs at once | One call measures any number of pairs |
| No dependencies | Plain Node 22.18 or Bun runs it, with only `node:` built-ins (a test checks every import) |

## Numbers

Measured on 2026-12-15 on an Apple silicon Mac with Claude Code 2.1.340 and Opus 5.5.

| What | Value | How |
| --- | --- | --- |
| Trigger eval | 24 of 24 runs right: 4 prompts that should fire it, 4 traps that must not, 3 runs each | `bun run eval triggers --runs 3` |
| Behaviour eval | 9 of 9 runs pass: 3 cases, 3 runs each, judged by a model | `bun run eval cases --runs 3` |
| Release zip | 8,699 bytes, 14 entries | `bun run zip` |
| The script's library | 3,010 bytes minified, 1,451 bytes gzip | `bun build skill/lib/contrast.ts --minify --target node`, then `gzip -9 -c \| wc -c` |

## Develop

```sh
bun install          # also renders the name from package.json into the manifest
bun run check        # tsc, tests, banned names
bun run eval         # triggers and behaviour cases through claude -p, cached
bun run release --dry
```

## License

MIT. See [LICENSE](LICENSE).
