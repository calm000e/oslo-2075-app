import { test } from "node:test";
import assert from "node:assert/strict";
import { createDb, readMigration } from "../backend.js";
import { crew, q } from "./helpers.js";

const DAY = 24 * 3600 * 1000;
// Legg inn brev direkte (som eier av karakteren) for å teste fristen.
async function setLetters(db, c, owner, id, letters) {
  await q(db, owner, `update characters set data = jsonb_set(data, '{jante,letters}', $2::jsonb) where id = $1`, [id, JSON.stringify(letters)]);
}
const jante = async (db, uid, id) => (await q(db, uid, "select data -> 'jante' as j from characters where id = $1", [id]))[0].j;

test("ubetalt brev eldre enn en uke gir +1 én gang; betalte og ferske gir ingenting", async () => {
  const db = await createDb(); const c = await crew(db);
  const now = Date.now();
  await setLetters(db, c, c.a, c.ca, [
    { id: "gammel", amount: 30, paid: false, t: now - 8 * DAY },
    { id: "betalt", amount: 30, paid: true, t: now - 9 * DAY },
    { id: "fersk", amount: 30, paid: false, t: now - 2 * DAY },
  ]);
  const [r1] = await q(db, c.gm, "select gm_end_session($1) as r", [c.cid]);
  const kari = r1.r.find((x) => x.id === c.ca);
  assert.equal(kari.overdue, 1);
  assert.equal(kari.amount, null, "+1 for boten gir ikke nytt brev i samme økt");
  let j = await jante(db, c.a, c.ca);
  assert.equal(j.score, 4);
  assert.equal(j.sessionStart, 4);
  assert.equal(j.letters.find((l) => l.id === "gammel").overdue, true);
  assert.equal(j.log.at(-1).note, "Ubetalt bot i over en uke");

  const [r2] = await q(db, c.gm, "select gm_end_session($1) as r", [c.cid]);
  assert.equal(r2.r.find((x) => x.id === c.ca).overdue, 0, "samme brev teller bare én gang");
  j = await jante(db, c.a, c.ca);
  assert.equal(j.score, 4);
});

test("øktloggen lagres og er bare synlig for spilleder", async () => {
  const db = await createDb(); const c = await crew(db);
  await q(db, c.gm, "select gm_adjust_jante($1, $2, 1, 'x')", [c.cid, `{${c.ca}}`]);
  await q(db, c.gm, "select gm_end_session($1)", [c.cid]);
  const rows = await q(db, c.gm, "select summary from sessions where campaign_id = $1", [c.cid]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].summary.find((x) => x.id === c.ca).amount, 40);
  assert.equal((await q(db, c.a, "select * from sessions")).length, 0);
  await assert.rejects(q(db, c.gm, "insert into sessions (campaign_id) values ($1)", [c.cid]), /permission denied|row-level security/);
});

test("å kjøre 002_gm.sql på nytt tar ikke tilbake den gamle gm_end_session", async () => {
  const db = await createDb(); const c = await crew(db);
  await db.exec(readMigration("002_gm.sql"));
  await q(db, c.gm, "select gm_end_session($1)", [c.cid]);
  assert.equal((await q(db, c.gm, "select id from sessions")).length, 1);
});
