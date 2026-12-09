// Tilkoblingen til Supabase. Nøkkelen under er den offentlige (publishable) nøkkelen;
// tilgangsreglene i databasen bestemmer hva hver bruker får se (se supabase/schema.sql).
const SUPABASE_URL = "https://ponrezjmvfjasdztjvsu.supabase.co";
const SUPABASE_KEY = "sb_publishable_XNYR7X-zFE569ipCEaPbtQ_AHtZbbwT";

let client = null;

// Lastes dynamisk, så appen virker i nettleser-modus selv om Supabase ikke kan nås.
export async function initCloud() {
  if (client) return client;
  try {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
    client = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    return client;
  } catch (err) {
    console.warn("Kunne ikke laste Supabase. Appen går i nettleser-modus.", err);
    return null;
  }
}

const need = () => { if (!client) throw new Error("Får ikke kontakt med serveren. Prøv igjen om litt."); return client; };
const check = ({ data, error }) => { if (error) throw new Error(norsk(error.message)); return data; };

// Hvilken fil i supabase/ som lager hver databasefunksjon, så feilmeldingen kan si hva som må kjøres.
const FUNCTION_FILE = {
  join_campaign: "schema.sql", gm_adjust_jante: "002_gm.sql", gm_end_session: "002_gm.sql",
  gm_new_invite_code: "005_campaigns.sql", gm_remove_player: "005_campaigns.sql",
  leave_campaign: "005_campaigns.sql", set_display_name: "005_campaigns.sql",
};
function norsk(msg = "") {
  const m = msg.toLowerCase();
  if (m.includes("invalid login credentials")) return "Feil e-post eller passord.";
  if (m.includes("email not confirmed")) return "E-posten er ikke bekreftet ennå. Sjekk innboksen din.";
  if (m.includes("user already registered")) return "Det finnes allerede en konto med den e-posten. Logg inn i stedet.";
  if (m.includes("password should be at least")) return "Passordet må ha minst 6 tegn.";
  if (m.includes("rate limit")) return "For mange forsøk. Vent litt og prøv igjen.";
  if (m.includes("fetch")) return "Får ikke kontakt med serveren. Sjekk nettet og prøv igjen.";
  if (m.includes("could not find the function") || (m.includes("function") && m.includes("does not exist"))) {
    const fn = m.match(/function (?:public\.)?(\w+)/)?.[1];
    return `Databasen mangler en funksjon. Kjør supabase/${FUNCTION_FILE[fn] || "002_gm.sql"} i Supabase.`;
  }
  if (m.includes("no unique or exclusion constraint")) return "Databasen mangler spilleder-oppsettet. Kjør supabase/002_gm.sql i Supabase.";
  if (m.includes("row-level security")) return "Du har ikke lov til å gjøre dette.";
  if (m.includes("permission denied")) return "Databasen mangler tilganger. Kjør den nyeste fila i supabase/ i Supabase.";
  if (m.includes("jwt expired") || m.includes("invalid jwt") || m.includes("refresh token")) return "Innloggingen har gått ut. Logg inn på nytt.";
  if (m.includes("duplicate key")) return "Det finnes allerede noe med samme id. Prøv igjen.";
  if (m.includes("violates check constraint")) return "Noe av det du skrev, er for langt eller tomt.";
  if (m.includes("networkerror") || m.includes("network request failed") || m.includes("load failed")) return "Får ikke kontakt med serveren. Sjekk nettet og prøv igjen.";
  return msg;
}

const redirect = () => `${location.origin}${location.pathname}`;

export async function getUser() {
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session?.user ?? null;
}
export function onAuthChange(fn) { client?.auth.onAuthStateChange((_e, session) => fn(session?.user ?? null)); }
export async function signIn(email, password) { return check(await need().auth.signInWithPassword({ email, password })); }
export async function signUp(email, password) { return check(await need().auth.signUp({ email, password, options: { emailRedirectTo: redirect() } })); }
export async function sendMagicLink(email) { return check(await need().auth.signInWithOtp({ email, options: { emailRedirectTo: redirect() } })); }
export async function signOut() { await client?.auth.signOut(); }

// ---------- karakterer ----------
// rev er versjonsnummeret på raden (se supabase/002_gm.sql). Vi lagrer bare hvis raden fortsatt har
// samme rev som sist vi så den, så et åpent ark ikke overskriver det spillederen nettopp gjorde.
// Har ikke 002_gm.sql blitt kjørt ennå, finnes ikke kolonnen, og da lagrer vi som før.
const revs = new Map();
let hasRev = true;
export const gmReady = () => hasRev;
export const knownRev = (id) => revs.get(id);
export function noteRev(id, rev) { if (rev != null && !(revs.get(id) >= rev)) revs.set(id, rev); }

const toChar = (r) => ({ ...r.data, id: r.id, campaignId: r.campaign_id });

async function selectChars(build) {
  const cols = "id, data, campaign_id, owner_id, updated_at";
  if (hasRev) {
    const res = await build(need().from("characters").select(`${cols}, rev`));
    if (!res.error) { res.data.forEach((r) => noteRev(r.id, r.rev)); return res.data; }
    if (!/\brev\b/.test(res.error.message)) check(res);
    hasRev = false;
  }
  return check(await build(need().from("characters").select(cols)));
}

export async function fetchCharacters(userId) {
  const rows = await selectChars((q) => q.eq("owner_id", userId).order("updated_at", { ascending: false }));
  return rows.map(toChar);
}
export async function fetchCharacter(id) {
  const rows = await selectChars((q) => q.eq("id", id));
  return rows[0] ? toChar(rows[0]) : null;
}

export class Conflict extends Error {}
export async function saveCharacter(ch) {
  const { campaignId, id, ...data } = ch;
  const row = { data: { ...data, id }, campaign_id: campaignId ?? null };
  if (!hasRev) { check(await need().from("characters").upsert({ id, ...row })); return; }
  if (!revs.has(id)) {
    const [r] = check(await need().from("characters").insert({ id, ...row }).select("rev"));
    revs.set(id, r.rev); return;
  }
  const rows = check(await need().from("characters").update(row).eq("id", id).eq("rev", revs.get(id)).select("rev"));
  if (!rows.length) throw new Conflict("Profilen ble endret et annet sted.");
  revs.set(id, rows[0].rev);
}
export async function deleteCharacter(id) { check(await need().from("characters").delete().eq("id", id)); revs.delete(id); }

// Sanntid: kaller fn med den nye raden når en karakter endres. Returnerer en funksjon som avslutter.
export function watchCharacters(filter, fn) {
  if (!client || !hasRev) return () => {};
  const ch = client.channel(`characters:${filter}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "characters", filter }, (p) => fn(p.eventType, p.new, p.old))
    .subscribe();
  return () => client.removeChannel(ch);
}

// ---------- kampanjer ----------
export async function myCampaigns(userId) {
  const mem = check(await need().from("campaign_members").select("campaign_id, role, display_name").eq("user_id", userId));
  if (!mem.length) return [];
  const camps = check(await need().from("campaigns").select("id, name, invite_code, gm_id, created_at").in("id", mem.map((m) => m.campaign_id)));
  return camps.map((c) => ({ ...c, role: mem.find((m) => m.campaign_id === c.id).role }))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}
export async function createCampaign(name) {
  const [c] = check(await need().from("campaigns").insert({ name }).select("id, name, invite_code, gm_id, created_at"));
  return { ...c, role: "gm" };
}
export async function joinCampaign(code, name) { return check(await need().rpc("join_campaign", { code, name })); }

// Alt spillederen trenger til mannskapsoversikten: kampanjen, medlemmene, karakterene og notatene.
export async function fetchCrew(cid) {
  const db = need();
  const [camp, members, rows, notes] = await Promise.all([
    db.from("campaigns").select("id, name, invite_code, gm_id").eq("id", cid).then(check),
    db.from("campaign_members").select("user_id, role, display_name").eq("campaign_id", cid).then(check),
    selectChars((q) => q.eq("campaign_id", cid)),
    db.from("gm_notes").select("character_id, body").eq("campaign_id", cid).then(check),
  ]);
  return {
    campaign: camp[0] || null, members,
    chars: rows.map((r) => ({ ...toChar(r), ownerId: r.owner_id })),
    notes: Object.fromEntries(notes.map((n) => [n.character_id ?? "", n.body])),
  };
}
export async function gmAdjust(cid, ids, delta, note) {
  return check(await need().rpc("gm_adjust_jante", { cid, char_ids: ids, delta, note }));
}
export async function gmEndSession(cid) { return check(await need().rpc("gm_end_session", { cid })); }
export async function saveNote(cid, charId, body) {
  check(await need().from("gm_notes").upsert({ campaign_id: cid, character_id: charId || null, body }, { onConflict: "campaign_id,character_id" }));
}

// ---------- dokumenter (supabase/004_handouts.sql) ----------
// Spillederen ser alle dokumentene i kampanjen; en spiller ser bare de som er delt med alle eller med hen.
const HANDOUT_COLS = "id, campaign_id, title, body, for_user, unlocked_at, updated_at";
export class MissingSetup extends Error {}
const missingTable = (err) => /does not exist|could not find the table|schema cache/i.test(err?.message || "");
export async function fetchHandouts(cid) {
  const res = await need().from("handouts").select(HANDOUT_COLS).eq("campaign_id", cid).order("updated_at", { ascending: false });
  if (res.error && missingTable(res.error)) throw new MissingSetup("Databasen mangler dokument-oppsettet. Kjør supabase/004_handouts.sql i Supabase.");
  return check(res);
}
export async function saveHandout(h) {
  const row = { campaign_id: h.campaign_id, title: h.title, body: h.body };
  if (h.id) return check(await need().from("handouts").update(row).eq("id", h.id).select(HANDOUT_COLS))[0];
  return check(await need().from("handouts").insert(row).select(HANDOUT_COLS))[0];
}
// forUser: null = hele mannskapet. unlocked: false låser dokumentet igjen.
export async function shareHandout(id, unlocked, forUser = null) {
  const row = { unlocked_at: unlocked ? new Date().toISOString() : null, for_user: forUser };
  return check(await need().from("handouts").update(row).eq("id", id).select(HANDOUT_COLS))[0];
}
export async function deleteHandout(id) { check(await need().from("handouts").delete().eq("id", id)); }
export function watchHandouts(fn) {
  if (!client) return () => {};
  const ch = client.channel("handouts")
    .on("postgres_changes", { event: "*", schema: "public", table: "handouts" }, (p) => fn(p.eventType, p.new, p.old))
    .subscribe();
  return () => client.removeChannel(ch);
}

// ---------- styring av kampanjer (supabase/005_campaigns.sql) ----------
export async function renameCampaign(cid, name) { return check(await need().from("campaigns").update({ name }).eq("id", cid).select("id, name"))[0]; }
export async function deleteCampaign(cid) { check(await need().from("campaigns").delete().eq("id", cid)); }
export async function newInviteCode(cid) { return check(await need().rpc("gm_new_invite_code", { cid })); }
export async function removePlayer(cid, player) { return check(await need().rpc("gm_remove_player", { cid, player })); }
export async function leaveCampaign(cid) { return check(await need().rpc("leave_campaign", { cid })); }
export async function setDisplayName(cid, name) { return check(await need().rpc("set_display_name", { cid, name })); }

// ---------- øktlogg (supabase/006_sessions.sql) ----------
export async function fetchSessions(cid) {
  const res = await need().from("sessions").select("id, ended_at, summary").eq("campaign_id", cid).order("ended_at", { ascending: false });
  if (res.error && missingTable(res.error)) throw new MissingSetup("Kjør supabase/006_sessions.sql i Supabase for å få øktloggen og fristen på bøtene.");
  return check(res);
}
