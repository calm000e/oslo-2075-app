import { test } from "node:test";
import assert from "node:assert/strict";
import { createDb, addUser } from "../backend.js";
import { crew, q } from "./helpers.js";

test("dokumenter: låste ser bare spilleder, delte ser riktig spiller", async () => {
  const db = await createDb(); const c = await crew(db);
  const outsider = await addUser(db, "x@test.no");
  const [all] = await q(db, c.gm, "insert into handouts (campaign_id, title, body) values ($1, 'Kart', 'hemmelig') returning id", [c.cid]);
  const [toA] = await q(db, c.gm, "insert into handouts (campaign_id, title, for_user) values ($1, 'Brev til Ada', $2) returning id", [c.cid, c.a]);

  assert.equal((await q(db, c.a, "select id from handouts")).length, 0, "låste dokumenter er skjult");
  await q(db, c.gm, "update handouts set unlocked_at = now()");
  assert.deepEqual((await q(db, c.a, "select title from handouts order by title")).map((r) => r.title), ["Brev til Ada", "Kart"]);
  assert.deepEqual((await q(db, c.b, "select title from handouts")).map((r) => r.title), ["Kart"]);
  assert.equal((await q(db, outsider, "select id from handouts")).length, 0);
  assert.equal(all.id && toA.id ? true : false, true);
});

test("dokumenter: bare spilleder kan lage, endre og slette", async () => {
  const db = await createDb(); const c = await crew(db);
  await assert.rejects(q(db, c.a, "insert into handouts (campaign_id, title) values ($1, 'Falskt')", [c.cid]), /row-level security/);
  const [h] = await q(db, c.gm, "insert into handouts (campaign_id, title, unlocked_at) values ($1, 'Kart', now()) returning id", [c.cid]);
  assert.equal((await q(db, c.a, "update handouts set title = 'Endret' where id = $1 returning id", [h.id])).length, 0);
  assert.equal((await q(db, c.a, "delete from handouts where id = $1 returning id", [h.id])).length, 0);
  assert.equal((await q(db, c.gm, "delete from handouts where id = $1 returning id", [h.id])).length, 1);
});

test("dokumenter: tom tittel avvises", async () => {
  const db = await createDb(); const c = await crew(db);
  await assert.rejects(q(db, c.gm, "insert into handouts (campaign_id, title) values ($1, '   ')", [c.cid]), /check constraint/);
});
