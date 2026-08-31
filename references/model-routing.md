# Deterministic Model Routing

Route from task facts, not intuition and never another LLM call. This file is the current route table: read it at the start of every wave rather than relying on a cached model choice. Configure local aliases as ordered sets of eligible models:

- `breadth`: available profiles ordered from lowest estimated cost to highest;
- `reasoning`: approved consequential-judgment profiles ordered from lowest estimated cost to highest.

Apply the first matching matrix row, filter that route to profiles with every required tool and context capability, and choose the cheapest eligible model. “Cheapest” may be free; never choose a stronger or more expensive model merely because it is available. Adapters resolve aliases to concrete identifiers, so changing providers or prices changes local alias ordering rather than this policy.

## Routing Matrix

Evaluate rows top to bottom. The first match wins.

| Priority | Observable slice characteristics | Route |
|---:|---|---|
| 1 | Security, authorization, cryptography, privacy, destructive data handling, or trust-boundary decision | `reasoning` |
| 2 | Architecture or design decision spanning components; production infrastructure; hard code with concurrency, distributed state, migration, or recovery semantics | `reasoning` |
| 3 | Requirements are materially ambiguous **and** a wrong choice has high blast radius or is costly to reverse | `reasoning` |
| 4 | Discovery, repository search, grep, inventory, summarization, log extraction, evidence collection, or documentation lookup | `breadth` |
| 5 | Mechanical, explicitly specified change with bounded ownership and low risk | `breadth` |
| 6 | Low-risk audit against an explicit checklist or acceptance contract | `breadth` |
| 7 | Unclassified but low-blast-radius work | `breadth` |
| 8 | Unclassified medium/high-blast-radius work | `reasoning` |

Required tool or context support is a hard eligibility gate. If the selected profile lacks it, choose the cheapest eligible profile in the same class; if none exists, move to `reasoning` and record the missing capability as the reason.

## Cost And Escalation Rules

1. Re-read the current matrix and locally configured price/capability table for each wave; do not sample multiple profiles for the same slice.
2. Within the selected route, choose the lowest-cost profile that satisfies every required capability. Prefer `breadth` whenever its row applies, even if a stronger profile is available.
3. A large mechanical batch stays `breadth` when the transformation and ownership are explicit and reversible.
4. Log the chosen model, reasoning tier, and pre-dispatch token/cost estimate in the authoritative `dispatched` event.
5. Escalate only with evidence: a wrong or incomplete result, failed acceptance criterion, unresolved ambiguity discovered during work, missing tool/context capability, or newly exposed high blast radius.
6. Retry once with the failure evidence and unchanged scope. Do not silently broaden the task. The retry receives its own dispatch and terminal audit records.
7. Do not escalate for style preference, delegate confidence language, or lack of verbosity.
8. Log one terminal event after collection with the final estimate and nonsensitive evidence; estimates are audit metadata, not provider billing records.

Before dispatch, write these fields without asking a model:

Example classification:

```text
kind: discovery
blast_radius: low
ambiguity: low
required_capabilities: repository read access, regex search
route: breadth
rule: 4
```

If two rows appear applicable, the lower priority number wins. Security and high-consequence ambiguity therefore cannot be downgraded by also labeling the work an audit.

## Adapter Mapping

Map `dispatch_all` and `delegate` to the host runtime; preserve batch semantics and packets unchanged.

```text
dispatch_all([
  delegate(profile="breadth", packet=DISCOVERY_PACKET),
  delegate(profile="breadth", packet=MECHANICAL_PACKET),
  delegate(profile="reasoning", packet=ARCHITECTURE_PACKET)
])
collect_all()
review_and_integrate()
verify_integrated_result_once()
```

- **OMP task agents:** one task/subagent per `delegate`, submitted together through the available parallel task mechanism.
- **Claude subagents:** one Agent/Task call per `delegate`, emitted in one tool-call batch.
- **Codex agents:** one spawned agent per `delegate`; spawn all before waiting for any.
- **Herdr panes:** one pane per `delegate`; panes are only a transport for the same packets.
- **Gemini/Antigravity:** one concurrent agent or task session per `delegate`; when concurrency is unavailable, start separate sessions before collection.
- **Manual handoff:** one independent chat/session per `delegate`; copy the complete packet verbatim and collect its structured return.

## Prompt Templates

Breadth packet:

```text
Objective: Find every caller of the named interface and summarize usage patterns.
Scope: Read only the listed repository roots.
Inputs: Interface name, allowed roots, relevant terminology.
Constraints: No edits, no redesign, no nested delegation.
Acceptance: Each finding includes path, symbol, and direct evidence; duplicates removed.
Return: Findings grouped by usage pattern, unknowns, and evidence.
```

Reasoning packet:

```text
Objective: Recommend one design that satisfies the stated constraints.
Scope: Analyze only the supplied components and decision boundary.
Inputs: Current architecture, invariants, failure evidence, compatibility requirements.
Constraints: Preserve named contracts; identify security and rollback consequences; no implementation outside owned paths.
Acceptance: Recommendation covers alternatives, trade-offs, failure modes, and a reversible migration path.
Return: Decision, rationale, rejected alternatives, risks, and evidence needed for central verification.
```

Escalation packet suffix:

```text
Prior attempt failed: acceptance required every call site, but src/api/session.ts was omitted.
Evidence: central search found a direct UserStore.load call at src/api/session.ts:42.
Retry the same scope using this evidence; do not expand the objective.
```
