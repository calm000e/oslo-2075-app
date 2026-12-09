// Felles hjelpere og utregninger, brukt av både arket (app.js) og spilleder-delen (gm.js).
import { VAULT } from "./vault-data.js";
import { SKILLS, CLASSES, SPECIES, JANTE } from "./rules.js";

export const $ = (sel, el = document) => el.querySelector(sel);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\*(.+?)\*/g, "<em>$1</em>").replace(/\n\s*- /g, "<br>– ");
export const mod = (score) => Math.floor((score - 10) / 2);
export const sign = (n) => (n >= 0 ? "+" : "−") + Math.abs(n);
export const pb = (level) => Math.ceil(level / 4) + 1;
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
export const cls = (id) => CLASSES.find((c) => c.id === id);
export const species = (id) => SPECIES.find((s) => s.id === id);
export const bg = (id) => VAULT.backgrounds.find((b) => b.id === id);
export const feat = (name) => VAULT.feats.find((f) => f.name === name);
export const skillAb = (name) => SKILLS.find((s) => s.name === name)?.ab;
export const band = (score) => JANTE.find((j) => score >= j.min && score <= j.max);
export const kr = (n) => `${Number(n).toLocaleString("nb-NO", { maximumFractionDigits: 2 })} kr`;

export function abilityScores(ch) {
  const out = { ...ch.base };
  for (const [ab, n] of Object.entries(ch.bgBonus || {})) out[ab] += n;
  for (const a of ch.asi || []) for (const [ab, n] of Object.entries(a)) out[ab] = Math.min(20, out[ab] + n);
  return out;
}
export function allFeats(ch) {
  const list = [];
  const b = bg(ch.background);
  if (b) list.push(b.feat);
  if (ch.extraFeat) list.push(ch.extraFeat);
  return list;
}
export function proficientSkills(ch) {
  const s = new Set([...(bg(ch.background)?.skills || []), ...(ch.classSkills || [])]);
  if (ch.extraSkill) s.add(ch.extraSkill);
  for (const x of ch.featSkills || []) s.add(x);
  return s;
}
export function maxHp(ch) {
  const c = cls(ch.cls); const sc = abilityScores(ch); const con = mod(sc.CON);
  let hp = c.die + con;
  for (let lvl = 2; lvl <= ch.level; lvl++) {
    const r = ch.hpRolls?.[lvl];
    hp += Math.max(1, (r ?? (c.die / 2 + 1)) + con);
  }
  const sp = species(ch.species);
  if (sp?.hpPerLevel) hp += sp.hpPerLevel * ch.level;
  if (allFeats(ch).includes("Herdet")) hp += ch.level;
  return hp;
}
