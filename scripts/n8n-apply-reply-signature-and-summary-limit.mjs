#!/usr/bin/env node
/**
 * scripts/n8n-apply-reply-signature-and-summary-limit.mjs
 *
 * Two fixes from the demo recording, both in
 * "Lead Reactivation Engine - SELLERS" (AajcAkUhKA210LM5).
 *
 * 1. Duplicate signature on the reply email.
 *    The inbound-reply branch has its own send path:
 *      🔧 Parse Agent Response -> Get the params for email -> Call 'Send Email via Mailjet'1
 *    "Get the params for email" passed the model's reply_text / reply_html straight
 *    through and supplied no signature. The model signs its draft ("Best, John Doe,
 *    ABC Realtors") and the Mailjet sub-workflow then appends its built-in Devobi
 *    block, so every reply ended with two signatures — the hardcoded one under the
 *    model's. reply_html is also a complete <html><body> document, which the
 *    sub-workflow wraps in another document.
 *    The node now unwraps that document and strips a trailing signature from both
 *    parts, using the same rules as the outbound path. The reply then ends with
 *    exactly one signature, the one Mailjet appends.
 *
 * 2. Run summary recipient list.
 *    "📊 Build Run Summary" printed every recipient in one "Sent to:" line, which
 *    makes the Telegram message unusable on a large upload. It now prints the
 *    first ten followed by " and XX others".
 *
 * The outbound strip also learns the plural role words ("ABC Realtors"): its
 * ROLE_TAIL only matched "realtor", so a drafted sign-off ending in the agency
 * name could leave that line behind.
 *
 * Usage:
 *   node scripts/n8n-apply-reply-signature-and-summary-limit.mjs           # dry run: diff
 *   node scripts/n8n-apply-reply-signature-and-summary-limit.mjs --apply   # save to n8n
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WF = "AajcAkUhKA210LM5";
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

/* ---------- 1. reply path: unwrap + strip ---------- */
const REPLY_CODE = String.raw`// Payload for "Send Email via Mailjet" on the inbound-reply path.
//
// The reply node returns a complete <html><body> document, and the model writes
// its own sign-off. The Mailjet sub-workflow supplies the document and the real
// signature, so passing both through produced an email that ended with the
// model's "Best, <agent> / <agency>" and then a second, hardcoded Devobi block.
// Unwrap the document and drop any trailing signature. Only the tail is
// inspected, so a name mentioned mid-sentence is left alone.
const inbound = $('Extract Inbound Fields').first().json;
const reply = $input.first().json;

const SIGN_OFF = /^(?:best|best regards|kind regards|warm regards|regards|cheers|thanks|thank you|many thanks|sincerely|all the best|talk soon|speak soon|warmly)(?:[ ,!.]+)?$/i;
const ROLE_TAIL = /(?:^|[ ,])(?:llc|l\.l\.c\.?|inc\.?|co\.?|realty|real estate|realtors?|brokers?|agent|consultant|consulting|team|group|properties|homes|company)(?:[ ,.]*)$/i;
const CONTACT = /devobi\.com|calendly\.com|[\w.+-]+@[\w-]+\.[\w.-]+|\b\d{3}\D{0,3}\d{3}\D{0,4}\d{4}\b/i;

// A name, a title, a company or a contact line: short, no sentence punctuation.
function isDetail(text) {
  const value = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if (!value) return true;
  if (value.length > 70) return false;
  if (CONTACT.test(value) || ROLE_TAIL.test(value)) return true;
  return !/[.!?]$/.test(value) && value.split(' ').length <= 4;
}
function isMarker(text) {
  const value = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  return SIGN_OFF.test(value) || CONTACT.test(value) || ROLE_TAIL.test(value);
}

function stripTrailingText(value) {
  const lines = String(value == null ? '' : value).replace(/\r\n?/g, '\n').split('\n');
  const trimBlanks = function () {
    while (lines.length && String(lines[lines.length - 1]).trim() === '') lines.pop();
  };
  const lineAt = function (index) {
    return String(lines[index] == null ? '' : lines[index]).replace(/\s+/g, ' ').trim();
  };
  trimBlanks();

  // Take the whole trailing run of detail lines ('Best,' + name + agency +
  // contact) and drop it only when it contains a signature marker. Reading the
  // run instead of one line at a time is what lets a sign-off and an agency name
  // go together; stopping at the first non-marker left 'John Doe' behind.
  let start = lines.length;
  while (start > 0 && lines.length - start < 8 && isDetail(lineAt(start - 1))) start -= 1;
  const run = lines.slice(start).map(function (line) { return line.replace(/\s+/g, ' ').trim(); });
  // Never consume the whole body: a reply that is nothing but a signature keeps
  // its first line rather than sending an empty email.
  if (start > 0 && run.length > 0 && run.some(isMarker)) {
    lines.length = start;
    trimBlanks();
  }
  return lines.join('\n');
}

function htmlLines(block) {
  return String(block == null ? '' : block)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#39;|&rsquo;/gi, "'")
    .replace(/&quot;/gi, '"')
    .split('\n')
    .map(function (line) { return line.replace(/\s+/g, ' ').trim(); })
    .filter(function (line) { return line !== ''; });
}

function unwrapDocument(html) {
  let out = String(html == null ? '' : html).trim();
  const body = out.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (body) out = body[1].trim();
  out = out.replace(/<\/?html[^>]*>/gi, '').replace(/<\/?body[^>]*>/gi, '').trim();
  return out;
}

function stripTrailingHtml(value) {
  let html = unwrapDocument(value);
  let removed = 0;
  while (removed < 8) {
    // Work from the LAST paragraph only: a regex from the first <p> would span
    // every paragraph in between.
    const close = html.lastIndexOf('</p>');
    const open = close === -1 ? -1 : html.lastIndexOf('<p', close);
    const openEnd = open === -1 ? -1 : html.indexOf('>', open);
    const afterClose = close === -1 ? 'x' : html.slice(close + 4).trim();
    if (open !== -1 && openEnd !== -1 && openEnd < close && afterClose === '') {
      const inner = html.slice(openEnd + 1, close);
      const lines = htmlLines(inner);
      // The whole closing paragraph is the signature.
      if (lines.length > 0 && lines.some(isMarker) && lines.every(isDetail)) {
        html = html.slice(0, open).trim();
        removed += 1;
        continue;
      }
      // Signature lines after a <br> inside the closing paragraph.
      const parts = inner.split(/<br\s*\/?>/i);
      const popped = [];
      while (parts.length > 1) {
        const line = htmlLines(parts[parts.length - 1]).join(' ');
        if (!line || !isDetail(line)) break;
        popped.push(line);
        parts.pop();
      }
      if (popped.length > 0 && popped.some(isMarker)) {
        while (parts.length > 0 && htmlLines(parts[parts.length - 1]).length === 0) parts.pop();
        html = (html.slice(0, openEnd + 1) + parts.join('<br>') + '</p>').trim();
        removed += 1;
        continue;
      }
      if (popped.length > 0) break; // details without any signature marker: leave the draft alone
    }
    break;
  }
  return html.trim();
}

return [{
  json: {
    "to": inbound.sender,
    "replyTo": 'sellerleads@mail.devobi.com',
    "subject": reply.reply_subject,
    "text": stripTrailingText(reply.reply_text),
    "html": stripTrailingHtml(reply.reply_html)
  }
}];
`;

/* ---------- run ---------- */
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
mkdirSync(BACKUP_DIR, { recursive: true });

const live = await api(`/workflows/${WF}`);
writeFileSync(join(BACKUP_DIR, `sellers-before-reply-sig-${stamp}.json`), JSON.stringify(live, null, 2));
console.log(`backup  sellers ${WF} v${live.versionId} -> .n8n-backups/sellers-before-reply-sig-${stamp}.json`);

const merged = JSON.parse(JSON.stringify(live));
const pick = (name) => merged.nodes.find((n) => n.name === name);
const paramsNode = pick("Get the params for email");
const prepNode = pick("Prep the params to email");
const summaryNode = pick("📊 Build Run Summary");
if (!paramsNode || !prepNode || !summaryNode) throw new Error("unexpected SELLERS shape: missing reply/prep/summary node");

/* ---- reply path: whole-node replacement ---- */
const replyBefore = paramsNode.parameters.jsCode;
if (!replyBefore.includes("reply_html")) throw new Error("reply node is not the expected shape");
paramsNode.parameters.jsCode = REPLY_CODE;

/* ---- outbound strip: plural role words ---- */
const prepBefore = prepNode.parameters.jsCode;
const oldRole = "const ROLE_TAIL = /(?:^|[ ,])(?:llc|inc\\.?|realty|realtor|broker|consultant|team)(?:[ ,.]*)$/i;";
once(prepBefore, oldRole, "prep ROLE_TAIL line");
const newRole = "const ROLE_TAIL = /(?:^|[ ,])(?:llc|inc\\.?|co\\.?|realty|real estate|realtors?|brokers?|consultant|team|group|properties|homes)(?:[ ,.]*)$/i;";
const prepAfter = prepBefore.replace(oldRole, newRole);
prepNode.parameters.jsCode = prepAfter;

/* ---- summary: top 10 recipients ---- */
const summaryBefore = summaryNode.parameters.jsCode;
const sentAnchor = `if (sentEmails.length > 0) {
  lines.push('');
  lines.push('Sent to: ' + sentEmails.slice(0, 15).join(', '));
}`;
once(summaryBefore, sentAnchor, "summary Sent to block");
const sentAfter = `if (sentEmails.length > 0) {
  const shown = sentEmails.slice(0, 10);
  const others = sentEmails.length - shown.length;
  lines.push('');
  lines.push('Sent to: ' + shown.join(', ') + (others > 0 ? ' and ' + others + ' others' : ''));
}`;
const summaryAfter = summaryBefore.replace(sentAnchor, sentAfter);
summaryNode.parameters.jsCode = summaryAfter;

/* ---------- self-tests (run before anything is saved) ---------- */
const makeDollar = (inbound, reply) => (name) => {
  if (name !== "Extract Inbound Fields") throw new Error(`unexpected node ref: ${name}`);
  return { first: () => ({ json: inbound }) };
};
const runReply = (inbound, reply) =>
  new Function("$", "$input", REPLY_CODE)(
    makeDollar(inbound, reply),
    { first: () => ({ json: reply }) },
  )[0].json;

// The payload captured from execution 4760 — the reply that showed the bug.
const inbound = { sender: "ejike@yahoo.com" };
const capturedText = "Hi Obi,\n\nThat's fantastic! I'm glad you're open to taking another look at getting this done.\n\nTo make sure we get you up to Prosper this time, let's chat about what didn't click on the last run so we can adjust our approach. \n\nAre you available for a quick 10-minute call this Tuesday or Wednesday afternoon? Let me know what time works best for you.\n\nBest,\nJohn Doe\nABC Realtors";
const capturedHtml = '<html><body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;"><p>Hi Obi,</p><p>That\'s fantastic! I\'m glad you\'re open to taking another look at getting this done.</p><p>To make sure we get you up to Prosper this time, let\'s chat about what didn\'t click on the last run so we can adjust our approach.</p><p>Are you available for a quick 10-minute call this Tuesday or Wednesday afternoon? Let me know what time works best for you.</p><p>Best,<br>John Doe<br>ABC Realtors</p></body></html>';
const captured = runReply(inbound, { reply_subject: "Re: Moving up to Prosper", reply_text: capturedText, reply_html: capturedHtml });
const wantsText = capturedText.slice(0, capturedText.indexOf("\n\nBest,"));
const wantsHtml = '<p>Hi Obi,</p><p>That\'s fantastic! I\'m glad you\'re open to taking another look at getting this done.</p><p>To make sure we get you up to Prosper this time, let\'s chat about what didn\'t click on the last run so we can adjust our approach.</p><p>Are you available for a quick 10-minute call this Tuesday or Wednesday afternoon? Let me know what time works best for you.</p>';
if (captured.text !== wantsText) throw new Error(`reply text not stripped:\n${JSON.stringify(captured.text)}`);
if (captured.html !== wantsHtml) throw new Error(`reply html not stripped:\n${JSON.stringify(captured.html)}`);
if (captured.to !== "ejike@yahoo.com" || captured.subject !== "Re: Moving up to Prosper") throw new Error("reply routing fields changed");
if (captured.replyTo !== "sellerleads@mail.devobi.com") throw new Error("reply-to changed");
console.log("selftest reply: captured reply loses its trailing 'Best, John Doe, ABC Realtors' and the <html><body> wrapper");

// A clean reply is untouched, and a mid-body name survives.
const cleanText = "Hi Obi,\n\nSounds good. Are you free Tuesday?";
const cleanHtml = "<html><body><p>Hi Obi,</p><p>Sounds good. Are you free Tuesday?</p></body></html>";
const clean = runReply(inbound, { reply_subject: "x", reply_text: cleanText, reply_html: cleanHtml });
if (clean.text !== cleanText) throw new Error("clean reply text altered");
if (clean.html !== "<p>Hi Obi,</p><p>Sounds good. Are you free Tuesday?</p>") throw new Error(`clean reply html wrong: ${JSON.stringify(clean.html)}`);
console.log("selftest reply: a clean reply is byte-identical (only the document wrapper is removed)");

const mid = runReply(inbound, { reply_subject: "x", reply_text: "Hi Obi,\n\nJohn Doe helped you last year. Free Tuesday?", reply_html: "<p>Hi Obi,</p><p>John Doe helped you last year. Free Tuesday?</p>" });
if (!mid.text.includes("John Doe helped you") || !mid.html.includes("John Doe helped you")) throw new Error("mid-body name was stripped");
console.log("selftest reply: a name mentioned in the body is preserved");

// No nested <html>/<body> leaves this node.
if (/<html|<body/i.test(captured.html + clean.html)) throw new Error("html wrapper still present");
console.log("selftest reply: output is a fragment, so Mailjet's own document is the only one");

// The outbound strip still strips an agency line and leaves clean drafts alone.
const runPrep = (lead, draft) => new Function("$", prepAfter)((name) => ({ item: { json: name === "🔧 Parse Lead List" ? lead : draft } }));
const lead = { email: "lead@x.co", agent_name: "John Doe", agent_email: "info@devobi.com", agent_phone: "(555) 123-4567", agent_signature: "John Doe, \r\nABC Realtors\r\n(555) 123-4567" };
const agencyDraft = { text: "Hi Sarah,\n\nStill thinking about it?\n\nBest,\nJohn Doe\nABC Realtors", html: "<p>Hi Sarah,</p><p>Still thinking about it?</p><p>Best,<br>John Doe<br>ABC Realtors</p>" };
const agencyOut = runPrep(lead, agencyDraft);
if (agencyOut.text !== "Hi Sarah,\n\nStill thinking about it?" || agencyOut.html !== "<p>Hi Sarah,</p><p>Still thinking about it?</p>") {
  throw new Error(`outbound strip left the agency line behind: ${JSON.stringify(agencyOut)}`);
}
console.log("selftest outbound: 'Best, John Doe, ABC Realtors' is stripped (plural agency names too)");

// Summary: 12 recipients -> 10 + " and 2 others"; 10 -> no suffix.
const runSummary = (emails) => {
  const runs = {
    "🔧 Parse Lead List": [emails.map((e) => ({ json: { email: e } }))],
    "Call 'Send Email via Mailjet'": [emails.map((e) => ({ json: { success: true, email: e } }))],
    "📝 Log Held Leads": [[]],
  };
  const $ = (name) => ({ all: (branch, run) => {
    if (!runs[name] || run >= runs[name].length) throw new Error("no such run");
    return runs[name][run];
  } });
  return new Function("$", "return (function () {\n" + summaryAfter + "\n})();")($)[0].json;
};
const many = [...Array(12)].map((_, i) => `lead${i + 1}@x.co`);
const out12 = runSummary(many);
const sentLine = out12.text.split("\n").find((l) => l.startsWith("Sent to: "));
const want12 = "Sent to: " + many.slice(0, 10).join(", ") + " and 2 others";
if (sentLine !== want12) throw new Error(`summary line wrong:\n  got:  ${sentLine}\n  want: ${want12}`);
if ((sentLine.match(/@/g) || []).length !== 10) throw new Error("summary line lists more than 10 addresses");
const out10 = runSummary(many.slice(0, 10));
const line10 = out10.text.split("\n").find((l) => l.startsWith("Sent to: "));
if (line10.includes("others")) throw new Error("summary added 'others' with exactly ten recipients");
console.log("selftest summary: 12 recipients -> first 10 + ' and 2 others'; 10 -> no suffix");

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
console.log(`graph   sellers: nodes ${merged.nodes.length}, connections ${afterEdges.size}, settings unchanged`);

/* ---------- diff ---------- */
console.log(`\n===== Lead Reactivation Engine - SELLERS (${WF})`);
lineDiff("Get the params for email  jsCode", replyBefore, REPLY_CODE);
lineDiff("Prep the params to email  ROLE_TAIL (outbound strip)", oldRole, newRole);
lineDiff("📊 Build Run Summary  Sent to block", sentAnchor, sentAfter);

writeFileSync(join(BACKUP_DIR, `sellers-proposed-reply-sig-${stamp}.json`), JSON.stringify(merged, null, 2));
console.log(`\nproposal written to .n8n-backups/sellers-proposed-reply-sig-${stamp}.json`);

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
const codeOf = (name) => check.nodes.find((n) => n.name === name)?.parameters.jsCode || "";

const replyCode = codeOf("Get the params for email");
if (!replyCode.includes("stripTrailingHtml") || !replyCode.includes("unwrapDocument")) problems.push("reply strip not saved");
if (replyCode.includes("$input.first().json.reply_text,")) problems.push("reply node still passes the raw draft");
const replyOut = new Function("$", "$input", replyCode)(
  () => ({ first: () => ({ json: inbound }) }),
  { first: () => ({ json: { reply_subject: "s", reply_text: capturedText, reply_html: capturedHtml } }) },
)[0].json;
if (replyOut.text !== wantsText || replyOut.html !== wantsHtml) problems.push("saved reply node does not strip the captured draft");

const prepCode = codeOf("Prep the params to email");
if (!prepCode.includes("realtors?|brokers?")) problems.push("outbound ROLE_TAIL not updated");
const prepOut = new Function("$", prepCode)((name) => ({ item: { json: name === "🔧 Parse Lead List" ? lead : agencyDraft } }));
if (prepOut.text !== "Hi Sarah,\n\nStill thinking about it?") problems.push("saved outbound node leaves the agency line behind");
if (prepOut.signature !== lead.agent_signature) problems.push("saved outbound node lost the signature pass-through");

const summaryCode = codeOf("📊 Build Run Summary");
if (!summaryCode.includes("and ' + others + ' others'")) problems.push("summary limit not saved");
if (summaryCode.includes("sentEmails.slice(0, 15)")) problems.push("summary still lists up to 15 recipients");

if (JSON.stringify(check.settings) !== JSON.stringify(live.settings)) problems.push("settings changed");
console.log(`active  sellers ${check.active ? "yes" : "no"}  version ${check.versionId}`);
console.log(problems.length ? `VERIFY FAILED: ${problems.join("; ")}` : "verify  ok");
if (problems.length) process.exit(1);
