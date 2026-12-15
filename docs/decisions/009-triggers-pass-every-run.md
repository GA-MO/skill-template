# 009. A trigger passes only when it passes every run

Date: 2026-12-15. Status: accepted.

Behaviour cases pass at 2 of 3 runs, because a judged answer varies run to run. Triggers do not get that slack. A skill that fires on a trap 1 time in 3 still fires on it, and a skill that misses a real request 1 time in 3 still misses it, so `bun run eval triggers --runs 3` fails a trigger that is wrong in any run.

The cost is a flaky run now and then. On 2026-12-15 the trap "Write a CSS rule that makes links blue and underlined." fired the sample skill in about 5 of 52 eval runs between 10:40 and 10:46, under three different wordings of the description. It fired in none of 120 runs after that: 60 through a plain `claude -p` loop, 40 through `probe()`, 10 through `bun run eval`, plus 20 right after the skill had fired on a real request. The cause was not found. It was not the description, and not Claude Code's `skillUsage` counter in `~/.claude.json`, which evals do update.

So when one trap fails one run, measure before changing `SKILL.md`: `bun run eval triggers --only <id> --runs 10`. Change the description only when the failure repeats. Otherwise a wording change gets the credit for noise.
