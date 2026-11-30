#!/usr/bin/env node
/**
 * scripts/n8n-apply-mailjet-guard.mjs
 *
 * Adds the same payload guard to "✉️ Send Email via Mailjet" (Bmy0e1mBNnrukwWd)
 * that "Send generic email" already has on its webhook:
 *
 *   Workflow Input Trigger -> Validate Subject & To -> Guard rejected?
 *                              false -> Send an email -> Return success
 *                              true  -> Return error   (success: false to the caller)
 *
 * This workflow is a sub-workflow (executeWorkflowTrigger, callerPolicy
 * workflowsFromSameOwner), so it is not reachable by a bot directly - the guard is
 * defence in depth for every workflow that calls it. Unlike the webhook guard it
 * does not drop items silently: a callable workflow that quietly sends nothing
 * would look like success to its caller. Rejected items keep their original
 * fields, gain { guardRejected: true, error }, and reuse the existing "Return
 * error" node, so the caller gets { success: false, error, email } with no mail
 * sent and no Telegram alert (Telegram only fires on Mailjet's own error output).
 *
 * Rules (identical to the webhook guard):
 *   subject : string, trimmed length > 3 (<= 300), no CR/LF
 *   to      : one address, "a@b.co" or "Name <a@b.co>", no CR/LF, no lists,
 *             local part 2-64 chars, >= 2 domain labels, alphabetic TLD 2+ chars.
 *             Placeholder shapes such as x@y.com fail (single-character local).
 *
 * A guard rejection for one item does not block the other items in the batch:
 * valid ones still reach Mailjet.
 *
 * Adding the nodes shifts this workflow's existing nodes 320px right, so the new
 * pair fits on the canvas without overlapping. Positions are cosmetic only; an
 * existing guard is updated in place and nothing is shifted twice.
 *
 * Usage:
 *   node scripts/n8n-apply-mailjet-guard.mjs           # dry run: print diff, write proposal
 *   node scripts/n8n-apply-mailjet-guard.mjs --apply   # save to n8n
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WF_ID = "Bmy0e1mBNnrukwWd";
const TRIGGER = "Workflow Input Trigger";
const SEND = "Send an email";
const ON_ERROR = "Return error";
const GUARD = "Validate Subject & To";
const GATE = "Guard rejected?";
const GUARD_ID = "b2d8e3f5-0001-4000-8000-000000000001";
const GATE_ID = "b2d8e3f5-0001-4000-8000-000000000002";
const SHIFT = 320;
const BACKUP_DIR = join(ROOT, ".n8n-backups");
const APPLY = process.argv.includes("--apply");

/* ---------- credentials (same sources as scripts/n8n.mjs) ---------- */
function parseEnvFile(path) {
  const out = {};
  if (!existsSync(path)) return out;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}
function credentials() {
  const env = parseEnvFile(join(ROOT, ".env.local"));
  let base = env.N8N_BASE_URL || env.N8N_API_URL || "";
  let key = env.N8N_API_KEY || "";
  if (!base || !key) {
    const mcp = JSON.parse(readFileSync(join(homedir(), ".agents", "mcp.json"), "utf8"));
    const e = mcp?.mcpServers?.n8n?.env ?? {};
    base = base || e.N8N_API_URL || "";
    key = key || e.N8N_API_KEY || "";
  }
  if (!base || !key) throw new Error("Missing N8N_BASE_URL / N8N_API_KEY");
  return { base: base.replace(/\/+$/, ""), key };
}
const CREDS = credentials();
async function api(path, init = {}) {
  const res = await fetch(`${CREDS.base}/api/v1${path}`, {
    ...init,
    headers: {
      "X-N8N-API-KEY": CREDS.key,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  let body;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!res.ok) {
    throw Object.assign(new Error(`n8n ${res.status} ${init.method ?? "GET"} ${path}`), {
      status: res.status,
      body,
    });
  }
  return body;
}

/* ---------- the guard (same rules as the webhook guard) ---------- */
const GUARD_CODE = String.raw`// Guard every payload before it reaches Mailjet. This workflow is called by
// other workflows, so the fields sit at the item root (no body wrapper).
//
// subject : string, trimmed length > 3 (<= 300), no CR/LF (header injection)
// to      : one address, "a@b.co" or "Name <a@b.co>", no CR/LF, no lists,
//           local part 2-64 chars, >= 2 domain labels, alphabetic TLD 2+ chars.
//           Placeholder shapes such as x@y.com fail (single-character local).
//
// Valid items continue to Mailjet unchanged. Invalid items keep their original
// fields and gain { guardRejected: true, error }, so "Return error" can answer the
// caller with success: false instead of a silent no-send.
const MAX_ADDRESS = 254;
const LOCAL_PART = /^[A-Za-z0-9!#$%&'*+/=?^_\x60{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_\x60{|}~-]+)*$/;
const LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const TLD = /^[A-Za-z]{2,63}$/;

function addressOf(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  const angled = trimmed.match(/<([^<>]*)>/);
  return (angled ? angled[1] : trimmed).trim();
}

function isValidEmail(value) {
  const address = addressOf(value);
  if (!address || address.length > MAX_ADDRESS) return false;
  if (/[\s,;<>"']/.test(address)) return false;
  const at = address.lastIndexOf('@');
  if (at < 1 || at === address.length - 1) return false;
  const local = address.slice(0, at);
  const domain = address.slice(at + 1);
  if (local.length < 2 || local.length > 64) return false;
  if (!LOCAL_PART.test(local)) return false;
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  if (!TLD.test(labels[labels.length - 1])) return false;
  return labels.every((label) => LABEL.test(label));
}

function isValidSubject(value) {
  if (typeof value !== 'string') return false;
  if (/[\r\n]/.test(value)) return false;
  const subject = value.trim();
  return subject.length > 3 && subject.length <= 300;
}

function brief(value) {
  return value === undefined || value === null ? String(value) : String(value).slice(0, 60);
}

const out = [];
for (const item of $input.all()) {
  const json = item.json || {};
  const subjectOk = isValidSubject(json.subject);
  const toOk = isValidEmail(json.to);
  if (subjectOk && toOk) {
    out.push(item);
    continue;
  }
  const problem = !subjectOk ? 'subject (' + brief(json.subject) + ')' : 'to (' + brief(json.to) + ')';
  out.push({
    json: Object.assign({}, json, {
      guardRejected: true,
      error: 'Rejected by Send Email via Mailjet guard: invalid ' + problem,
    }),
  });
}
return out;
`;

const live = await api(`/workflows/${WF_ID}`);
const trigger = live.nodes.find((n) => n.name === TRIGGER);
const send = live.nodes.find((n) => n.name === SEND);
const onError = live.nodes.find((n) => n.name === ON_ERROR);
if (!trigger || !send || !onError) {
  throw new Error(`Unexpected workflow shape: missing "${TRIGGER}", "${SEND}" or "${ON_ERROR}"`);
}

const merged = JSON.parse(JSON.stringify(live));
const existingGuard = merged.nodes.find((n) => n.name === GUARD);
const existingGate = merged.nodes.find((n) => n.name === GATE);

const [tx, ty] = trigger.position;
const guard = {
  parameters: { jsCode: GUARD_CODE },
  id: GUARD_ID,
  name: GUARD,
  type: "n8n-nodes-base.code",
  typeVersion: 2,
  position: [tx + 140, ty],
  notes:
    "Drops nothing: invalid payloads (subject <= 3 chars, or a to that is not a real address such as x@y.com) are flagged guardRejected so Return error answers success:false and Mailjet never sends.",
};
const gate = {
  parameters: {
    conditions: {
      options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
      conditions: [
        {
          id: GATE_ID + "-cond",
          leftValue: "={{ $json.guardRejected }}",
          rightValue: true,
          operator: { type: "boolean", operation: "equals" },
        },
      ],
      combinator: "and",
    },
    options: {},
  },
  id: GATE_ID,
  name: GATE,
  type: "n8n-nodes-base.if",
  typeVersion: 2.2,
  position: [tx + 340, ty],
};

const inserting = !existingGuard || !existingGate;
if (inserting) {
  // Make room on the canvas for the new pair; positions are cosmetic.
  for (const node of merged.nodes) {
    if (node.name === TRIGGER) continue;
    node.position = [node.position[0] + SHIFT, node.position[1]];
  }
}

for (const spec of [guard, gate]) {
  const found = merged.nodes.find((n) => n.name === spec.name);
  if (found) {
    const { id, position } = found;
    Object.assign(found, JSON.parse(JSON.stringify(spec)));
    found.id = id;
    found.position = position;
  } else {
    merged.nodes.push(JSON.parse(JSON.stringify(spec)));
  }
}

const edge = (name) => ({ node: name, type: "main", index: 0 });
merged.connections[TRIGGER] = { main: [[edge(GUARD)]] };
merged.connections[GUARD] = { main: [[edge(GATE)]] };
merged.connections[GATE] = { main: [[edge(ON_ERROR)], [edge(SEND)]] };

/* ---------- graph sanity ---------- */
const names = merged.nodes.map((n) => n.name);
const ids = merged.nodes.map((n) => n.id);
if (new Set(names).size !== names.length) throw new Error("duplicate node names");
if (new Set(ids).size !== ids.length) throw new Error("duplicate node ids");
for (const [from, outs] of Object.entries(merged.connections)) {
  if (!names.includes(from)) throw new Error(`connection source missing: ${from}`);
  for (const m of outs.main ?? []) {
    for (const t of m ?? []) if (!names.includes(t.node)) throw new Error(`target missing: ${t.node}`);
  }
}

const beforeEdges = new Set();
for (const [f, o] of Object.entries(live.connections)) {
  for (const m of o.main ?? []) for (const t of m ?? []) if (t?.node) beforeEdges.add(`${f} -> ${t.node}`);
}
const afterEdges = new Set();
for (const [f, o] of Object.entries(merged.connections)) {
  for (const m of o.main ?? []) for (const t of m ?? []) if (t?.node) afterEdges.add(`${f} -> ${t.node}`);
}

console.log(`${live.name} (${WF_ID})  version ${live.versionId}`);
console.log(`nodes ${live.nodes.length} -> ${merged.nodes.length}`);
for (const n of [guard, gate]) {
  console.log(`${existingGuard || existingGate ? "~" : "+"} ${n.name} [${n.type.replace("n8n-nodes-base.", "")}]  at ${n.position.join(",")}`);
}
for (const e of afterEdges) if (!beforeEdges.has(e)) console.log(`+ ${e}`);
for (const e of beforeEdges) if (!afterEdges.has(e)) console.log(`- ${e}`);

mkdirSync(BACKUP_DIR, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
writeFileSync(join(BACKUP_DIR, `mailjet-before-${stamp}.json`), JSON.stringify(live, null, 2));
console.log(`backup  .n8n-backups/mailjet-before-${stamp}.json`);

if (!APPLY) {
  writeFileSync(join(BACKUP_DIR, `mailjet-proposed-${stamp}.json`), JSON.stringify(merged, null, 2));
  console.log("\nDRY RUN - nothing saved. Re-run with --apply to save.");
  process.exit(0);
}

const saved = await api(`/workflows/${WF_ID}`, {
  method: "PUT",
  body: JSON.stringify({
    name: merged.name,
    nodes: merged.nodes,
    connections: merged.connections,
    settings: merged.settings,
    staticData: merged.staticData ?? null,
  }),
});

/* ---------- verify the saved workflow ---------- */
const check = await api(`/workflows/${WF_ID}`);
const problems = [];
if (check.connections[TRIGGER]?.main?.[0]?.length !== 1 || check.connections[TRIGGER].main[0][0].node !== GUARD) {
  problems.push(`${TRIGGER} does not feed only ${GUARD}`);
}
if (check.connections[GUARD]?.main?.[0]?.[0]?.node !== GATE) problems.push(`${GUARD} does not feed ${GATE}`);
if (check.connections[GATE]?.main?.[0]?.[0]?.node !== ON_ERROR) problems.push(`${GATE} true branch missing`);
if (check.connections[GATE]?.main?.[1]?.[0]?.node !== SEND) problems.push(`${GATE} false branch missing`);
const savedGuard = check.nodes.find((n) => n.name === GUARD);
if (!savedGuard) problems.push("guard node missing");
else if (!savedGuard.parameters?.jsCode?.includes("guardRejected")) problems.push("guard code not saved");

const afterCheck = new Set();
for (const [f, o] of Object.entries(check.connections)) {
  for (const m of o.main ?? []) for (const t of m ?? []) if (t?.node) afterCheck.add(`${f} -> ${t.node}`);
}
for (const e of beforeEdges) {
  if (e.startsWith(TRIGGER + " -> ")) continue; // intentionally rewired through the guard
  if (!afterCheck.has(e)) problems.push(`lost connection ${e}`);
}
if (check.settings?.errorWorkflow !== live.settings?.errorWorkflow) problems.push("errorWorkflow setting changed");
if (check.settings?.callerPolicy !== live.settings?.callerPolicy) problems.push("callerPolicy setting changed");

console.log(`\nsaved   version ${saved.versionId}`);
console.log(`active  ${check.active ? "yes" : "no"}  nodes ${check.nodes.length}`);
console.log(problems.length ? `VERIFY FAILED: ${problems.join(", ")}` : "verify  ok");
if (problems.length) process.exit(1);
