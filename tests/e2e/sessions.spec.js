import { test, expect, campaign, joinWith } from "./fixtures.js";

const DAY = 24 * 3600 * 1000;

test("øktloggen viser hvem som fikk brev, og en gammel ubetalt bot gir +1", async ({ user, backend }) => {
  const { gm, code } = await campaign(user);
  const a = await joinWith(user, "a@test.no", code, "Ada", "Kari Nordmann");
  await joinWith(user, "b@test.no", code, "Bo", "Ola Nordmann");
  // Gi Kari et brev som har ligget ubetalt i åtte dager.
  await backend.db.query(`update characters set data = jsonb_set(data, '{jante,letters}', $2::jsonb) where id = $1`,
    [a.id, JSON.stringify([{ id: "gammel", amount: 30, paid: false, t: Date.now() - 8 * DAY }])]);
  const before = Number((await backend.db.query("select data->'jante'->>'score' s from characters where id = $1", [a.id])).rows[0].s);

  await gm.getByText("Tidligere økter (0)").click();
  const kari = gm.locator(".crew-item", { hasText: "Kari Nordmann" });
  await kari.getByRole("button", { name: /Øk avviket/ }).click();
  gm.once("dialog", (d) => d.accept());
  await gm.getByRole("button", { name: "Avslutt økta" }).click();
  await expect(gm.locator(".panel.result")).toContainText("Ubetalte bøter i over en uke: Kari Nordmann +1");
  await expect(gm.locator(".session-list li")).toHaveCount(1);
  await expect(gm.locator(".session-list li")).toContainText(`Kari Nordmann: brev på ${(before + 1) * 10} kr, +1 for ubetalt bot`);
  await expect(gm.locator(".session-list li")).toContainText("Ola Nordmann: ingen brev");
  await expect(a.page.locator(".jante-num")).toContainText(String(before + 2));
});

test("spillerens egen «Avslutt økta» følger samme regel for gamle bøter", async ({ user, backend }) => {
  const p = await user("a@test.no");
  const { createCharacter } = await import("./fixtures.js");
  const id = await createCharacter(p, "Kari Nordmann");
  await expect(p.locator("#save-state")).toHaveText("Lagret");
  await backend.db.query(`update characters set data = jsonb_set(data, '{jante,letters}', $2::jsonb) where id = $1`,
    [id, JSON.stringify([{ id: "gammel", amount: 30, paid: false, t: Date.now() - 8 * DAY }])]);
  await p.reload();
  const before = Number(await p.locator(".jante-num").textContent().then((t) => t.match(/\d+/)[0]));
  await p.getByRole("button", { name: "Avslutt økta" }).click();
  await expect(p.locator("#toast")).toContainText("ubetalt i over en uke: +1 avvik");
  await expect(p.locator(".jante-num")).toContainText(String(before + 1));
  await p.getByRole("button", { name: "Avslutt økta" }).click();
  await expect(p.locator(".jante-num")).toContainText(String(before + 1));
});

test("uten 006_sessions.sql virker mannskapssiden, med beskjed om fila", async ({ user, backend }) => {
  await backend.db.exec("drop table public.sessions");
  const { gm } = await campaign(user);
  await expect(gm.locator(".sessions")).toContainText("Kjør supabase/006_sessions.sql");
  await expect(gm.locator(".handouts")).toBeVisible();
});
