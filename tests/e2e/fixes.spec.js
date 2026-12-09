import { test, expect, createCharacter, signUp, campaign, joinWith } from "./fixtures.js";

const uidOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("fake-supabase-session")).user.id);
const rowOf = async (backend, id) => (await backend.db.query("select rev, campaign_id, data from characters where id = $1", [id])).rows[0];

test("flytting til kontoen beholder profilen i nettleseren hvis lagringen feiler", async ({ user, backend }) => {
  const p = await user("a@test.no", { login: false });
  await createCharacter(p, "Kari Nordmann");
  await backend.db.exec("revoke insert on public.characters from authenticated");
  await signUp(p, "a@test.no");
  await p.getByRole("button", { name: "Flytt til kontoen" }).click();
  await expect(p.locator("#toast")).toContainText("Flyttet 0 av 1");
  await expect(p.locator("#toast")).toContainText("Databasen mangler tilganger");
  expect(await p.evaluate(() => JSON.parse(localStorage.getItem("oslo2075.karakterer")).length)).toBe(1);

  await backend.db.exec("grant insert on public.characters to authenticated");
  await p.getByRole("button", { name: "Flytt til kontoen" }).click();
  await expect(p.locator("#toast")).toContainText("Flyttet 1 profil til kontoen");
  await expect(p.locator(".roster-item")).toHaveCount(1);
  expect(await p.evaluate(() => JSON.parse(localStorage.getItem("oslo2075.karakterer")).length)).toBe(0);
  await p.reload();
  await expect(p.locator(".roster-item", { hasText: "Kari Nordmann" })).toHaveCount(1);
});

test("en kopi fra delt lenke blir lagret uten kampanjen", async ({ user, backend }) => {
  const { code } = await campaign(user);
  const a = await joinWith(user, "a@test.no", code, "Ada", "Kari Nordmann");
  await a.page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await a.page.getByRole("button", { name: "Del lenke" }).click();
  await expect(a.page.locator("#toast")).toHaveText("Lenken er kopiert.");
  const link = await a.page.evaluate(() => navigator.clipboard.readText());

  const b = await user("b@test.no");
  await b.goto(link);
  await b.getByRole("button", { name: "Lagre en kopi" }).click();
  await expect(b.locator(".char-name")).toHaveText("Kari Nordmann");
  await expect(b.locator("#save-state")).toHaveText("Lagret");
  const copyId = b.url().split("/k/")[1];
  expect(copyId).not.toBe(a.id);
  const row = await rowOf(backend, copyId);
  expect(row.campaign_id).toBeNull();
  await b.reload();
  await expect(b.locator(".char-name")).toHaveText("Kari Nordmann");
});

test("betal uten nok penger lagrer ingenting", async ({ user, backend }) => {
  const { gm, code } = await campaign(user);
  const a = await joinWith(user, "a@test.no", code, "Ada", "Kari Nordmann");
  const kari = gm.locator(".crew-item", { hasText: "Kari Nordmann" });
  await kari.getByRole("button", { name: /Øk avviket/ }).click();
  gm.once("dialog", (d) => d.accept());
  await gm.getByRole("button", { name: "Avslutt økta" }).click();
  await expect(a.page.locator(".letter")).toHaveCount(1);

  await a.page.locator("#kr-n").fill("100000");
  await a.page.getByRole("button", { name: "Trekk fra" }).click();
  await expect(a.page.locator("#save-state")).toHaveText("Lagret");
  const rev = Number((await rowOf(backend, a.id)).rev);
  await a.page.getByRole("button", { name: "Betal" }).click();
  await expect(a.page.locator("#toast")).toContainText("Du har ikke nok penger");
  await a.page.waitForTimeout(900);
  expect(Number((await rowOf(backend, a.id)).rev)).toBe(rev);
  expect(await uidOf(a.page)).toBeTruthy();
});

test("spillederen ser at en karakter forlater kampanjen når fanen får fokus igjen", async ({ user }) => {
  const { gm, code } = await campaign(user);
  const a = await joinWith(user, "a@test.no", code, "Ada", "Kari Nordmann");
  await expect(gm.locator(".crew-item")).toHaveCount(1);
  await a.page.getByLabel("Kampanje").selectOption("");
  await expect(a.page.locator("#save-state")).toHaveText("Lagret");
  await gm.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(gm.locator(".crew-item")).toHaveCount(0);
});

test("nivå opp lagres, og ugyldig valg endrer ingenting", async ({ user, backend }) => {
  const p = await user("a@test.no");
  const id = await createCharacter(p, "Kari Nordmann");
  await p.getByRole("link", { name: "Nivå opp" }).click();
  await p.getByText("Kast d10").click();
  await p.locator("input[name=roll]").fill("11");
  p.once("dialog", (d) => d.accept());
  await p.getByRole("button", { name: "Gå opp til nivå 3" }).click();
  await expect(p.getByRole("heading", { name: "Nivå 3" })).toBeVisible();
  await p.locator("input[name=roll]").fill("7");
  await p.locator("input[name=sub]").first().check({ force: true });
  await p.getByRole("button", { name: "Gå opp til nivå 3" }).click();
  await expect(p.locator(".char-meta")).toContainText("nivå 3");
  await expect(p.locator("#save-state")).toHaveText("Lagret");
  const data = (await backend.db.query("select data from characters where id = $1", [id])).rows[0].data;
  expect(data.level).toBe(3);
  expect(data.hpRolls).toEqual({ 3: 7 });
  expect(data.subclass).toBeTruthy();
});
