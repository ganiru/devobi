#!/usr/bin/env node
/**
 * scripts/n8n-apply-inbound-reply-fixes.mjs
 *
 * Fixes two defects that stop an inbound reply from reaching Telegram.
 *
 * 1. "Mail Inbound Router" (Fvc8pKS2HmZYMExT)
 *    - Mail Inbound Webhook was set to `responseMode: "responseNode"` with no
 *      Respond to Webhook node anywhere in the workflow. n8n's
 *      checkResponseModeConfiguration() throws
 *      "No Respond to Webhook node found in the workflow" when such a webhook
 *      fires, so every forwarded email failed before reaching a single node.
 *      Switched to `onReceived`: n8n answers the provider immediately and the
 *      execution continues, which is also what stops ForwardEmail's retries
 *      (3 attempts) from duplicating replies and alerts.
 *    - Strip out redundant info now reads the payload defensively (address can
 *      be a string, {value:[{address}]} or an array; attachments may be absent),
 *      so a differently shaped delivery fails on one field instead of throwing.
 *    - The workflow had no error workflow: a failed reply was silent. It now
 *      reports to "Devobi Error Handler" (4ik9h95ZN033jYUe), which is throttled.
 *
 * 2. "Lead Reactivation Engine - SELLERS" (AajcAkUhKA210LM5)
 *    - 🔧 Parse Agent Response assumed the Gemini node returns
 *      `content.parts[0].text` and called JSON.parse with no fallback. Any other
 *      shape (output string, content string, candidates, prose around the JSON,
 *      fenced JSON) threw, which meant no AI reply and no Telegram alert.
 *      It now finds the text in any of those shapes and extracts the first
 *      balanced JSON object, and normalises the intent to lower case so the
 *      exact-match switch routes it (a "Hot" would otherwise fall through).
 *
 * Usage:
 *   node scripts/n8n-apply-inbound-reply-fixes.mjs           # dry run: diff + proposal
 *   node scripts/n8n-apply-inbound-reply-fixes.mjs --apply   # save to n8n
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ROUTER = "Fvc8pKS2HmZYMExT";
const SELLERS = "AajcAkUhKA210LM5";
const ERROR_WORKFLOW = "4ik9h95ZN033jYUe";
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
    throw Object.assign(new Error(`n8n ${res.status} ${init.method ?? "GET"} ${path}`), { status: res.status, body });
  }
  return body;
}

/* ---------- 1. hardened router parser ---------- */
const STRIP_CODE = String.raw`// Coerce one inbound email into the flat shape the rest of the workflow reads.
// ForwardEmail posts mailparser-style JSON; the address helpers also accept a
// plain string or an array, and a missing attachments field no longer throws,
// so one unexpected part cannot take the whole reply down.
const item = $input.first().json;
const body = item.body || item;

function addressOf(value) {
  if (!value) return '';
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return addressOf(value[0]);
  if (value.value && Array.isArray(value.value) && value.value[0]) {
    return String(value.value[0].address || value.value[0].text || '').trim();
  }
  return String(value.address || value.text || '').trim();
}
function plainBody() {
  return String(body.text || body['body-plain'] || body['stripped-text'] || '');
}

const fromAddress = addressOf(body.from) || String(body.sender || '').trim();
const toAddress = addressOf(body.to) || String(body.recipient || '').trim();
const text = plainBody();
const attachments = Array.isArray(body.attachments) ? body.attachments : [];

const email = {
  // Core fields
  sender: fromAddress,
  from: fromAddress,
  recipient: toAddress,

  subject: String(body.subject || ''),
  messageId: body.messageId || body['message-id'] || '',
  date: body.date || body.Date || '',

  // Body content
  textBody: text,
  htmlBody: String(body.html || body['body-html'] || ''),
  'body-plain': text,
  'stripped-text': text,
  replyOnly: text.split('\n\nOn ')[0].trim(),

  // Thread context
  inReplyTo: body.inReplyTo || body['in-reply-to'] || '',
  references: body.references || '',
  isReply: Boolean(body.inReplyTo || body['in-reply-to']),

  // Attachments
  hasAttachments: attachments.length > 0,
  attachmentCount: attachments.length,
  attachments: attachments
};

return [{ json: email }];
`;

/* ---------- 2. shape-agnostic agent response parser ---------- */
const PARSE_CODE = String.raw`// The model is asked for one JSON object. Read the text out of whichever shape
// the provider node returns, then pull the JSON out even when it is wrapped in
// prose or fences. A parse error here would drop both the AI reply and the
// Telegram alert, so every shape below ends in the same parsed object.
const item = $input.item.json || {};

function partsText(parts) {
  return (Array.isArray(parts) ? parts : [])
    .map(function (part) { return part && typeof part.text === 'string' ? part.text : ''; })
    .join('');
}

function textFrom(value, depth) {
  if (!value || typeof value !== 'object' || depth > 4) return '';
  if (typeof value.text === 'string' && value.text.trim()) return value.text;
  if (typeof value.content === 'string' && value.content.trim()) return value.content;
  if (typeof value.output === 'string' && value.output.trim()) return value.output;
  // A bare { parts: [...] } object (the inner half of content/candidates).
  if (Array.isArray(value.parts)) {
    const bare = partsText(value.parts);
    if (bare.trim()) return bare;
  }
  if (value.content && typeof value.content === 'object') {
    const inner = partsText(value.content.parts);
    if (inner.trim()) return inner;
  }
  if (Array.isArray(value.candidates) && value.candidates[0]) {
    const inner = textFrom(value.candidates[0].content, depth + 1);
    if (inner.trim()) return inner;
  }
  const keys = ['output', 'content', 'response', 'message'];
  for (const key of keys) {
    if (value[key] && typeof value[key] === 'object') {
      const inner = textFrom(value[key], depth + 1);
      if (inner.trim()) return inner;
    }
  }
  return '';
}

function firstJsonObject(text) {
  const start = text.indexOf('{');
  if (start === -1) return '';
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return '';
}

let raw = textFrom(item);
if (!raw.trim() && typeof item === 'string') raw = item;
if (!raw.trim()) {
  throw new Error('no text in the model response (keys: ' + Object.keys(item).join(', ') + ')');
}
raw = String(raw).trim().replace(/^\u0060\u0060\u0060(?:json)?\s*/i, '').replace(/\u0060\u0060\u0060\s*$/i, '').trim();

let parsed = null;
try { parsed = JSON.parse(raw); } catch (error) { parsed = null; }
if (!parsed || typeof parsed !== 'object') {
  const block = firstJsonObject(raw);
  if (block) {
    try { parsed = JSON.parse(block); } catch (error) { parsed = null; }
  }
}
if (!parsed || typeof parsed !== 'object') {
  throw new Error('model response was not JSON: ' + raw.slice(0, 200));
}

// The switch compares exactly, so a capitalised "Hot" would silently skip the
// hot-lead branch (and the Telegram alert).
if (typeof parsed.intent === 'string') parsed.intent = parsed.intent.trim().toLowerCase();

return { json: parsed };
`;

/* ---------- run ---------- */
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
mkdirSync(BACKUP_DIR, { recursive: true });
const routerLive = await api(`/workflows/${ROUTER}`);
const sellersLive = await api(`/workflows/${SELLERS}`);
writeFileSync(join(BACKUP_DIR, `router-before-reply-${stamp}.json`), JSON.stringify(routerLive, null, 2));
writeFileSync(join(BACKUP_DIR, `sellers-before-reply-${stamp}.json`), JSON.stringify(sellersLive, null, 2));
console.log(`backup  router ${ROUTER} v${routerLive.versionId}`);
console.log(`backup  sellers ${SELLERS} v${sellersLive.versionId}`);

const router = JSON.parse(JSON.stringify(routerLive));
const sellers = JSON.parse(JSON.stringify(sellersLive));

const webhook = router.nodes.find((n) => n.name === "Mail Inbound Webhook");
const strip = router.nodes.find((n) => n.name === "Strip out redundant info");
const parse = sellers.nodes.find((n) => n.name === "🔧 Parse Agent Response");
const agent = sellers.nodes.find((n) => n.name === "🧠 AI: Conversational Agent");
if (!webhook || !strip) throw new Error("Unexpected router shape");
if (!parse || !agent) throw new Error("Unexpected sellers shape");

const responseBefore = webhook.parameters.responseMode;
const stripBefore = strip.parameters.jsCode;
const parseBefore = parse.parameters.jsCode;
const agentRetryBefore = Boolean(agent.retryOnFail);

webhook.parameters.responseMode = "onReceived";
strip.parameters.jsCode = STRIP_CODE;
parse.parameters.jsCode = PARSE_CODE;
router.settings = Object.assign({}, router.settings, { errorWorkflow: ERROR_WORKFLOW });
// Gemini answered 503 UNAVAILABLE on five consecutive checks, and a failed call
// here costs the whole reply. Two retries keep a spike from dropping it.
agent.retryOnFail = true;
agent.maxTries = 3;
agent.waitBetweenTries = 3000;
sellers.settings = Object.assign({}, sellers.settings, { errorWorkflow: ERROR_WORKFLOW });

/* ---------- self-tests ---------- */
const forwardEmailPayload = {
  from: { value: [{ address: "ejike@yahoo.com", name: "Obi Ejike" }], text: "Obi Ejike <ejike@yahoo.com>", html: "" },
  to: { value: [{ address: "sellerleads@mail.devobi.com" }], text: "sellerleads@mail.devobi.com" },
  subject: "Re: Quick resource",
  text: "Yes, I'm interested. What would I net?\n\nOn Tue, someone wrote:\n> ...",
  html: "<p>Yes</p>",
  messageId: "<abc@yahoo.com>",
  inReplyTo: "<def@devobi.com>",
  references: ["<def@devobi.com>"],
  attachments: [],
};
const runStrip = (payload) => new Function("$input", STRIP_CODE)({ first: () => ({ json: payload }) })[0].json;
const a = runStrip(forwardEmailPayload);
if (a.sender !== "ejike@yahoo.com") throw new Error("strip: sender wrong: " + a.sender);
if (a.recipient !== "sellerleads@mail.devobi.com") throw new Error("strip: recipient wrong: " + a.recipient);
if (a.isReply !== true || a.inReplyTo !== "<def@devobi.com>") throw new Error("strip: reply context lost");
if (a.attachmentCount !== 0 || a.hasAttachments !== false) throw new Error("strip: attachments wrong");
if (a["body-plain"] !== forwardEmailPayload.text) throw new Error("strip: body wrong");
console.log("selftest strip: ForwardEmail payload -> sender/recipient/body/thread ok");

const stringShape = runStrip({ sender: "a@b.co", recipient: "sellerleads@mail.devobi.com", from: "a@b.co", to: ["sellerleads@mail.devobi.com"], text: "hi" });
if (stringShape.sender !== "a@b.co" || stringShape.recipient !== "sellerleads@mail.devobi.com") throw new Error("strip: string/array addresses not handled");
console.log("selftest strip: string, array and missing-attachments payloads ok");

const runParse = (json) => new Function("$input", PARSE_CODE)({ item: { json } }).json;
const expected = { intent: "hot", reply_text: "hi" };
const shapes = [
  ["content.parts", { content: { parts: [{ text: JSON.stringify(expected) }] } }],
  ["output string", { output: JSON.stringify(expected) }],
  ["content string", { content: JSON.stringify(expected) }],
  ["candidates", { candidates: [{ content: { parts: [{ text: JSON.stringify(expected) }] } }] }],
  ["nested output object", { output: { content: { parts: [{ text: JSON.stringify(expected) }] } } }],
  ["fenced json", { output: "```json\n" + JSON.stringify(expected) + "\n```" }],
  ["prose around json", { output: "Sure, here it is:\n" + JSON.stringify(expected) + "\nHope that helps." }],
];
for (const [label, json] of shapes) {
  const out = runParse(json);
  if (out.intent !== "hot" || out.reply_text !== "hi") throw new Error(`parse: ${label} failed -> ${JSON.stringify(out)}`);
  console.log(`selftest parse: ${label}`);
}
const capitalised = runParse({ output: JSON.stringify({ intent: "Hot", reply_text: "x" }) });
if (capitalised.intent !== "hot") throw new Error("parse: intent not normalised");
console.log("selftest parse: intent 'Hot' -> 'hot'");
let threw = false;
try { runParse({ output: "I cannot help with that." }); } catch (error) { threw = true; }
if (!threw) throw new Error("parse: non-JSON response should still throw");
console.log("selftest parse: non-JSON response still throws");

const braces = runParse({ output: '{"intent":"hot","reply_text":"a } b","reply_html":"<p>}</p>"}' });
if (braces.reply_text !== "a } b") throw new Error("parse: brace inside a string broke extraction");
console.log("selftest parse: braces inside strings handled");

/* ---------- graph sanity ---------- */
for (const [label, live, merged] of [["router", routerLive, router], ["sellers", sellersLive, sellers]]) {
  if (merged.nodes.length !== live.nodes.length) throw new Error(`${label}: node count changed`);
  const before = new Set();
  for (const [f, o] of Object.entries(live.connections)) for (const m of o.main ?? []) for (const t of m ?? []) if (t?.node) before.add(`${f} -> ${t.node}`);
  const after = new Set();
  for (const [f, o] of Object.entries(merged.connections)) for (const m of o.main ?? []) for (const t of m ?? []) if (t?.node) after.add(`${f} -> ${t.node}`);
  if (before.size !== after.size || [...before].some((e) => !after.has(e))) throw new Error(`${label}: connections changed`);
  console.log(`graph   ${label}: nodes ${merged.nodes.length}, connections ${after.size}, unchanged`);
}

/* ---------- diff ---------- */
console.log(`\n===== Mail Inbound Router (${ROUTER})`);
console.log(`  ~ Mail Inbound Webhook  responseMode: ${responseBefore} -> ${webhook.parameters.responseMode}`);
console.log(`  ~ settings.errorWorkflow: ${routerLive.settings?.errorWorkflow ?? "(none)"} -> ${ERROR_WORKFLOW}`);
console.log(`  ~ Strip out redundant info  jsCode: ${stripBefore.split("\n").length} lines -> ${STRIP_CODE.split("\n").length} lines`);
console.log(`\n===== Lead Reactivation Engine - SELLERS (${SELLERS})`);
console.log(`  ~ 🔧 Parse Agent Response  jsCode: ${parseBefore.split("\n").length} lines -> ${PARSE_CODE.split("\n").length} lines`);
console.log(`  ~ 🧠 AI: Conversational Agent  retryOnFail: ${agentRetryBefore} -> true (3 tries, 3s apart)`);
console.log(`  ~ settings.errorWorkflow: ${sellersLive.settings?.errorWorkflow ?? "(none)"} -> ${ERROR_WORKFLOW}`);

writeFileSync(join(BACKUP_DIR, `router-proposed-reply-${stamp}.json`), JSON.stringify(router, null, 2));
writeFileSync(join(BACKUP_DIR, `sellers-proposed-reply-${stamp}.json`), JSON.stringify(sellers, null, 2));
console.log(`\nproposal written to .n8n-backups/{router,sellers}-proposed-reply-${stamp}.json`);

if (!APPLY) {
  console.log("\nDRY RUN - nothing saved. Re-run with --apply to save.");
  process.exit(0);
}

const save = (wf) => api(`/workflows/${wf === router ? ROUTER : SELLERS}`, {
  method: "PUT",
  body: JSON.stringify({ name: wf.name, nodes: wf.nodes, connections: wf.connections, settings: wf.settings, staticData: wf.staticData ?? null }),
});
const savedRouter = await save(router);
const savedSellers = await save(sellers);
console.log(`\nsaved   router v${savedRouter.versionId}`);
console.log(`saved   sellers v${savedSellers.versionId}`);

/* ---------- verify what is stored ---------- */
const routerCheck = await api(`/workflows/${ROUTER}`);
const sellersCheck = await api(`/workflows/${SELLERS}`);
const problems = [];
const wh = routerCheck.nodes.find((n) => n.name === "Mail Inbound Webhook");
if (wh?.parameters?.responseMode !== "onReceived") problems.push("router: responseMode not saved");
const st = routerCheck.nodes.find((n) => n.name === "Strip out redundant info")?.parameters.jsCode || "";
if (!st.includes("function addressOf") || !st.includes("Array.isArray(body.attachments)")) problems.push("router: hardened parser not saved");
if (routerCheck.settings?.errorWorkflow !== ERROR_WORKFLOW) problems.push("router: error workflow not set");
const ps = sellersCheck.nodes.find((n) => n.name === "🔧 Parse Agent Response")?.parameters.jsCode || "";
if (!ps.includes("firstJsonObject") || !ps.includes("textFrom")) problems.push("sellers: parser not saved");
const ag = sellersCheck.nodes.find((n) => n.name === "🧠 AI: Conversational Agent");
if (!ag?.retryOnFail || ag.maxTries !== 3) problems.push("sellers: AI retry not saved");
if (sellersCheck.settings?.errorWorkflow !== ERROR_WORKFLOW) problems.push("sellers: error workflow not set");
if (!sellersCheck.active || !routerCheck.active) problems.push("a workflow is no longer active");
console.log(`active  router ${routerCheck.active ? "yes" : "no"}  sellers ${sellersCheck.active ? "yes" : "no"}`);
console.log(problems.length ? `VERIFY FAILED: ${problems.join("; ")}` : `verify  ok`);
if (problems.length) process.exit(1);
