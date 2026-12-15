# Design

Replace every _italic hint_ with this skill's own content. Not here: install and usage (README), house rules (AGENTS.md), why a library was picked (docs/decisions/). Update this doc in the same commit as any change to what the skill does, what it reads or writes, or how it is triggered.

## 1. Overview

_One paragraph: what the skill does, for whom, and which problem it removes. Say what an agent gets wrong without it._

### Goals

- _3 to 5 checkable outcomes, each tied to a case in `evals/cases.json`._

### Non-goals

- _What the skill deliberately does not do, so it does not fire there. Each one is a trap in `evals/triggers.json`._

## 2. Users & Success

_Who asks for this (the person typing to their agent) and who reads the result. The measurable sign it works: trigger pass rate, case pass rate, and the number the README leads with._

## 3. Architecture

_How the skill works: what SKILL.md tells the agent, which scripts in `skill/bin/` or `skill/lib/` it runs, and what they print. Only what differs from the template. Link an ADR for each pick._

## 4. Data

_What the skill reads (arguments, files in the user's repo, the network) and writes. One line per input with what makes it invalid and what the skill says then._

## 5. Interface

_The commands, flags and output format of `skill/bin/`, and the shape of `--json` output if there is one. This is the contract the SKILL.md body and the evals depend on._

## 6. Key Flows

_The two or three journeys that matter, as numbered steps from the user's words to the agent's answer. Each one should be a case in `evals/cases.json`._

## 7. Safety & Permissions

_What the skill may run (commands, network, file writes) and what it must never do. What an agent needs allowed to use it, for example `Bash(node:*)`._

## 8. Release & Operations

_Where it is published (GitHub release zip, plugin marketplace, skills CLI, Pages), how users update, and what to do when a release is broken._

## 9. Risks & Open Questions

_Risks with their mitigation, and open decisions each with an owner._
