import { test } from "node:test";
import assert from "node:assert/strict";
import { createDb, addUser } from "../backend.js";
import { crew, q } from "./helpers.js";

test("ny invitasjonskode: bare spilleder, gammel kode slutter å virke", async () => {
  const db = await createDb(); const c = await crew(db);
  await assert.rejects(q(db, c.a, "select gm_new_invite_code($1)", [c.cid]), /Bare spillederen/);
  const [r] = await q(db, c.gm, "select gm_new_invite_code($1) as code", [c.cid]);
  assert.notEqual(r.code, c.code);
  const x = await addUser(db, "x@test.no");
  await assert.rejects(q(db, x, "select join_campaign($1, 'X')", [c.code]), /Fant ingen kampanje/);
  await q(db, x, "select join_campaign($1, 'X')", [r.code]);
});

test("fjern spiller: løsner karakterene og fjerner medlemskapet", async () => {
  const db = await createDb(); const c = await crew(db);
  await assert.rejects(q(db, c.b, "select gm_remove_player($1, $2)", [c.cid, c.a]), /Bare spillederen/);
  await assert.rejects(q(db, c.gm, "select gm_remove_player($1, $2)", [c.cid, c.gm]), /fjerne deg selv/);
  const [r] = await q(db, c.gm, "select gm_remove_player($1, $2) as n", [c.cid, c.a]);
  assert.equal(r.n, 1);
  const [ch] = await q(db, c.a, "select campaign_id from characters where id = $1", [c.ca]);
  assert.equal(ch.campaign_id, null);
  assert.equal((await q(db, c.gm, "select id from characters")).length, 1);
  assert.equal((await q(db, c.a, "select * from campaign_members")).length, 0);
});

test("gå ut: spilleren kan, spilleder kan ikke", async () => {
  const db = await createDb(); const c = await crew(db);
  await assert.rejects(q(db, c.gm, "select leave_campaign($1)", [c.cid]), /Slett den i stedet/);
  await q(db, c.b, "select leave_campaign($1)", [c.cid]);
  const [ch] = await q(db, c.b, "select campaign_id from characters where id = $1", [c.cb]);
  assert.equal(ch.campaign_id, null);
  await assert.rejects(q(db, c.b, "select leave_campaign($1)", [c.cid]), /ikke med/);
});

test("visningsnavn: eget navn, 1–40 tegn", async () => {
  const db = await createDb(); const c = await crew(db);
  await q(db, c.a, "select set_display_name($1, '  Ada L.  ')", [c.cid]);
  const names = await q(db, c.gm, "select display_name from campaign_members where user_id = $1", [c.a]);
  assert.equal(names[0].display_name, "Ada L.");
  await assert.rejects(q(db, c.a, "select set_display_name($1, '   ')", [c.cid]), /mellom 1 og 40/);
  const x = await addUser(db, "x@test.no");
  await assert.rejects(q(db, x, "select set_display_name($1, 'X')", [c.cid]), /ikke med/);
});

test("endre navn og slette kampanjen: bare spilleder; karakterene blir værende", async () => {
  const db = await createDb(); const c = await crew(db);
  assert.equal((await q(db, c.a, "update campaigns set name = 'Kapret' where id = $1 returning id", [c.cid])).length, 0);
  assert.equal((await q(db, c.gm, "update campaigns set name = 'Tøyen' where id = $1 returning name", [c.cid]))[0].name, "Tøyen");
  assert.equal((await q(db, c.a, "delete from campaigns where id = $1 returning id", [c.cid])).length, 0);
  assert.equal((await q(db, c.gm, "delete from campaigns where id = $1 returning id", [c.cid])).length, 1);
  const [ch] = await q(db, c.a, "select campaign_id from characters where id = $1", [c.ca]);
  assert.equal(ch.campaign_id, null);
});
