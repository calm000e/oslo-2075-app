import { test, expect, campaign, joinWith } from "./fixtures.js";

test("spillederen skriver et dokument og deler det med én spiller, så med alle", async ({ user }) => {
  const { gm, code, campaignId } = await campaign(user);
  const a = await joinWith(user, "a@test.no", code, "Ada", "Kari Nordmann");
  const b = await joinWith(user, "b@test.no", code, "Bo", "Ola Nordmann");
  await b.page.goto("/#/kampanjer");
  await b.page.getByRole("link", { name: "Dokumenter" }).click();
  await expect(b.page.locator(".empty")).toHaveText("Spillederen har ikke delt noe ennå.");

  await gm.getByLabel("Tittel").fill("Brev fra Fondet");
  await gm.getByLabel("Tekst").fill("Du er innkalt.\n**Møt opp** kl. 08.");
  await gm.getByRole("button", { name: "Lagre som låst" }).click();
  const item = gm.locator(".handout", { hasText: "Brev fra Fondet" });
  await expect(item).toContainText("Låst. Bare du ser det.");

  // Ada står på arket sitt og får beskjed med en gang dokumentet deles med henne.
  await item.getByLabel("Hvem ser Brev fra Fondet").selectOption({ label: "Bare Ada" });
  await expect(item).toContainText("Delt med Ada");
  await expect(a.page.locator("#toast")).toContainText("Nytt dokument fra spillederen: Brev fra Fondet");
  await a.page.goto(`/#/kampanje/${campaignId}`);
  await expect(a.page.locator(".handout-doc h2")).toHaveText("Brev fra Fondet");
  await expect(a.page.locator(".handout-doc strong")).toHaveText("Møt opp");
  await expect(b.page.locator(".handout-doc")).toHaveCount(0);

  await item.getByLabel("Hvem ser Brev fra Fondet").selectOption({ label: "Hele mannskapet" });
  await expect(b.page.locator(".handout-doc h2")).toHaveText("Brev fra Fondet");

  // Rediger: spillerne ser den nye teksten.
  await item.getByRole("button", { name: "Rediger" }).click();
  await gm.getByLabel("Tekst").fill("Innkallingen er trukket tilbake.");
  await gm.getByRole("button", { name: "Lagre endringene" }).click();
  await expect(b.page.locator(".handout-doc .pre")).toHaveText("Innkallingen er trukket tilbake.");

  // Lås igjen: forsvinner når spilleren laster på nytt (sanntid sier ikke fra om rader man mister tilgang til).
  await item.getByLabel("Hvem ser Brev fra Fondet").selectOption({ label: "Låst" });
  await expect(item).toContainText("Låst.");
  await b.page.reload();
  await expect(b.page.locator(".handout-doc")).toHaveCount(0);
});

test("uten 004_handouts.sql får spillederen beskjed om hva som mangler", async ({ user, backend }) => {
  await backend.db.exec("drop table public.handouts");
  const { gm } = await campaign(user);
  await expect(gm.locator(".handouts .warn")).toContainText("Kjør supabase/004_handouts.sql");
  await expect(gm.getByRole("button", { name: "Avslutt økta" })).toBeVisible();
});
