#!/usr/bin/env node
/**
 * Adds a Twilio SMS node to the Sellers workflow so a hot lead alert fires on
 * Telegram and by text message at the same time.
 *
 *   If already alerted (false) ─┬─→ 📱 Telegram: Hot Lead Alert ─┬─(ok)──→ Update hot_alerted in Supabase
 *                               │                               └─(err)─→ 🚨 Alert: Telegram error
 *                               └─→ 📱 Twilio: Hot Lead SMS   ─┬─(ok)──→ Update hot_alerted in Supabase
 *                                                               └─(err)─→ 🚨 Alert: Telegram error
 *
 * Usage:
 *   node scripts/n8n-apply-twilio-sms-alert.mjs           # dry run, prints the diff
 *   node scripts/n8n-apply-twilio-sms-alert.mjs --apply   # saves and verifies
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const APPLY = process.argv.includes('--apply');
const BASE = 'https://n8n-production-6955.up.railway.app';
const SELLERS = 'AajcAkUhKA210LM5';

const TWILIO_CRED = { id: 'R5FgS85jAgwWvPWm', name: 'Twilio account' };
const FROM_NUMBER = '+18333494291';
const TO_NUMBER = '+14698502291';

const NODE_NAME = '📱 Twilio: Hot Lead SMS';
const TELEGRAM = '📱 Telegram: Hot Lead Alert';
const IF_NODE = 'If already alerted';
const UPDATE_NODE = 'Update hot_alerted in Supabase';
const ALERT_NODE = '🚨 Alert: Telegram error';

const SENDER = "$('Extract Inbound Fields').first().json.sender || $('Extract Inbound Fields').first().json.from";
const SMS_TEXT = [
  '=🔥 HOT LEAD: {{ ' + SENDER + ' }}',
  'Intent: {{ $json.intent }} ({{ $json.confidence }} confidence)',
  'Summary: {{ $json.summary }}',
].join('\n');

function apiKey() {
  const cfgPath = path.join(process.env.HOME || '', '.agents', 'mcp.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  const key = cfg?.mcpServers?.n8n?.env?.N8N_API_KEY;
  if (!key) throw new Error('N8N_API_KEY not found in ~/.agents/mcp.json');
  return key;
}

const KEY = apiKey();
const headers = { 'X-N8N-API-KEY': KEY, 'content-type': 'application/json' };
const getWorkflow = async (id) => {
  const r = await fetch(`${BASE}/api/v1/workflows/${id}`, { headers });
  if (!r.ok) throw new Error(`GET ${id} failed: ${r.status} ${await r.text()}`);
  return r.json();
};

const wf = await getWorkflow(SELLERS);
if (wf.nodes.some((n) => n.name === NODE_NAME)) {
  console.log(`already applied: "${NODE_NAME}" is present (${wf.versionId}); nothing to do`);
  process.exit(0);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
fs.mkdirSync('.n8n-backups', { recursive: true });
const backupPath = `.n8n-backups/sellers-before-twilio-${stamp}.json`;
fs.writeFileSync(backupPath, JSON.stringify(wf, null, 2));
console.log(`backup  sellers ${SELLERS} v${wf.versionId} -> ${backupPath}`);

const next = JSON.parse(JSON.stringify(wf));
const node = (name) => {
  const n = next.nodes.find((x) => x.name === name);
  if (!n) throw new Error(`Unexpected sellers shape: "${name}" is missing`);
  return n;
};
const ifNode = node(IF_NODE);
const telegram = node(TELEGRAM);
const update = node(UPDATE_NODE);
const alert = node(ALERT_NODE);
if (telegram.onError !== 'continueErrorOutput') throw new Error('Telegram node no longer routes errors');

// ---- the Twilio node -------------------------------------------------------
const twilioNode = {
  parameters: {
    from: FROM_NUMBER,
    to: TO_NUMBER,
    message: SMS_TEXT,
    options: {},
  },
  credentials: { twilioApi: { ...TWILIO_CRED } },
  id: crypto.randomUUID(),
  name: NODE_NAME,
  type: 'n8n-nodes-base.twilio',
  typeVersion: 1,
  position: [telegram.position[0], telegram.position[1] + 184],
  onError: 'continueErrorOutput',
};
next.nodes.push(twilioNode);

// ---- wiring: parallel with Telegram, same success and error branches --------
const ifBranches = ifNodeConnections(next.connections[IF_NODE]);
ifBranches.main = ifBranches.main || [[], []];
ifBranches.main[1] = [...(ifBranches.main[1] || []), { node: NODE_NAME, type: 'main', index: 0 }];
next.connections[IF_NODE] = ifBranches;

next.connections[NODE_NAME] = {
  main: [
    [{ node: UPDATE_NODE, type: 'main', index: 0 }],
    [{ node: ALERT_NODE, type: 'main', index: 0 }],
  ],
};

// The shared failure alert said "Telegram" no matter which service broke.
const alertBefore = { subject: alert.parameters.subject, message: alert.parameters.message };
alert.parameters.subject = '=Hot lead alert failed';
alert.parameters.message =
  '=A hot lead alert did not send.\n\nLead: {{ ' + SENDER + ' }}\nError: {{ $json.error.message || $json.error }}';

function ifNodeConnections(conn) {
  if (!conn || !conn.main) return { main: [[], []] };
  const copy = JSON.parse(JSON.stringify(conn));
  if (!Array.isArray(copy.main)) copy.main = [[], []];
  while (copy.main.length < 2) copy.main.push([]);
  return copy;
}

// ---- diff ------------------------------------------------------------------
const beforeNames = new Set(wf.nodes.map((n) => n.name));
const afterNames = new Set(next.nodes.map((n) => n.name));
const added = [...afterNames].filter((n) => !beforeNames.has(n));
const removed = [...beforeNames].filter((n) => !afterNames.has(n));

console.log(`\n===== Lead Reactivation Engine - SELLERS (${SELLERS})`);
console.log(`  + ${NODE_NAME}  (twilio v1, ${FROM_NUMBER} -> ${TO_NUMBER})`);
console.log(`  ~ ${IF_NODE} false branch: [Telegram] -> [${ifBranches.main[1].map((c) => c.node).join(', ')}]`);
console.log(`  + ${NODE_NAME} ok    -> ${UPDATE_NODE}`);
console.log(`  + ${NODE_NAME} error -> ${ALERT_NODE}`);
console.log(`  ~ ${ALERT_NODE} subject: ${JSON.stringify(alertBefore.subject)} -> ${JSON.stringify(alert.parameters.subject)}`);
console.log(`  ~ ${ALERT_NODE} message: ${JSON.stringify(alertBefore.message)} -> ${JSON.stringify(alert.parameters.message)}`);
console.log(`\ngraph   sellers: nodes ${wf.nodes.length} -> ${next.nodes.length}, connections ${Object.keys(wf.connections).length} -> ${Object.keys(next.connections).length}, added [${added.join(', ')}], removed [${removed.join(', ')}]`);

const proposalPath = `.n8n-backups/sellers-proposed-twilio-${stamp}.json`;
fs.writeFileSync(proposalPath, JSON.stringify(next, null, 2));
console.log(`\nproposal written to ${proposalPath}`);

if (!APPLY) {
  console.log('\nDRY RUN - nothing saved. Re-run with --apply to save.');
  process.exit(0);
}

// ---- save ------------------------------------------------------------------
const put = await fetch(`${BASE}/api/v1/workflows/${SELLERS}`, {
  method: 'PUT',
  headers,
  body: JSON.stringify({
    name: next.name,
    nodes: next.nodes,
    connections: next.connections,
    settings: next.settings,
  }),
});
if (!put.ok) throw new Error(`PUT failed: ${put.status} ${await put.text()}`);
const saved = await put.json();
console.log(`\nsaved   sellers ${saved.id} v${saved.versionId} | active ${saved.active ? 'yes' : 'no'}`);

// ---- verify against what n8n actually stored --------------------------------
const check = await getWorkflow(SELLERS);
const problems = [];
const tw = check.nodes.find((n) => n.name === NODE_NAME);
if (!tw) problems.push('twilio node missing');
else {
  if (tw.type !== 'n8n-nodes-base.twilio') problems.push('wrong node type');
  if (tw.typeVersion !== 1) problems.push('wrong typeVersion');
  if (tw.onError !== 'continueErrorOutput') problems.push('error output not enabled');
  if (tw.credentials?.twilioApi?.id !== TWILIO_CRED.id) problems.push('twilio credential not attached');
  if (tw.parameters?.from !== FROM_NUMBER) problems.push('from number wrong: ' + tw.parameters?.from);
  if (tw.parameters?.to !== TO_NUMBER) problems.push('to number wrong: ' + tw.parameters?.to);
  if (!String(tw.parameters?.message || '').includes("$('Extract Inbound Fields')")) problems.push('sms text lost the lead reference');
}

const ifMain = check.connections[IF_NODE]?.main || [];
const falseArm = (ifMain[1] || []).map((c) => c.node);
if (!falseArm.includes(TELEGRAM)) problems.push('telegram fell off the false arm');
if (!falseArm.includes(NODE_NAME)) problems.push('twilio not on the false arm');

const twMain = check.connections[NODE_NAME]?.main || [];
if ((twMain[0] || []).map((c) => c.node).join() !== UPDATE_NODE) problems.push('twilio success branch wrong');
if ((twMain[1] || []).map((c) => c.node).join() !== ALERT_NODE) problems.push('twilio error branch wrong');

const tgMain = check.connections[TELEGRAM]?.main || [];
if ((tgMain[0] || []).map((c) => c.node).join() !== UPDATE_NODE) problems.push('telegram success branch changed');
if ((tgMain[1] || []).map((c) => c.node).join() !== ALERT_NODE) problems.push('telegram error branch changed');

const alertSaved = check.nodes.find((n) => n.name === ALERT_NODE);
if (alertSaved?.parameters?.subject !== '=Hot lead alert failed') problems.push('alert subject not saved');

if (!check.active) problems.push('workflow is not active');
if (check.nodes.length !== wf.nodes.length + 1) problems.push(`node count ${check.nodes.length} != ${wf.nodes.length + 1}`);

if (problems.length) {
  console.log('\nverify  FAILED');
  for (const p of problems) console.log('  !', p);
  process.exit(1);
}
console.log('verify  ok');
