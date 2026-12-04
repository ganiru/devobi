#!/usr/bin/env node
/**
 * scripts/n8n-apply-reply-agent-no-signature.mjs
 *
 * The reply agent ("🧠 AI: Conversational Agent") is given the homeowner's
 * thread, which already contains a "Best, John Doe / ABC Realtors" sign-off,
 * so it copies that shape into its own draft. The send step now appends the
 * real Devobi signature and strips a trailing one, but asking the model not to
 * write one removes the problem at the source.
 *
 * One line is appended to the prompt's TONE RULES:
 *
 *   - Do not write a sign-off, name, title, company, phone number or email
 *     address: end the reply at its last sentence. The send step appends the
 *     signature.
 *
 * Usage:
 *   node scripts/n8n-apply-reply-agent-no-signature.mjs           # dry run: diff
 *   node scripts/n8n-apply-reply-agent-no-signature.mjs --apply   # save to n8n
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WF = "AajcAkUhKA210LM5";
const AGENT = "🧠 AI: Conversational Agent";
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
  if (!res.ok) throw Object.assign(new Error(`n8n ${res.status} ${init.method ?? "GET"} ${path}`), { status: res.status, body });
  return body;
}

function once(haystack, needle, label) {
  const first = haystack.indexOf(needle);
  if (first === -1) throw new Error(`expected text not found: ${label}`);
  if (haystack.indexOf(needle, first + 1) !== -1) throw new Error(`expected text appeared twice: ${label}`);
  return first;
}
function lineDiff(label, before, after) {
  if (before === after) { console.log(`  = ${label}: unchanged`); return; }
  const a = before.split("\n");
  const b = after.split("\n");
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre += 1;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf += 1;
  console.log(`\n  ~ ${label}`);
  for (let i = pre; i < a.length - suf; i += 1) console.log(`    - ${a[i]}`);
  for (let i = pre; i < b.length - suf; i += 1) console.log(`    + ${b[i]}`);
}

/* ---------- the line ---------- */
const RULE = "Do not write a sign-off, name, title, company, phone number or email address: end the reply at its last sentence. The send step appends the signature.";
const RULE_LINE = `- ${RULE}`;
const ANCHOR = "- If they ask about commission, mention you're happy to discuss but suggest a call to explain your approach.";

/* ---------- run ---------- */
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
mkdirSync(BACKUP_DIR, { recursive: true });

const live = await api(`/workflows/${WF}`);
writeFileSync(join(BACKUP_DIR, `sellers-before-agent-no-sig-${stamp}.json`), JSON.stringify(live, null, 2));
console.log(`backup  sellers ${WF} v${live.versionId} -> .n8n-backups/sellers-before-agent-no-sig-${stamp}.json`);

const merged = JSON.parse(JSON.stringify(live));
const agent = merged.nodes.find((n) => n.name === AGENT);
if (!agent) throw new Error(`missing node: ${AGENT}`);
const values = agent.parameters?.messages?.values;
if (!Array.isArray(values) || values.length !== 1) throw new Error("unexpected agent prompt shape");
const promptBefore = values[0].content;
if (typeof promptBefore !== "string" || !promptBefore.startsWith("=")) throw new Error("agent prompt is not an n8n expression string");

if (promptBefore.includes(RULE)) {
  console.log("nothing to do: the no-signature rule is already in the prompt");
  process.exit(0);
}

once(promptBefore, ANCHOR, "TONE RULES commission line");
// The expression placeholders and the JSON contract must survive untouched.
for (const keep of [
  "{{ $('Combine the messages').first().json.conversation_history }}",
  "{{ $('Extract Inbound Fields').first().json.sender }}",
  '"reply_text": "your full reply in plain text"',
  '"reply_html": "<html><body',
]) {
  once(promptBefore, keep, `prompt contract: ${keep.slice(0, 40)}`);
}

const promptAfter = `${promptBefore}\n${RULE_LINE}`;
values[0].content = promptAfter;

/* ---------- self-tests (before anything is saved) ---------- */
if (!promptAfter.endsWith(`\n${RULE_LINE}`)) throw new Error("rule was not appended at the end");
if (promptAfter.slice(0, promptBefore.length) !== promptBefore) throw new Error("existing prompt text changed");
if (promptAfter.split("\n").length !== promptBefore.split("\n").length + 1) throw new Error("more than one line was added");
if (!promptAfter.includes(RULE)) throw new Error("rule text missing");
if (!promptAfter.includes(`\n- Do not write a sign-off`)) throw new Error("rule is not a TONE RULES bullet");
// The rule must sit after the tone rules, not inside the JSON example.
if (promptAfter.indexOf(RULE) < promptAfter.indexOf("--- TONE RULES ---")) throw new Error("rule landed before the tone rules");
if (promptAfter.indexOf(RULE) < promptAfter.indexOf('"reply_html"')) throw new Error("rule landed inside the JSON contract");
console.log("selftest prompt: exactly one bullet appended after TONE RULES, all placeholders and the JSON contract intact");

/* ---------- graph sanity ---------- */
const names = merged.nodes.map((n) => n.name);
if (new Set(names).size !== names.length) throw new Error("duplicate node names");
if (merged.nodes.length !== live.nodes.length) throw new Error("node count changed");
const edges = (wf) => {
  const set = new Set();
  for (const [f, o] of Object.entries(wf.connections)) for (const m of o.main ?? []) for (const t of m ?? []) if (t?.node) set.add(`${f} -> ${t.node}`);
  return set;
};
const beforeEdges = edges(live);
const afterEdges = edges(merged);
if (beforeEdges.size !== afterEdges.size || [...beforeEdges].some((e) => !afterEdges.has(e))) throw new Error("connections changed");
if (JSON.stringify(merged.settings) !== JSON.stringify(live.settings)) throw new Error("settings changed");
const otherChanged = merged.nodes.filter((n, i) => n.name !== AGENT && JSON.stringify(n) !== JSON.stringify(live.nodes[i]));
if (otherChanged.length) throw new Error(`unexpected node changes: ${otherChanged.map((n) => n.name).join(", ")}`);
console.log(`graph   sellers: nodes ${merged.nodes.length}, connections ${afterEdges.size}, settings unchanged, only ${AGENT} edited`);

/* ---------- diff ---------- */
console.log(`\n===== Lead Reactivation Engine - SELLERS (${WF})`);
lineDiff(`${AGENT}  prompt tail`, promptBefore.split("\n").slice(-3).join("\n"), promptAfter.split("\n").slice(-4).join("\n"));

writeFileSync(join(BACKUP_DIR, `sellers-proposed-agent-no-sig-${stamp}.json`), JSON.stringify(merged, null, 2));
console.log(`\nproposal written to .n8n-backups/sellers-proposed-agent-no-sig-${stamp}.json`);

if (!APPLY) {
  console.log("\nDRY RUN - nothing saved. Re-run with --apply to save.");
  process.exit(0);
}

/* ---------- save ---------- */
const saved = await api(`/workflows/${WF}`, {
  method: "PUT",
  body: JSON.stringify({ name: merged.name, nodes: merged.nodes, connections: merged.connections, settings: merged.settings, staticData: merged.staticData ?? null }),
});
console.log(`\nsaved   sellers v${saved.versionId}`);

/* ---------- verify what is actually stored ---------- */
const check = await api(`/workflows/${WF}`);
const problems = [];
const stored = check.nodes.find((n) => n.name === AGENT);
const storedPrompt = stored?.parameters?.messages?.values?.[0]?.content ?? "";
if (!storedPrompt.includes(RULE_LINE)) problems.push("no-signature rule not saved");
if (storedPrompt.indexOf(RULE_LINE) < storedPrompt.indexOf("--- TONE RULES ---")) problems.push("rule saved in the wrong place");
if ((storedPrompt.match(/The send step appends the signature\./g) || []).length !== 1) problems.push("rule duplicated");
if (!storedPrompt.includes("{{ $('Combine the messages').first().json.conversation_history }}")) problems.push("conversation history placeholder lost");
if (!storedPrompt.includes('"reply_subject": "Re: [appropriate subject line]"')) problems.push("JSON contract damaged");
if (!stored?.retryOnFail || stored.maxTries !== 3) problems.push("agent retry settings lost");
if (!check.active) problems.push("workflow is no longer active");
console.log(`active  sellers ${check.active ? "yes" : "no"}  version ${check.versionId}`);
console.log(problems.length ? `VERIFY FAILED: ${problems.join("; ")}` : "verify  ok");
if (problems.length) process.exit(1);
