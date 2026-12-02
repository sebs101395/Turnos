// cloud.js — Cuenta y sincronización con Supabase.
// Sin dependencias: usa directamente la API HTTP de Supabase (Auth + PostgREST).
//
// Modelo: cada usuaria tiene UNA fila en la tabla user_data con todo su documento (JSON).
// Cada elemento (turno, nota, ajustes, tipos de turno) lleva su marca de tiempo en doc.meta,
// y los borrados quedan en doc.deleted. Al sincronizar se combinan elemento por elemento:
// gana el cambio más reciente. La columna version evita que dos dispositivos se pisen.

const AUTH_KEY = 'mis-turnos-auth';
const PKCE_KEY = 'mis-turnos-pkce';
// Elementos "únicos" del documento (además de turnos y notas), combinados como un bloque cada uno
const SINGLE_KEYS = ['settings', 'types', 'consent'];

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const TOMBSTONE_DAYS = 180; // los registros de borrado más viejos se descartan

// ---------- Combinación de documentos ----------

function entries(doc) {
  const m = new Map();
  const meta = doc.meta || {};
  for (const s of doc.shifts || []) m.set(`s:${s.id}`, { t: meta[`s:${s.id}`] || 0, v: s });
  for (const [d, txt] of Object.entries(doc.notes || {})) m.set(`n:${d}`, { t: meta[`n:${d}`] || 0, v: txt });
  for (const k of SINGLE_KEYS) if (doc[k]) m.set(k, { t: meta[k] || 0, v: doc[k] });
  for (const [k, t] of Object.entries(doc.deleted || {})) {
    const cur = m.get(k);
    if (!cur || t >= cur.t) m.set(k, { t, v: null });
  }
  return m;
}

/** Combina dos documentos; ante un empate gana `a` (el local). */
export function mergeDocs(a, b) {
  const ea = entries(a || {}), eb = entries(b || {});
  const out = { shifts: [], notes: {}, settings: null, types: null, consent: null, meta: {}, deleted: {} };
  const cutoff = Date.now() - TOMBSTONE_DAYS * 864e5;
  for (const k of new Set([...ea.keys(), ...eb.keys()])) {
    const x = ea.get(k), y = eb.get(k);
    const w = !x ? y : !y ? x : y.t > x.t ? y : x;
    if (w.v === null) {
      if (w.t > cutoff) out.deleted[k] = w.t;
      continue;
    }
    out.meta[k] = w.t;
    if (k.startsWith('s:')) out.shifts.push(w.v);
    else if (k.startsWith('n:')) out.notes[k.slice(2)] = w.v;
    else out[k] = w.v;
  }
  out.shifts.sort((p, q) => (p.date + p.start + p.id).localeCompare(q.date + q.start + q.id));
  return out;
}

/** JSON con claves ordenadas, para comparar documentos. */
export function canon(v) {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

// ---------- Mensajes de error en español ----------
function friendly(e) {
  const msg = String(e?.message || e);
  if (e?.status === 429 || /rate limit/i.test(msg)) return 'Demasiados intentos. Espera unos minutos y vuelve a probar.';
  if (/expired|invalid/i.test(msg) && /token|otp/i.test(msg)) return 'El código es incorrecto o ya venció. Pide uno nuevo.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'Sin conexión con el servidor.';
  if (/email/i.test(msg) && /invalid/i.test(msg)) return 'Revisa el correo electrónico.';
  return msg;
}

// ---------- Cliente ----------
export class Cloud {
  /**
   * @param {{url:string,key:string,getDoc:()=>object,applyDoc:(doc:object)=>void,onChange?:()=>void}} o
   */
  constructor({ url, key, getDoc, applyDoc, onChange }) {
    this.url = (url || '').replace(/\/+$/, '');
    this.key = key || '';
    this.getDoc = getDoc;
    this.applyDoc = applyDoc;
    this.onChange = onChange || (() => {});
    this.status = { state: 'idle', last: null, error: null };
    this.running = null;
    this.again = false;
    this.timer = null;
    this.refreshing = null;
    try { this.session = JSON.parse(localStorage.getItem(AUTH_KEY)); } catch { this.session = null; }
  }

  get configured() { return !!(this.url && this.key); }
  get user() { return this.session?.user || null; }

  // ---- HTTP ----
  async http(path, { method = 'GET', body, auth = true, headers = {} } = {}) {
    const h = { apikey: this.key, 'Content-Type': 'application/json', ...headers };
    if (auth) h.Authorization = `Bearer ${await this.accessToken()}`;
    const r = await fetch(this.url + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = { message: text }; }
    if (!r.ok) {
      const e = new Error(json?.msg || json?.message || json?.error_description || json?.error || r.statusText || `HTTP ${r.status}`);
      e.status = r.status;
      throw e;
    }
    return json;
  }

  // ---- Sesión ----
  setSession(r) {
    this.session = {
      access_token: r.access_token,
      refresh_token: r.refresh_token,
      expires_at: r.expires_at || Math.floor(Date.now() / 1000) + (r.expires_in || 3600),
      user: { id: r.user?.id ?? this.session?.user?.id, email: r.user?.email ?? this.session?.user?.email },
    };
    localStorage.setItem(AUTH_KEY, JSON.stringify(this.session));
  }
  clearSession() {
    this.session = null;
    localStorage.removeItem(AUTH_KEY);
    this.status = { state: 'idle', last: null, error: null };
    this.onChange();
  }
  async accessToken() {
    if (!this.session) throw new Error('No hay sesión iniciada.');
    if (this.session.expires_at * 1000 - Date.now() > 60000) return this.session.access_token;
    // Renovar (una sola renovación a la vez: Supabase rota el refresh token)
    this.refreshing ??= (async () => {
      try {
        const r = await this.http('/auth/v1/token?grant_type=refresh_token', { method: 'POST', auth: false, body: { refresh_token: this.session.refresh_token } });
        this.setSession(r);
      } catch (e) {
        if (e.status === 400 || e.status === 401 || e.status === 403) {
          this.clearSession();
          throw new Error('La sesión venció. Vuelve a iniciar sesión.');
        }
        throw e;
      } finally {
        this.refreshing = null;
      }
    })();
    await this.refreshing;
    return this.session.access_token;
  }

  async sendCode(email) {
    try {
      await this.http('/auth/v1/otp', { method: 'POST', auth: false, body: { email, create_user: true } });
    } catch (e) { throw new Error(friendly(e)); }
  }
  async verifyCode(email, code) {
    try {
      const r = await this.http('/auth/v1/verify', { method: 'POST', auth: false, body: { type: 'email', email, token: code } });
      this.setSession(r);
    } catch (e) { throw new Error(friendly(e)); }
    this.onChange();
    await this.sync();
  }
  /** Proveedores de inicio de sesión activos en Supabase (p. ej. { email: true, google: false }). */
  async providers() {
    if (this._providers) return this._providers;
    try {
      const r = await this.http('/auth/v1/settings', { auth: false });
      this._providers = r?.external || {};
    } catch { this._providers = {}; }
    return this._providers;
  }

  /** URL para iniciar sesión con Google (flujo PKCE). Al volver, llamar a exchangeCode(code). */
  async googleAuthUrl(redirectTo) {
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
    localStorage.setItem(PKCE_KEY, verifier);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    const challenge = b64url(new Uint8Array(digest));
    const q = new URLSearchParams({ provider: 'google', redirect_to: redirectTo, code_challenge: challenge, code_challenge_method: 's256' });
    return `${this.url}/auth/v1/authorize?${q}`;
  }
  async exchangeCode(code) {
    const verifier = localStorage.getItem(PKCE_KEY);
    if (!verifier) throw new Error('El inicio de sesión expiró. Vuelve a intentarlo.');
    try {
      const r = await this.http('/auth/v1/token?grant_type=pkce', { method: 'POST', auth: false, body: { auth_code: code, code_verifier: verifier } });
      this.setSession(r);
    } catch (e) { throw new Error(friendly(e)); } finally { localStorage.removeItem(PKCE_KEY); }
    this.onChange();
    await this.sync();
  }

  async signOut() {
    try { await this.http('/auth/v1/logout', { method: 'POST' }); } catch {}
    this.clearSession();
  }
  /** Borra la cuenta y su fila de datos en la nube (función delete_my_account en Supabase). */
  async deleteAccount() {
    try {
      await this.http('/rest/v1/rpc/delete_my_account', { method: 'POST', body: {} });
    } catch (e) { throw new Error(friendly(e)); }
    this.clearSession();
  }

  // ---- Datos ----
  async fetchRow() {
    const rows = await this.http(`/rest/v1/user_data?select=doc,version&user_id=eq.${this.user.id}`);
    return rows?.[0] || null;
  }
  async insertRow(doc) {
    try {
      await this.http('/rest/v1/user_data', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: { user_id: this.user.id, doc, version: 1 } });
      return true;
    } catch (e) {
      if (e.status === 409) return false; // otro dispositivo la creó primero
      throw e;
    }
  }
  async updateRow(doc, version) {
    const rows = await this.http(`/rest/v1/user_data?user_id=eq.${this.user.id}&version=eq.${version}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: { doc, version: version + 1, updated_at: new Date().toISOString() },
    });
    return Array.isArray(rows) && rows.length > 0; // 0 filas = otro dispositivo guardó antes
  }

  async syncOnce() {
    for (let attempt = 0; attempt < 4; attempt++) {
      const row = await this.fetchRow();
      const local = mergeDocs(this.getDoc(), {});
      const merged = mergeDocs(local, row?.doc || {});
      if (canon(merged) !== canon(local)) this.applyDoc(merged);
      if (row && canon(merged) === canon(mergeDocs(row.doc, {}))) return;
      const ok = row ? await this.updateRow(merged, row.version) : await this.insertRow(merged);
      if (ok) return;
    }
    throw new Error('Otro dispositivo está guardando al mismo tiempo; se reintentará.');
  }

  /** Sincroniza ahora (si ya hay una sincronización en curso, se repite al terminar). */
  sync() {
    if (!this.configured || !this.user) return Promise.resolve();
    if (this.running) { this.again = true; return this.running; }
    this.status = { ...this.status, state: 'syncing' };
    this.onChange();
    this.running = (async () => {
      try {
        do { this.again = false; await this.syncOnce(); } while (this.again);
        this.status = { state: 'ok', last: Date.now(), error: null };
      } catch (e) {
        this.status = { state: navigator.onLine === false ? 'offline' : 'error', last: this.status.last, error: friendly(e) };
      } finally {
        this.running = null;
        this.onChange();
      }
    })();
    return this.running;
  }

  /** Sincroniza poco después de un cambio local (agrupa cambios seguidos). */
  schedule(ms = 1500) {
    if (!this.configured || !this.user) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sync(), ms);
  }
}
