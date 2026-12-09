// Felles oppsett for nettlesertestene: én testbackend per test, og en hjelper som lager
// en innlogget bruker i sin egen nettleserkontekst (spilleder og spillere deler backend og sanntid).
import { test as base, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { Backend } from "../backend.js";

const FAKE = readFileSync(new URL("../fake-supabase.js", import.meta.url), "utf8");
let pageSeq = 0;

export const test = base.extend({
  backend: async ({}, use) => { await use(await Backend.create()); },
  // user("gm@test") → en side i en egen kontekst, innlogget som en ny bruker.
  user: async ({ browser, backend }, use) => {
    const contexts = [];
    await use(async (email, { login = true } = {}) => {
      const context = await browser.newContext();
      contexts.push(context);
      await context.route("**/*", (route) => {
        const url = route.request().url();
        if (url.startsWith("https://cdn.jsdelivr.net/npm/@supabase/")) return route.fulfill({ contentType: "text/javascript", body: FAKE });
        if (url.startsWith("http://localhost:4173/")) return route.continue();
        return route.abort(); // ingen trafikk ut på nettet (fonter o.l.)
      });
      const page = await context.newPage();
      const pid = ++pageSeq;
      await page.exposeBinding("__supa", (_src, uid, req) => backend.request(uid, req));
      await page.exposeBinding("__supaAuth", (_src, kind, mail, pw) => (kind === "signUp" ? backend.signUp(mail, pw) : backend.signIn(mail, pw)));
      await page.exposeBinding("__supaSub", ({ page: p }, id, uid, spec) =>
        backend.subscribe(`${pid}:${id}`, uid, spec, (payload) => p.evaluate(([i, pl]) => window.__supaDeliver(i, pl), [id, payload])));
      await page.exposeBinding("__supaUnsub", (_src, id) => backend.unsubscribe(`${pid}:${id}`));
      page.on("pageerror", (err) => { throw err; });
      await page.goto("/");
      if (login) await signUp(page, email);
      return page;
    });
    for (const c of contexts) await c.close();
  },
});
export { expect };

export async function signUp(page, email, password = "hemmelig1") {
  await page.goto("/#/logginn");
  await page.getByLabel("E-post").fill(email);
  await page.getByLabel("Passord").fill(password);
  await page.getByRole("button", { name: "Lag konto" }).click();
  await expect(page.getByRole("button", { name: "Logg ut" })).toBeVisible();
}

// Lager en karakter gjennom veiviseren og returnerer id-en fra adressen.
export async function createCharacter(page, name) {
  await page.goto("/#/ny");
  await page.getByLabel("Navnet på karakteren").fill(name);
  await page.getByRole("button", { name: "Neste" }).click();
  await page.locator("label.choice").first().click();
  const size = page.locator("input[name=size]");
  if (await size.count() && !(await page.locator("input[name=size]:checked").count())) await size.first().check({ force: true });
  await page.getByRole("button", { name: "Neste" }).click();
  await page.locator("input[name=cls][value=Fighter]").check({ force: true });
  await page.getByRole("button", { name: "Neste" }).click();
  await page.locator("input[name=background]").first().check({ force: true });
  await page.getByRole("radio", { name: "+1 på alle tre" }).check({ force: true });
  await page.getByRole("button", { name: "Neste" }).click();
  const selects = page.locator("select[data-act=wiz-std]");
  const array = ["15", "14", "13", "12", "10", "8"];
  for (let i = 0; i < 6; i++) await selects.nth(i).selectOption(array[i]);
  await page.getByRole("button", { name: "Neste" }).click();
  for (let guard = 0; guard < 30; guard++) {
    const box = page.locator("input[data-act=wiz-skill]:not(:disabled):not(:checked)").first();
    if (await page.getByRole("button", { name: "Neste" }).isEnabled()) break;
    if (await box.count()) { await box.check({ timeout: 1000 }).catch(() => {}); continue; }
    const extra = page.locator("select[data-field=extraSkill], select[data-field=extraFeat]");
    for (let i = 0; i < await extra.count(); i++) if (!(await extra.nth(i).inputValue())) await extra.nth(i).selectOption({ index: 1 });
    const fs = page.locator("input[data-act=wiz-featskill]:not(:disabled):not(:checked)").first();
    if (await fs.count()) await fs.check({ timeout: 1000 }).catch(() => {});
  }
  await page.getByRole("button", { name: "Neste" }).click();
  await page.getByRole("button", { name: "Lagre karakteren" }).click();
  await expect(page.locator(".char-name")).toHaveText(name);
  return page.url().split("/k/")[1];
}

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
