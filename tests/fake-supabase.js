// Falsk supabase-js for testene. Playwright serverer denne fila i stedet for jsDelivr-URL-en,
// og alle kall går til testbackenden i Node (backend.js) via window.__supa*-bindingene.
const KEY = "fake-supabase-session";
const listeners = new Set();
const readSession = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const emit = (event, session) => setTimeout(() => listeners.forEach((fn) => fn(event, session)), 0);
const uidNow = () => readSession()?.user?.id ?? null;

class Query {
  constructor(table) { this.req = { table, action: "select", filters: [], select: null }; }
  select(cols = "*") { if (this.req.action === "select") this.req.select = cols; else this.req.select = cols; return this; }
  insert(values) { this.req.action = "insert"; this.req.values = values; return this; }
  upsert(values, opts = {}) { this.req.action = "upsert"; this.req.values = values; this.req.onConflict = opts.onConflict; return this; }
  update(values) { this.req.action = "update"; this.req.values = values; return this; }
  delete() { this.req.action = "delete"; return this; }
  eq(col, val) { this.req.filters.push(["eq", col, val]); return this; }
  in(col, vals) { this.req.filters.push(["in", col, vals]); return this; }
  order(col, opts = {}) { this.req.order = { col, ascending: opts.ascending !== false }; return this; }
  then(ok, fail) {
    if (this.req.action === "select" && this.req.select == null) this.req.select = "*";
    return window.__supa(uidNow(), this.req).then(ok, fail);
  }
}

let subSeq = 0;
const handlers = new Map();
window.__supaDeliver = (id, payload) => { const h = handlers.get(id); if (h) h(payload); };

export function createClient() {
  return {
    auth: {
      async getSession() { return { data: { session: readSession() }, error: null }; },
      onAuthStateChange(fn) { listeners.add(fn); return { data: { subscription: { unsubscribe: () => listeners.delete(fn) } } }; },
      async signInWithPassword({ email, password }) {
        const r = await window.__supaAuth("signIn", email, password);
        if (r.error) return { data: {}, error: r.error };
        const session = { user: r.data.user, access_token: r.data.user.id };
        localStorage.setItem(KEY, JSON.stringify(session)); emit("SIGNED_IN", session);
        return { data: { session, user: r.data.user }, error: null };
      },
      async signUp({ email, password }) {
        const r = await window.__supaAuth("signUp", email, password);
        if (r.error) return { data: {}, error: r.error };
        const session = { user: r.data.user, access_token: r.data.user.id };
        localStorage.setItem(KEY, JSON.stringify(session)); emit("SIGNED_IN", session);
        return { data: { session, user: r.data.user }, error: null };
      },
      async signInWithOtp() { return { data: {}, error: null }; },
      async signOut() { localStorage.removeItem(KEY); emit("SIGNED_OUT", null); return { error: null }; },
    },
    from: (table) => new Query(table),
    rpc: (name, args) => ({ then: (ok, fail) => window.__supa(uidNow(), { rpc: name, args }).then(ok, fail) }),
    channel(name) {
      const specs = [];
      const ch = {
        name, ids: [],
        on(type, spec, fn) { specs.push([spec, fn]); return ch; },
        subscribe() {
          for (const [spec, fn] of specs) {
            const id = `${++subSeq}`; ch.ids.push(id); handlers.set(id, fn);
            window.__supaSub(id, uidNow(), { event: spec.event || "*", table: spec.table, filter: spec.filter || null });
          }
          return ch;
        },
      };
      return ch;
    },
    removeChannel(ch) { ch.ids.forEach((id) => { handlers.delete(id); window.__supaUnsub(id); }); return Promise.resolve("ok"); },
  };
}
