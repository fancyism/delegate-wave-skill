# Delegation event schema

Delegation events are append-only JSON Lines records in `.agent-memory/events/delegation.jsonl`, relative to the directory where the logger runs. Each invocation appends one UTF-8 JSON object followed by `\n`. Existing records are never edited.

## Version 1 record

Every field is required in the stored record.

| Field | Type | Rules |
| --- | --- | --- |
| `schemaVersion` | integer | Must be `1`. |
| `eventId` | string | Canonical UUID. Generated with `crypto.randomUUID()` when omitted. |
| `occurredAt` | string | Valid UTC ISO 8601 timestamp in `YYYY-MM-DDTHH:mm:ss.sssZ` form. Generated at write time when omitted. |
| `project` | string | Nonempty printable text, at most 200 UTF-8 bytes. Defaults to the current working directory basename when omitted. |
| `waveId` | string | Nonempty printable text, at most 128 UTF-8 bytes. |
| `taskClass` | enum | `research`, `planning`, `implementation`, `review`, `verification`, `documentation`, `operations`, `coordination`, or `other`. |
| `agent` | string | Nonempty printable agent label, at most 128 UTF-8 bytes. |
| `model` | string | Nonempty printable routing/model label, at most 128 UTF-8 bytes. It is provider-neutral. |
| `reasoningTier` | enum | `none`, `low`, `medium`, or `high`. |
| `estimatedInputTokens` | integer | Finite nonnegative safe integer. |
| `estimatedOutputTokens` | integer | Finite nonnegative safe integer. |
| `estimatedCostUsd` | number | Finite nonnegative decimal estimate in USD. |
| `status` | enum | `dispatched`, `started`, `succeeded`, `failed`, or `cancelled`. |
| `summary` | string | Nonempty printable single-line summary, at most 512 UTF-8 bytes. |
| `evidence` | string | Nonempty printable single-line evidence reference, at most 2,048 UTF-8 bytes. Prefer file paths, command names, result identifiers, or short outcome statements. |

Surrounding whitespace is trimmed from strings. Control characters are rejected. Estimates describe this delegated event and may be zero. They are estimates, not billing records.

## Invariants

- One physical line contains one complete JSON object; blank lines and multiline records are invalid.
- All listed fields are present. Unknown CLI flags never become record fields.
- `eventId` identifies one immutable event. A later status is a new event with a new `eventId`, not an update.
- The log is append-only. Consumers preserve file order but use `occurredAt` for event time.
- The writer validates the complete record before creating or appending the log.
- Each successful logger invocation performs one append operation and writes exactly one newline-terminated record.

## Required lifecycle records

For every delegated slice, invoke the logger once with `status=dispatched` immediately before launch and once with exactly one terminal status after collection: `succeeded`, `failed`, or `cancelled`. Terminal records use a new `eventId` while keeping the same `project`, `waveId`, and `agent`. A separate `started` record is optional when the runtime exposes a meaningful start transition.

Dispatch records contain the routed model and pre-dispatch estimates. Terminal records contain the final estimate and a short nonsensitive evidence reference. Logging failures are orchestration failures: do not dispatch work whose authoritative local audit event was not appended.

## CLI

Run from the project whose `.agent-memory` directory should receive the event:

```sh
node skills/delegate-wave/scripts/log-event.mjs \
  --schema-version 1 \
  --wave-id wave-07 \
  --task-class review \
  --agent review-agent \
  --model general-reasoner \
  --reasoning-tier high \
  --estimated-input-tokens 4200 \
  --estimated-output-tokens 900 \
  --estimated-cost-usd 0.031 \
  --status succeeded \
  --summary "Reviewed the delegated change" \
  --evidence "src/module.js; review result: no blocking findings"
```

`--event-id`, `--occurred-at`, and `--project` are optional. Every other flag shown is required. Flags accept either `--name value` or `--name=value`. `--help` prints usage without creating directories or writing an event. Duplicate, positional, unknown, missing, and malformed arguments fail with a nonzero exit.

## Best-effort dashboard mirroring

After the append succeeds, the logger looks for `.personal-growth.json` in its current working directory. If the file is valid and `PGC_PROJECT_KEY` is present, it posts an activity event to `/api/projects/:slug/activity` using the configured dashboard URL, project slug, and repository:

- the stable session ID is a deterministic SHA-256-derived value for `projectSlug + waveId + agent`;
- `dispatched`, `started`, `succeeded`, `failed`, and `cancelled` map to `started`, `in_progress`, `completed`, `blocked`, and `blocked`;
- `agent`, `model`, `taskClass`, `summary`, and `occurredAt` become the activity agent, model, phase, task, and event time;
- the activity summary contains only status, aggregate token/cost estimates, and the already validated evidence reference.

The JSONL append is authoritative and independent of the mirror. A missing config or project key disables mirroring silently. A malformed config or a network/API failure emits a concise warning only; the successful logger invocation still exits successfully. The project key remains only in `PGC_PROJECT_KEY` and is never included in warning text.

This JSONL is operational audit data, not a Tier 1 Markdown business note. Repository webhook ingestion ignores it; detailed cost analytics are not exposed in the Tier 1 dashboard.

## Redaction policy

Prompts, prompt fragments, credentials, authorization headers, cookies, private keys, session material, secrets, and private user data must never enter this log or its live mirror. Do not pass them through `summary`, `evidence`, labels, or extra flags. Record a nonsensitive reference such as a file path, event identifier, checksum, aggregate estimate, or concise outcome instead.

The logger rejects sensitive-looking argument names, labeled prompt payloads, and common obvious secret forms. This is a final guard, not a redaction service: it does not transform or echo rejected content. Remove sensitive material before invoking the logger. The log is still project data and should follow the project's access and retention controls.

## Compatibility and versioning

`schemaVersion` describes the record, not the whole file, so future versions may coexist in the JSONL stream. Version 1 consumers must require the fields and meanings above. They may ignore additional fields from a compatible producer, but must not reinterpret existing fields. A removed field, renamed field, type change, enum meaning change, or invariant change requires a new integer schema version. The version 1 logger rejects unsupported versions rather than writing ambiguous data.
