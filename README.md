# Delegate Wave

**Orchestrate parallel work across AI agents without becoming the bottleneck.** You decompose, dispatch, review, and integrate — the agents do the substantial parallelizable work.

*By Fan Sam. Works with Claude Code, Codex, OMP, Gemini, Antigravity, Cursor, and any agent that can receive a self-contained prompt.*

---

## The problem it fixes

Most agent users do everything in one serial conversation: read, plan, edit, verify, repeat. It works — until the task has three independent parts and you're still paying full price to have one agent do them one at a time.

Delegate Wave turns you into an orchestrator:

```
          ┌─ Slice A ──▶ agent ──┐
scope ────┼─ Slice B ──▶ agent ──┼──▶ review ──▶ integrate ──▶ verify once
          └─ Slice C ──▶ agent ──┘
```

You keep the judgment (decomposition, review, integration). The agents supply the parallel labor.

## When to delegate — and when not to

**Delegate when the scope has 2+ genuinely independent, meaningful slices.**

**Work inline when all are true:**

- The operation is obvious, atomic, and low risk
- It touches one local concern with no useful parallel companion
- Preparing a dispatch packet would cost more than doing the work
- Central execution isn't substantial work disguised as coordination

Never delegate serial dependency chains, tiny fragments, or constantly-negotiated shared state. Never delegate just to raise the agent count.

## How one wave runs

1. **Flatten the full scope** — every deliverable, constraint, owned path, acceptance check
2. **Split independent slices** — distinct outcome and non-overlapping ownership per slice
3. **Route deterministically** — cheapest model that satisfies required capabilities, per the routing table (never ask an LLM to pick an LLM)
4. **Record, then fan out once** — log `dispatched` events, launch all ready slices concurrently. Delegates must not redelegate.
5. **Collect and review** — check each result against its slice; reject scope drift
6. **Verify once, centrally** — the smallest complete validation of the integrated result
7. **Escalate only on evidence** — retry with a stronger profile after a concrete failure, never on vibes

## The dispatch packet

Every slice gets a self-contained packet. No hidden chat context.

```text
Objective: Find every caller of UserStore.load and summarize usage patterns.
Scope: Read only src/accounts and src/api; make no edits.
Inputs: Repository root, the UserStore.load symbol, account-loading terminology.
Constraints: Preserve repository state; deduplicate findings; use the breadth profile.
Acceptance: Every finding includes path, symbol, and direct code evidence.
Return: Findings grouped by usage pattern, plus unknowns and blockers.
Do not: redelegate, expand scope, run global validation, persist prompts or secrets.
```

Copy this structure. Replace the example values. Dispatch.

## Portable adapters

Use whatever runtime you already have:

| Runtime | How |
|---|---|
| OMP task agents | One task per packet, single parallel batch |
| Claude subagents | All Agent/Task calls issued together, one packet each |
| Codex agents | Spawn independently, review centrally |
| Herdr panes | One pane per packet, collect outputs |
| Gemini / Antigravity | Concurrent sessions where supported |
| Manual | Paste one complete packet per session, bring results back |

If your adapter can't batch, launch everything before reviewing anything. No nested waves.

## Records and cost audit

Every wave appends lifecycle events to `.agent-memory/events/delegation.jsonl`:

```
dispatched → (started) → succeeded | failed | cancelled
```

Local JSONL is the authoritative audit. Optional telemetry mirrors events when configured. **Never logged:** prompts, credentials, tokens, user data — metadata and outcome evidence only.

## Install

**Claude Code / OMP** (skills directory):

```bash
npx skills add fancyism/delegate-wave-skill
# or copy this repo into ~/.claude/skills/delegate-wave
```

**Other agents:** copy `SKILL.md`, `references/`, and `scripts/` into your agent's skill folder. The skill is plain markdown plus one Node logger script — no build step.

## Repository layout

```
SKILL.md                    The orchestrator instructions (the skill itself)
references/model-routing.md Capability routing table — read before every wave
references/event-schema.md  Delegation event schema for the JSONL audit log
scripts/log-event.mjs       Append-only event logger (local + optional mirror)
```

## License

MIT — same as the sibling [fix-it-skill](https://github.com/fancyism/fix-it-skill). Use it in any agent, commercial or otherwise.
