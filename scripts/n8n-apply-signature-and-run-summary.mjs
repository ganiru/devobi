#!/usr/bin/env node
/**
 * scripts/n8n-apply-signature-and-run-summary.mjs
 *
 * Two related changes, applied to two live workflows:
 *
 * 1. "Lead Reactivation Engine - SELLERS" (AajcAkUhKA210LM5)
 *    - 📊 Build Run Summary counted only the LAST loop batch: `$('node').all()`
 *      returns the most recent run of that node, and the loop runs the send
 *      nodes once per batch of 5. A 10-lead run therefore reported
 *      "Sent: 5 / Unaccounted: 5" even when all ten went out.
 *      It now walks every run of each node (capped, so it cannot spin) and
 *      separates real Mailjet failures ({success:false}) from sends.
 *    - Prep the params to email passes the uploader's signature through as
 *      `signature`, so the send step can use it.
 *    - The drafter no longer signs the email itself; the send step appends the
 *      signature, so a lead gets exactly one sign-off instead of two.
 *
 * 2. "✉️ Send Email via Mailjet" (Bmy0e1mBNnrukwWd)
 *    - Validate Subject & To prepares `signature_text` / `signature_html` from
 *      an optional `signature` on the item: plain text is escaped with line
 *      breaks -> <br>, a value that already contains an HTML tag is passed
 *      through as written, and an absent/empty value leaves both fields empty.
 *    - Send an email uses those when present and otherwise keeps the existing
 *      hardcoded Devobi signature, byte for byte, in both the text and the HTML
 *      part. The other ten callers of this sub-workflow pass no signature and
 *      are unaffected.
 *
 * Usage:
 *   node scripts/n8n-apply-signature-and-run-summary.mjs           # dry run: diff + proposal
 *   node scripts/n8n-apply-signature-and-run-summary.mjs --apply   # save to n8n
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SELLERS = "AajcAkUhKA210LM5";
const MAILJET = "Bmy0e1mBNnrukwWd";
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

/* ---------- small helpers ---------- */
function once(haystack, needle, label) {
  const first = haystack.indexOf(needle);
  if (first === -1) throw new Error(`expected text not found: ${label}`);
  if (haystack.indexOf(needle, first + 1) !== -1) throw new Error(`expected text appeared twice: ${label}`);
  return first;
}
function clip(line, max = 240) {
  return line.length > max ? line.slice(0, max) + ` … [${line.length - max} more chars]` : line;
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
  for (let i = Math.max(0, pre - 1); i < pre; i += 1) console.log(`      ${clip(a[i])}`);
  for (let i = pre; i < a.length - suf; i += 1) console.log(`    - ${clip(a[i])}`);
  for (let i = pre; i < b.length - suf; i += 1) console.log(`    + ${clip(b[i])}`);
  for (let i = a.length - suf; i < Math.min(a.length, a.length - suf + 1); i += 1) console.log(`      ${clip(a[i])}`);
}

/* ---------- 1. new Build Run Summary code ---------- */
const SUMMARY_CODE = String.raw`// One status message per run: what went out, what was held and why.
//
// The loop runs the batch nodes once per batch (5 leads at a time), and
// $('node').all() only returns the LAST run of a node. Counting that alone made
// a 10-lead run report "Sent: 5 / Unaccounted: 5" while every email had gone
// out. Collect every run of each node first, then count.
function allRuns(name, maxRuns) {
  const out = [];
  const limit = Math.max(1, Number(maxRuns) || 1);
  for (let run = 0; run < limit; run += 1) {
    let batch;
    try {
      batch = $(name).all(0, run);
    } catch (error) {
      break; // no such run: the node ran fewer times than the cap
    }
    if (!batch || batch.length === 0) break;
    for (const item of batch) out.push(item.json || {});
  }
  return out;
}

const leads = allRuns('🔧 Parse Lead List', 500);
const sends = allRuns("Call 'Send Email via Mailjet'", 500);
const held = allRuns('📝 Log Held Leads', 500).filter(function (h) { return h && h.held; });

// A guard rejection or a Mailjet error comes back as success:false. That is not
// a send, so it is reported separately instead of being counted as delivered.
const sentEmails = sends
  .filter(function (s) { return s && s.success !== false; })
  .map(function (s) { return String(s.email || s.to || '').trim(); })
  .filter(Boolean);
const failed = sends.filter(function (s) { return s && s.success === false; });
const nodeErrors = held.filter(function (h) { return h.kind === 'node_error'; }).length;
const missing = Math.max(0, leads.length - sentEmails.length - held.length - failed.length);

const lines = [];
lines.push('📬 Devobi reactivation — run summary');
lines.push(new Date().toLocaleString('en-US', { timeZone: 'America/Chicago' }) + ' CT');
lines.push('');
lines.push('Leads read: ' + leads.length);
lines.push('✅ Sent: ' + sentEmails.length);
lines.push('⏸ Held: ' + held.length + (nodeErrors ? ' (' + nodeErrors + ' pipeline error)' : ''));
if (failed.length > 0) lines.push('❌ Send failed: ' + failed.length);
if (missing > 0) lines.push('⚠️ Unaccounted: ' + missing);

if (held.length > 0) {
  lines.push('');
  lines.push('Not sent:');
  held.slice(0, 15).forEach(function (h) {
    const who = h.name || h.email || 'unknown';
    let why = String(h.reason || 'unspecified').replace(/\s+/g, ' ');
    if (why.length > 88) why = why.slice(0, 88).replace(/\s+\S*$/, '') + '…';
    lines.push('• ' + who + ' — ' + why);
  });
  if (held.length > 15) lines.push('…and ' + (held.length - 15) + ' more');
}

if (failed.length > 0) {
  lines.push('');
  lines.push('Send failures:');
  failed.slice(0, 15).forEach(function (f) {
    const who = String(f.email || f.to || 'unknown');
    let why = String(f.error || 'no error message').replace(/\s+/g, ' ');
    if (why.length > 88) why = why.slice(0, 88).replace(/\s+\S*$/, '') + '…';
    lines.push('• ' + who + ' — ' + why);
  });
  if (failed.length > 15) lines.push('…and ' + (failed.length - 15) + ' more');
}

if (sentEmails.length > 0) {
  lines.push('');
  lines.push('Sent to: ' + sentEmails.slice(0, 15).join(', '));
}

return [{ json: { text: lines.join('\n'), leads: leads.length, sent: sentEmails.length, held: held.length, failed: failed.length } }];
`;

/* ---------- 2. Mailjet: signature preparation in the guard ---------- */
const SIGNATURE_HELPERS = String.raw`/* ---------- optional signature from the caller ---------- */
// A caller may send 'signature' on the item. Plain text is escaped and its line
// breaks become <br>; a value that already contains an HTML element is used as
// the caller wrote it. Absent or empty leaves both fields empty, so
// "Send an email" falls back to its built-in Devobi signature.
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
// Only real elements count as markup: a plain "<devobi.com>" is text to escape.
const HTML_ELEMENT = /<(?:a|abbr|b|blockquote|br|div|em|font|h[1-6]|hr|i|img|li|ol|p|small|span|strong|table|tbody|td|th|tr|u|ul)\b[^>]*>/i;
function prepareSignature(raw) {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return { text: '', html: '' };
  const html = HTML_ELEMENT.test(value)
    ? value
    : value
        .split(/\r?\n/)
        .map(function (line) { return line.trim(); })
        .filter(function (line) { return line !== ''; })
        .map(escapeHtml)
        .join('<br>');
  return { text: value, html: html };
}

`;

/* ---------- run ---------- */
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
mkdirSync(BACKUP_DIR, { recursive: true });

const sellersLive = await api(`/workflows/${SELLERS}`);
const mailjetLive = await api(`/workflows/${MAILJET}`);
writeFileSync(join(BACKUP_DIR, `sellers-before-signature-${stamp}.json`), JSON.stringify(sellersLive, null, 2));
writeFileSync(join(BACKUP_DIR, `mailjet-before-signature-${stamp}.json`), JSON.stringify(mailjetLive, null, 2));
console.log(`backup  sellers ${SELLERS} v${sellersLive.versionId} -> .n8n-backups/sellers-before-signature-${stamp}.json`);
console.log(`backup  mailjet ${MAILJET} v${mailjetLive.versionId} -> .n8n-backups/mailjet-before-signature-${stamp}.json`);

/* ---- SELLERS ---- */
const sellers = JSON.parse(JSON.stringify(sellersLive));
const summaryNode = sellers.nodes.find((n) => n.name === "📊 Build Run Summary");
const prepNode = sellers.nodes.find((n) => n.name === "Prep the params to email");
const draftNode = sellers.nodes.find((n) => n.name === "Generate engagement email");
if (!summaryNode || !prepNode || !draftNode) throw new Error("Unexpected SELLERS shape: missing summary/prep/draft node");

const summaryBefore = summaryNode.parameters.jsCode;

const prepBefore = prepNode.parameters.jsCode;
const prepAnchor = `  "html":$('Convert response to JSON').item.json.html\n}`;
once(prepBefore, prepAnchor, "prep params html line");
const prepAfter = prepBefore.replace(
  prepAnchor,
  `  "html":$('Convert response to JSON').item.json.html,\n  "signature": String($('🔧 Parse Lead List').item.json.agent_signature || '').trim()\n}`,
);

const promptBefore = draftNode.parameters.responses.values[0].content;
const ruleAnchor = `9. Sign off with this signature and nothing after it: {{ $json.agent_signature }}`;
const outputAnchor = `Do not include a subject line, a header, a "From" line, or a second signature.`;
once(promptBefore, ruleAnchor, "drafter rule 9");
once(promptBefore, outputAnchor, "drafter output line");
const promptAfter = promptBefore
  .replace(
    ruleAnchor,
    `9. Do not add a signature, a sign-off line, a name, a title or contact details at the end. The send step appends the agent's signature.`,
  )
  .replace(outputAnchor, `Do not include a subject line, a header, a "From" line, or any signature.`);

summaryNode.parameters.jsCode = SUMMARY_CODE;
prepNode.parameters.jsCode = prepAfter;
draftNode.parameters.responses.values[0].content = promptAfter;

/* ---- MAILJET ---- */
const mailjet = JSON.parse(JSON.stringify(mailjetLive));
const guardNode = mailjet.nodes.find((n) => n.name === "Validate Subject & To");
const sendNode = mailjet.nodes.find((n) => n.name === "Send an email");
if (!guardNode || !sendNode) throw new Error("Unexpected MAILJET shape: missing guard or send node");

const guardBefore = guardNode.parameters.jsCode;
const guardLoopAnchor = `const out = [];
for (const item of $input.all()) {
  const json = item.json || {};
  const subjectOk = isValidSubject(json.subject);
  const toOk = isValidEmail(json.to);
  if (subjectOk && toOk) {`;
once(guardBefore, guardLoopAnchor, "guard loop");
const guardAfter = guardBefore.replace(
  guardLoopAnchor,
  SIGNATURE_HELPERS + `const out = [];
for (const item of $input.all()) {
  const json = item.json || {};
  const subjectOk = isValidSubject(json.subject);
  const toOk = isValidEmail(json.to);
  const signature = prepareSignature(json.signature);
  json.signature_text = signature.text;
  json.signature_html = signature.html;
  if (subjectOk && toOk) {`,
);

const textBefore = sendNode.parameters.text;
const textPrefix = "={{ $json.text}}";
if (!textBefore.startsWith(textPrefix)) throw new Error("Unexpected send text template");
const sigStart = textBefore.indexOf("\n\nCheers,", textPrefix.length);
if (sigStart === -1) throw new Error("text signature marker not found");
// The signature ends where the unsubscribe block starts; everything after it
// (including its own {{ $json.to }} expression) stays outside the conditional.
const tailStart = textBefore.indexOf("\n\nDon't", sigStart);
if (tailStart === -1) throw new Error("text unsubscribe marker not found");
const defaultTextSig = textBefore.slice(sigStart, tailStart + 1);
const textTail = textBefore.slice(tailStart + 1);
if (!defaultTextSig.includes("Obinna (Obi) Ezeilo") || !defaultTextSig.endsWith("with AI\n")) {
  throw new Error("unexpected text signature block");
}
const defaultTextSigSource = defaultTextSig.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\r?\n/g, "\\n");
// The supplied signature ends with a newline so the unsubscribe footer keeps
// the same blank line the built-in block leaves before it.
const textAfter = textPrefix + `{{ $json.signature_text ? '\\n\\n' + $json.signature_text + '\\n' : '${defaultTextSigSource}' }}` + textTail;

const htmlBefore = sendNode.parameters.html;
const bestIdx = htmlBefore.indexOf("<br> Best, ");
if (bestIdx === -1) throw new Error("html signature marker not found");
const tableStart = htmlBefore.indexOf("<table", bestIdx);
if (tableStart === -1) throw new Error("html signature table not found");
const tableEnd = htmlBefore.indexOf("</table>", tableStart);
if (tableEnd === -1) throw new Error("html signature table close not found");
const defaultHtmlSig = htmlBefore.slice(tableStart, tableEnd + "</table>".length);
if (!defaultHtmlSig.includes("Obinna (Obi) Ezeilo")) throw new Error("unexpected html signature table content");
const defaultHtmlSigSource = defaultHtmlSig.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\r?\n/g, "\\n");
const htmlAfter =
  htmlBefore.slice(0, tableStart) +
  `{{ $json.signature_html ? $json.signature_html : '${defaultHtmlSigSource}' }}` +
  htmlBefore.slice(tableEnd + "</table>".length);

guardNode.parameters.jsCode = guardAfter;
sendNode.parameters.text = textAfter;
sendNode.parameters.html = htmlAfter;

/* ---------- self-tests on the new code (before anything is saved) ---------- */
function expressionOf(template) {
  const source = template.startsWith("=") ? template.slice(1) : template;
  const parts = [...source.matchAll(/\{\{([\s\S]*?)\}\}/g)].map((m) => m[1]);
  if (parts.length === 0) throw new Error("no expression found");
  return parts;
}
for (const [label, tpl] of [["send.text", textAfter], ["send.html", htmlAfter]]) {
  for (const expr of expressionOf(tpl)) {
    // Compiling catches an unterminated string or a broken ternary in the
    // expression, which is the only way these can fail at send time.
    // eslint-disable-next-line no-new-func
    new Function("$json", `return (${expr});`);
  }
  console.log(`selftest ${label}: ${expressionOf(tpl).length} expression(s) compile`);
}

// Render the new text/html body the way n8n does: substitute every expression
// into the literal template.
const render = (tpl, json) =>
  (tpl.startsWith("=") ? tpl.slice(1) : tpl).replace(/\{\{([\s\S]*?)\}\}/g, (_, e) =>
    String(new Function("$json", `return (${e});`)(json)),
  );
const renderText = (json) => render(textAfter, json);
const renderHtml = (json) => render(htmlAfter, json);
const caseNoSig = renderText({ text: "Hi Sarah,", signature_text: "", to: "lead@x.co" });
const caseSig = renderText({ text: "Hi Sarah,", signature_text: "Obi Ezeilo\nDevobi LLC", to: "lead@x.co" });
if (!caseNoSig.includes("Obinna (Obi) Ezeilo") || !caseNoSig.includes("Cheers,")) throw new Error("text fallback lost");
if (!caseNoSig.includes("unsubscribe?email=lead@x.co")) throw new Error("text unsubscribe link lost");
if (!caseSig.includes("Hi Sarah,") || !caseSig.includes("Obi Ezeilo\nDevobi LLC")) throw new Error("text signature not used");
if (caseSig.indexOf("Obi Ezeilo") > caseSig.indexOf("unsubscribe?")) throw new Error("signature is not above the unsubscribe footer");
if (!caseSig.includes("Devobi LLC\n\nDon't want these emails?")) throw new Error("custom signature lost the blank line before the footer");
if (caseSig.includes("Obinna (Obi) Ezeilo")) throw new Error("text fallback leaked when a signature was supplied");
if (!caseSig.includes("unsubscribe?email=lead@x.co")) throw new Error("text unsubscribe link lost with a signature");
console.log(`selftest send.text: fallback keeps "Cheers, / Obinna (Obi) Ezeilo"; supplied signature replaces it; unsubscribe link intact`);
const htmlNoSig = renderHtml({ html: "<p>Hi Sarah,</p>", signature_html: "", to: "lead@x.co", trackingId: "t1" });
const htmlSig = renderHtml({ html: "<p>Hi Sarah,</p>", signature_html: "<b>Obi</b><br>Devobi", to: "lead@x.co", trackingId: "t1" });
if (!htmlNoSig.includes("Obinna (Obi) Ezeilo") || !htmlNoSig.includes("&#9993;")) throw new Error("html fallback lost");
if (!htmlNoSig.includes("unsubscribe?email=lead@x.co") || !htmlNoSig.includes("tracking?trackingId=t1")) throw new Error("html footer lost");
if (!htmlSig.includes("<b>Obi</b>") || htmlSig.includes("Founder &amp; AI Automation Consultant")) throw new Error("html signature not used");
console.log(`selftest send.html: fallback keeps the full signature table; supplied signature replaces it; footer intact`);

// The guard is plain JS: run it against sample items with a stubbed $input.
const guardRun = new Function("$input", guardAfter);
const sample = [
  { json: { to: "a@b.co", subject: "Hello there", text: "x", html: "<p>x</p>" } },
  { json: { to: "a@b.co", subject: "Hello there", text: "x", html: "<p>x</p>", signature: "Obi Ezeilo\nDevobi LLC\n<devobi.com>" } },
  { json: { to: "a@b.co", subject: "Hello there", signature: "<a href=\"https://devobi.com\">Obi</a>" } },
  { json: { to: "nope", subject: "x", signature: "Obi" } },
];
const guardOut = guardRun({ all: () => sample }).map((i) => i.json);
if (guardOut[0].signature_text !== "" || guardOut[0].signature_html !== "") throw new Error("guard: empty signature not empty");
if (!guardOut[1].signature_html.includes("&lt;devobi.com&gt;") || !guardOut[1].signature_html.includes("<br>")) throw new Error("guard: plain signature not escaped");
if (guardOut[2].signature_html !== '<a href="https://devobi.com">Obi</a>') throw new Error("guard: html signature not passed through");
if (guardOut[3].guardRejected !== true || guardOut[3].signature_text !== "Obi") throw new Error("guard: rejection path broken");
if (guardOut[0].to !== "a@b.co" || guardOut[0].subject !== "Hello there") throw new Error("guard: passthrough broken");
console.log(`selftest guard: empty / plain / html / rejected paths all behave`);
const summaryRun = new Function("$", "return (function () {\n" + SUMMARY_CODE + "\n})();");
const fakeRuns = {
  '🔧 Parse Lead List': [[...Array(10)].map((_, i) => ({ json: { email: `l${i}@x.co` } }))],
  "Call 'Send Email via Mailjet'": [
    [...Array(5)].map((_, i) => ({ json: { success: true, email: `l${i}@x.co` } })),
    [...Array(4)].map((_, i) => ({ json: { success: true, email: `l${i + 5}@x.co` } })),
    [{ json: { success: false, email: "l9@x.co", error: "Rejected by guard" } }],
  ],
  '📝 Log Held Leads': [[{ json: { held: true, kind: "verifier_hold", name: "X", reason: "no_usable_notes" } }]],
};
const fakeDollar = (name) => ({ all: (branch, run) => {
  const runs = fakeRuns[name];
  if (!runs || run >= runs.length) throw new Error("no such run");
  return runs[run];
} });
const summaryOut = summaryRun(fakeDollar)[0].json;
const expected = summaryOut.leads === 10 && summaryOut.sent === 9 && summaryOut.held === 1 && summaryOut.failed === 1;
if (!expected) throw new Error(`summary counts wrong: ${JSON.stringify(summaryOut)}`);
if (!summaryOut.text.includes("Leads read: 10") || !summaryOut.text.includes("✅ Sent: 9") || !summaryOut.text.includes("❌ Send failed: 1")) {
  throw new Error("summary text wrong:\n" + summaryOut.text);
}
if (summaryOut.text.includes("Unaccounted")) throw new Error("summary still reports unaccounted leads for a complete run");
console.log(`selftest summary: 10 leads across 2 batches + 1 failure -> Sent 9 / Failed 1 / no Unaccounted`);

/* ---------- graph sanity ---------- */
for (const [label, live, merged] of [["sellers", sellersLive, sellers], ["mailjet", mailjetLive, mailjet]]) {
  const names = merged.nodes.map((n) => n.name);
  const ids = merged.nodes.map((n) => n.id);
  if (new Set(names).size !== names.length) throw new Error(`${label}: duplicate node names`);
  if (new Set(ids).size !== ids.length) throw new Error(`${label}: duplicate node ids`);
  if (merged.nodes.length !== live.nodes.length) throw new Error(`${label}: node count changed`);
  const before = new Set();
  for (const [f, o] of Object.entries(live.connections)) for (const m of o.main ?? []) for (const t of m ?? []) if (t?.node) before.add(`${f} -> ${t.node}`);
  const after = new Set();
  for (const [f, o] of Object.entries(merged.connections)) for (const m of o.main ?? []) for (const t of m ?? []) if (t?.node) after.add(`${f} -> ${t.node}`);
  if (before.size !== after.size || [...before].some((e) => !after.has(e))) throw new Error(`${label}: connections changed`);
  for (const target of after) {
    const [from, to] = target.split(" -> ");
    if (!names.includes(from)) throw new Error(`${label}: missing source ${from}`);
    if (!names.includes(to)) throw new Error(`${label}: missing target ${to}`);
  }
  if (JSON.stringify(live.settings) !== JSON.stringify(merged.settings)) throw new Error(`${label}: settings changed`);
  console.log(`graph   ${label}: nodes ${merged.nodes.length}, connections ${after.size}, settings unchanged`);
}

/* ---------- diff ---------- */
console.log(`\n===== Lead Reactivation Engine - SELLERS (${SELLERS})`);
lineDiff("📊 Build Run Summary  jsCode", summaryBefore, SUMMARY_CODE);
lineDiff("Prep the params to email  jsCode", prepBefore, prepAfter);
lineDiff("Generate engagement email  prompt", promptBefore, promptAfter);
console.log(`\n===== ✉️ Send Email via Mailjet (${MAILJET})`);
lineDiff("Validate Subject & To  jsCode", guardBefore, guardAfter);
lineDiff("Send an email  text", textBefore, textAfter);
lineDiff("Send an email  html", htmlBefore, htmlAfter);

writeFileSync(join(BACKUP_DIR, `sellers-proposed-signature-${stamp}.json`), JSON.stringify(sellers, null, 2));
writeFileSync(join(BACKUP_DIR, `mailjet-proposed-signature-${stamp}.json`), JSON.stringify(mailjet, null, 2));
console.log(`\nproposal written to .n8n-backups/{sellers,mailjet}-proposed-signature-${stamp}.json`);

if (!APPLY) {
  console.log("\nDRY RUN - nothing saved. Re-run with --apply to save.");
  process.exit(0);
}

/* ---------- save ---------- */
const saveBody = (wf) => JSON.stringify({
  name: wf.name,
  nodes: wf.nodes,
  connections: wf.connections,
  settings: wf.settings,
  staticData: wf.staticData ?? null,
});
const savedSellers = await api(`/workflows/${SELLERS}`, { method: "PUT", body: saveBody(sellers) });
const savedMailjet = await api(`/workflows/${MAILJET}`, { method: "PUT", body: saveBody(mailjet) });
console.log(`\nsaved   sellers v${savedSellers.versionId}`);
console.log(`saved   mailjet v${savedMailjet.versionId}`);

/* ---------- verify what is actually stored ---------- */
const sellersCheck = await api(`/workflows/${SELLERS}`);
const mailjetCheck = await api(`/workflows/${MAILJET}`);
const problems = [];
const pick = (wf, name) => wf.nodes.find((n) => n.name === name);

const sSummary = pick(sellersCheck, "📊 Build Run Summary")?.parameters.jsCode || "";
if (!sSummary.includes("allRuns(") || !sSummary.includes("success === false")) problems.push("sellers: summary code not saved");
if (sSummary.includes("const sent = safeAll(")) problems.push("sellers: old summary code still present");
const sPrep = pick(sellersCheck, "Prep the params to email")?.parameters.jsCode || "";
if (!sPrep.includes('"signature"')) problems.push("sellers: signature not passed");
const sPrompt = pick(sellersCheck, "Generate engagement email")?.parameters.responses.values[0].content || "";
if (sPrompt.includes("Sign off with this signature")) problems.push("sellers: drafter still signs");
if (!sPrompt.includes("The send step appends the agent's signature")) problems.push("sellers: drafter rule 9 not updated");

const mGuard = pick(mailjetCheck, "Validate Subject & To")?.parameters.jsCode || "";
if (!mGuard.includes("prepareSignature")) problems.push("mailjet: guard not saved");
const mSend = pick(mailjetCheck, "Send an email")?.parameters || {};
if (!String(mSend.text || "").includes("$json.signature_text ?")) problems.push("mailjet: text has no signature branch");
if (!String(mSend.html || "").includes("$json.signature_html ?")) problems.push("mailjet: html has no signature branch");
if (!String(mSend.html || "").includes("&#9993;")) problems.push("mailjet: html fallback lost");
if (!String(mSend.text || "").includes("Obinna (Obi) Ezeilo")) problems.push("mailjet: text fallback lost");
if (mailjetCheck.nodes.length !== mailjetLive.nodes.length) problems.push("mailjet: node count changed");

console.log(`active  sellers ${sellersCheck.active ? "yes" : "no"}  mailjet ${mailjetCheck.active ? "yes" : "no"}`);
console.log(problems.length ? `VERIFY FAILED: ${problems.join("; ")}` : "verify  ok");
if (problems.length) process.exit(1);
