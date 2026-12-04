#!/usr/bin/env node
/**
 * scripts/n8n-apply-signature-strip.mjs
 *
 * "Lead Reactivation Engine - SELLERS" (AajcAkUhKA210LM5)
 *
 * The drafter is told not to sign (rule 9), and the Mailjet sub-workflow
 * appends the real signature. A model can still ignore the instruction, which
 * would leave the email with two sign-offs. "Prep the params to email" now
 * strips a trailing signature from the drafted text and HTML before sending.
 *
 * What counts as a trailing signature (removed only from the very end, in this
 * order, at most eight lines):
 *   - a sign-off line: Best / Best regards / Kind regards / Warm regards /
 *     Regards / Cheers / Thanks / Thank you / Many thanks / Sincerely /
 *     All the best / Talk soon / Warmly, with optional punctuation
 *   - a line equal to the agent's name, the uploader's signature, or any line
 *     of that signature
 *   - a line carrying the agent's email, their phone number, devobi.com or
 *     calendly.com
 *   - a short line ending in a company or role word (LLC, Inc, Realty,
 *     Realtor, Broker, Consultant, Team)
 *
 * The closing question is never one of those, so a clean draft passes through
 * byte for byte. A one-line mention of the agent's name in the middle of the
 * body is also left alone: only the tail is inspected.
 *
 * Usage:
 *   node scripts/n8n-apply-signature-strip.mjs           # dry run: diff + proposal
 *   node scripts/n8n-apply-signature-strip.mjs --apply   # save to n8n
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WF = "AajcAkUhKA210LM5";
const NODE = "Prep the params to email";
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

/* ---------- the new prep code ---------- */
const PREP_CODE = String.raw`// Builds the payload for "Send Email via Mailjet". The send step appends the
// real signature, and the drafter is told not to write one — but a model can
// ignore that, so any trailing signature it still produced is removed here.
// Only the tail is inspected: a name mentioned mid-sentence is left alone.
const lead = $('🔧 Parse Lead List').item.json;
const draft = $('Convert response to JSON').item.json;

const SIGN_OFF = /^(?:best|best regards|kind regards|warm regards|regards|cheers|thanks|thank you|many thanks|sincerely|all the best|talk soon|speak soon|warmly)(?:[ ,!.]+)?$/i;
const ROLE_TAIL = /(?:^|[ ,])(?:llc|inc\.?|realty|realtor|broker|consultant|team)(?:[ ,.]*)$/i;

const agentName = String(lead.agent_name || '').replace(/\s+/g, ' ').trim();
const agentEmail = String(lead.agent_email || '').trim().toLowerCase();
const agentPhoneDigits = String(lead.agent_phone || '').replace(/\D/g, '');
const signature = String(lead.agent_signature || '').trim();

const nameTokens = [];
(function collectNames() {
  const add = function (value) {
    const token = String(value || '').replace(/\s+/g, ' ').trim().replace(/[,;.]+$/, '').toLowerCase();
    if (token.length >= 3 && nameTokens.indexOf(token) === -1) nameTokens.push(token);
  };
  add(agentName);
  signature.split(/\r?\n/).forEach(add);
  if (agentName.indexOf(',') !== -1) add(agentName.split(',')[0]);
})();

function isSignatureLine(line) {
  const text = String(line == null ? '' : line).replace(/\s+/g, ' ').trim();
  if (!text) return true; // blank lines inside a tail do not stop the strip
  if (SIGN_OFF.test(text)) return true;
  if (nameTokens.indexOf(text.replace(/[,;.]+$/, '').toLowerCase()) !== -1) return true;
  if (agentEmail && text.toLowerCase().indexOf(agentEmail) !== -1) return true;
  if (agentPhoneDigits.length >= 7 && text.replace(/\D/g, '').indexOf(agentPhoneDigits) !== -1) return true;
  if (/devobi\.com|calendly\.com/i.test(text)) return true;
  if (text.length <= 60 && ROLE_TAIL.test(text)) return true;
  return false;
}

// "Best," or "John Doe" on its own is not a body line, but the closing question
// ("Still thinking about it?") never matches any rule above.
function stripTrailingText(value) {
  const lines = String(value == null ? '' : value).replace(/\r\n?/g, '\n').split('\n');
  const trimBlanks = function () {
    while (lines.length && String(lines[lines.length - 1]).trim() === '') lines.pop();
  };
  trimBlanks();
  let removed = 0;
  while (lines.length && removed < 8 && isSignatureLine(lines[lines.length - 1])) {
    lines.pop();
    removed += 1;
    trimBlanks();
  }
  trimBlanks();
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
function isSignatureBlock(inner) {
  const lines = htmlLines(inner);
  return lines.length > 0 && lines.every(isSignatureLine);
}
function stripTrailingHtml(value) {
  let html = String(value == null ? '' : value).trim();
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
      // The whole paragraph is a signature.
      if (isSignatureBlock(inner)) {
        html = html.slice(0, open).trim();
        removed += 1;
        continue;
      }
      // Signature lines after a <br> inside the closing paragraph.
      const parts = inner.split(/<br\s*\/?>/i);
      let popped = 0;
      while (parts.length > 1 && popped < 8) {
        const last = htmlLines(parts[parts.length - 1]).join(' ');
        if (!last || !isSignatureLine(last)) break;
        parts.pop();
        popped += 1;
      }
      while (parts.length > 1 && htmlLines(parts[parts.length - 1]).length === 0) parts.pop();
      if (popped > 0) {
        html = (html.slice(0, openEnd + 1) + parts.join('<br>') + '</p>' + html.slice(close + 4)).trim();
        removed += 1;
        continue;
      }
    }
    // A bare trailing line after a <br>, outside any paragraph.
    const tail = html.match(/(?:\s*<br\s*\/?>\s*)+([^<>]+)$/i);
    if (tail && isSignatureLine(htmlLines(tail[1]).join(' '))) {
      html = html.slice(0, tail.index).trim();
      removed += 1;
      continue;
    }
    break;
  }
  return html.trim();
}

const text = stripTrailingText(draft.text);
const html = stripTrailingHtml(draft.html);

return {
  "to":$('🔧 Parse Lead List').item.json.email,
  "replyTo": 'sellerleads@mail.devobi.com',
  "subject": "Quick resource: automate your lead follow-up (free template)",
  "text": text,
  "html": html,
  "signature": String($('🔧 Parse Lead List').item.json.agent_signature || '').trim()
}
`;

/* ---------- run ---------- */
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
mkdirSync(BACKUP_DIR, { recursive: true });
const live = await api(`/workflows/${WF}`);
writeFileSync(join(BACKUP_DIR, `sellers-before-strip-${stamp}.json`), JSON.stringify(live, null, 2));
console.log(`backup  sellers ${WF} v${live.versionId} -> .n8n-backups/sellers-before-strip-${stamp}.json`);

const merged = JSON.parse(JSON.stringify(live));
const node = merged.nodes.find((n) => n.name === NODE);
if (!node) throw new Error(`node not found: ${NODE}`);
const before = node.parameters.jsCode;
if (!before.includes('"signature"')) throw new Error("prep node is not the signature-aware version; run the previous script first");
node.parameters.jsCode = PREP_CODE;

/* ---------- self-tests ---------- */
const runPrep = (lead, draft) =>
  new Function("$", PREP_CODE)(
    Object.assign(
      () => ({ item: { json: {} } }),
      {
        // $('node') form used by the code
      },
    ) || {},
  );
// The code uses $('name').item.json, so the stub is the function itself.
const makeDollar = (lead, draft) => (name) => ({
  item: { json: name === "🔧 Parse Lead List" ? lead : draft },
});

const baseLead = {
  email: "lead@x.co",
  agent_name: "Obi Ezeilo",
  agent_email: "info@devobi.com",
  agent_phone: "(214) 555-0117",
  agent_signature: "Obi Ezeilo\nFounder & AI Automation Consultant | Devobi LLC",
};
const clean = { text: "Hi Sarah,\n\nYou mentioned timing. Still thinking about it?", html: "<p>Hi Sarah,</p><p>You mentioned timing. Still thinking about it?</p>" };
const withSignOff = {
  text: "Hi Sarah,\n\nYou mentioned timing. Still thinking about it?\n\nBest,\nObi Ezeilo\nFounder & AI Automation Consultant | Devobi LLC",
  html: "<p>Hi Sarah,</p><p>You mentioned timing. Still thinking about it?</p><p>Best,<br>Obi Ezeilo<br>Founder &amp; AI Automation Consultant | Devobi LLC</p>",
};
const nameOnly = {
  text: "Hi Sarah,\n\nYou mentioned timing. Still thinking about it?\n\nObi Ezeilo",
  html: "<p>Hi Sarah,</p><p>You mentioned timing. Still thinking about it?<br>Obi Ezeilo</p>",
};
const roleWord = {
  text: "Hi Sarah,\n\nYou mentioned timing. Still thinking about it?\n\nThanks,\nThe Devobi Team",
  html: "<p>Hi Sarah,</p><p>You mentioned timing. Still thinking about it?</p><p>Thanks,<br>The Devobi Team</p>",
};
const cases = [
  ["clean draft untouched", clean, clean],
  ["sign-off + full signature stripped", withSignOff, clean],
  ["bare name stripped", nameOnly, clean],
  ["sign-off + company line stripped", roleWord, clean],
];
for (const [label, draft, expected] of cases) {
  const out = runPrepWith(baseLead, draft);
  const okText = out.text === expected.text;
  const okHtml = out.html === expected.html;
  if (!okText || !okHtml) {
    throw new Error(`selftest failed: ${label}\n  text: ${JSON.stringify(out.text)}\n  html: ${JSON.stringify(out.html)}`);
  }
  console.log(`selftest ${label}`);
}
function runPrepWith(lead, draft) {
  // eslint-disable-next-line no-new-func
  return new Function("$", PREP_CODE)(makeDollar(lead, draft));
}
// A name used mid-sentence must survive.
const midName = { text: "Hi Sarah,\n\nObi Ezeilo helped you before. Still thinking about it?", html: "<p>Hi Sarah,</p><p>Obi Ezeilo helped you before. Still thinking about it?</p>" };
const midOut = runPrepWith(baseLead, midName);
if (midOut.text !== midName.text) throw new Error("selftest failed: mid-body name was altered");
console.log("selftest mid-body name preserved");
if (runPrepWith(baseLead, clean).signature !== baseLead.agent_signature) throw new Error("selftest failed: signature not passed through");
console.log("selftest signature still passed to Mailjet");

/* ---------- diff ---------- */
console.log(`\n===== Lead Reactivation Engine - SELLERS (${WF})\n  ~ ${NODE}  jsCode`);
console.log("    (whole-node replacement, see proposal file for the full text)");
console.log(`    - ${before.split("\n").length} lines -> ${PREP_CODE.split("\n").length} lines`);
writeFileSync(join(BACKUP_DIR, `sellers-proposed-strip-${stamp}.json`), JSON.stringify(merged, null, 2));
console.log(`proposal written to .n8n-backups/sellers-proposed-strip-${stamp}.json`);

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
console.log(`graph   sellers: nodes ${merged.nodes.length}, connections ${afterEdges.size}, unchanged`);

if (!APPLY) {
  console.log("\nDRY RUN - nothing saved. Re-run with --apply to save.");
  process.exit(0);
}

const saved = await api(`/workflows/${WF}`, {
  method: "PUT",
  body: JSON.stringify({ name: merged.name, nodes: merged.nodes, connections: merged.connections, settings: merged.settings, staticData: merged.staticData ?? null }),
});
console.log(`\nsaved   sellers v${saved.versionId}`);

const check = await api(`/workflows/${WF}`);
const problems = [];
const savedNode = check.nodes.find((n) => n.name === NODE);
if (!savedNode) problems.push("prep node missing");
else {
  const code = savedNode.parameters.jsCode || "";
  if (!code.includes("stripTrailingText") || !code.includes("stripTrailingHtml")) problems.push("strip not saved");
  if (!code.includes('"signature"') || !code.includes("agent_signature")) problems.push("signature pass-through lost");
  if (!code.includes("SIGN_OFF")) problems.push("sign-off rule missing");
  // The saved code must still run against a clean draft.
  const out = new Function("$", code)(makeDollar(baseLead, clean));
  if (out.text !== clean.text || out.html !== clean.html) problems.push("saved node alters a clean draft");
  const out2 = new Function("$", code)(makeDollar(baseLead, withSignOff));
  if (out2.text !== clean.text || out2.html !== clean.html) problems.push("saved node does not strip a signature");
}
if (JSON.stringify(check.settings) !== JSON.stringify(live.settings)) problems.push("settings changed");
console.log(`active  sellers ${check.active ? "yes" : "no"}`);
console.log(problems.length ? `VERIFY FAILED: ${problems.join("; ")}` : "verify  ok");
if (problems.length) process.exit(1);
