#!/usr/bin/env node
/**
 * scripts/n8n-apply-generic-email-guard.mjs
 *
 * Adds one validation node to "Send generic email" (MOVuieS7gpTGDKFb) so bot
 * traffic on its public webhook cannot reach the sheet lookup or Mailjet:
 *
 *   Webhook -> Validate Subject & To -> Code in JavaScript -> Check if unsubscribed -> ...
 *
 * "Validate Subject & To" is a Code node that keeps only requests where
 *   - subject is a string, trimmed length > 3 (max 300), and contains no CR/LF
 *   - to is one valid address, with no CR/LF, no list separators, a local part of
 *     2-64 chars, at least two domain labels and an alphabetic TLD of 2+ chars
 * Placeholder shapes such as x@y.com fail on the single-character local part.
 *
 * Invalid requests are dropped silently: the node returns no items, so the
 * execution finishes with success (the webhook still answers 200) and no email
 * is sent. Nothing is forwarded to the Error Handler workflow, so a flood of
 * junk does not turn into a flood of alerts.
 *
 * The Email form trigger branch is untouched - it is not publicly reachable by
 * bots in the same way, and the user asked for the guard after the webhook.
 *
 * Usage:
 *   node scripts/n8n-apply-generic-email-guard.mjs           # dry run: print diff, write proposal
 *   node scripts/n8n-apply-generic-email-guard.mjs --apply   # save to n8n
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WF_ID = "MOVuieS7gpTGDKFb";
const WEBHOOK = "Webhook";
const NEXT = "Code in JavaScript";
const GUARD = "Validate Subject & To";
const GUARD_ID = "a1c7f2e4-0001-4000-8000-000000000001";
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

/* ---------- the guard ---------- */
const GUARD_CODE = String.raw`// Gate bot traffic before it can reach the unsubscribe lookup or Mailjet.
// Invalid requests produce no items: the execution ends successfully, the
// webhook keeps its normal 200 response, and nothing is sent or alerted.
//
// subject : string, trimmed length > 3 (<= 300), no CR/LF (header injection)
// to      : one address, "a@b.co" or "Name <a@b.co>", no CR/LF, no lists,
//           local part 2-64 chars, >= 2 domain labels, alphabetic TLD 2+ chars.
//           Placeholder shapes such as x@y.com fail (single-character local).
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

const kept = [];
for (const item of $input.all()) {
  const body = (item.json && item.json.body) || {};
  if (isValidSubject(body.subject) && isValidEmail(body.to)) kept.push(item);
}
return kept;
`;

const live = await api(`/workflows/${WF_ID}`);
const webhook = live.nodes.find((n) => n.name === WEBHOOK);
const next = live.nodes.find((n) => n.name === NEXT);
if (!webhook || !next) throw new Error(`Unexpected workflow shape: missing "${WEBHOOK}" or "${NEXT}"`);

const [wx, wy] = webhook.position;
const guard = {
  parameters: { jsCode: GUARD_CODE },
  id: GUARD_ID,
  name: GUARD,
  type: "n8n-nodes-base.code",
  typeVersion: 2,
  position: [wx + 120, wy],
  notes:
    "Bot guard on the public webhook: drops requests whose subject is not longer than 3 characters or whose to is not a real-looking address (e.g. x@y.com). Invalid requests end silently - no email, no alert.",
};

const merged = JSON.parse(JSON.stringify(live));
const existing = merged.nodes.find((n) => n.name === GUARD);
if (existing) {
  const { id, position } = existing;
  Object.assign(existing, JSON.parse(JSON.stringify(guard)));
  existing.id = id;
  existing.position = position;
} else {
  merged.nodes.push(JSON.parse(JSON.stringify(guard)));
}

const edge = (name) => ({ node: name, type: "main", index: 0 });
// Insert the guard between the webhook and whatever it currently feeds.
const alreadyGuarded = merged.connections[WEBHOOK]?.main?.[0]?.some((t) => t?.node === GUARD);
if (!alreadyGuarded) {
  merged.connections[WEBHOOK] = { main: [[edge(GUARD)]] };
}
merged.connections[GUARD] = { main: [[edge(next.name)]] };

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
if (!existing) console.log(`+ ${GUARD} [code]  at ${guard.position.join(",")}`);
else console.log(`~ ${GUARD} updated in place`);
for (const e of afterEdges) if (!beforeEdges.has(e)) console.log(`+ ${e}`);
for (const e of beforeEdges) if (!afterEdges.has(e)) console.log(`- ${e}`);
if (live.nodes.length === merged.nodes.length && !existing) console.log("~ no node added (unexpected)");

mkdirSync(BACKUP_DIR, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupPath = join(BACKUP_DIR, `generic-email-before-${stamp}.json`);
writeFileSync(backupPath, JSON.stringify(live, null, 2));
console.log(`backup  ${backupPath.replace(ROOT + "/", "")}`);

if (!APPLY) {
  writeFileSync(join(BACKUP_DIR, `generic-email-proposed-${stamp}.json`), JSON.stringify(merged, null, 2));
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
const guardPath = check.connections[WEBHOOK]?.main?.[0]?.map((t) => t?.node) ?? [];
if (guardPath.length !== 1 || guardPath[0] !== GUARD) problems.push(`${WEBHOOK} does not feed only ${GUARD}`);
if (check.connections[GUARD]?.main?.[0]?.[0]?.node !== next.name) problems.push(`${GUARD} does not feed ${next.name}`);
const savedGuard = check.nodes.find((n) => n.name === GUARD);
if (!savedGuard) problems.push("guard node missing");
else {
  if (!savedGuard.parameters?.jsCode?.includes("isValidEmail")) problems.push("guard code not saved");
  if (savedGuard.type !== "n8n-nodes-base.code") problems.push("guard has wrong node type");
}
const otherEdges = new Set();
for (const [f, o] of Object.entries(check.connections)) {
  for (const m of o.main ?? []) for (const t of m ?? []) if (t?.node) otherEdges.add(`${f} -> ${t.node}`);
}
for (const e of beforeEdges) {
  const [f, t] = e.split(" -> ");
  if (f === WEBHOOK) continue; // intentionally rewired through the guard
  if (!otherEdges.has(e)) problems.push(`lost connection ${e}`);
}

console.log(`\nsaved   version ${saved.versionId}`);
console.log(`active  ${check.active ? "yes" : "no"}  nodes ${check.nodes.length}`);
console.log(problems.length ? `VERIFY FAILED: ${problems.join(", ")}` : "verify  ok");
if (problems.length) process.exit(1);
