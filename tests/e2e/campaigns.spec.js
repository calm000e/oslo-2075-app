import { test, expect, campaign, joinWith } from "./fixtures.js";

const accept = (page) => page.once("dialog", (d) => d.accept());

test("spilleder endrer navn, lager ny kode og fjerner en spiller", async ({ user, backend }) => {
  const { gm, code, campaignId } = await campaign(user);
  const a = await joinWith(user, "a@test.no", code, "Ada", "Kari Nordmann");
  await gm.getByText("Innstillinger for kampanjen").click();

  await gm.locator(".camp-rename input").fill("Tøyen");
  await gm.getByRole("button", { name: "Lagre navnet" }).click();
  await expect(gm.locator("h1")).toHaveText("Tøyen");

  accept(gm);
  await gm.getByRole("button", { name: "Lag ny kode" }).click();
  await expect(gm.locator("#toast")).toContainText("Ny kode");
  const newCode = (await gm.locator(".crew-sub .code").textContent()).trim();
  expect(newCode).not.toBe(code);

  await expect(gm.locator(".members li")).toContainText("Ada");
  accept(gm);
  await gm.getByRole("button", { name: "Fjern" }).click();
  await expect(gm.locator(".members li")).toHaveCount(0);
  await expect(gm.locator(".crew-item")).toHaveCount(0);
  // Karakteren er fortsatt hos spilleren, men ikke med i kampanjen.
  await expect.poll(async () => (await backend.db.query("select campaign_id from characters where id = $1", [a.id])).rows[0].campaign_id).toBeNull();
  await expect(a.page.getByLabel("Kampanje")).toHaveValue("");
  expect(campaignId).toBeTruthy();
});

test("spiller endrer navnet sitt og går ut av kampanjen", async ({ user }) => {
  const { gm, code, campaignId } = await campaign(user);
  const a = await joinWith(user, "a@test.no", code, "Ada", "Kari Nordmann");
  await a.page.goto(`/#/kampanje/${campaignId}`);
  await a.page.getByText("Deg i kampanjen").click();
  await a.page.getByLabel("Navnet ditt, slik spillederen ser det").fill("Ada L.");
  await a.page.getByRole("button", { name: "Lagre navnet" }).click();
  await expect(a.page.locator("#toast")).toHaveText("Navnet ditt er endret.");
  await gm.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(gm.locator(".crew-who")).toContainText("Ada L.");

  accept(a.page);
  await a.page.getByRole("button", { name: /Gå ut av/ }).click();
  await expect(a.page).toHaveURL(/#\/kampanjer$/);
  await expect(a.page.locator(".camp")).toHaveCount(0);
  // Spillederen ser ikke raden lenger, så sanntid sier ikke fra; lista hentes på nytt når fanen får fokus.
  await gm.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(gm.locator(".crew-item")).toHaveCount(0);
});

test("spilleder sletter kampanjen; karakterene blir værende", async ({ user }) => {
  const { gm, code } = await campaign(user);
  const a = await joinWith(user, "a@test.no", code, "Ada", "Kari Nordmann");
  await gm.getByText("Innstillinger for kampanjen").click();
  accept(gm);
  await gm.getByRole("button", { name: "Slett Grünerløkka" }).click();
  await expect(gm).toHaveURL(/#\/kampanjer$/);
  await expect(gm.locator(".camp")).toHaveCount(0);
  await expect(a.page.getByLabel("Kampanje")).toHaveValue("");
  await a.page.goto("/#/");
  await expect(a.page.locator(".roster-item")).toHaveCount(1);
});
