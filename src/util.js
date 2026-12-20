// Small shared helpers. No framework, no dependencies.

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
      "referrer-policy": "no-referrer",
      ...headers,
    },
  });
export const fail = (status, message, headers = {}) => json({ error: message }, status, headers);

export const uid = () => crypto.randomUUID();
export const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const sha256 = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

export function safeEqual(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Read a JSON body with a hard size cap. Returns null when the body is missing, too big or not an object.
export async function readJson(req, maxBytes = 200 * 1024) {
  const len = Number(req.headers.get("content-length") || 0);
  if (len > maxBytes) return null;
  try {
    const text = await req.text();
    if (text.length > maxBytes) return null;
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch { return null; }
}

export const str = (v, max, fallback = "") => (typeof v === "string" ? v.trim().slice(0, max) : fallback);
export const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);
export const isDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
export const isUuid = (v) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);

// The caller's address, hashed so that logs and tables never hold a raw IP (Data Protection Act 2021).
export async function ipHash(req, env) {
  const ip = req.headers.get("cf-connecting-ip") || "local";
  return (await sha256(ip + "|" + (env.IP_SALT || ""))).slice(0, 24);
}

// Count recent hits for a key; record a new one when `record` is true. Used for every rate limit.
export async function hits(env, key, minutes) {
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM login_attempts WHERE key = ? AND at > datetime('now', ?)")
    .bind(key, `-${minutes} minutes`).first();
  return n;
}
export const recordHit = (env, key) => env.DB.prepare("INSERT INTO login_attempts (key) VALUES (?)").bind(key).run();

// PBKDF2-SHA256 at 100,000 rounds is the most Cloudflare Workers allow. Long passwords and the
// login limits make up for it.
export async function hashPassword(password, saltHex) {
  const salt = saltHex ? Uint8Array.from(saltHex.match(/../g).map((h) => parseInt(h, 16))) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 }, key, 256);
  return { salt: hex(salt), hash: hex(bits) };
}

// Append-only: nothing in the app edits or deletes audit rows. Events with no known user (for example a
// failed login for an unknown email) are filed under the first business so the owner still sees them.
export async function audit(env, req, u, action, detail = "") {
  try {
    await env.DB.prepare("INSERT INTO audit_log (workspace_id, user_id, action, detail, ip_hash) VALUES (COALESCE(?, (SELECT id FROM workspaces ORDER BY created_at, id LIMIT 1)), ?, ?, ?, ?)")
      .bind(u ? u.workspace_id : null, u ? u.id : null, action, String(detail).slice(0, 300), await ipHash(req, env)).run();
  } catch (e) { console.error("audit failed", e); }
}
