// Spilleder-delen: kampanjer, mannskapsoversikt, avvik, økter og hemmelige notater.
// Alt som er hemmelig, ligger bare i databasen (gm_notes). Ingenting her er hemmelig i seg selv.
import * as cloud from "./cloud.js";
import { JANTE_CAUSES } from "./rules.js";
import { $, esc, sign, band, kr, maxHp, species } from "./calc.js";

let ctx = null;
let campaigns = [];
let crewId = null;
let crew = null;        // { campaign, members, chars, notes }
let crewError = "";
let lastResult = "";    // oppsummering etter en gruppehandling
let unwatch = () => {};
let refetchTimer = null;
let renderWaiting = false;
const noteTimers = new Map();

export function init(c) { ctx = c; }
export async function loadCampaigns() {
  try { campaigns = await cloud.myCampaigns(ctx.user().id); } catch { campaigns = []; }
}
export function reset() { campaigns = []; leave(); }
export function leave() {
  unwatch(); unwatch = () => {};
  crewId = null; crew = null; crewError = ""; lastResult = ""; renderWaiting = false;
  clearTimeout(refetchTimer);
  [...noteTimers.values()].forEach((t) => t.flush());
}
export const campaignName = (id) => campaigns.find((c) => c.id === id)?.name ?? "kampanjen";

const app = () => $("#app");
const typing = () => !!document.activeElement?.matches("#app input, #app textarea");
const needLogin = () => {
  app().innerHTML = `<section class="intro"><h1>Kampanjer</h1><p>Kampanjer krever en konto. <a href="#/logginn">Logg inn</a> først.</p></section>`;
};

// ---------- på arket: velg kampanje ----------
export function campaignPicker(ch) {
  if (!campaigns.length) return `<p class="hint campaign-pick"><a href="#/kampanjer">Bli med i en kampanje</a> for at spillederen skal se profilen.</p>`;
  const known = !ch.campaignId || campaigns.some((c) => c.id === ch.campaignId);
  return `<label class="campaign-pick"><span>Kampanje</span>
    <select data-act="campaign-attach">
      <option value="">Ingen</option>
      ${campaigns.map((c) => `<option value="${c.id}" ${c.id === ch.campaignId ? "selected" : ""}>${esc(c.name)}</option>`).join("")}
      ${known ? "" : `<option value="${esc(ch.campaignId)}" selected>En kampanje du ikke lenger er med i</option>`}
    </select></label>`;
}

// ---------- kampanjelista ----------
export function viewCampaigns() {
  ctx.setBand(null);
  if (!ctx.isCloud()) return needLogin();
  const mine = ctx.chars();
  app().innerHTML = `
    <section class="intro">
      <h1>Kampanjer</h1>
      <p>En kampanje samler mannskapet. Den som lager kampanjen, blir spilleder og får en kode å gi til spillerne.</p>
    </section>
    ${campaigns.length ? `<ul class="camps">${campaigns.map((c) => {
      const attached = mine.filter((ch) => ch.campaignId === c.id);
      return `<li class="camp">
        <div>
          <span class="camp-name">${esc(c.name)}</span>
          <span class="camp-meta">${c.role === "gm" ? "Du er spilleder." : "Du er spiller."}
            ${attached.length ? `Med fra deg: ${attached.map((ch) => esc(ch.name)).join(", ")}.` : c.role === "gm" ? "" : "Ingen av karakterene dine er med ennå. Velg kampanjen øverst på arket."}</span>
        </div>
        ${c.role === "gm" ? `<div class="camp-side">
          <span class="code-label">Kode</span> <strong class="code">${esc(c.invite_code)}</strong>
          <button class="btn small" data-act="gm-copy" data-code="${esc(c.invite_code)}">Kopier</button>
          <a class="btn primary small" href="#/kampanje/${c.id}">Mannskapet</a>
        </div>` : ""}
      </li>`;
    }).join("")}</ul>` : `<p class="empty">Du er ikke med i noen kampanje ennå.</p>`}
    <div class="cols camp-forms">
      <form class="panel" data-gm-form="join">
        <h2>Bli med i en kampanje</h2>
        <label class="field"><span>Koden fra spillederen</span><input name="code" required autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="16"></label>
        <label class="field"><span>Navnet ditt, slik spillederen ser det</span><input name="name" required maxlength="40" autocomplete="nickname"></label>
        <button class="btn primary" type="submit">Bli med</button>
      </form>
      <form class="panel" data-gm-form="create">
        <h2>Lag en kampanje</h2>
        <label class="field"><span>Navnet på kampanjen</span><input name="name" required maxlength="80" autocomplete="off"></label>
        <p class="hint">Du blir spilleder. Du får se profilene som spillerne knytter til kampanjen, og kan endre avviket deres.</p>
        <button class="btn primary" type="submit">Lag kampanjen</button>
      </form>
    </div>`;
}

// ---------- mannskapet ----------
let sheetId = null;     // karakteren spillederen ser hele arket til, eller null for mannskapslista
export function viewCrew(id, charId = null) {
  ctx.setBand(null);
  sheetId = charId;
  if (!ctx.isCloud()) return needLogin();
  if (crewId !== id) {
    leave(); crewId = id;
    // Sanntid dekker endringer i mannskapet, men ikke en karakter som forlater kampanjen
    // (da får ikke spillederen se raden lenger). Derfor også en ny henting hvert minutt og når fanen får fokus.
    const stop = cloud.watchCharacters(`campaign_id=eq.${id}`, () => scheduleRefetch());
    const poll = setInterval(() => { if (!document.hidden) scheduleRefetch(); }, 60_000);
    const onVisible = () => { if (!document.hidden) scheduleRefetch(); };
    document.addEventListener("visibilitychange", onVisible);
    unwatch = () => { stop(); clearInterval(poll); document.removeEventListener("visibilitychange", onVisible); };
    refetch();
  }
  renderCrew();
}
function scheduleRefetch() { clearTimeout(refetchTimer); refetchTimer = setTimeout(refetch, 250); }
async function refetch() {
  const id = crewId;
  try { const data = await cloud.fetchCrew(id); if (id !== crewId) return; crew = data; crewError = ""; }
  catch (err) { if (id !== crewId) return; crewError = err.message; }
  if (typing()) renderWaiting = true; else renderCrew();
}
const keepScroll = (fn) => { const y = window.scrollY; fn(); window.scrollTo(0, y); };

function playerName(ch) {
  if (ch.ownerId === ctx.user()?.id) return "deg";
  const m = crew.members.find((x) => x.user_id === ch.ownerId);
  return m?.display_name || ch.player || "ukjent spiller";
}
function hp(ch) {
  try { const max = maxHp(ch); return `${Math.max(0, max - (ch.hpDamage || 0))}/${max}${ch.tempHp ? ` <small>+${ch.tempHp}</small>` : ""}`; }
  catch { return "–"; }
}

function renderCrew() {
  if (!location.hash.startsWith(`#/kampanje/${crewId}`)) return;
  renderWaiting = false;
  const back = `<a class="back" href="#/kampanjer">Kampanjer</a>`;
  if (!crew) {
    app().innerHTML = `<section class="intro">${back}<p class="${crewError ? "" : "empty"}">${crewError ? esc(crewError) : "Henter mannskapet …"}</p></section>`;
    return;
  }
  const c = crew.campaign;
  if (!c || c.gm_id !== ctx.user().id) {
    app().innerHTML = `<section class="intro">${back}<h1>Mannskapet</h1><p>Fant ikke kampanjen, eller du er ikke spilleder i den.</p></section>`;
    return;
  }
  if (sheetId) return renderSheet(c);
  renderList(c);
}

// Hele arket til én karakter, bare til å lese. Oppdateres i sanntid som lista.
function renderSheet(c) {
  const ch = crew.chars.find((x) => x.id === sheetId);
  const toList = [`#/kampanje/${c.id}`, c.name];
  if (!ch) {
    app().innerHTML = `<section class="intro"><a class="back" href="${toList[0]}">${esc(c.name)}</a><p>Karakteren er ikke med i kampanjen lenger.</p></section>`;
    return;
  }
  let html;
  try { html = ctx.sheetHtml(ch, { ro: true, back: toList, intro: `<p class="hint gm-ro">Du ser arket som spilleder. Bare ${esc(playerName(ch))} kan endre det.</p>` }); }
  catch { html = `<section class="intro"><a class="back" href="${toList[0]}">${esc(c.name)}</a><p>Klarte ikke å vise arket. Profilen mangler noe.</p></section>`; }
  keepScroll(() => { app().innerHTML = html; });
}

function renderList(c) {
  const back = `<a class="back" href="#/kampanjer">Kampanjer</a>`;
  const chars = crew.chars.slice().sort((a, b) => (b.jante?.score ?? 0) - (a.jante?.score ?? 0) || a.name.localeCompare(b.name, "nb"));
  const players = crew.members.filter((m) => m.role === "player");
  const ready = cloud.gmReady();
  keepScroll(() => { app().innerHTML = `
    <section class="crew-head">
      ${back}
      <h1>${esc(c.name)}</h1>
      <p class="crew-sub">Kode <strong class="code">${esc(c.invite_code)}</strong>
        <button class="btn small" data-act="gm-copy" data-code="${esc(c.invite_code)}">Kopier</button>
        <span>${players.length} ${players.length === 1 ? "spiller" : "spillere"}, ${chars.length} ${chars.length === 1 ? "karakter" : "karakterer"}.</span></p>
      ${ready ? "" : `<p class="panel warn">Databasen mangler spilleder-oppsettet, så knappene under virker ikke ennå. Kjør <code>supabase/002_gm.sql</code> i Supabase.</p>`}
      ${crewError ? `<p class="panel warn">${esc(crewError)}</p>` : ""}
      <div class="group">
        <div class="group-act">
          <button class="btn primary" data-act="gm-end" ${chars.length && ready ? "" : "disabled"}>Avslutt økta</button>
          <span class="hint">For alle. Den som steg i avvik, får brev fra Skatteetaten: 10 kr × høyeste score i økta.</span>
        </div>
        <div class="group-act">
          <button class="btn" data-act="gm-all" ${chars.length && ready ? "" : "disabled"}>+1 avvik til alle</button>
          <label class="hint">Grunn i loggen <input id="gm-all-note" value="Steg uten grunn" maxlength="80"></label>
        </div>
      </div>
      ${lastResult ? `<div class="panel result" role="status">${lastResult}<button class="btn small" data-act="gm-dismiss">Lukk</button></div>` : ""}
    </section>

    ${chars.length ? `<div class="crew" role="table" aria-label="Mannskapet">
      <div class="crew-row crew-th" role="row">
        <span role="columnheader">Avvik</span><span role="columnheader">Karakter</span><span role="columnheader">Nivå</span>
        <span role="columnheader">HP</span><span role="columnheader">Penger</span><span role="columnheader">Status</span><span role="columnheader"><span class="sr">Endre avvik</span></span>
      </div>
      ${chars.map(crewRow).join("")}
    </div>` : `<p class="empty">Ingen karakterer ennå. Når spillerne har brukt koden, velger de kampanjen øverst på arket sitt.</p>`}

    <section class="block gm-camp-note">
      <h2>Notat for kampanjen</h2>
      <p class="hint">Bare du ser notatene på denne siden. De ligger i databasen, ikke i appen.</p>
      ${noteField("", "Notat for kampanjen")}
    </section>`; });
}

function crewRow(ch) {
  const score = ch.jante?.score ?? 0; const j = band(score);
  const letters = (ch.jante?.letters || []).filter((l) => !l.paid);
  const rose = (ch.jante?.sessionMax ?? 0) > (ch.jante?.sessionStart ?? 0);
  const label = esc(ch.name);
  return `<div class="crew-item" data-band="${j.band}">
    <div class="crew-row" role="row">
      <span class="crew-score roster-score" role="cell" aria-label="Avvik ${score}">${score}</span>
      <span class="crew-who" role="cell"><a href="#/kampanje/${crewId}/k/${ch.id}" aria-label="Se hele arket til ${label}"><strong>${label}</strong></a><small>${esc(playerName(ch))}, ${esc(species(ch.species)?.name ?? "")} ${esc(ch.cls ?? "")}</small></span>
      <span role="cell" data-l="Nivå">${ch.level ?? "–"}</span>
      <span role="cell" data-l="HP">${hp(ch)}</span>
      <span role="cell" data-l="Penger">${kr(ch.kr ?? 0)}${letters.length ? `<small>${letters.length} ubetalt${letters.length === 1 ? "" : "e"} brev</small>` : ""}</span>
      <span role="cell" class="crew-band" data-l="Status">${j.name}${rose ? `<small>Steg i økta, høyeste ${ch.jante.sessionMax}</small>` : ""}</span>
      <span role="cell" class="crew-actions">
        <button class="btn small" data-act="gm-delta" data-id="${ch.id}" data-delta="-1" aria-label="Senk avviket til ${label} med 1">−1</button>
        <button class="btn small" data-act="gm-delta" data-id="${ch.id}" data-delta="1" aria-label="Øk avviket til ${label} med 1">+1</button>
        <select data-act="gm-cause" data-id="${ch.id}" aria-label="Endre avviket til ${label} med en grunn"><option value="">Grunn …</option>${JANTE_CAUSES.map((c, i) => `<option value="${i}">${sign(c.delta)} ${esc(c.label)}</option>`).join("")}</select>
      </span>
    </div>
    <details class="crew-more" data-id="${ch.id}" ${openDetails.has(ch.id) ? "open" : ""}>
      <summary>Notat, egen grunn og logg</summary>
      <div class="cols">
        <div>${noteField(ch.id, `Notat om ${ch.name}`)}</div>
        <div>
          <div class="row custom-cause">
            <select id="cd-${ch.id}" aria-label="Endring">${[2, 1, -1, -2].map((d) => `<option value="${d}" ${d === 1 ? "selected" : ""}>${sign(d)}</option>`).join("")}</select>
            <input id="cn-${ch.id}" placeholder="Egen grunn, synlig for spilleren" maxlength="80" aria-label="Egen grunn for ${label}">
            <button class="btn small" data-act="gm-custom" data-id="${ch.id}">Før inn</button>
          </div>
          <ul class="log">${(ch.jante?.log || []).slice().reverse().slice(0, 8).map((e) => `<li><span>${new Date(e.t).toLocaleDateString("nb-NO")}</span> <strong>${e.delta ? sign(e.delta) : "·"}</strong> ${esc(e.note)}${e.gm ? ` <small>(spilleder)</small>` : ""}</li>`).join("")}</ul>
        </div>
      </div>
    </details>
  </div>`;
}
const openDetails = new Set();

function noteField(charId, label) {
  return `<label class="field note"><span class="sr">${esc(label)}</span>
    <textarea rows="${charId ? 5 : 7}" data-gm-note="${charId}" placeholder="${charId ? "Hva du vet som spilleren ikke vet." : "Tråder, hemmeligheter, hva som er på vei."}">${esc(crew.notes[charId] ?? "")}</textarea>
    <small class="note-state" data-note-state="${charId}" aria-live="polite"></small></label>`;
}

// ---------- handlinger ----------
async function run(btn, fn) {
  if (btn) btn.disabled = true;
  try { await fn(); } catch (err) { ctx.toast(err.message); }
  finally { if (btn) btn.disabled = false; }
}
async function adjust(btn, ids, delta, note) {
  await run(btn, async () => {
    const res = await cloud.gmAdjust(crewId, ids, delta, note);
    if (ids.length === 1) ctx.toast(`${res[0]?.name}: avvik ${res[0]?.score}.`);
    crew = await cloud.fetchCrew(crewId); renderCrew();
  });
}

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act^='gm-']"); if (!el) return;
  const act = el.dataset.act;
  if (act === "gm-copy") {
    (navigator.clipboard?.writeText(el.dataset.code) || Promise.reject())
      .then(() => ctx.toast("Koden er kopiert."), () => prompt("Kopier koden:", el.dataset.code));
  }
  else if (act === "gm-delta") adjust(el, [el.dataset.id], Number(el.dataset.delta), "Justert av spilleder");
  else if (act === "gm-custom") {
    const note = $(`#cn-${el.dataset.id}`).value.trim();
    if (!note) { ctx.toast("Skriv en grunn først."); $(`#cn-${el.dataset.id}`).focus(); return; }
    adjust(el, [el.dataset.id], Number($(`#cd-${el.dataset.id}`).value), note);
  }
  else if (act === "gm-all") {
    const note = $("#gm-all-note").value.trim() || "Steg uten grunn";
    if (!confirm(`Gi +1 avvik til alle ${crew.chars.length} i mannskapet? Det står «${note}» i loggen deres.`)) return;
    run(el, async () => {
      const res = await cloud.gmAdjust(crewId, crew.chars.map((c) => c.id), 1, note);
      lastResult = `<p><strong>+1 avvik til alle.</strong> ${res.map((r) => `${esc(r.name)} er nå på ${r.score}${r.delta ? "" : " (allerede på 10)"}`).join(", ")}.</p>`;
      crew = await cloud.fetchCrew(crewId); renderCrew();
    });
  }
  else if (act === "gm-end") {
    if (!confirm("Avslutte økta for hele mannskapet? Alle som steg i avvik, får brev fra Skatteetaten.")) return;
    run(el, async () => {
      const res = await cloud.gmEndSession(crewId);
      const sent = res.filter((r) => r.amount); const none = res.filter((r) => !r.amount);
      lastResult = `<p><strong>Økta er avsluttet.</strong></p>
        ${sent.length ? `<ul class="plain">${sent.map((r) => `<li>${esc(r.name)}: brev fra Skatteetaten på ${kr(r.amount)}</li>`).join("")}</ul>` : ""}
        ${none.length ? `<p>Ingen brev til ${none.map((r) => esc(r.name)).join(", ")}.</p>` : ""}`;
      ctx.toast(sent.length ? `Økta er over. ${sent.length} ${sent.length === 1 ? "brev" : "brev"} sendt.` : "Økta er over. Ingen brev denne gangen.");
      crew = await cloud.fetchCrew(crewId); renderCrew();
    });
  }
  else if (act === "gm-dismiss") { lastResult = ""; renderCrew(); }
});

document.addEventListener("change", (e) => {
  const el = e.target.closest("[data-act='gm-cause']"); if (!el || el.value === "") return;
  const c = JANTE_CAUSES[Number(el.value)];
  adjust(el, [el.dataset.id], c.delta, c.label);
});

document.addEventListener("toggle", (e) => {
  const d = e.target; if (!d.matches?.(".crew-more")) return;
  if (d.open) openDetails.add(d.dataset.id); else openDetails.delete(d.dataset.id);
}, true);

// Notater lagres av seg selv litt etter at du slutter å skrive.
document.addEventListener("input", (e) => {
  const el = e.target.closest("[data-gm-note]"); if (!el || !crew) return;
  const key = el.dataset.gmNote; const cid = crewId; const body = el.value;
  crew.notes[key] = body;
  const state = (s) => { const n = document.querySelector(`[data-note-state="${key}"]`); if (n) n.textContent = s; };
  state("Lagrer …");
  const prev = noteTimers.get(key); if (prev) clearTimeout(prev.h);
  const save = () => { noteTimers.delete(key); cloud.saveNote(cid, key, body).then(() => state("Lagret"), (err) => { state("Ikke lagret"); ctx.toast(`Klarte ikke å lagre notatet: ${err.message}`); }); };
  noteTimers.set(key, { h: setTimeout(save, 800), flush: () => { clearTimeout(noteTimers.get(key)?.h); save(); } });
});
document.addEventListener("focusout", () => {
  setTimeout(() => { if (renderWaiting && !typing()) renderCrew(); }, 0);
});

document.addEventListener("submit", async (e) => {
  const form = e.target.closest("[data-gm-form]"); if (!form) return;
  e.preventDefault();
  const f = new FormData(form); const btn = form.querySelector("button[type=submit]");
  await run(btn, async () => {
    if (form.dataset.gmForm === "create") {
      const c = await cloud.createCampaign(String(f.get("name")).trim());
      campaigns.unshift(c);
      ctx.toast(`Kampanjen er laget. Gi koden ${c.invite_code} til spillerne.`);
    } else {
      const cid = await cloud.joinCampaign(String(f.get("code")).trim(), String(f.get("name")).trim());
      await loadCampaigns();
      ctx.toast(`Du er med i ${campaignName(cid)}. Velg kampanjen øverst på arket til karakteren din.`);
    }
    viewCampaigns();
  });
});
