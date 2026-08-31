---
name: delegate-wave
description: Delegate Wave by Fan Sam orchestrates cost-aware parallel work across multi-agent systems without depending on a specific vendor or runtime. Use when a task can be split among agents, when the user asks to delegate, fan out, run a wave, use subagents, coordinate multiple agents, or route work by model capability.
---

# Delegate Wave

Authored by Fan Sam. Act as the orchestrator: decompose, dispatch, review, and integrate instead of doing substantial parallelizable work yourself. This skill is standalone; Herdr is one optional adapter, not a dependency.

## Decide Whether To Delegate

Delegate when the scope contains two or more genuinely independent, meaningful slices. Work inline only when all are true:

- the operation is obvious, atomic, and low risk;
- it touches one local concern with no useful parallel companion;
- preparing and reviewing a self-contained dispatch would cost more than doing it;
- central execution will not become substantial work disguised as coordination.

Do not delegate serial dependency chains, tiny fragments, or work that needs constant shared-state negotiation. Never delegate merely to increase agent count.

## Run One Wave

1. **Flatten the full scope.** List every required deliverable, constraint, owned path, dependency, and acceptance check before dispatch.
2. **Split independent slices.** Give each slice a distinct outcome and non-overlapping ownership. Keep shared integration and final decisions central.
3. **Route deterministically and economically.** Re-read the current table in [references/model-routing.md](references/model-routing.md), apply its first matching row, and select the cheapest currently configured model that satisfies every required capability. Never call an LLM to choose an LLM.
4. **Record and fan once, in one batch.** Immediately before dispatching each ready slice, append a `dispatched` event with the validated logger. Then dispatch all ready slices concurrently. Delegates must not redelegate.
5. **Make prompts self-contained.** Include the objective, relevant facts, exact scope, exclusions, constraints, acceptance criteria, and requested return shape. Never rely on hidden chat context.
6. **Collect, record, and review.** Check each result against its slice, reject scope drift, and integrate only accepted work. Append exactly one terminal event for every dispatched slice: `succeeded`, `failed`, or `cancelled`, with nonsensitive outcome evidence.
7. **Verify once, centrally.** Run the smallest complete verification for the integrated result. Delegates may return slice evidence but must not duplicate the global validation.
8. **Escalate only on evidence.** Retry with a stronger profile only after a concrete failure: incorrect result, unresolved ambiguity, missing capability, or demonstrated risk. Include the failure evidence in the retry.

## Dispatch Packet

Copy this structure and replace the example values with the current task facts before dispatch:

```text
Objective: Find every caller of UserStore.load and summarize its usage patterns.
Scope: Read only src/accounts and src/api; make no edits.
Inputs: Repository root, the UserStore.load symbol, and the account-loading terminology.
Constraints: Preserve repository state, remove duplicate findings, and use the breadth profile.
Acceptance: Every finding includes its path, symbol, and direct code evidence.
Return: Findings grouped by usage pattern, plus unknowns and blockers.
Do not: redelegate, expand scope, run global validation, or persist prompts/secrets.
```

Example batch:

```text
Slice A — discover candidate call sites; read only; return paths plus evidence.
Slice B — inspect failure logs; extract the first causal error and surrounding facts.
Slice C — perform the specified mechanical rename in owned paths; return changed paths.
Dispatch A, B, and C together using their routed profiles; review all three; verify once.
```

## Portable Adapters

Use the runtime already available:

- **OMP task agents:** create one task per packet in a single parallel batch; collect agent results.
- **Claude subagents:** issue all Agent/Task calls together; assign one packet and ownership boundary each.
- **Codex agents:** spawn independent agents together, then wait for and review their outputs centrally.
- **Herdr panes:** optionally open one pane per packet and collect pane outputs; no Herdr feature is required.
- **Gemini or Antigravity:** use concurrent agent/task sessions when supported; otherwise use separate sessions.
- **Manual handoff:** paste one complete packet into each independent session, then bring results back to the orchestrator.

If the adapter cannot batch calls, launch all packets before reviewing any result. Do not create nested waves.

## Routing And Records

Read the current [references/model-routing.md](references/model-routing.md) table before every wave. Model identifiers are configurable examples only; capability profiles are the contract. Use the cheapest eligible model selected by the first matching rule, and escalate only when recorded evidence satisfies the table.

Append delegation lifecycle events to `.agent-memory/events/delegation.jsonl` using [references/event-schema.md](references/event-schema.md). At minimum, log `dispatched` immediately before launch and one terminal event after collection for every slice. A `started` event is optional when the runtime exposes a meaningful separate start transition.

The local append-only JSONL is the authoritative cost audit and never depends on the dashboard. When `.personal-growth.json` is valid and `PGC_PROJECT_KEY` is present, the logger also mirrors each event to the project activity API as best-effort live telemetry. Mirror failures only warn after the local record is durable.

Record metadata, token/cost estimates, and short outcome evidence only. Never persist or mirror prompts, prompt fragments, credentials, cookies, tokens, authorization headers, private user data, or sensitive payloads. The Tier 1 dashboard intentionally provides live activity rather than cost analytics; detailed cost history remains in the local JSONL.
