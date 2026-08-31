#!/usr/bin/env node

import { appendFile, mkdir, readFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { basename, dirname, resolve } from "node:path";

const FLAG_TO_FIELD = new Map([
  ["--schema-version", "schemaVersion"],
  ["--event-id", "eventId"],
  ["--occurred-at", "occurredAt"],
  ["--project", "project"],
  ["--wave-id", "waveId"],
  ["--task-class", "taskClass"],
  ["--agent", "agent"],
  ["--model", "model"],
  ["--reasoning-tier", "reasoningTier"],
  ["--estimated-input-tokens", "estimatedInputTokens"],
  ["--estimated-output-tokens", "estimatedOutputTokens"],
  ["--estimated-cost-usd", "estimatedCostUsd"],
  ["--status", "status"],
  ["--summary", "summary"],
  ["--evidence", "evidence"],
]);

const TASK_CLASSES = new Set([
  "research",
  "planning",
  "implementation",
  "review",
  "verification",
  "documentation",
  "operations",
  "coordination",
  "other",
]);
const REASONING_TIERS = new Set(["none", "low", "medium", "high"]);
const STATUSES = new Set([
  "dispatched",
  "started",
  "succeeded",
  "failed",
  "cancelled",
]);

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UTC_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const NONNEGATIVE_INTEGER_PATTERN = /^(?:0|[1-9]\d*)$/;
const NONNEGATIVE_DECIMAL_PATTERN =
  /^(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001f\u007f]/u;
const LABELED_PROMPT_PATTERN =
  /\b(?:(?:system|developer|user|assistant)\s+)?prompt\s*[:=]/i;
const SENSITIVE_FLAG_PATTERN =
  /(?:prompt|secret|password|passwd|credential|api[-_]?key|access[-_]?key|private[-_]?key|authorization|auth[-_]?token|bearer|cookie|session)/i;
const SECRET_PATTERNS = [
  /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/i,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/i,
  /\b(?:sk|rk)-(?:live-)?[A-Za-z0-9_-]{16,}\b/i,
  /\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{12,}\b/i,
  /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/i,
  /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/i,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
  /https?:\/\/[^\s/:]+:[^\s/@]+@/i,
];
const SECRET_ASSIGNMENT_PATTERN =
  /\b(?:api[\s_-]*key|secret|password|passwd|credential|access[\s_-]*token|auth(?:orization)?[\s_-]*token|private[\s_-]*key)\s*[:=]\s*["']?([^\s"',;]+)/giu;
const SAFE_REDACTION_VALUES = new Set([
  "redacted",
  "removed",
  "none",
  "null",
]);
const encoder = new TextEncoder();

const HELP = `Usage:
  log-event.mjs --schema-version 1 --wave-id VALUE --task-class VALUE
    --agent VALUE --model VALUE --reasoning-tier VALUE
    --estimated-input-tokens NUMBER --estimated-output-tokens NUMBER
    --estimated-cost-usd NUMBER --status VALUE --summary VALUE --evidence VALUE
    [--event-id UUID] [--occurred-at UTC_TIMESTAMP] [--project VALUE]

Flags accept --name value or --name=value. The output path is:
  .agent-memory/events/delegation.jsonl

Enums:
  task-class: research, planning, implementation, review, verification,
              documentation, operations, coordination, other
  reasoning-tier: none, low, medium, high
  status: dispatched, started, succeeded, failed, cancelled
`;

function fail(message) {
  throw new Error(message);
}

function parseNamedArgs(argv) {
  const values = new Map();
  const seen = new Set();
  let help = false;

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--") || token === "--") {
      fail("Positional arguments are not accepted.");
    }

    const equalsIndex = token.indexOf("=");
    const flag = equalsIndex === -1 ? token : token.slice(0, equalsIndex);
    const inlineValue =
      equalsIndex === -1 ? undefined : token.slice(equalsIndex + 1);

    if (seen.has(flag)) {
      fail(`Duplicate flag: ${flag}`);
    }
    seen.add(flag);

    if (flag === "--help") {
      if (inlineValue !== undefined) {
        fail("The --help flag does not accept a value.");
      }
      help = true;
      continue;
    }

    const field = FLAG_TO_FIELD.get(flag);
    if (!field) {
      if (SENSITIVE_FLAG_PATTERN.test(flag)) {
        fail("Sensitive CLI flags are not accepted.");
      }
      fail("Unknown CLI flag.");
    }

    let value = inlineValue;
    if (value === undefined) {
      if (index + 1 >= argv.length || argv[index + 1].startsWith("--")) {
        fail(`Missing value for ${flag}.`);
      }
      value = argv[index + 1];
      index += 1;
    }
    values.set(field, value);
  }

  return { help, values };
}

function required(values, field, flag) {
  if (!values.has(field)) {
    fail(`Missing required flag: ${flag}`);
  }
  return values.get(field);
}

function text(field, rawValue, maxBytes) {
  const value = rawValue.trim();
  if (value.length === 0) {
    fail(`${field} must not be empty.`);
  }
  if (CONTROL_CHARACTER_PATTERN.test(value)) {
    fail(`${field} must be printable single-line text.`);
  }
  if (encoder.encode(value).byteLength > maxBytes) {
    fail(`${field} exceeds its UTF-8 byte limit.`);
  }
  return value;
}

function enumValue(field, rawValue, allowed) {
  const value = text(field, rawValue, 64);
  if (!allowed.has(value)) {
    fail(`${field} has an unsupported value.`);
  }
  return value;
}

function schemaVersion(rawValue) {
  if (rawValue !== "1") {
    fail("schemaVersion must be 1.");
  }
  return 1;
}

function eventId(rawValue) {
  const value = text("eventId", rawValue, 64);
  if (!UUID_PATTERN.test(value)) {
    fail("eventId must be a canonical UUID.");
  }
  return value.toLowerCase();
}

function occurredAt(rawValue) {
  const value = text("occurredAt", rawValue, 32);
  if (
    !UTC_TIMESTAMP_PATTERN.test(value) ||
    Number.isNaN(Date.parse(value)) ||
    new Date(value).toISOString() !== value
  ) {
    fail("occurredAt must be a valid UTC timestamp with millisecond precision.");
  }
  return value;
}

function tokenEstimate(field, rawValue) {
  if (!NONNEGATIVE_INTEGER_PATTERN.test(rawValue)) {
    fail(`${field} must be a nonnegative integer.`);
  }
  const value = Number(rawValue);
  if (!Number.isFinite(value) || !Number.isSafeInteger(value)) {
    fail(`${field} must be a finite safe integer.`);
  }
  return value;
}

function costEstimate(rawValue) {
  if (!NONNEGATIVE_DECIMAL_PATTERN.test(rawValue)) {
    fail("estimatedCostUsd must be a nonnegative decimal number.");
  }
  const value = Number(rawValue);
  if (!Number.isFinite(value) || value < 0) {
    fail("estimatedCostUsd must be finite and nonnegative.");
  }
  return value;
}

function hasSecretAssignment(value) {
  SECRET_ASSIGNMENT_PATTERN.lastIndex = 0;
  for (const match of value.matchAll(SECRET_ASSIGNMENT_PATTERN)) {
    const assigned = match[1]
      .replace(/^[\[<{(]+|[\]>})]+$/g, "")
      .toLowerCase();
    if (!SAFE_REDACTION_VALUES.has(assigned) && !/^\*{3,}$/.test(assigned)) {
      return true;
    }
  }
  return false;
}

function rejectSensitiveContent(field, value) {
  if (
    SECRET_PATTERNS.some((pattern) => pattern.test(value)) ||
    hasSecretAssignment(value)
  ) {
    fail(`${field} contains secret-like content and was not recorded.`);
  }
  if (LABELED_PROMPT_PATTERN.test(value)) {
    fail(`${field} contains prompt-like content and was not recorded.`);
  }
}

function warnMirror(message) {
  process.stderr.write(
    `log-event: dashboard mirror ${message}; local log retained.\n`,
  );
}

function isNodeError(error) {
  return error instanceof Error && "code" in error;
}

async function readMirrorConfig(cwd) {
  let parsed;
  try {
    parsed = JSON.parse(
      await readFile(resolve(cwd, ".personal-growth.json"), "utf8"),
    );
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      return null;
    }
    warnMirror("skipped because .personal-growth.json is malformed");
    return null;
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    typeof parsed.dashboardUrl !== "string" ||
    typeof parsed.projectSlug !== "string" ||
    typeof parsed.repoFullName !== "string"
  ) {
    warnMirror("skipped because .personal-growth.json is malformed");
    return null;
  }

  let dashboardUrl;
  try {
    dashboardUrl = new URL(parsed.dashboardUrl);
  } catch {
    warnMirror("skipped because .personal-growth.json is malformed");
    return null;
  }
  if (
    (dashboardUrl.protocol !== "https:" && dashboardUrl.protocol !== "http:") ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(parsed.projectSlug) ||
    !/^[^/\s]+\/[^/\s]+$/.test(parsed.repoFullName)
  ) {
    warnMirror("skipped because .personal-growth.json is malformed");
    return null;
  }

  dashboardUrl.hash = "";
  dashboardUrl.search = "";
  return {
    dashboardUrl: dashboardUrl.toString().replace(/\/$/, ""),
    projectSlug: parsed.projectSlug,
    repoFullName: parsed.repoFullName,
  };
}

function activitySessionId(projectSlug, waveId, agent) {
  const digest = createHash("sha256")
    .update(JSON.stringify([projectSlug, waveId, agent]))
    .digest("hex");
  return `delegate-wave:${digest}`;
}

async function mirrorActivity(record) {
  const config = await readMirrorConfig(process.cwd());
  if (!config) {
    return;
  }

  const projectKey = process.env.PGC_PROJECT_KEY?.trim();
  if (!projectKey) {
    return;
  }

  const status = {
    dispatched: "started",
    started: "in_progress",
    succeeded: "completed",
    failed: "blocked",
    cancelled: "blocked",
  }[record.status];
  const endpoint = new URL(
    `/api/projects/${encodeURIComponent(config.projectSlug)}/activity`,
    `${config.dashboardUrl}/`,
  );
  const summary = [
    `status=${record.status}`,
    `estimatedCostUsd=${record.estimatedCostUsd}`,
    `estimatedTokens=${record.estimatedInputTokens}+${record.estimatedOutputTokens}`,
    `evidence=${record.evidence}`,
  ].join("; ");

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${projectKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sessionId: activitySessionId(
          config.projectSlug,
          record.waveId,
          record.agent,
        ),
        repoFullName: config.repoFullName,
        agentName: record.agent,
        model: record.model,
        phase: record.taskClass,
        task: record.summary,
        status,
        summary,
        occurredAt: record.occurredAt,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      warnMirror(`failed with HTTP ${response.status}`);
    }
  } catch {
    warnMirror("failed");
  }
}

async function main() {
  const parsed = parseNamedArgs(process.argv.slice(2));
  if (parsed.help) {
    process.stdout.write(HELP);
    return;
  }

  const values = parsed.values;
  const resolvedProject = text(
    "project",
    values.get("project") ?? basename(process.cwd()),
    200,
  );
  const resolvedSummary = text(
    "summary",
    required(values, "summary", "--summary"),
    512,
  );
  const resolvedEvidence = text(
    "evidence",
    required(values, "evidence", "--evidence"),
    2048,
  );

  const record = {
    schemaVersion: schemaVersion(
      required(values, "schemaVersion", "--schema-version"),
    ),
    eventId: values.has("eventId")
      ? eventId(values.get("eventId"))
      : randomUUID(),
    occurredAt: values.has("occurredAt")
      ? occurredAt(values.get("occurredAt"))
      : new Date().toISOString(),
    project: resolvedProject,
    waveId: text(
      "waveId",
      required(values, "waveId", "--wave-id"),
      128,
    ),
    taskClass: enumValue(
      "taskClass",
      required(values, "taskClass", "--task-class"),
      TASK_CLASSES,
    ),
    agent: text("agent", required(values, "agent", "--agent"), 128),
    model: text("model", required(values, "model", "--model"), 128),
    reasoningTier: enumValue(
      "reasoningTier",
      required(values, "reasoningTier", "--reasoning-tier"),
      REASONING_TIERS,
    ),
    estimatedInputTokens: tokenEstimate(
      "estimatedInputTokens",
      required(values, "estimatedInputTokens", "--estimated-input-tokens"),
    ),
    estimatedOutputTokens: tokenEstimate(
      "estimatedOutputTokens",
      required(values, "estimatedOutputTokens", "--estimated-output-tokens"),
    ),
    estimatedCostUsd: costEstimate(
      required(values, "estimatedCostUsd", "--estimated-cost-usd"),
    ),
    status: enumValue(
      "status",
      required(values, "status", "--status"),
      STATUSES,
    ),
    summary: resolvedSummary,
    evidence: resolvedEvidence,
  };

  for (const [field, value] of Object.entries(record)) {
    if (typeof value === "string") {
      rejectSensitiveContent(field, value);
    }
  }

  const outputPath = resolve(
    process.cwd(),
    ".agent-memory",
    "events",
    "delegation.jsonl",
  );
  await mkdir(dirname(outputPath), { recursive: true });
  await appendFile(outputPath, `${JSON.stringify(record)}\n`, {
    encoding: "utf8",
    flag: "a",
  });

  try {
    await mirrorActivity(record);
  } catch {
    warnMirror("failed");
  }
}

try {
  await main();
} catch (error) {
  const message = error instanceof Error ? error.message : "Unexpected failure.";
  process.stderr.write(`log-event: ${message}\n`);
  process.exitCode = 1;
}
