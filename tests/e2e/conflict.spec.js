import { test, expect, campaign, joinWith } from "./fixtures.js";

const uidOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("fake-supabase-session")).user.id);
const row = async (backend, id) => (await backend.db.query("select rev, data from characters where id = $1", [id])).rows[0];

test("en endring fra spilleren går ikke tapt når spillederen endrer samtidig", async ({ user, backend }) => {
  const { gm, code, campaignId } = await campaign(user);
  const a = await joinWith(user, "a@test.no", code, "Ada", "Kari Nordmann");
  const gmId = await uidOf(gm);
  const start = await row(backend, a.id);
  const score = start.data.jante.score; const money = start.data.kr;

  // Spilleren trekker fra penger og skriver et notat; spillederen gir +1 før arket rekker å lagre.
  await a.page.locator("#kr-n").fill("7");
  await a.page.getByRole("button", { name: "Trekk fra" }).click();
  await a.page.locator("textarea[data-field=notes]").fill("Skylder Per en tjeneste.");
  await a.page.locator("textarea[data-field=notes]").blur();
  const res = await backend.request(gmId, { rpc: "gm_adjust_jante", args: { cid: campaignId, char_ids: [a.id], delta: 1, note: "Skjøt i offentligheten" } });
  expect(res.error).toBeNull();

  await expect(a.page.locator("#save-state")).toHaveText("Lagret");
  await expect.poll(async () => (await row(backend, a.id)).data.notes).toBe("Skylder Per en tjeneste.");
  const end = await row(backend, a.id);
  expect(end.data.kr).toBe(money - 7);
  expect(end.data.jante.score).toBe(score + 1);
  expect(end.data.jante.log.at(-1).note).toBe("Skjøt i offentligheten");
  await expect(a.page.locator(".jante-num")).toContainText(String(score + 1));
  await expect(a.page.locator(".money strong")).toContainText(String(money - 7));
  await expect(a.page.locator("#toast")).not.toContainText("kom ikke med");
});

test("spillerens +1 og spillederens +1 blir begge med", async ({ user, backend }) => {
  const { gm, code, campaignId } = await campaign(user);
  const a = await joinWith(user, "a@test.no", code, "Ada", "Kari Nordmann");
  const gmId = await uidOf(gm);
  const score = (await row(backend, a.id)).data.jante.score;
  await a.page.getByRole("button", { name: "Øk avviket med 1" }).click();
  await backend.request(gmId, { rpc: "gm_adjust_jante", args: { cid: campaignId, char_ids: [a.id], delta: 1, note: "Spiket et kast" } });
  await expect(a.page.locator("#save-state")).toHaveText("Lagret");
  await expect.poll(async () => (await row(backend, a.id)).data.jante.score).toBe(score + 2);
  const log = (await row(backend, a.id)).data.jante.log.map((e) => e.note);
  expect(log.slice(-2)).toEqual(["Spiket et kast", "Justert for hånd"]);
});
