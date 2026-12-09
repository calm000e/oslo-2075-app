// SQL-tester: migrasjonene i supabase/ mot en ekte Postgres (PGlite) uten standard-grants.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDb, asUser, addUser } from "../backend.js";

const q = (db, uid, sql, params) => asUser(db, uid, (tx) => tx.query(sql, params)).then((r) => r.rows);
const fails = async (p, re) => { await assert.rejects(p, re); };

// Et lite mannskap: spilleder, to spillere, hver med én karakter i kampanjen.
export async function crew(db) {
  const gm = await addUser(db, "gm@test.no");
  const a = await addUser(db, "a@test.no");
  const b = await addUser(db, "b@test.no");
  const [camp] = await q(db, gm, "insert into campaigns (name) values ('Løkka') returning id, invite_code");
  await q(db, a, "select join_campaign($1, 'Ada')", [camp.invite_code.toLowerCase()]);
  await q(db, b, "select join_campaign($1, 'Bo')", [camp.invite_code]);
  const char = (owner, name) => q(db, owner,
    `insert into characters (id, campaign_id, data) values (gen_random_uuid(), $1, $2) returning id`,
    [camp.id, JSON.stringify({ name, jante: { score: 3, sessionStart: 3, sessionMax: 3, log: [], letters: [] }, kr: 100 })]).then((r) => r[0].id);
  return { gm, a, b, cid: camp.id, code: camp.invite_code, ca: await char(a, "Kari"), cb: await char(b, "Ola") };
}

test("alle migrasjoner kan kjøres to ganger", async () => {
  await createDb({ times: 2 });
});

test("alle tabeller med RLS har grants til authenticated, og ingen til anon", async () => {
  const db = await createDb();
  const tables = (await db.query(
    `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity`)).rows.map((r) => r.relname);
  assert.ok(tables.length >= 4);
  for (const t of tables) {
    const g = (await db.query(`select has_table_privilege('authenticated', $1, 'select') s, has_table_privilege('anon', $1, 'select') a`, [`public.${t}`])).rows[0];
    assert.equal(g.s, true, `authenticated mangler select på ${t}`);
    assert.equal(g.a, false, `anon har select på ${t}`);
  }
  const noRls = (await db.query(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`)).rows;
  assert.deepEqual(noRls, [], "alle tabeller i public skal ha RLS");
});

test("anon ser ingenting", async () => {
  const db = await createDb(); await crew(db);
  await fails(q(db, null, "select * from characters"), /permission denied/);
});

test("spilleder ser mannskapet, spillere ser bare sine egne", async () => {
  const db = await createDb(); const c = await crew(db);
  assert.equal((await q(db, c.gm, "select id from characters")).length, 2);
  assert.deepEqual((await q(db, c.a, "select id from characters")).map((r) => r.id), [c.ca]);
  assert.equal((await q(db, c.a, "select * from campaign_members")).length, 3);
});

test("spilleder-notater er bare for spillederen", async () => {
  const db = await createDb(); const c = await crew(db);
  await q(db, c.gm, "insert into gm_notes (campaign_id, character_id, body) values ($1, $2, 'hemmelig')", [c.cid, c.ca]);
  assert.equal((await q(db, c.a, "select * from gm_notes")).length, 0);
  await fails(q(db, c.a, "insert into gm_notes (campaign_id, body) values ($1, 'x')", [c.cid]), /row-level security/);
});

test("gm_adjust_jante: bare spilleder, klemmer 0–10, logger med gm: true", async () => {
  const db = await createDb(); const c = await crew(db);
  await fails(q(db, c.a, "select gm_adjust_jante($1, $2, 1, 'x')", [c.cid, `{${c.ca}}`]), /Bare spillederen/);
  const [r] = await q(db, c.gm, "select gm_adjust_jante($1, $2, 9, 'Skjøt') as r", [c.cid, `{${c.ca},${c.cb}}`]);
  assert.deepEqual(r.r.map((x) => x.score), [10, 10]);
  const [row] = await q(db, c.a, "select data, rev from characters where id = $1", [c.ca]);
  assert.equal(row.data.jante.log.at(-1).gm, true);
  assert.equal(Number(row.rev), 1);
});

test("gm_end_session gir brev bare til den som steg", async () => {
  const db = await createDb(); const c = await crew(db);
  await q(db, c.gm, "select gm_adjust_jante($1, $2, 2, 'x')", [c.cid, `{${c.ca}}`]);
  const [r] = await q(db, c.gm, "select gm_end_session($1) as r", [c.cid]);
  const byId = Object.fromEntries(r.r.map((x) => [x.id, x.amount]));
  assert.equal(byId[c.ca], 50);
  assert.equal(byId[c.cb], null);
});

test("versjonssjekk: oppdatering med gammel rev treffer ingen rader", async () => {
  const db = await createDb(); const c = await crew(db);
  await q(db, c.gm, "select gm_adjust_jante($1, $2, 1, 'x')", [c.cid, `{${c.ca}}`]);
  const stale = await q(db, c.a, "update characters set data = data where id = $1 and rev = 0 returning id", [c.ca]);
  assert.equal(stale.length, 0);
});

test("eier kan ikke byttes, og spilleder kan ikke knytte andres karakter til en kampanje", async () => {
  const db = await createDb(); const c = await crew(db);
  await fails(q(db, c.a, "update characters set owner_id = $2 where id = $1", [c.ca, c.b]), /Eieren/);
  await q(db, c.a, "update characters set campaign_id = null where id = $1", [c.ca]);
  // Spilleren har løsnet den, så nå ser ikke spilleder den lenger.
  assert.equal((await q(db, c.gm, "update characters set campaign_id = $2 where id = $1 returning id", [c.ca, c.cid])).length, 0);
});

test("en spiller kan ikke knytte karakteren til en kampanje hen ikke er med i", async () => {
  const db = await createDb(); const c = await crew(db);
  const x = await addUser(db, "x@test.no");
  await fails(q(db, x, "insert into characters (id, campaign_id, data) values (gen_random_uuid(), $1, '{}')", [c.cid]), /row-level security/);
});
