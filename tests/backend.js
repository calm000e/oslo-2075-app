// Testbackend: en ekte Postgres (PGlite, i Node) med migrasjonene fra supabase/, en liten auth-shim
// og nok PostgREST/Realtime til at den falske supabase-js i nettleseren (fake-supabase.js) kan snakke med den.
// Ingen standard-grants: innloggede brukere får bare det migrasjonene gir dem.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const SUPA = fileURLToPath(new URL("../supabase/", import.meta.url));

// Det Supabase har fra før: auth-skjemaet, auth.uid(), rollene og sanntidspublikasjonen.
export const SHIM = `
  create schema if not exists auth;
  create table if not exists auth.users (id uuid primary key, email text unique);
  create or replace function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
    if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then create publication supabase_realtime; end if;
  end $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
`;

// Migrasjonene i rekkefølge: schema.sql først, så 002, 003 …
export function migrationFiles() {
  const numbered = readdirSync(SUPA).filter((f) => /^\d{3}_.*\.sql$/.test(f)).sort();
  return ["schema.sql", ...numbered];
}
export const readMigration = (f) => readFileSync(SUPA + f, "utf8");

export async function createDb({ times = 1 } = {}) {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SHIM);
  for (let i = 0; i < times; i++) for (const f of migrationFiles()) {
    try { await db.exec(readMigration(f)); }
    catch (err) { err.message = `${f} (kjøring ${i + 1}): ${err.message}`; throw err; }
  }
  return db;
}

// Kjør SQL som en bestemt bruker (eller anon hvis userId er null), slik PostgREST gjør.
let queue = Promise.resolve();
export function asUser(db, userId, fn) {
  const run = () => db.transaction(async (tx) => {
    await tx.query(`select set_config('role', $1, true), set_config('request.jwt.claim.sub', $2, true)`,
      [userId ? "authenticated" : "anon", userId ?? ""]);
    return fn(tx);
  });
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}

export async function addUser(db, email) {
  const id = randomUUID();
  await db.query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
  return id;
}

// ---------- PostgREST i miniatyr ----------
const ident = (s) => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error(`Ugyldig navn: ${s}`); return `"${s}"`; };
const pgArray = (arr) => `{${arr.map((v) => `"${String(v).replace(/["\\]/g, "\\$&")}"`).join(",")}}`;
const param = (v) => (v !== null && typeof v === "object" ? JSON.stringify(v) : v);
const cols = (sel) => (sel || "*").split(",").map((c) => c.trim()).filter(Boolean);
const pick = (row, sel) => (sel === "*" || !sel ? row : Object.fromEntries(cols(sel).map((c) => [c, row[c]])));

function where(filters, params) {
  if (!filters.length) return "";
  return " where " + filters.map(([op, col, val]) => {
    if (op === "eq") { params.push(val === null ? null : String(val)); return `${ident(col)}::text = $${params.length}`; }
    if (op === "in") { params.push(pgArray(val)); return `${ident(col)}::text = any($${params.length}::text[])`; }
    throw new Error(`Filteret ${op} støttes ikke i testbackenden.`);
  }).join(" and ");
}

export async function handle(db, userId, req) {
  try {
    const data = await asUser(db, userId, async (tx) => {
      if (req.rpc) {
        const keys = Object.keys(req.args || {});
        const args = keys.map((k, i) => `${ident(k)} => $${i + 1}`).join(", ");
        const vals = keys.map((k) => (Array.isArray(req.args[k]) ? pgArray(req.args[k]) : param(req.args[k])));
        const r = await tx.query(`select to_jsonb(public.${ident(req.rpc)}(${args})) as r`, vals);
        return r.rows[0].r;
      }
      const t = `public.${ident(req.table)}`; const params = [];
      if (req.action === "select") {
        let sql = `select to_jsonb(x) as r from (select ${cols(req.select).map((c) => (c === "*" ? "*" : ident(c))).join(", ")} from ${t}${where(req.filters, params)}`;
        if (req.order) sql += ` order by ${ident(req.order.col)} ${req.order.ascending === false ? "desc" : "asc"}`;
        sql += ") x";
        return (await tx.query(sql, params)).rows.map((r) => r.r);
      }
      let rows;
      if (req.action === "insert" || req.action === "upsert") {
        rows = [];
        for (const v of [].concat(req.values)) {
          const keys = Object.keys(v); const p = keys.map((k) => param(v[k]));
          let sql = `insert into ${t} (${keys.map(ident).join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")})`;
          if (req.action === "upsert") {
            const conflict = (req.onConflict || "id").split(",").map((c) => ident(c.trim()));
            const set = keys.filter((k) => !conflict.includes(ident(k))).map((k) => `${ident(k)} = excluded.${ident(k)}`);
            sql += ` on conflict (${conflict.join(", ")}) do ${set.length ? `update set ${set.join(", ")}` : "nothing"}`;
          }
          rows.push(...(await tx.query(`${sql} returning to_jsonb(${t}.*) as r`, p)).rows.map((r) => r.r));
        }
      } else if (req.action === "update") {
        const keys = Object.keys(req.values);
        keys.forEach((k) => params.push(param(req.values[k])));
        const set = keys.map((k, i) => `${ident(k)} = $${i + 1}`).join(", ");
        rows = (await tx.query(`update ${t} set ${set}${where(req.filters, params)} returning to_jsonb(${t}.*) as r`, params)).rows.map((r) => r.r);
      } else if (req.action === "delete") {
        rows = (await tx.query(`delete from ${t}${where(req.filters, params)} returning to_jsonb(${t}.*) as r`, params)).rows.map((r) => r.r);
      } else throw new Error(`Ukjent handling ${req.action}`);
      return req.select != null ? rows.map((r) => pick(r, req.select)) : null;
    });
    return { data, error: null };
  } catch (err) {
    return { data: null, error: { message: err.message, code: err.code } };
  }
}

// ---------- sanntid ----------
// En logg-tabell fylles av triggere på tabellene i supabase_realtime; etter hver forespørsel sendes
// endringene til abonnentene som har lov til å se raden (RLS sjekkes som abonnenten).
export async function installChangeLog(db) {
  await db.exec(`
    create table if not exists public._changes (seq bigserial primary key, tbl text, kind text, id text, row jsonb);
    create or replace function public._log_change() returns trigger language plpgsql security definer set search_path = public as $$
    begin
      insert into _changes (tbl, kind, id, row) values (tg_table_name, tg_op,
        coalesce(to_jsonb(new) ->> 'id', to_jsonb(old) ->> 'id'), case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end);
      return null;
    end $$;`);
  const pub = await db.query(`select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'`);
  for (const { tablename } of pub.rows) {
    await db.exec(`drop trigger if exists _realtime on public.${ident(tablename)};
      create trigger _realtime after insert or update or delete on public.${ident(tablename)} for each row execute function public._log_change();`);
  }
}

export class Backend {
  constructor(db) { this.db = db; this.subs = new Map(); this.users = new Map(); }
  static async create() { const db = await createDb(); await installChangeLog(db); return new Backend(db); }

  async signUp(email, password) {
    if (this.users.has(email)) return { error: { message: "User already registered" } };
    const id = await addUser(this.db, email);
    this.users.set(email, { id, email, password });
    return { data: { user: { id, email } } };
  }
  signIn(email, password) {
    const u = this.users.get(email);
    if (!u || u.password !== password) return { error: { message: "Invalid login credentials" } };
    return { data: { user: { id: u.id, email } } };
  }

  async request(userId, req) {
    const res = await handle(this.db, userId, req);
    await this.flushChanges();
    return res;
  }

  subscribe(id, userId, spec, deliver) { this.subs.set(id, { userId, spec, deliver }); }
  unsubscribe(id) { this.subs.delete(id); }

  async flushChanges() {
    const { rows } = await this.db.query("delete from public._changes returning seq, tbl, kind, id, row");
    rows.sort((a, b) => Number(a.seq) - Number(b.seq));
    for (const ch of rows) {
      for (const [sid, s] of this.subs) {
        if (s.spec.table !== ch.tbl || (s.spec.event !== "*" && s.spec.event !== ch.kind)) continue;
        let payload;
        if (ch.kind === "DELETE") payload = { eventType: "DELETE", new: {}, old: { id: ch.id } }; // som Supabase med RLS: bare primærnøkkelen
        else {
          if (s.spec.filter) {
            const [col, rest] = s.spec.filter.split("="); const [op, val] = [rest.slice(0, rest.indexOf(".")), rest.slice(rest.indexOf(".") + 1)];
            if (op !== "eq" || String(ch.row[col]) !== val) continue;
          }
          const seen = await asUser(this.db, s.userId, (tx) => tx.query(`select 1 from public.${ident(ch.tbl)} where id::text = $1`, [ch.id]));
          if (!seen.rows.length) continue;
          payload = { eventType: ch.kind, new: ch.row, old: ch.kind === "UPDATE" ? { id: ch.id } : {} };
        }
        try { await s.deliver(payload); } catch { this.subs.delete(sid); }
      }
    }
  }
}
