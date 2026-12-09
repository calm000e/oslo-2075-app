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

function norsk(msg = "") {
  const m = msg.toLowerCase();
  if (m.includes("invalid login credentials")) return "Feil e-post eller passord.";
  if (m.includes("email not confirmed")) return "E-posten er ikke bekreftet ennå. Sjekk innboksen din.";
  if (m.includes("user already registered")) return "Det finnes allerede en konto med den e-posten. Logg inn i stedet.";
  if (m.includes("password should be at least")) return "Passordet må ha minst 6 tegn.";
  if (m.includes("rate limit")) return "For mange forsøk. Vent litt og prøv igjen.";
  if (m.includes("fetch")) return "Får ikke kontakt med serveren. Sjekk nettet og prøv igjen.";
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

export async function fetchCharacters(userId) {
  const rows = check(await need().from("characters").select("id, data, campaign_id, updated_at").eq("owner_id", userId).order("updated_at", { ascending: false }));
  return rows.map((r) => ({ ...r.data, id: r.id, campaignId: r.campaign_id }));
}
export async function upsertCharacter(ch) {
  const { campaignId, ...data } = ch;
  check(await need().from("characters").upsert({ id: ch.id, data, campaign_id: campaignId ?? null }));
}
export async function deleteCharacter(id) { check(await need().from("characters").delete().eq("id", id)); }
