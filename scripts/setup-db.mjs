/*
 * Creates BuildSphere's tables, security policies and storage bucket in your
 * Supabase database by running supabase/schema.sql.
 *
 *   npm run dev        → runs this first; it does nothing once the database is ready
 *   npm run db:setup   → always runs the full schema (safe to repeat)
 *
 * It needs SUPABASE_DB_URL in .env. If that's empty, the app still runs; you
 * just paste supabase/schema.sql into the Supabase SQL Editor once instead.
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const force = process.argv.includes('--force');
const strict = process.argv.includes('--strict');

const say = (msg) => console.log(`\x1b[36m[supabase]\x1b[0m ${msg}`);
const warn = (msg) => console.warn(`\x1b[33m[supabase]\x1b[0m ${msg}`);
const finish = (code = 0) => process.exit(strict ? code : 0);

/** Minimal .env reader (KEY=value, # comments, optional quotes). */
function readEnv(file) {
  const env = {};
  if (!existsSync(file)) return env;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    env[match[1]] = value;
  }
  return env;
}

const env = { ...readEnv(resolve(root, '.env')), ...readEnv(resolve(root, '.env.local')), ...process.env };
const isPlaceholder = (v) => !v || /your[-_ ]|paste|\[YOUR-PASSWORD\]|xxxx/i.test(v);

if (isPlaceholder(env.VITE_SUPABASE_URL) || isPlaceholder(env.VITE_SUPABASE_ANON_KEY)) {
  warn('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not set in .env yet. The app will show setup steps.');
}

const dbUrl = env.SUPABASE_DB_URL;
if (isPlaceholder(dbUrl)) {
  if (force || strict) warn('SUPABASE_DB_URL is empty in .env, so the tables can’t be created automatically.');
  say('Automatic table setup skipped (SUPABASE_DB_URL is empty). If you haven’t yet, run supabase/schema.sql in the Supabase SQL Editor.');
  finish(1);
}

let pg;
try {
  pg = (await import('pg')).default;
} catch {
  warn('The "pg" package is missing. Run `npm install` first.');
  finish(1);
}

const client = new pg.Client({
  connectionString: dbUrl,
  // Supabase requires SSL; "sslmode=disable" in the URL turns it off for a local Postgres.
  ssl: /sslmode=disable/i.test(dbUrl) ? false : { rejectUnauthorized: false },
  connectionTimeoutMillis: 15000,
});

try {
  await client.connect();

  if (!force) {
    const { rows } = await client.query(`
      select
        to_regclass('public.profiles') is not null
        and to_regclass('public.notifications') is not null
        and exists (select 1 from storage.buckets where id = 'resources')
        and exists (select 1 from pg_trigger where tgname = 'on_auth_user_created') as ready
    `);
    if (rows[0]?.ready) {
      say('Database is ready ✓');
      await client.end();
      finish(0);
    }
  }

  say('Creating BuildSphere tables, policies and storage bucket…');
  const sql = readFileSync(resolve(root, 'supabase/schema.sql'), 'utf8');
  await client.query(sql);
  say('Database set up ✓');
  await client.end();
  finish(0);
} catch (error) {
  const text = String(error?.message || error);
  warn(`Couldn’t set up the database automatically: ${text}`);
  if (/ENETUNREACH|EHOSTUNREACH|ENOTFOUND|getaddrinfo|timeout/i.test(text)) {
    warn('Tip: use the "Session pooler" connection string (Supabase → Connect → Session pooler). The direct one needs IPv6.');
  } else if (/password authentication failed/i.test(text)) {
    warn('Tip: the database password in SUPABASE_DB_URL is wrong. Reset it in Project Settings → Database, and URL-encode special characters (@ → %40, # → %23).');
  }
  warn('You can also paste supabase/schema.sql into the Supabase SQL Editor and click Run.');
  try {
    await client.end();
  } catch {
    // already closed
  }
  finish(1);
}
