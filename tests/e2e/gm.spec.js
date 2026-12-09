import { test, expect, createCharacter } from "./fixtures.js";

// Lager en kampanje som spilleder og returnerer { gm, code, campaignId }.
export async function campaign(user, name = "Grünerløkka") {
  const gm = await user("gm@test.no");
  await gm.goto("/#/kampanjer");
  await gm.getByLabel("Navnet på kampanjen").fill(name);
  await gm.getByRole("button", { name: "Lag kampanjen" }).click();
  const code = (await gm.locator(".camp .code").first().textContent()).trim();
  await gm.getByRole("link", { name: "Mannskapet" }).click();
  const campaignId = gm.url().split("/kampanje/")[1];
  return { gm, code, campaignId };
}

export async function joinWith(user, email, code, playerName, charName) {
  const p = await user(email);
  await p.goto("/#/kampanjer");
  await p.getByLabel("Koden fra spillederen").fill(code);
  await p.getByLabel("Navnet ditt, slik spillederen ser det").fill(playerName);
  await p.getByRole("button", { name: "Bli med" }).click();
  await expect(p.locator(".camp-name")).toHaveCount(1);
  const id = await createCharacter(p, charName);
  await p.getByLabel("Kampanje").selectOption({ index: 1 });
  await expect(p.locator("#save-state")).toHaveText("Lagret");
  return { page: p, id };
}

test("spilleder ser mannskapet og endrer avvik, spilleren ser det live", async ({ user }) => {
  const { gm, code } = await campaign(user);
  const a = await joinWith(user, "a@test.no", code, "Ada", "Kari Nordmann");
  const b = await joinWith(user, "b@test.no", code, "Bo", "Ola Nordmann");

  await expect(gm.locator(".crew-item")).toHaveCount(2);
  await expect(gm.locator(".crew-who", { hasText: "Kari Nordmann" })).toContainText("Ada");

  const kari = gm.locator(".crew-item", { hasText: "Kari Nordmann" });
  const before = Number(await kari.locator(".crew-score").textContent());
  await kari.getByRole("button", { name: /Øk avviket/ }).click();
  await expect(kari.locator(".crew-score")).toHaveText(String(before + 1));

  // Spilleren ser endringen uten å laste siden på nytt.
  await expect(a.page.locator(".jante-num")).toContainText(String(before + 1));
  await expect(a.page.locator("#toast")).toContainText("Fra spillederen");
  // Den andre spilleren er ikke rørt.
  await expect(b.page.locator(".jante-num")).toContainText(String(before));
});

test("avslutt økta gir brev til den som steg", async ({ user }) => {
  const { gm, code } = await campaign(user);
  const a = await joinWith(user, "a@test.no", code, "Ada", "Kari Nordmann");
  await joinWith(user, "b@test.no", code, "Bo", "Ola Nordmann");
  const kari = gm.locator(".crew-item", { hasText: "Kari Nordmann" });
  await kari.getByRole("button", { name: /Øk avviket/ }).click();
  await expect(kari.locator(".crew-band")).toContainText("Steg i økta");
  gm.once("dialog", (d) => d.accept());
  await gm.getByRole("button", { name: "Avslutt økta" }).click();
  await expect(gm.locator(".panel.result")).toContainText("Kari Nordmann: brev fra Skatteetaten");
  await expect(gm.locator(".panel.result")).toContainText("Ingen brev til Ola Nordmann");
  await expect(a.page.locator(".letter")).toHaveCount(1);
});

test("spilleren kan ikke se andres karakterer eller spilleder-notater", async ({ user, backend }) => {
  const { gm, code, campaignId } = await campaign(user);
  const a = await joinWith(user, "a@test.no", code, "Ada", "Kari Nordmann");
  const b = await joinWith(user, "b@test.no", code, "Bo", "Ola Nordmann");
  await gm.locator("textarea[data-gm-note='']").fill("Mathias planlegger noe.");
  await expect(gm.locator("[data-note-state='']")).toHaveText("Lagret");

  const uid = await b.page.evaluate(() => JSON.parse(localStorage.getItem("fake-supabase-session")).user.id);
  const chars = await backend.request(uid, { table: "characters", action: "select", select: "id", filters: [] });
  expect(chars.data.map((r) => r.id)).toEqual([b.id]);
  const notes = await backend.request(uid, { table: "gm_notes", action: "select", select: "body", filters: [["eq", "campaign_id", campaignId]] });
  expect(notes.data).toEqual([]);
  expect(a.id).not.toBe(b.id);
});
