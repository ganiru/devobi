#!/usr/bin/env node
/**
 * scripts/clear-demo-tables.mjs - empty the demo tables before a recording.
 *
 * Deletes every row in `leads` and `email_threads`, then confirms both tables
 * have 0 rows. Stops with exit code 1 if any table still has rows.
 *
 * Credentials, in order of precedence:
 *   1. .env.local  -> SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *   2. `supabase projects api-keys --project-ref <ref> -o json` (CLI login)
 *
 * Usage:
 *   node scripts/clear-demo-tables.mjs
 *   npm run clear-demo
 *
 * The API key is never printed.
 */

import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PROJECT_REF = "mvgviyzvnfdznbnvnfug";
const DEFAULT_URL = `https://${PROJECT_REF}.supabase.co`;
const TABLES = ["leads", "email_threads"];

function parseEnvFile(path) {
  const out = {};
  if (!existsSync(path)) return out;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    out[m[1]] = v;
  }
  return out;
}

function resolveCredentials() {
  const env = parseEnvFile(join(ROOT, ".env.local"));
  let url = env.SUPABASE_URL || DEFAULT_URL;
  let key = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY || "";

  if (!key) {
    try {
      const raw = execFileSync(
        "supabase",
        ["projects", "api-keys", "--project-ref", PROJECT_REF, "-o", "json"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
      );
      const keys = JSON.parse(raw);
      const hit = keys.find((k) => /service_role/i.test(k.name || k.id || ""));
      key = hit?.api_key || "";
    } catch {
      /* fall through to error below */
    }
  }

  if (!key) {
    console.error(
      "Missing Supabase key: set SUPABASE_SERVICE_ROLE_KEY in .env.local, or run `supabase login`."
    );
    process.exit(1);
  }
  return { url: url.replace(/\/+$/, ""), key };
}

async function api(path, creds, init = {}) {
  const res = await fetch(`${creds.url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: creds.key,
      Authorization: `Bearer ${creds.key}`,
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  if (!res.ok) {
    console.error(`Supabase ${res.status} ${res.statusText} for ${path}`);
    console.error(text.slice(0, 1000));
    process.exit(1);
  }
  return { res, text };
}

async function countRows(table, creds) {
  const { res } = await api(`${table}?select=id&limit=1`, creds, {
    headers: { Prefer: "count=exact" },
  });
  const range = res.headers.get("content-range") || "";
  const total = Number(range.split("/")[1] ?? NaN);
  return Number.isFinite(total) ? total : null;
}

async function main() {
  const creds = resolveCredentials();
  console.log(`Supabase: ${creds.url}\n`);

  for (const table of TABLES) {
    const before = await countRows(table, creds);
    await api(`${table}?id=gte.0`, creds, { method: "DELETE" });
    const after = await countRows(table, creds);
    console.log(`${table}: ${before ?? "?"} row(s) before, ${after} row(s) after`);
    if (after !== 0) {
      console.error(`\nFAILED: ${table} still has ${after} row(s).`);
      process.exit(1);
    }
  }

  console.log("\nBoth tables are empty. Ready for a recording.");
}

await main();
