import { VAULT } from "./vault-data.js";
import * as cloud from "./cloud.js";
import * as gm from "./gm.js";
import {
  ABILITIES, SKILLS, CLASSES, SPECIES, JANTE_CAUSES,
  ASI_LEVELS, SUBCLASS_LEVEL, START_LEVEL, STANDARD_ARRAY, SRD_URL,
} from "./rules.js";
import {
  $, esc, md, mod, sign, pb, uid, cls, species, bg, feat, band, kr,
  abilityScores, allFeats, proficientSkills, maxHp,
} from "./calc.js";

// ---------- lagring ----------
// To moduser: "local" (bare denne nettleseren) og "cloud" (innlogget, lagret i Supabase).
const KEY = "oslo2075.karakterer";
let mode = "local";
let user = null;
let cloudChars = [];
let memoryStore = [];
function readLocal() {
  try { const raw = localStorage.getItem(KEY); return raw ? JSON.parse(raw) : []; }
  catch { return memoryStore; }
}
function writeLocal(list) {
  memoryStore = list;
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* privat modus: bare i minnet */ }
}
function loadAll() { return mode === "cloud" ? cloudChars : readLocal(); }
function saveAll(list) { if (mode === "cloud") cloudChars = list; else writeLocal(list); }
const getChar = (id) => loadAll().find((c) => c.id === id);
const WEEK = 7 * 24 * 3600 * 1000;
const pending = new Map(); // id → ventende lagring (venter 600 ms på flere endringer)
const saving = new Map();  // id → lagring som er på vei, så to lagringer av samme karakter aldri krysser hverandre
function putChar(ch) {
  const list = loadAll();
  const i = list.findIndex((c) => c.id === ch.id);
  ch.updated = Date.now();
  if (i >= 0) list[i] = ch; else list.unshift(ch);
  saveAll(list);
  if (mode === "cloud") {
    clearTimeout(pending.get(ch.id));
    setSaveState("lagrer");
    pending.set(ch.id, setTimeout(() => { pending.delete(ch.id); flush(ch.id); }, 600));
  }
}
// Endringer som ikke er bekreftet av serveren ennå, per karakter. Hver endring er en funksjon som
// endrer karakteren. Blir lagringen avvist fordi noen andre (som spillederen) har endret profilen
// i mellomtiden, henter vi den nyeste versjonen og gjør de samme endringene på nytt oppå den.
const unsaved = new Map();
function flush(id) {
  const run = async () => {
    for (let attempt = 0; ; attempt++) {
      const ch = getChar(id); if (!ch || mode !== "cloud") return;
      const n = unsaved.get(id)?.length ?? 0;
      try { await cloud.saveCharacter(ch); unsaved.get(id)?.splice(0, n); return; }
      catch (err) { if (!(err instanceof cloud.Conflict) || attempt >= 2) throw err; await rebase(id); }
    }
  };
  const done = () => { if (saving.get(id) === p) saving.delete(id); };
  const p = (saving.get(id) || Promise.resolve()).then(run)
    .then(() => { done(); if (!pending.size && !saving.size) setSaveState("lagret"); })
    .catch(async (err) => {
      done();
      if (err instanceof cloud.Conflict) {
        unsaved.delete(id);
        await reloadChar(id);
        setSaveState(pending.size || saving.size ? "lagrer" : "lagret");
        toast("Profilen ble endret flere ganger samtidig. Du ser nå den nyeste versjonen. Sjekk at den siste endringen din kom med.");
      } else { setSaveState("feil"); toast(`Klarte ikke å lagre: ${err.message}`); }
    });
  saving.set(id, p);
}
// Hent den nyeste versjonen og legg de ulagrede endringene oppå. Alt etter await skjer i ett jafs,
// så en endring som kommer mens vi henter, også blir med.
async function rebase(id) {
  const before = getChar(id);
  const fresh = await cloud.fetchCharacter(id);
  if (!fresh) throw new Error("Profilen finnes ikke lenger på serveren.");
  const last = fresh.jante?.log?.at(-1);
  const gmNews = last?.gm && !before?.jante?.log?.some((e) => e.t === last.t && e.note === last.note);
  unsaved.set(id, (unsaved.get(id) || []).filter((op) => op(fresh) !== false));
  fresh.updated = Date.now();
  replaceLocal(fresh, id);
  if (gmNews && currentId() === id) toast(`Fra spillederen: ${last.note}`);
}
// Hent én karakter på nytt fra serveren og vis den.
async function reloadChar(id) {
  try { replaceLocal(await cloud.fetchCharacter(id), id); }
  catch (err) { toast(`Klarte ikke å hente profilen: ${err.message}`); }
}
function replaceLocal(fresh, id) {
  const i = cloudChars.findIndex((c) => c.id === id);
  if (!fresh) { if (i >= 0) cloudChars.splice(i, 1); }
  else if (i >= 0) cloudChars[i] = fresh; else cloudChars.unshift(fresh);
  if (!typing()) route(false);
}
const typing = () => !!document.activeElement?.matches("#app input:not([type=checkbox]):not([type=radio]), #app textarea");
// Sanntid: når spillederen (eller en annen enhet) endrer en av karakterene dine, oppdateres arket.
function onRemoteChange(type, row, old) {
  const id = row?.id ?? old?.id; if (!id) return;
  if (pending.has(id) || saving.has(id)) return; // vår egen lagring er på vei; versjonssjekken tar en eventuell konflikt
  if (type === "DELETE") { if (getChar(id)) replaceLocal(null, id); return; }
  if (cloud.knownRev(id) >= row.rev) return;
  cloud.noteRev(id, row.rev);
  const before = getChar(id);
  const fresh = { ...row.data, id, campaignId: row.campaign_id };
  const last = fresh.jante?.log?.at(-1);
  // Ligger det endringer her som ikke kom fram (for eksempel fordi nettet var borte), legges de oppå og lagres på nytt.
  const ops = (unsaved.get(id) || []).filter((op) => op(fresh) !== false);
  unsaved.set(id, ops);
  replaceLocal(fresh, id);
  if (ops.length) putChar(fresh);
  if (before && last?.gm && last.t !== before.jante?.log?.at(-1)?.t && currentId() === id) toast(`Fra spillederen: ${last.note}`);
}
let unwatchOwn = () => {};
function removeChar(id) {
  unsaved.delete(id);
  saveAll(loadAll().filter((c) => c.id !== id));
  if (mode === "cloud") cloud.deleteCharacter(id).catch((err) => toast(`Klarte ikke å slette: ${err.message}`));
}
function setSaveState(s) {
  const el = $("#save-state"); if (!el) return;
  el.textContent = { lagrer: "Lagrer …", lagret: "Lagret", feil: "Ikke lagret" }[s] || "";
  el.dataset.state = s;
}
function renderAccount() {
  const el = $("#account"); if (!el) return;
  el.innerHTML = mode === "cloud"
    ? `<span id="save-state" aria-live="polite"></span><a class="btn small" href="#/kampanjer">Kampanjer</a><span class="who">${esc(user.email)}</span><button class="btn small" data-act="logout">Logg ut</button>`
    : cloudReady ? `<a class="btn small" href="#/logginn">Logg inn</a>` : "";
}
let cloudReady = false;

function encodeShare(ch) {
  const bytes = new TextEncoder().encode(JSON.stringify(ch));
  let bin = ""; bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function decodeShare(s) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
}

// ---------- utregninger ----------
function subclassInfo(ch) {
  if (!ch.subclass) return null;
  const oslo = VAULT.oslo_subclasses[ch.cls];
  if (ch.subclass === oslo?.name) return { name: oslo.name, src: "Oslo", oslo };
  if (ch.subclass === cls(ch.cls).srd) return { name: ch.subclass, src: "SRD" };
  return { name: ch.subclass, src: "PHB" };
}

// ---------- ny karakter ----------
function blankDraft() {
  return {
    step: 0, name: "", player: "", species: "", size: "", cls: "", background: "",
    method: "standard", standard: { STR: null, DEX: null, CON: null, INT: null, WIS: null, CHA: null },
    manual: { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 },
    bonusMode: "21", plus2: "", plus1: "", classSkills: [], extraSkill: "", extraFeat: "",
    featSkills: [], gear: "pakke", visible: null,
  };
}
let draft = blankDraft();
const STEPS = ["Hvem", "Art", "Klasse", "Bakgrunn", "Evneverdier", "Ferdigheter", "Ferdig"];

function draftBase() {
  return draft.method === "standard" ? { ...draft.standard } : { ...draft.manual };
}
function draftBgBonus() {
  const b = bg(draft.background); if (!b) return {};
  if (draft.bonusMode === "111") return Object.fromEntries(b.abilities.map((a) => [a, 1]));
  const o = {};
  if (draft.plus2) o[draft.plus2] = 2;
  if (draft.plus1 && draft.plus1 !== draft.plus2) o[draft.plus1] = (o[draft.plus1] || 0) + 1;
  return o;
}
function stepValid(step) {
  const d = draft;
  switch (step) {
    case 0: return d.name.trim().length > 0;
    case 1: return !!d.species && !!d.size;
    case 2: return !!d.cls;
    case 3: return !!d.background && (d.bonusMode === "111" || (d.plus2 && d.plus1 && d.plus2 !== d.plus1));
    case 4: return d.method === "manual" ? Object.values(d.manual).every((v) => v >= 3 && v <= 18) : Object.values(d.standard).every((v) => v !== null);
    case 5: {
      const c = cls(d.cls); const sp = species(d.species);
      const featNeed = (bg(d.background)?.feat === "Skilled" ? 3 : 0) + (d.extraFeat === "Skilled" ? 3 : 0);
      return d.classSkills.length === c.pick && (!sp.extraSkill || !!d.extraSkill) && (!sp.extraFeat || !!d.extraFeat) && d.featSkills.length === featNeed;
    }
    default: return true;
  }
}
function finishDraft() {
  const d = draft; const b = bg(d.background); const sp = species(d.species);
  const startScore = (d.visible ?? sp.visible) ? 4 : 3;
  const ch = {
    id: uid(), version: 1, created: Date.now(), name: d.name.trim(), player: d.player.trim(),
    species: d.species, size: d.size, cls: d.cls, background: d.background,
    level: START_LEVEL, subclass: "", base: draftBase(), bgBonus: draftBgBonus(), asi: [], asiNotes: [],
    classSkills: d.classSkills, extraSkill: d.extraSkill, extraFeat: d.extraFeat, featSkills: d.featSkills,
    hpRolls: {}, hpDamage: 0, tempHp: 0, ac: 10, kr: d.gear === "pakke" ? b.kr : 50,
    inventory: d.gear === "pakke" ? [{ name: "Startutstyr: " + b.equipment.replace(/, \d+ kr$/, ""), qty: 1, note: "" }] : [],
    jante: { score: startScore, sessionStart: startScore, sessionMax: startScore, log: [{ t: Date.now(), delta: 0, note: `Startscore ${startScore}` }], letters: [] },
    notes: "", spells: "", visible: d.visible ?? sp.visible,
  };
  ch.inventory.unshift({ name: "Lommeterminal", qty: 1, note: "Fra Fondet. Alt blir logget." });
  putChar(ch);
  draft = blankDraft();
  location.hash = `#/k/${ch.id}`;
}

// ---------- visninger ----------
const app = () => $("#app");
function setBand(score) { document.body.dataset.band = score === null ? "" : band(score).band; }

function viewList() {
  setBand(null);
  const list = loadAll();
  app().innerHTML = `
    <section class="intro">
      <h1>Innbyggerprofiler</h1>
      <p>${mode === "cloud" ? "Karakterene dine til Oslo 2075. De er lagret på kontoen din, og følger deg til alle enheter." : `Karakterene dine til Oslo 2075. De lagres i denne nettleseren. ${cloudReady ? `<a href="#/logginn">Logg inn</a> for å ha dem på alle enhetene dine.` : "Eksporter dem hvis du bytter maskin."}`}</p>
      <div class="row">
        <a class="btn primary" href="#/ny">Lag ny karakter</a>
        <label class="btn">Importer fil<input type="file" accept="application/json,.json" data-act="import" hidden></label>
      </div>
    </section>
    ${mode === "cloud" && readLocal().length ? `<div class="panel migrate">
      <p>Det ligger ${readLocal().length} ${readLocal().length === 1 ? "profil" : "profiler"} i denne nettleseren som ikke er på kontoen din.</p>
      <button class="btn primary" data-act="migrate">Flytt til kontoen</button></div>` : ""}
    ${list.length ? `<ul class="roster">${list.map((c) => {
      const j = band(c.jante.score);
      return `<li class="roster-item" data-band="${j.band}">
        <a href="#/k/${c.id}">
          <span class="roster-score">${c.jante.score}</span>
          <span class="roster-name">${esc(c.name)}</span>
          <span class="roster-meta">${esc(species(c.species)?.name)}, ${esc(c.cls)} nivå ${c.level}${c.player ? `, spilles av ${esc(c.player)}` : ""}</span>
          <span class="roster-status">${j.name}</span>
        </a></li>`;
    }).join("")}</ul>` : `<p class="empty">Ingen profiler ennå. Lag den første, så havner den her.</p>`}`;
}

function wizardNav() {
  return `<ol class="steps">${STEPS.map((s, i) => `<li class="${i === draft.step ? "on" : i < draft.step ? "done" : ""}">${s}</li>`).join("")}</ol>`;
}
function wizardButtons() {
  const last = draft.step === STEPS.length - 1;
  return `<div class="row wiz-buttons">
    ${draft.step > 0 ? `<button class="btn" data-act="wiz-back">Tilbake</button>` : `<a class="btn" href="#/">Avbryt</a>`}
    ${last ? `<button class="btn primary" data-act="wiz-finish">Lagre karakteren</button>`
      : `<button class="btn primary" data-act="wiz-next" ${stepValid(draft.step) ? "" : "disabled"}>Neste</button>`}
  </div>`;
}
function choiceCards(name, options, current) {
  return `<div class="choices">${options.map((o) => `
    <label class="choice ${current === o.value ? "on" : ""}">
      <input type="radio" name="${name}" value="${esc(o.value)}" ${current === o.value ? "checked" : ""} data-act="wiz-set" data-field="${name}">
      <span class="choice-title">${esc(o.title)}</span>
      ${o.sub ? `<span class="choice-sub">${md(o.sub)}</span>` : ""}
    </label>`).join("")}</div>`;
}

function viewWizard() {
  setBand(null);
  const d = draft; let body = "";
  if (d.step === 0) {
    body = `<h2>Hvem er du?</h2>
      <label class="field"><span>Navnet på karakteren</span><input data-act="wiz-text" data-field="name" value="${esc(d.name)}" autocomplete="off"></label>
      <label class="field"><span>Spilleren (valgfritt)</span><input data-act="wiz-text" data-field="player" value="${esc(d.player)}" autocomplete="off"></label>
      <p class="hint">Alle starter på nivå ${START_LEVEL} i Oslo 2075.</p>`;
  } else if (d.step === 1) {
    body = `<h2>Art</h2><p class="hint">I Oslo 2075 er alle mennesker. Forskjellene kommer fra genredigering, proteser og arbeidsprogrammer.</p>
      ${choiceCards("species", SPECIES.map((s) => ({ value: s.id, title: s.name, sub: (VAULT.species_flavor[s.id] || VAULT.species_flavor[s.name] || "") + (s.visible ? " **Synlig modifisert: starter på avvik 4.**" : "") })), d.species)}
      ${d.species ? `<h3>Størrelse</h3>${choiceCards("size", species(d.species).sizes.map((z) => ({ value: z, title: z })), d.size)}` : ""}`;
  } else if (d.step === 2) {
    body = `<h2>Klasse</h2>
      ${choiceCards("cls", CLASSES.map((c) => ({ value: c.id, title: c.id, sub: `d${c.die} Hit Die. Saving throws: ${c.saves.join(", ")}. Oslo-underklasse: ${VAULT.oslo_subclasses[c.id]?.name}.` })), d.cls)}
      <p class="hint">Underklassen velges på nivå ${SUBCLASS_LEVEL}. Klassefunksjonene står i <a href="${SRD_URL}" target="_blank" rel="noopener">SRD 5.2</a>.</p>`;
  } else if (d.step === 3) {
    const b = bg(d.background);
    body = `<h2>Bakgrunn</h2>
      ${choiceCards("background", VAULT.backgrounds.map((x) => ({ value: x.id, title: x.name, sub: `${x.desc}. ${x.abilities.join(", ")}. ${x.feat}. ${x.skills.join(", ")}.` })), d.background)}
      ${b ? `<div class="panel">
        <h3>${esc(b.name)}</h3>
        <p><strong>Forbindelse:</strong> ${esc(b.connection)}</p>
        <p><strong>Origin-feat:</strong> ${esc(b.feat)}. ${md(feat(b.feat)?.desc || "")}</p>
        <p><strong>Verktøy:</strong> ${esc(b.tool)}</p>
        <h3>Øk evneverdiene</h3>
        ${choiceCards("bonusMode", [{ value: "21", title: "+2 og +1" }, { value: "111", title: "+1 på alle tre" }], d.bonusMode)}
        ${d.bonusMode === "21" ? `<div class="row">
          <label class="field"><span>+2 til</span><select data-act="wiz-set" data-field="plus2"><option value="">Velg</option>${b.abilities.map((a) => `<option ${d.plus2 === a ? "selected" : ""}>${a}</option>`).join("")}</select></label>
          <label class="field"><span>+1 til</span><select data-act="wiz-set" data-field="plus1"><option value="">Velg</option>${b.abilities.filter((a) => a !== d.plus2).map((a) => `<option ${d.plus1 === a ? "selected" : ""}>${a}</option>`).join("")}</select></label>
        </div>` : ""}
        <h3>Startutstyr</h3>
        ${choiceCards("gear", [{ value: "pakke", title: "Pakken", sub: b.equipment }, { value: "penger", title: "50 kr i kontanter" }], d.gear)}
      </div>` : ""}`;
  } else if (d.step === 4) {
    const used = Object.values(d.standard).filter((v) => v !== null);
    const bonus = draftBgBonus();
    body = `<h2>Evneverdier</h2>
      ${choiceCards("method", [{ value: "standard", title: "Standardsett", sub: STANDARD_ARRAY.join(", ") }, { value: "manual", title: "Egne tall", sub: "For terningkast eller point buy" }], d.method)}
      <div class="abilities-grid">${ABILITIES.map((a) => {
        const base = d.method === "standard" ? d.standard[a.id] : d.manual[a.id];
        const total = base === null ? null : base + (bonus[a.id] || 0);
        const input = d.method === "standard"
          ? `<select data-act="wiz-std" data-ab="${a.id}" aria-label="${a.name}"><option value="">–</option>${STANDARD_ARRAY.map((v) => {
              const taken = used.includes(v) && d.standard[a.id] !== v;
              return `<option value="${v}" ${d.standard[a.id] === v ? "selected" : ""} ${taken ? "disabled" : ""}>${v}</option>`; }).join("")}</select>`
          : `<input type="number" min="3" max="18" value="${d.manual[a.id]}" data-act="wiz-man" data-ab="${a.id}">`;
        return `<div class="ab"><span class="ab-name">${a.name}</span>${input}
          <span class="ab-total">${total === null ? "–" : `${total} (${sign(mod(total))})`}${bonus[a.id] ? `<small> med +${bonus[a.id]} fra bakgrunnen</small>` : ""}</span></div>`;
      }).join("")}</div>`;
  } else if (d.step === 5) {
    const c = cls(d.cls); const b = bg(d.background); const sp = species(d.species);
    const fromBg = new Set(b.skills);
    const featNeed = (b.feat === "Skilled" ? 3 : 0) + (d.extraFeat === "Skilled" ? 3 : 0);
    body = `<h2>Ferdigheter</h2>
      <p class="hint">Fra bakgrunnen har du allerede ${b.skills.join(" og ")}.</p>
      <h3>Velg ${c.pick} fra ${c.id}-lista (${d.classSkills.length} valgt)</h3>
      <div class="checks">${c.skills.map((s) => `<label class="check ${fromBg.has(s) ? "off" : ""}">
        <input type="checkbox" data-act="wiz-skill" value="${s}" ${d.classSkills.includes(s) ? "checked" : ""} ${fromBg.has(s) || (!d.classSkills.includes(s) && d.classSkills.length >= c.pick) ? "disabled" : ""}> ${s}</label>`).join("")}</div>
      ${sp.extraSkill ? `<h3>Skillful: én ferdighet til</h3><select data-act="wiz-set" data-field="extraSkill"><option value="">Velg</option>${SKILLS.filter((s) => !fromBg.has(s.name) && !d.classSkills.includes(s.name)).map((s) => `<option ${d.extraSkill === s.name ? "selected" : ""}>${s.name}</option>`).join("")}</select>` : ""}
      ${sp.extraFeat ? `<h3>Versatile: én origin-feat til</h3><select data-act="wiz-set" data-field="extraFeat"><option value="">Velg</option>${VAULT.feats.map((f) => `<option ${d.extraFeat === f.name ? "selected" : ""}>${f.name}</option>`).join("")}</select>` : ""}
      ${featNeed ? `<h3>Skilled: velg ${featNeed} ferdigheter (${d.featSkills.length} valgt)</h3>
        <div class="checks">${SKILLS.map((s) => s.name).filter((s) => !fromBg.has(s) && !d.classSkills.includes(s) && s !== d.extraSkill).map((s) => `<label class="check">
        <input type="checkbox" data-act="wiz-featskill" value="${s}" ${d.featSkills.includes(s) ? "checked" : ""} ${!d.featSkills.includes(s) && d.featSkills.length >= featNeed ? "disabled" : ""}> ${s}</label>`).join("")}</div>` : ""}`;
  } else {
    const sp = species(d.species); const vis = d.visible ?? sp.visible;
    body = `<h2>Ferdig</h2>
      <p><strong>${esc(d.name)}</strong>: ${esc(sp.name)}, ${esc(d.cls)}, ${esc(d.background)}. Nivå ${START_LEVEL}.</p>
      <label class="check"><input type="checkbox" data-act="wiz-visible" ${vis ? "checked" : ""}> Synlig modifisert (starter på avvik 4 i stedet for 3)</label>
      <p class="hint">Startscoren din er ${vis ? 4 : 3}. Scoren har sklidd hele den siste uka, og du vet ikke hvorfor.</p>`;
  }
  app().innerHTML = `<section class="wizard"><a class="back" href="#/">Profiler</a>${wizardNav()}<div class="wiz-body">${body}</div>${wizardButtons()}</section>`;
}

function janteBlock(ch, ro = false) {
  const j = band(ch.jante.score); const rose = ch.jante.sessionMax > ch.jante.sessionStart;
  const cells = Array.from({ length: 11 }, (_, i) => `<span class="cell ${i <= ch.jante.score ? "lit" : ""} b-${band(i).band}" title="${i}: ${band(i).name}"></span>`).join("");
  const open = ch.jante.letters.filter((l) => !l.paid);
  return `<section class="jante" aria-labelledby="jante-h">
    <div class="jante-top">
      <div class="jante-num" aria-live="polite"><span id="jante-h" class="sr">Jante-score</span>${ch.jante.score}</div>
      <div class="jante-text">
        <p class="jante-status">${j.name}</p>
        <p>${j.effect}</p>
        <p class="jante-travel">Tog: ${j.travel}</p>
      </div>
      ${j.band === "flagget" || j.band === "rod" || j.band === "slettet" ? `<span class="stamp">${j.name}</span>` : ""}
    </div>
    <div class="meter" role="img" aria-label="Avvik ${ch.jante.score} av 10">${cells}</div>
    ${ro ? "" : `<div class="row jante-actions">
      <button class="btn" data-act="j-delta" data-delta="-1" aria-label="Senk avviket med 1">−1</button>
      <button class="btn" data-act="j-delta" data-delta="1" aria-label="Øk avviket med 1">+1</button>
      <select data-act="j-cause" aria-label="Legg til avvik med grunn"><option value="">Grunn …</option>${JANTE_CAUSES.map((c, i) => `<option value="${i}">${sign(c.delta)} ${c.label}</option>`).join("")}</select>
      <button class="btn" data-act="j-session">Avslutt økta</button>
    </div>`}
    <p class="hint">${rose ? `Scoren har steget denne økta (høyeste: ${ch.jante.sessionMax}). Når økta avsluttes, kommer et brev fra Skatteetaten på ${kr(10 * ch.jante.sessionMax)}.` : "Scoren har ikke steget denne økta."}</p>
    ${open.length ? `<div class="letters">${open.map((l) => `<div class="letter"><span>Brev fra Skatteetaten: ${kr(l.amount)}</span>${ro ? "" : `<button class="btn small" data-act="j-pay" data-id="${l.id}">Betal</button>`}</div>`).join("")}
      <p class="hint">En bot som fortsatt er ubetalt en uke etter, gir +1 avvik når økta avsluttes.</p></div>` : ""}
    <details ${ro ? "open" : ""}><summary>Logg</summary><ul class="log">${ch.jante.log.slice().reverse().slice(0, 30).map((e) => `<li><span>${new Date(e.t).toLocaleDateString("nb-NO")}</span> <strong>${e.delta ? sign(e.delta) : "·"}</strong> ${esc(e.note)}${ro && e.gm ? " <small>(spilleder)</small>" : ""}</li>`).join("")}</ul></details>
  </section>`;
}

function viewSheet(id) {
  const ch = getChar(id);
  if (!ch) { app().innerHTML = `<p class="empty">Fant ikke karakteren. <a href="#/">Tilbake til profilene</a>.</p>`; setBand(null); return; }
  setBand(ch.jante.score);
  app().innerHTML = sheetHtml(ch);
}

// Arket som HTML. Med ro (read-only) er alle knapper og felt borte; spillederen bruker det
// til å se et helt ark fra mannskapsoversikten. back er lenken øverst: [href, tekst].
function sheetHtml(ch, { ro = false, back = ["#/", "Profiler"], intro = "" } = {}) {
  const c = cls(ch.cls); const sp = species(ch.species); const b = bg(ch.background);
  const sc = abilityScores(ch); const prof = pb(ch.level); const skills = proficientSkills(ch);
  const feats = allFeats(ch); const hpMax = maxHp(ch); const hpNow = Math.max(0, hpMax - (ch.hpDamage || 0));
  const init = mod(sc.DEX) + (feats.includes("Alert") ? prof : 0);
  const perc = 10 + mod(sc.WIS) + (skills.has("Perception") ? prof : 0);
  const sub = subclassInfo(ch);
  const canLevel = ch.level < 20;
  const catOpts = [...new Set(VAULT.items.map((i) => i.cat))].map((cat) => `<optgroup label="${esc(cat)}">${VAULT.items.map((it, i) => it.cat === cat ? `<option value="${i}">${esc(it.name)}${it.price ? ` (${esc(it.price)})` : ""}</option>` : "").join("")}</optgroup>`).join("");

  return `
  <article class="sheet${ro ? " readonly" : ""}">
    <header class="sheet-head">
      <a class="back" href="${back[0]}">${esc(back[1])}</a>
      ${intro}
      <h1 class="char-name">${esc(ch.name)}</h1>
      <p class="char-meta">${esc(sp.name)}, ${esc(ch.size)}. ${esc(ch.cls)} nivå ${ch.level}${sub ? `, ${esc(sub.name)}` : ""}. ${esc(b.name)}.${ch.player ? ` Spilles av ${esc(ch.player)}.` : ""}</p>
      ${ro ? "" : `${mode === "cloud" ? gm.campaignPicker(ch) : ""}
      <div class="row">
        ${canLevel ? `<a class="btn primary" href="#/k/${ch.id}/niva">Nivå opp</a>` : ""}
        <button class="btn" data-act="share">Del lenke</button>
        <button class="btn" data-act="export">Eksporter</button>
        <button class="btn danger" data-act="delete">Slett</button>
      </div>`}
    </header>

    ${janteBlock(ch, ro)}

    <section class="stats">
      <div class="stat"><span>HP</span><strong>${hpNow}/${hpMax}</strong>${ch.tempHp ? `<small>+${ch.tempHp} midlertidig</small>` : ""}
        ${ro ? "" : `<div class="row tight"><button class="btn small" data-act="hp" data-d="-1" aria-label="Ta 1 skade">−</button><input class="num" type="number" value="1" min="1" id="hp-n" aria-label="Antall"><button class="btn small" data-act="hp" data-d="1" aria-label="Helbred 1">+</button></div>
        <label class="mini">Midlertidig <input class="num" type="number" min="0" value="${ch.tempHp || 0}" data-act="field-num" data-field="tempHp"></label>`}</div>
      <div class="stat"><span>AC</span>${ro ? `<strong>${ch.ac}</strong>` : `<input class="num big" type="number" min="0" value="${ch.ac}" data-act="field-num" data-field="ac" aria-label="Armor Class">`}</div>
      <div class="stat"><span>Initiative</span><strong>${sign(init)}</strong></div>
      <div class="stat"><span>Speed</span><strong>${sp.speed} ft.</strong></div>
      <div class="stat"><span>Proficiency</span><strong>${sign(prof)}</strong></div>
      <div class="stat"><span>Passiv Perception</span><strong>${perc}</strong></div>
      <div class="stat"><span>Hit Dice</span><strong>${ch.level}d${c.die}</strong></div>
      ${sp.dv ? `<div class="stat"><span>Darkvision</span><strong>${sp.dv} ft.</strong></div>` : ""}
    </section>

    <div class="cols">
      <section class="block">
        <h2>Evneverdier</h2>
        <table class="ab-table"><thead><tr><th>Evne</th><th>Verdi</th><th>Mod</th><th>Save</th></tr></thead><tbody>
        ${ABILITIES.map((a) => { const m = mod(sc[a.id]); const sv = m + (c.saves.includes(a.id) ? prof : 0);
          return `<tr><th>${a.name}</th><td>${sc[a.id]}</td><td>${sign(m)}</td><td class="${c.saves.includes(a.id) ? "p" : ""}">${sign(sv)}</td></tr>`; }).join("")}
        </tbody></table>
        <h2>Ferdigheter</h2>
        <ul class="skills">${SKILLS.map((s) => { const p = skills.has(s.name); const v = mod(sc[s.ab]) + (p ? prof : 0);
          return `<li class="${p ? "p" : ""}"><span>${s.name} <small>${s.ab}</small></span><strong>${sign(v)}</strong></li>`; }).join("")}</ul>
        <p class="hint">Verktøy: ${esc(b.tool)}.</p>
      </section>

      <section class="block">
        <h2>Evner</h2>
        <h3>${esc(sp.name)}</h3>
        ${sp.oslo ? VAULT.modellborger.map((t) => `<p><strong>${esc(t.name)}.</strong> ${md(t.desc)}</p>`).join("") : `<ul class="plain">${sp.traits.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`}
        <h3>Origin-feat</h3>
        ${feats.map((f) => `<p><strong>${esc(f)}.</strong> ${md(feat(f)?.desc || "")}</p>`).join("")}
        <h3>${esc(ch.cls)}</h3>
        <p>Klassefunksjonene til og med nivå ${ch.level} står i <a href="${SRD_URL}" target="_blank" rel="noopener">SRD 5.2</a>.</p>
        ${sub ? `<h3>${esc(sub.name)}</h3>${sub.src === "Oslo" ? `<p><em>${esc(sub.oslo.concept)}</em></p>${sub.oslo.features.map((f) => `<p><strong>${esc(f.name)}.</strong> ${md(f.desc)}</p>`).join("")}`
          : `<p>${sub.src === "SRD" ? `Står i <a href="${SRD_URL}" target="_blank" rel="noopener">SRD 5.2</a>.` : "Står i Player's Handbook."}</p>`}` : `<p class="hint">Underklassen velges på nivå ${SUBCLASS_LEVEL}.</p>`}
        ${(ch.asiNotes || []).length ? `<h3>Valg ved nivå opp</h3><ul class="plain">${ch.asiNotes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
        <p class="hint"><strong>Forbindelse:</strong> ${esc(b.connection)}</p>
      </section>
    </div>

    <section class="block">
      <h2>Utstyr</h2>
      <div class="row money"><span>Penger: <strong>${kr(ch.kr)}</strong></span>
        ${ro ? "" : `<input class="num" type="number" step="0.5" id="kr-n" value="10" aria-label="Beløp">
        <button class="btn small" data-act="kr" data-d="1">Legg til</button><button class="btn small" data-act="kr" data-d="-1">Trekk fra</button>`}</div>
      <ul class="inv">${ch.inventory.map((it, i) => `<li>
        ${ro ? `<span class="num">${it.qty}</span>` : `<input class="num" type="number" min="0" value="${it.qty}" data-act="inv-qty" data-i="${i}" aria-label="Antall ${esc(it.name)}">`}
        <span class="inv-name">${esc(it.name)}${it.note ? `<small>${esc(it.note)}</small>` : ""}</span>
        ${ro ? "" : `<button class="btn small" data-act="inv-del" data-i="${i}" aria-label="Fjern ${esc(it.name)}">Fjern</button>`}</li>`).join("") || `<li class="empty">Ingenting i sekken.</li>`}</ul>
      ${ro ? "" : `<div class="row">
        <select id="cat-pick" aria-label="Utstyr fra lista"><option value="">Fra utstyrslista …</option>${catOpts}</select>
        <button class="btn small" data-act="inv-add-cat">Legg til</button>
      </div>
      <div class="row">
        <input id="inv-custom" placeholder="Noe annet" aria-label="Eget utstyr">
        <button class="btn small" data-act="inv-add-custom">Legg til</button>
      </div>`}
    </section>

    <div class="cols">
      <section class="block"><h2>Trylleformler og angrep</h2>
        ${ro ? `<p class="pre">${esc(ch.spells) || `<span class="hint">Ingenting skrevet.</span>`}</p>` : `<textarea data-act="field-text" data-field="spells" rows="8" placeholder="Trylleformler, angrep og annet du vil huske.">${esc(ch.spells)}</textarea>`}</section>
      <section class="block"><h2>Notater</h2>
        ${ro ? `<p class="pre">${esc(ch.notes) || `<span class="hint">Ingenting skrevet.</span>`}</p>` : `<textarea data-act="field-text" data-field="notes" rows="8" placeholder="Hvem du skylder penger, hva du lovte, hvem som så deg.">${esc(ch.notes)}</textarea>`}</section>
    </div>
  </article>`;
}

function viewLevelUp(id) {
  const ch = getChar(id); if (!ch) return viewSheet(id);
  setBand(ch.jante.score);
  const next = ch.level + 1; const c = cls(ch.cls); const sc = abilityScores(ch);
  const avg = c.die / 2 + 1; const needSub = next >= SUBCLASS_LEVEL && !ch.subclass; const asi = ASI_LEVELS.includes(next);
  const oslo = VAULT.oslo_subclasses[ch.cls];
  const phb = (VAULT.phb_subclasses[ch.cls] || []).filter(([n]) => n !== c.srd);
  app().innerHTML = `<section class="wizard levelup">
    <a class="back" href="#/k/${ch.id}">${esc(ch.name)}</a>
    <h1>Nivå ${next}</h1>
    <form id="lvl">
      <h2>Hit points</h2>
      <div class="choices">
        <label class="choice on"><input type="radio" name="hp" value="avg" checked> <span class="choice-title">Gjennomsnitt: ${avg} ${sign(mod(sc.CON))}</span></label>
        <label class="choice"><input type="radio" name="hp" value="roll"> <span class="choice-title">Kast d${c.die}</span>
          <input class="num" type="number" min="1" max="${c.die}" name="roll" aria-label="Terningkastet"></label>
      </div>
      ${needSub ? `<h2>Underklasse</h2><div class="choices">
        <label class="choice"><input type="radio" name="sub" value="${esc(oslo.name)}" required> <span class="choice-title">${esc(oslo.name)}</span><span class="choice-sub">Oslo 2075. ${esc(oslo.concept)}</span></label>
        <label class="choice"><input type="radio" name="sub" value="${esc(c.srd)}"> <span class="choice-title">${esc(c.srd)}</span><span class="choice-sub">Fra SRD 5.2.</span></label>
        ${phb.map(([n, f]) => `<label class="choice"><input type="radio" name="sub" value="${esc(n)}"> <span class="choice-title">${esc(n)}</span><span class="choice-sub">${esc(f)} Står i Player's Handbook.</span></label>`).join("")}
      </div>` : ""}
      ${asi ? `<h2>Evneverdier eller feat</h2>
        <div class="choices">
          <label class="choice"><input type="radio" name="asi" value="2" checked> <span class="choice-title">+2 til én</span>
            <select name="a2">${ABILITIES.map((a) => `<option ${sc[a.id] >= 19 ? "disabled" : ""}>${a.id}</option>`).join("")}</select></label>
          <label class="choice"><input type="radio" name="asi" value="11"> <span class="choice-title">+1 til to</span>
            <select name="b1">${ABILITIES.map((a) => `<option>${a.id}</option>`).join("")}</select>
            <select name="b2">${ABILITIES.map((a, i) => `<option ${i === 1 ? "selected" : ""}>${a.id}</option>`).join("")}</select></label>
          <label class="choice"><input type="radio" name="asi" value="feat"> <span class="choice-title">En feat i stedet</span>
            <input name="featname" placeholder="Navnet på featen"></label>
        </div>` : ""}
      ${next === 19 ? `<p class="hint">På nivå 19 får du en Epic Boon. Skriv den inn under «Valg ved nivå opp» etterpå.</p>` : ""}
      <div class="row wiz-buttons"><a class="btn" href="#/k/${ch.id}">Avbryt</a><button class="btn primary" type="submit">Gå opp til nivå ${next}</button></div>
    </form></section>`;
  $("#lvl").addEventListener("submit", (e) => {
    e.preventDefault();
    // Sjekk alt først, og endre karakteren først når alt er gyldig.
    const f = new FormData(e.target);
    let roll = null; let boost = null; let note = null;
    if (f.get("hp") === "roll") {
      roll = Number(f.get("roll"));
      if (!(roll >= 1 && roll <= c.die)) { alert(`Skriv inn et tall fra 1 til ${c.die}.`); return; }
    }
    const sub = needSub ? f.get("sub") : null;
    if (asi) {
      const kind = f.get("asi");
      if (kind === "2") boost = { [f.get("a2")]: 2 };
      else if (kind === "11") { if (f.get("b1") === f.get("b2")) { alert("Velg to forskjellige evneverdier."); return; } boost = { [f.get("b1")]: 1, [f.get("b2")]: 1 }; }
      else { const n = String(f.get("featname") || "").trim(); if (!n) { alert("Skriv navnet på featen."); return; } note = `Nivå ${next}: ${n}`; }
    }
    update(ch.id, (x) => {
      if (x.level !== next - 1) return false; // allerede gått opp et annet sted
      if (roll !== null) x.hpRolls[next] = roll;
      if (sub) x.subclass = sub;
      if (boost) x.asi.push(boost);
      if (note) x.asiNotes.push(note);
      x.level = next;
      x.jante.log.push({ t: Date.now(), delta: 0, note: `Gikk opp til nivå ${next}` });
    }, false);
    location.hash = `#/k/${ch.id}`;
  });
}

function viewLogin() {
  setBand(null);
  if (mode === "cloud") { location.hash = "#/"; return; }
  app().innerHTML = `<section class="wizard login">
    <a class="back" href="#/">Profiler</a>
    <h1>Logg inn</h1>
    <p>Med en konto blir profilene lagret på serveren, og du får dem på alle enhetene dine.</p>
    ${cloudReady ? `<form id="login-form" class="panel">
      <label class="field"><span>E-post</span><input type="email" name="email" autocomplete="email" required></label>
      <label class="field"><span>Passord</span><input type="password" name="password" autocomplete="current-password" minlength="6"></label>
      <div class="row">
        <button class="btn primary" type="submit" name="how" value="login">Logg inn</button>
        <button class="btn" type="submit" name="how" value="signup">Lag konto</button>
        <button class="btn" type="submit" name="how" value="link">Send meg en innloggingslenke</button>
      </div>
      <p class="hint" id="login-msg" role="status"></p>
    </form>` : `<p class="empty">Får ikke kontakt med serveren akkurat nå. Profilene lagres i nettleseren så lenge.</p>`}
  </section>`;
  const form = $("#login-form"); if (!form) return;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const how = e.submitter?.value || "login"; const f = new FormData(form);
    const email = String(f.get("email")).trim(); const password = String(f.get("password") || "");
    const msg = $("#login-msg");
    if (how !== "link" && password.length < 6) { msg.textContent = "Passordet må ha minst 6 tegn."; return; }
    msg.textContent = "Et øyeblikk …";
    try {
      if (how === "login") { await cloud.signIn(email, password); }
      else if (how === "signup") { const r = await cloud.signUp(email, password); msg.textContent = r.session ? "Kontoen er laget." : "Kontoen er laget. Sjekk e-posten din og klikk på lenken for å bekrefte den."; }
      else { await cloud.sendMagicLink(email); msg.textContent = "Sjekk e-posten din. Lenken logger deg inn."; }
    } catch (err) { msg.textContent = err.message; }
  });
}

function viewShared(data) {
  let ch;
  try { ch = decodeShare(data); } catch { app().innerHTML = `<p class="empty">Lenken er ødelagt. Be om en ny. <a href="#/">Til profilene</a></p>`; return; }
  setBand(ch.jante?.score ?? null);
  app().innerHTML = `<section class="intro"><h1>${esc(ch.name)}</h1>
    <p>Noen har delt en profil med deg: ${esc(species(ch.species)?.name)}, ${esc(ch.cls)} nivå ${ch.level}, avvik ${ch.jante?.score}.</p>
    <div class="row"><button class="btn primary" data-act="save-shared">Lagre en kopi</button><a class="btn" href="#/">Avbryt</a></div></section>`;
  sharedPending = ch;
}
let sharedPending = null;

// ---------- hendelser ----------
// fn endrer karakteren. Returnerer den false, ble ingenting endret, og da lagres ingenting.
// fn kan bli kjørt på nytt på en nyere versjon av karakteren (se rebase), så den må ikke lese
// fra skjemaet selv: les verdiene før, og la fn bare bruke dem.
function update(id, fn, rerender = true) {
  const ch = getChar(id); if (!ch) return;
  if (fn(ch) === false) return;
  if (mode === "cloud") { if (!unsaved.has(id)) unsaved.set(id, []); unsaved.get(id).push(fn); }
  putChar(ch); if (rerender) route(false);
}
// En kopi fra fil eller delt lenke blir en ny profil: ny id, og ikke med i noen kampanje.
const asNewCopy = (ch) => { const { campaignId, ...rest } = ch; return { ...rest, id: uid() }; };
function currentId() { return location.hash.split("/")[2]; }
function janteChange(ch, delta, note) {
  const before = ch.jante.score;
  ch.jante.score = Math.max(0, Math.min(10, before + delta));
  ch.jante.sessionMax = Math.max(ch.jante.sessionMax, ch.jante.score);
  ch.jante.log.push({ t: Date.now(), delta: ch.jante.score - before, note });
}
// Flytter profilene fra nettleseren til kontoen. En profil fjernes fra nettleseren først når
// serveren har tatt imot den, så ingenting forsvinner hvis lagringen feiler.
async function migrate(btn) {
  btn.disabled = true;
  const local = readLocal(); const moved = new Set(); let failed = "";
  for (const old of local) {
    const ch = { ...asNewCopy(old), updated: Date.now() };
    // Sanntid kan ha lagt den inn allerede før lagringen svarte.
    try { await cloud.saveCharacter(ch); if (!getChar(ch.id)) cloudChars.unshift(ch); moved.add(old.id); }
    catch (err) { failed = err.message; }
  }
  writeLocal(readLocal().filter((c) => !moved.has(c.id)));
  const n = moved.size;
  if (failed) toast(`Flyttet ${n} av ${local.length}. Resten ligger fortsatt i nettleseren. ${failed}`);
  else toast(`Flyttet ${n} ${n === 1 ? "profil" : "profiler"} til kontoen.`);
  route(false);
}
function download(name, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), Math.max(2800, msg.length * 55));
}

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]"); if (!el) return;
  const act = el.dataset.act; const id = currentId();
  if (act === "wiz-next") { if (stepValid(draft.step)) { draft.step++; viewWizard(); window.scrollTo(0, 0); } }
  else if (act === "wiz-back") { draft.step--; viewWizard(); window.scrollTo(0, 0); }
  else if (act === "wiz-finish") finishDraft();
  else if (act === "j-delta") update(id, (ch) => janteChange(ch, Number(el.dataset.delta), "Justert for hånd"));
  else if (act === "j-session") update(id, (ch) => {
    const j = ch.jante;
    if (j.sessionMax > j.sessionStart) {
      const amount = 10 * j.sessionMax;
      j.letters.push({ id: uid(), amount, paid: false, t: Date.now() });
      j.log.push({ t: Date.now(), delta: 0, note: `Økta er over. Brev fra Skatteetaten: ${kr(amount)}` });
      toast(`Brev fra Skatteetaten: ${kr(amount)}`);
    } else { j.log.push({ t: Date.now(), delta: 0, note: "Økta er over. Ingen brev." }); toast("Økta er over. Ingen brev denne gangen."); }
    // Samme regel som gm_end_session i supabase/006_sessions.sql: et brev som har ligget ubetalt
    // i mer enn en uke, gir +1 avvik, én gang per brev.
    const late = j.letters.filter((l) => !l.paid && !l.overdue && l.t < Date.now() - WEEK);
    if (late.length) {
      late.forEach((l) => { l.overdue = true; });
      const before = j.score; j.score = Math.min(10, j.score + late.length);
      j.log.push({ t: Date.now(), delta: j.score - before, note: late.length === 1 ? "Ubetalt bot i over en uke" : `${late.length} ubetalte bøter i over en uke` });
      toast(`${late.length === 1 ? "En bot" : `${late.length} bøter`} har ligget ubetalt i over en uke: +${j.score - before} avvik.`);
    }
    j.sessionStart = j.score; j.sessionMax = j.score;
  });
  else if (act === "j-pay") update(id, (ch) => {
    const l = ch.jante.letters.find((x) => x.id === el.dataset.id && !x.paid);
    if (!l) { toast("Brevet er allerede betalt."); return false; }
    if (ch.kr < l.amount) { toast(`Du har ikke nok penger. Det mangler ${kr(l.amount - ch.kr)}.`); return false; }
    ch.kr -= l.amount; l.paid = true; ch.jante.log.push({ t: Date.now(), delta: 0, note: `Betalte ${kr(l.amount)} til Skatteetaten` });
  });
  else if (act === "hp") {
    const n = Math.max(1, Number($("#hp-n").value) || 1); const hurt = el.dataset.d === "-1";
    update(id, (ch) => {
      const max = maxHp(ch);
      if (hurt) { let left = n; if (ch.tempHp) { const used = Math.min(ch.tempHp, left); ch.tempHp -= used; left -= used; } ch.hpDamage = Math.min(max, (ch.hpDamage || 0) + left); }
      else ch.hpDamage = Math.max(0, (ch.hpDamage || 0) - n);
    });
  }
  else if (act === "kr") {
    const n = Math.abs(Number($("#kr-n").value) || 0) * Number(el.dataset.d);
    update(id, (ch) => { ch.kr = Math.round((ch.kr + n) * 100) / 100; });
  }
  else if (act === "inv-del") {
    const i = Number(el.dataset.i); const name = getChar(id)?.inventory[i]?.name;
    update(id, (ch) => { const j = ch.inventory[i]?.name === name ? i : ch.inventory.findIndex((x) => x.name === name); if (j < 0) return false; ch.inventory.splice(j, 1); });
  }
  else if (act === "inv-add-cat") { const v = $("#cat-pick").value; if (v === "") return; const it = VAULT.items[Number(v)];
    update(id, (ch) => ch.inventory.push({ name: it.name, qty: 1, note: it.desc })); }
  else if (act === "inv-add-custom") { const v = $("#inv-custom").value.trim(); if (!v) return; update(id, (ch) => ch.inventory.push({ name: v, qty: 1, note: "" })); }
  else if (act === "export") { const ch = getChar(id); download(`${ch.name.replace(/[^\p{L}\p{N} _-]/gu, "")}.json`, JSON.stringify(ch, null, 1)); }
  else if (act === "share") {
    const url = `${location.origin}${location.pathname}#/del/${encodeShare(getChar(id))}`;
    (navigator.clipboard?.writeText(url) || Promise.reject()).then(() => toast("Lenken er kopiert."), () => prompt("Kopier lenken:", url));
  }
  else if (act === "delete") { const ch = getChar(id); if (confirm(`Slette ${ch.name}? Det kan ikke angres, med mindre du har eksportert profilen.`)) { removeChar(id); location.hash = "#/"; } }
  else if (act === "logout") { cloud.signOut().then(() => exitCloud()); }
  else if (act === "migrate") migrate(el);
  else if (act === "save-shared" && sharedPending) { const ch = asNewCopy(sharedPending); putChar(ch); sharedPending = null; location.hash = `#/k/${ch.id}`; }
});

document.addEventListener("change", (e) => {
  const el = e.target.closest("[data-act]"); if (!el) return;
  const act = el.dataset.act; const id = currentId();
  if (act === "wiz-set") {
    draft[el.dataset.field] = el.value;
    if (el.dataset.field === "species") { draft.size = species(el.value).sizes.length === 1 ? species(el.value).sizes[0] : ""; draft.extraSkill = ""; draft.extraFeat = ""; draft.visible = null; }
    if (el.dataset.field === "cls") draft.classSkills = [];
    if (el.dataset.field === "background") { draft.plus2 = ""; draft.plus1 = ""; draft.classSkills = []; draft.featSkills = []; }
    if (el.dataset.field === "extraFeat") draft.featSkills = [];
    if (el.dataset.field === "plus2" && draft.plus1 === el.value) draft.plus1 = "";
    viewWizard();
  }
  else if (act === "wiz-std") { draft.standard[el.dataset.ab] = el.value === "" ? null : Number(el.value); viewWizard(); }
  else if (act === "wiz-man") { draft.manual[el.dataset.ab] = Math.max(3, Math.min(18, Number(el.value) || 10)); viewWizard(); }
  else if (act === "wiz-skill" || act === "wiz-featskill") {
    const key = act === "wiz-skill" ? "classSkills" : "featSkills";
    draft[key] = el.checked ? [...draft[key], el.value] : draft[key].filter((s) => s !== el.value); viewWizard();
  }
  else if (act === "wiz-visible") { draft.visible = el.checked; viewWizard(); }
  else if (act === "j-cause" && el.value !== "") { const c = JANTE_CAUSES[Number(el.value)]; update(id, (ch) => janteChange(ch, c.delta, c.label)); }
  else if (act === "field-num") { const f = el.dataset.field; const v = Math.max(0, Number(el.value) || 0); update(id, (ch) => { ch[f] = v; }); }
  else if (act === "inv-qty") {
    const i = Number(el.dataset.i); const name = getChar(id)?.inventory[i]?.name; const v = Math.max(0, Number(el.value) || 0);
    update(id, (ch) => { const it = ch.inventory[i]?.name === name ? ch.inventory[i] : ch.inventory.find((x) => x.name === name); if (!it) return false; it.qty = v; });
  }
  else if (act === "field-text") { const f = el.dataset.field; const v = el.value; update(id, (ch) => { ch[f] = v; }, false); }
  else if (act === "campaign-attach") {
    const cid = el.value || null;
    update(id, (ch) => { ch.campaignId = cid; });
    toast(el.value ? `Knyttet til ${gm.campaignName(el.value)}. Spillederen ser nå profilen.` : "Profilen er ikke lenger med i noen kampanje.");
  }
  else if (act === "import") {
    const file = el.files[0]; if (!file) return;
    file.text().then((t) => {
      try { const data = JSON.parse(t); const arr = Array.isArray(data) ? data : [data];
        if (!arr.every((ch) => ch && ch.name && ch.cls && ch.jante)) throw new Error();
        arr.forEach((ch) => putChar(asNewCopy(ch)));
        toast(`Importerte ${arr.length} ${arr.length === 1 ? "profil" : "profiler"}.`); route();
      } catch { toast("Fila er ikke en profil fra Oslo 2075."); }
    });
  }
});

document.addEventListener("input", (e) => {
  const el = e.target.closest("[data-act='wiz-text']"); if (!el) return;
  draft[el.dataset.field] = el.value;
  const next = $("[data-act='wiz-next']"); if (next) next.disabled = !stepValid(draft.step);
});

// ---------- ruting ----------
function route(fresh = true) {
  const parts = location.hash.replace(/^#\/?/, "").split("/");
  const y = window.scrollY;
  if (parts[0] !== "kampanje") gm.leave();
  if (parts[0] === "ny") viewWizard();
  else if (parts[0] === "k" && parts[2] === "niva") viewLevelUp(parts[1]);
  else if (parts[0] === "k") viewSheet(parts[1]);
  else if (parts[0] === "del") viewShared(parts.slice(1).join("/"));
  else if (parts[0] === "logginn") viewLogin();
  else if (parts[0] === "kampanjer") gm.viewCampaigns();
  else if (parts[0] === "kampanje") gm.viewCrew(parts[1], parts[2] === "k" ? parts[3] : null);
  else viewList();
  if (fresh) { window.scrollTo(0, 0); $("#app").focus({ preventScroll: true }); } else window.scrollTo(0, y);
}
window.addEventListener("hashchange", () => route());

async function enterCloud(u) {
  try {
    user = u; cloudChars = await cloud.fetchCharacters(u.id); mode = "cloud";
    await gm.loadCampaigns();
    unwatchOwn(); unwatchOwn = cloud.watchCharacters(`owner_id=eq.${u.id}`, onRemoteChange);
  } catch (err) { mode = "local"; user = null; toast(`Klarte ikke å hente profilene: ${err.message}`); }
  renderAccount();
  if (location.hash.startsWith("#/logginn") || /access_token|code=/.test(location.href)) location.hash = "#/"; else route(false);
}
function exitCloud() { unwatchOwn(); unwatchOwn = () => {}; gm.reset(); mode = "local"; user = null; cloudChars = []; renderAccount(); location.hash = "#/"; route(false); }

gm.init({
  isCloud: () => mode === "cloud", user: () => user, chars: () => cloudChars,
  toast, setBand, rerender: () => route(false), sheetHtml,
});
route();
(async () => {
  const c = await cloud.initCloud(); if (!c) return;
  cloudReady = true; renderAccount();
  const u = await cloud.getUser();
  if (u) await enterCloud(u); else route(false);
  cloud.onAuthChange((nu) => {
    if (nu && (mode !== "cloud" || nu.id !== user?.id)) enterCloud(nu);
    else if (!nu && mode === "cloud") exitCloud();
  });
})();
