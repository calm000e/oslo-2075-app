// Felles hjelpere for SQL-testene.
import { asUser, addUser } from "../backend.js";

export const q = (db, uid, sql, params) => asUser(db, uid, (tx) => tx.query(sql, params)).then((r) => r.rows);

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
