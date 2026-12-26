import { STARTER_POSTS } from "./seed.js";
import { json, fail, uid, hex, sha256, safeEqual, readJson, str, oneOf, isDate, ipHash, hits, recordHit, audit, hashPassword } from "./util.js";
import * as team from "./team.js";
import * as cms from "./cms.js";
import * as goals from "./goals.js";
import * as projects from "./projects.js";
import * as chat from "./chat.js";
import * as posters from "./posters.js";

const PILLARS = ["Service", "Tip", "Work", "Behind the scenes", "Brand", "Start"];
const POST_STATUS = ["Idea", "Designed", "Scheduled", "Posted"];
const LEAD_STAGES = ["Lead", "Researched", "Drafted", "Sent", "Replied", "Meeting", "Proposal", "Won", "Lost"];
const PLATFORMS = ["facebook", "instagram", "tiktok", "linkedin"];
const LINKEDIN_AS = ["page", "personal", "both"];
const DEFAULT_PLATFORMS = "facebook,linkedin,tiktok";
const MIME_OK = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
  "video/mp4": "mp4", "video/quicktime": "mov",
};
const MAX_UPLOAD = 95 * 1024 * 1024;
const SESSION_DAYS = 30;
const MIN_PASSWORD = 12;

// First bytes of each allowed file type.
function looksLike(mime, b) {
  const at = (i, s) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  switch (mime) {
    case "image/jpeg": return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    case "image/png": return b[0] === 0x89 && at(1, "PNG");
    case "image/gif": return at(0, "GIF87a") || at(0, "GIF89a");
    case "image/webp": return at(0, "RIFF") && at(8, "WEBP");
    case "video/mp4": case "video/quicktime": return at(4, "ftyp");
    default: return false;
  }
}

/* ---------- sessions ---------- */
const cookieName = (url) => (url.protocol === "https:" ? "__Host-tl" : "tl_session");
function cookieOf(req, name) {
  const m = (req.headers.get("cookie") || "").match(new RegExp("(?:^|; )" + name.replace(/[-_]/g, "\\$&") + "=([0-9a-f]{64})"));
  return m ? m[1] : null;
}
function sessionCookie(url, token, maxAge) {
  const secure = url.protocol === "https:" ? "; Secure" : "";
  return `${cookieName(url)}=${token}; HttpOnly; SameSite=Strict; Path=/${secure}; Max-Age=${maxAge}`;
}
async function getUser(req, env, url) {
  const token = cookieOf(req, cookieName(url));
  if (!token) return null;
  const row = await env.DB.prepare(
    `SELECT u.id, u.workspace_id, u.email, u.name, u.role, u.must_change, w.name AS workspace
       FROM sessions s JOIN users u ON u.id = s.user_id JOIN workspaces w ON w.id = u.workspace_id
      WHERE s.token_hash = ? AND s.expires_at > datetime('now') AND u.active = 1`
  ).bind(await sha256(token)).first();
  return row || null;
}
async function startSession(env, url, userId) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', ?))`)
    .bind(await sha256(token), userId, `+${SESSION_DAYS} days`).run();
  return sessionCookie(url, token, SESSION_DAYS * 86400);
}

function cleanPlatforms(v) {
  const arr = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
  return PLATFORMS.filter((p) => arr.includes(p)).join(",");
}

/* ---------- account ---------- */

// Creating the owner account needs a one-time code that only the person deploying knows
// (wrangler secret put SETUP_CODE). Without it, whoever opened the new URL first would own the system.
async function setup(req, env, url) {
  const code = env.SETUP_CODE;
  if (typeof code !== "string" || code.length < 12) return fail(503, "Setup is switched off. Set the SETUP_CODE secret first (see the README).");
  const ip = await ipHash(req, env);
  if ((await hits(env, `setup:${ip}`, 15)) >= 10) return fail(429, "Too many attempts. Try again later.");
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
  if (n > 0) return fail(409, "Already set up. Please log in.");
  const b = await readJson(req, 10 * 1024);
  if (!b) return fail(400, "Invalid request");
  if (!safeEqual(String(b.setup_code || ""), code)) { await recordHit(env, `setup:${ip}`); return fail(403, "The setup code is not right."); }
  const name = str(b.name, 80), workspace = str(b.workspace, 80), email = str(b.email, 200).toLowerCase();
  const password = typeof b.password === "string" ? b.password : "";
  if (!name || !workspace || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail(400, "Name, business name and a valid email are required.");
  if (password.length < MIN_PASSWORD || password.length > 200) return fail(400, `Use a password of at least ${MIN_PASSWORD} characters.`);
  const wid = uid(), id = uid();
  const { salt, hash } = await hashPassword(password);
  // Both inserts only happen while the tables are empty, in one transaction, so two people cannot both win.
  const res = await env.DB.batch([
    env.DB.prepare("INSERT INTO workspaces (id, name) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM workspaces)").bind(wid, workspace),
    env.DB.prepare("INSERT INTO users (id, workspace_id, email, name, role, pw_salt, pw_hash) SELECT ?, ?, ?, ?, 'owner', ?, ? WHERE NOT EXISTS (SELECT 1 FROM users)")
      .bind(id, wid, email, name, salt, hash),
  ]);
  if (!res[1].meta.changes) return fail(409, "Already set up. Please log in.");
  await audit(env, req, { id, workspace_id: wid }, "setup.owner_created");
  return json({ ok: true }, 200, { "set-cookie": await startSession(env, url, id) });
}

// Locked out? Whoever can set Worker secrets (the person who deploys) can reset any account's password
// with the same SETUP_CODE used to create the owner. No email is sent, so nothing can be intercepted.
async function recover(req, env) {
  const code = env.SETUP_CODE;
  if (typeof code !== "string" || code.length < 12) return fail(503, "Recovery is switched off. Set the SETUP_CODE secret first (see the README).");
  const ip = await ipHash(req, env);
  if ((await hits(env, `recover:${ip}`, 15)) >= 5) return fail(429, "Too many attempts. Try again in 15 minutes.");
  const b = await readJson(req, 10 * 1024);
  if (!b) return fail(400, "Invalid request");
  if (!safeEqual(String(b.setup_code || ""), code)) { await recordHit(env, `recover:${ip}`); await audit(env, req, null, "password.recover_refused"); return fail(403, "The setup code is not right."); }
  const email = str(b.email, 200).toLowerCase();
  const password = typeof b.password === "string" ? b.password : "";
  if (password.length < MIN_PASSWORD || password.length > 200) return fail(400, `Use a password of at least ${MIN_PASSWORD} characters.`);
  const t = await env.DB.prepare("SELECT id, workspace_id FROM users WHERE email = ?").bind(email).first();
  if (!t) { await recordHit(env, `recover:${ip}`); return fail(404, "No account has that email."); }
  const { salt, hash } = await hashPassword(password);
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET pw_salt = ?, pw_hash = ?, must_change = 0, active = 1 WHERE id = ?").bind(salt, hash, t.id),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(t.id),
  ]);
  await audit(env, req, { id: t.id, workspace_id: t.workspace_id }, "password.recovered", email);
  return json({ ok: true });
}

async function login(req, env, url) {
  const b = await readJson(req, 10 * 1024);
  if (!b) return fail(400, "Invalid request");
  const email = str(b.email, 200).toLowerCase();
  const password = typeof b.password === "string" ? b.password.slice(0, 200) : "";
  const ip = await ipHash(req, env);
  // Three limits: this person on this account, anyone on this account, and this address on any account.
  const keys = [`pair:${email}|${ip}`, `acct:${email}`, `ip:${ip}`];
  const caps = [5, 15, 30];
  for (let i = 0; i < keys.length; i++) {
    if ((await hits(env, keys[i], 15)) >= caps[i]) {
      // One audit row per limit per window, so a flood of blocked requests cannot flood the record.
      if (!(await hits(env, "blk:" + keys[i], 15))) { await recordHit(env, "blk:" + keys[i]); await audit(env, req, null, "login.blocked", keys[i].split(":")[0]); }
      return fail(429, "Too many attempts. Try again in 15 minutes.");
    }
  }
  const u = await env.DB.prepare("SELECT id, workspace_id, pw_salt, pw_hash, active FROM users WHERE email = ?").bind(email).first();
  // Always run the hash so timing does not reveal whether the email exists.
  const { hash } = await hashPassword(password, u ? u.pw_salt : "00".repeat(16));
  if (!u || !safeEqual(hash, u.pw_hash) || !u.active) {
    await Promise.all(keys.map((k) => recordHit(env, k)));
    // Same answer for a wrong password, an unknown email and a disabled account.
    await audit(env, req, u ? { id: u.id, workspace_id: u.workspace_id } : null, u && !u.active && safeEqual(hash, u.pw_hash) ? "login.disabled" : "login.failed", u ? "known account" : "unknown account");
    return fail(401, "Wrong email or password.");
  }
  await env.DB.batch([
    env.DB.prepare("DELETE FROM login_attempts WHERE key = ?").bind(keys[0]),
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')"),
    env.DB.prepare("DELETE FROM login_attempts WHERE at < datetime('now', '-2 days')"),
    env.DB.prepare("UPDATE users SET last_login = datetime('now') WHERE id = ?").bind(u.id),
  ]);
  await audit(env, req, { id: u.id, workspace_id: u.workspace_id }, "login.ok");
  return json({ ok: true }, 200, { "set-cookie": await startSession(env, url, u.id) });
}

async function logout(req, env, url) {
  const token = cookieOf(req, cookieName(url));
  if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  return json({ ok: true }, 200, { "set-cookie": sessionCookie(url, "", 0) });
}

async function changePassword(req, env, url, u) {
  const b = await readJson(req, 10 * 1024);
  if (!b) return fail(400, "Invalid request");
  const cur = typeof b.current === "string" ? b.current.slice(0, 200) : "", next = typeof b.next === "string" ? b.next : "";
  if (next.length < MIN_PASSWORD || next.length > 200) return fail(400, `Use a new password of at least ${MIN_PASSWORD} characters.`);
  // Someone holding a stolen session must not be able to guess the current password without limit.
  const lim = "pw:" + u.id;
  if ((await hits(env, lim, 15)) >= 5) return fail(429, "Too many attempts. Try again in 15 minutes.");
  const row = await env.DB.prepare("SELECT pw_salt, pw_hash FROM users WHERE id = ?").bind(u.id).first();
  if (!safeEqual((await hashPassword(cur, row.pw_salt)).hash, row.pw_hash)) {
    await recordHit(env, lim);
    await audit(env, req, u, "password.failed");
    return fail(403, "Your current password is not right.");
  }
  const { salt, hash } = await hashPassword(next);
  // New password, and every other session is signed out.
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET pw_salt = ?, pw_hash = ?, must_change = 0 WHERE id = ?").bind(salt, hash, u.id),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(u.id),
  ]);
  await audit(env, req, u, "password.changed");
  return json({ ok: true }, 200, { "set-cookie": await startSession(env, url, u.id) });
}

/* ---------- posts ---------- */
/* posts */
function postFields(b, existing) {
  const e = existing || {};
  return {
    post_date: isDate(b.post_date) ? b.post_date : e.post_date,
    pillar: oneOf(b.pillar, PILLARS, e.pillar || "Service"),
    format: str(b.format, 60, e.format || "Poster") || "Poster",
    hook: str(b.hook, 200, e.hook),
    visual: str(b.visual, 500, e.visual || ""),
    caption: str(b.caption, 4000, e.caption || ""),
    caption_linkedin: str(b.caption_linkedin, 3000, e.caption_linkedin || ""),
    caption_tiktok: str(b.caption_tiktok, 2200, e.caption_tiktok || ""),
    linkedin_as: oneOf(b.linkedin_as, LINKEDIN_AS, e.linkedin_as || "page"),
    cta: str(b.cta, 300, e.cta || ""),
    status: oneOf(b.status, POST_STATUS, e.status || "Idea"),
    platforms: "platforms" in b ? cleanPlatforms(b.platforms) : e.platforms ?? DEFAULT_PLATFORMS,
    asset_id: "asset_id" in b ? (b.asset_id || null) : e.asset_id ?? null,
  };
}

async function assetBelongs(env, wid, assetId) {
  if (!assetId) return true;
  return !!(await env.DB.prepare("SELECT 1 FROM assets WHERE id = ? AND workspace_id = ?").bind(assetId, wid).first());
}

async function listPosts(env, u) {
  const { results } = await env.DB.prepare("SELECT * FROM posts WHERE workspace_id = ? ORDER BY post_date, created_at").bind(u.workspace_id).all();
  return json({ posts: results });
}
async function createPost(req, env, u) {
  const b = await readJson(req);
  if (!b) return fail(400, "Invalid request");
  const f = postFields(b);
  if (!f.hook) return fail(400, "A headline (hook) is required.");
  if (!f.post_date) return fail(400, "A valid date is required.");
  if (!(await assetBelongs(env, u.workspace_id, f.asset_id))) return fail(400, "Unknown image.");
  const id = uid();
  await env.DB.prepare(
    `INSERT INTO posts (id, workspace_id, post_date, pillar, format, hook, visual, caption, caption_linkedin, caption_tiktok, linkedin_as, cta, status, platforms, asset_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, u.workspace_id, f.post_date, f.pillar, f.format, f.hook, f.visual, f.caption, f.caption_linkedin, f.caption_tiktok, f.linkedin_as, f.cta, f.status, f.platforms, f.asset_id).run();
  await audit(env, req, u, "post.create", f.hook);
  return json({ post: await env.DB.prepare("SELECT * FROM posts WHERE id = ?").bind(id).first() }, 201);
}
async function updatePost(req, env, u, id) {
  const cur = await env.DB.prepare("SELECT * FROM posts WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).first();
  if (!cur) return fail(404, "Post not found.");
  const b = await readJson(req);
  if (!b) return fail(400, "Invalid request");
  const f = postFields(b, cur);
  if (!f.hook) return fail(400, "A headline (hook) is required.");
  if (!(await assetBelongs(env, u.workspace_id, f.asset_id))) return fail(400, "Unknown image.");
  await env.DB.prepare(
    `UPDATE posts SET post_date=?, pillar=?, format=?, hook=?, visual=?, caption=?, caption_linkedin=?, caption_tiktok=?, linkedin_as=?, cta=?, status=?, platforms=?, asset_id=?, updated_at=datetime('now')
      WHERE id=? AND workspace_id=?`
  ).bind(f.post_date, f.pillar, f.format, f.hook, f.visual, f.caption, f.caption_linkedin, f.caption_tiktok, f.linkedin_as, f.cta, f.status, f.platforms, f.asset_id, id, u.workspace_id).run();
  await audit(env, req, u, "post.update", `${f.hook} (${f.status})`);
  return json({ post: await env.DB.prepare("SELECT * FROM posts WHERE id = ?").bind(id).first() });
}
async function deletePost(req, env, u, id) {
  await env.DB.prepare("DELETE FROM posts WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).run();
  await audit(env, req, u, "post.delete", id);
  return json({ ok: true });
}
async function seedPosts(env, u) {
  if (u.role !== "owner") return fail(403, "Owners only.");
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM posts WHERE workspace_id = ?").bind(u.workspace_id).first();
  if (n > 0) return fail(409, "The calendar already has posts.");
  const stmts = STARTER_POSTS.map(([d, pillar, format, hook, visual, caption, cta, status, liCaption = "", platforms = DEFAULT_PLATFORMS, liAs = "page"]) =>
    env.DB.prepare(`INSERT INTO posts (id, workspace_id, post_date, pillar, format, hook, visual, caption, caption_linkedin, linkedin_as, cta, status, platforms) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(uid(), u.workspace_id, d, pillar, format, hook, visual, caption, liCaption, liAs, cta, status, platforms));
  await env.DB.batch(stmts);
  return json({ ok: true, added: stmts.length });
}

/* assets */
async function listAssets(env, u) {
  const { results } = await env.DB.prepare(
    `SELECT a.id, a.name, a.mime, a.size, a.tags, a.note, a.created_at,
            (SELECT COUNT(*) FROM posts p WHERE p.asset_id = a.id) AS used_by
       FROM assets a WHERE a.workspace_id = ? ORDER BY a.created_at DESC`
  ).bind(u.workspace_id).all();
  return json({ assets: results });
}
async function uploadAssets(req, env, u) {
  let form;
  try { form = await req.formData(); } catch { return fail(400, "Upload could not be read."); }
  const files = form.getAll("file").filter((f) => typeof f !== "string");
  if (!files.length) return fail(400, "Choose at least one file.");
  const made = [], skipped = [];
  for (const file of files) {
    const ext = MIME_OK[file.type];
    if (!ext) { skipped.push(`${str(file.name, 60)}: type not allowed`); continue; }
    if (file.size > MAX_UPLOAD) { skipped.push(`${str(file.name, 60)}: over 95 MB`); continue; }
    // The browser's content type is only a claim. Check the first bytes really match it.
    if (!looksLike(file.type, new Uint8Array(await file.slice(0, 16).arrayBuffer()))) { skipped.push(`${str(file.name, 60)}: file contents do not match its type`); continue; }
    const id = uid();
    const key = `${u.workspace_id}/${id}.${ext}`;
    await env.MEDIA.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
    const name = str(file.name, 200) || `upload.${ext}`;
    await env.DB.prepare("INSERT INTO assets (id, workspace_id, r2_key, name, mime, size) VALUES (?,?,?,?,?,?)")
      .bind(id, u.workspace_id, key, name, file.type, file.size).run();
    made.push({ id, name, mime: file.type, size: file.size, tags: "", note: "", used_by: 0 });
  }
  if (made.length) await audit(env, req, u, "asset.upload", made.map((m) => m.name).join(", "));
  return json({ assets: made, skipped }, made.length ? 201 : 400);
}
async function assetFile(env, u, id) {
  const a = await env.DB.prepare("SELECT r2_key, mime, name FROM assets WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).first();
  if (!a) return fail(404, "Not found.");
  const obj = await env.MEDIA.get(a.r2_key);
  if (!obj) return fail(404, "File missing.");
  return new Response(obj.body, {
    headers: {
      "content-type": a.mime,
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=3600",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
async function updateAsset(req, env, u, id) {
  const b = await readJson(req);
  if (!b) return fail(400, "Invalid request");
  const a = await env.DB.prepare("SELECT * FROM assets WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).first();
  if (!a) return fail(404, "Not found.");
  await env.DB.prepare("UPDATE assets SET name=?, tags=?, note=? WHERE id=?")
    .bind(str(b.name, 200, a.name) || a.name, str(b.tags, 200, a.tags), str(b.note, 500, a.note), id).run();
  return json({ ok: true });
}
async function deleteAsset(req, env, u, id) {
  const a = await env.DB.prepare("SELECT r2_key FROM assets WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).first();
  if (!a) return fail(404, "Not found.");
  await env.DB.batch([
    env.DB.prepare("UPDATE posts SET asset_id = NULL WHERE asset_id = ? AND workspace_id = ?").bind(id, u.workspace_id),
    env.DB.prepare("UPDATE site_services SET image = '' WHERE image = ? AND workspace_id = ?").bind("asset:" + id, u.workspace_id),
    env.DB.prepare("UPDATE site_settings SET value = '' WHERE key = 'hero_image' AND value = ? AND workspace_id = ?").bind("asset:" + id, u.workspace_id),
    env.DB.prepare("DELETE FROM assets WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id),
  ]);
  await env.MEDIA.delete(a.r2_key);
  await audit(env, req, u, "asset.delete", id);
  return json({ ok: true });
}

/* leads */
function leadFields(b, e = {}) {
  return {
    org: str(b.org, 200, e.org),
    contact: str(b.contact, 200, e.contact || ""),
    channel: oneOf(b.channel, ["", "email", "whatsapp", "phone", "visit"], e.channel || ""),
    source: str(b.source, 200, e.source || ""),
    stage: oneOf(b.stage, LEAD_STAGES, e.stage || "Lead"),
    observation: str(b.observation, 1000, e.observation || ""),
    notes: str(b.notes, 4000, e.notes || ""),
    do_not_contact: "do_not_contact" in b ? (b.do_not_contact ? 1 : 0) : e.do_not_contact || 0,
    last_contacted: "last_contacted" in b ? (isDate(b.last_contacted) ? b.last_contacted : null) : e.last_contacted ?? null,
  };
}
async function listLeads(env, u) {
  const { results } = await env.DB.prepare("SELECT * FROM leads WHERE workspace_id = ? ORDER BY updated_at DESC").bind(u.workspace_id).all();
  return json({ leads: results });
}
async function createLead(req, env, u) {
  const b = await readJson(req);
  if (!b) return fail(400, "Invalid request");
  const f = leadFields(b);
  if (!f.org) return fail(400, "Organisation name is required.");
  const id = uid();
  await env.DB.prepare(
    `INSERT INTO leads (id, workspace_id, org, contact, channel, source, stage, observation, notes, do_not_contact, last_contacted) VALUES (?,?,?,?,?,?,?,?,?,?,?)`
  ).bind(id, u.workspace_id, f.org, f.contact, f.channel, f.source, f.stage, f.observation, f.notes, f.do_not_contact, f.last_contacted).run();
  await audit(env, req, u, "lead.create", f.org);
  return json({ lead: await env.DB.prepare("SELECT * FROM leads WHERE id = ?").bind(id).first() }, 201);
}
async function updateLead(req, env, u, id) {
  const cur = await env.DB.prepare("SELECT * FROM leads WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).first();
  if (!cur) return fail(404, "Lead not found.");
  const b = await readJson(req);
  if (!b) return fail(400, "Invalid request");
  const f = leadFields(b, cur);
  if (!f.org) return fail(400, "Organisation name is required.");
  await env.DB.prepare(
    `UPDATE leads SET org=?, contact=?, channel=?, source=?, stage=?, observation=?, notes=?, do_not_contact=?, last_contacted=?, updated_at=datetime('now') WHERE id=? AND workspace_id=?`
  ).bind(f.org, f.contact, f.channel, f.source, f.stage, f.observation, f.notes, f.do_not_contact, f.last_contacted, id, u.workspace_id).run();
  await audit(env, req, u, "lead.update", `${f.org} (${f.stage}${f.do_not_contact ? ", do not contact" : ""})`);
  return json({ lead: await env.DB.prepare("SELECT * FROM leads WHERE id = ?").bind(id).first() });
}
async function deleteLead(req, env, u, id) {
  await env.DB.prepare("DELETE FROM leads WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).run();
  await audit(env, req, u, "lead.delete", id);
  return json({ ok: true });
}

/* ---------- router ---------- */

const ID = "([\\w-]{1,64})";

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname, method = req.method;

    // Optional hostname gate. When ADMIN_HOST is set (for example hub.example.com) the admin pages and admin API
    // exist only on that hostname. Every other hostname, including the workers.dev address, answers 404 for them,
    // so a rule or Cloudflare Access policy on the hub hostname cannot be skipped by using another address.
    const hub = (env.ADMIN_HOST || "").trim().toLowerCase();
    const adminPath = p === "/admin" || p.startsWith("/admin/") || p === "/api/admin" || p.startsWith("/api/admin/");
    if (hub && adminPath && url.host.toLowerCase() !== hub) return fail(404, "Not found.");

    if (!p.startsWith("/api/") && !p.startsWith("/media/")) return env.ASSETS.fetch(req);
    try {
      if (p.startsWith("/media/") && method === "GET") return cms.publicMedia(env, p.slice(7));

      // Browser writes must come from this same site. A missing Origin on a write is refused too.
      if (method !== "GET" && method !== "HEAD") {
        const origin = req.headers.get("origin");
        let ok = false;
        try { ok = !!origin && new URL(origin).host === url.host; } catch { ok = false; }
        if (!ok) return fail(403, "Cross-site request blocked.");
      }

      /* public, no login */
      if (p === "/api/public/site" && method === "GET") return cms.publicSite(env);
      if (p === "/api/public/enquiry" && method === "POST") return cms.publicEnquiry(req, env);

      if (!p.startsWith("/api/admin/")) return fail(404, "Not found.");
      const a = p.slice("/api/admin".length); // everything below is the admin API
      let m0;

      if (a === "/state" && method === "GET") {
        // A missing table means schema.sql was never run on this database. Say so plainly, with no detail.
        try {
          const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
          return json({ needsSetup: n === 0 });
        } catch (err) {
          if (/no such table/i.test(String(err && (err.message || err)))) return json({ needsSetup: false, needsSchema: true });
          throw err;
        }
      }
      if (a === "/setup" && method === "POST") return setup(req, env, url);
      if (a === "/recover" && method === "POST") return recover(req, env);
      if (a === "/login" && method === "POST") return login(req, env, url);
      if (a === "/logout" && method === "POST") return logout(req, env, url);

      const u = await getUser(req, env, url);
      if (!u) return fail(401, "Please log in.");

      // A temporary password must be replaced before anything else works.
      if (u.must_change && !["/me", "/password", "/logout"].includes(a)) return json({ error: "Please set a new password first.", must_change: true }, 403);

      if (a === "/me" && method === "GET") return json({ user: { id: u.id, name: u.name, email: u.email, role: u.role, workspace: u.workspace, must_change: !!u.must_change }, pillars: PILLARS, stages: LEAD_STAGES, assistant: chat.chatEnabled(env), assistant_provider: chat.providerName(env) });
      if (a === "/password" && method === "POST") return changePassword(req, env, url, u);
      if (a === "/audit" && method === "GET") return team.listAudit(env, u, url);
      if (a === "/users" && method === "GET") return team.listUsers(env, u);
      if (a === "/users" && method === "POST") return team.createUser(req, env, u);
      m0 = a.match(new RegExp("^/users/" + ID + "$"));
      if (m0 && method === "PUT") return team.updateUser(req, env, u, m0[1]);

      if (a === "/posts" && method === "GET") return listPosts(env, u);
      if (a === "/posts" && method === "POST") return createPost(req, env, u);
      if (a === "/posts/seed" && method === "POST") return seedPosts(env, u);
      let m = a.match(new RegExp("^/posts/" + ID + "$"));
      if (m && method === "PUT") return updatePost(req, env, u, m[1]);
      if (m && method === "DELETE") return deletePost(req, env, u, m[1]);

      if (a === "/library/posters" && method === "GET") return posters.status(env, u);
      if (a === "/library/posters" && method === "POST") return posters.importPosters(req, env, u);
      if (a === "/assets" && method === "GET") return listAssets(env, u);
      if (a === "/assets" && method === "POST") return uploadAssets(req, env, u);
      m = a.match(new RegExp("^/assets/" + ID + "/file$"));
      if (m && method === "GET") return assetFile(env, u, m[1]);
      m = a.match(new RegExp("^/assets/" + ID + "$"));
      if (m && method === "PUT") return updateAsset(req, env, u, m[1]);
      if (m && method === "DELETE") return deleteAsset(req, env, u, m[1]);

      if (a === "/leads" && method === "GET") return listLeads(env, u);
      if (a === "/leads" && method === "POST") return createLead(req, env, u);
      m = a.match(new RegExp("^/leads/" + ID + "$"));
      if (m && method === "PUT") return updateLead(req, env, u, m[1]);
      if (m && method === "DELETE") return deleteLead(req, env, u, m[1]);

      if (a === "/dashboard" && method === "GET") return goals.dashboard(env, u);
      if (a === "/goals" && method === "GET") return goals.listGoals(env, u);
      if (a === "/goals" && method === "POST") return goals.createGoal(req, env, u);
      m = a.match(new RegExp("^/goals/" + ID + "$"));
      if (m && method === "PUT") return goals.updateGoal(req, env, u, m[1]);
      if (m && method === "DELETE") return goals.deleteGoal(req, env, u, m[1]);
      m = a.match(new RegExp("^/goals/" + ID + "/tasks$"));
      if (m && method === "POST") return goals.addTasks(req, env, u, m[1]);
      m = a.match(new RegExp("^/tasks/" + ID + "$"));
      if (m && method === "PUT") return goals.updateTask(req, env, u, m[1]);
      if (m && method === "DELETE") return goals.deleteTask(req, env, u, m[1]);
      /* shared projects */
      if (a === "/projects" && method === "GET") return projects.listProjects(env, u);
      if (a === "/projects" && method === "POST") return projects.createProject(req, env, u);
      if (a === "/projects/next" && method === "GET") return projects.nextWork(env, u);
      m = a.match(new RegExp("^/projects/" + ID + "$"));
      if (m && method === "GET") return projects.getProject(env, u, m[1]);
      if (m && method === "PUT") return projects.updateProject(req, env, u, m[1]);
      if (m && method === "DELETE") return projects.deleteProject(req, env, u, m[1]);
      m = a.match(new RegExp("^/projects/" + ID + "/members$"));
      if (m && method === "POST") return projects.addMember(req, env, u, m[1]);
      m = a.match(new RegExp("^/projects/" + ID + "/members/" + ID + "$"));
      if (m && method === "DELETE") return projects.removeMember(req, env, u, m[1], m[2]);
      m = a.match(new RegExp("^/projects/" + ID + "/requests$"));
      if (m && method === "POST") return projects.createRequest(req, env, u, m[1]);
      m = a.match(new RegExp("^/projects/" + ID + "/comments$"));
      if (m && method === "POST") return projects.addComment(req, env, u, m[1]);
      m = a.match(new RegExp("^/requests/" + ID + "$"));
      if (m && method === "PUT") return projects.updateRequest(req, env, u, m[1]);
      if (m && method === "DELETE") return projects.deleteRequest(req, env, u, m[1]);
      m = a.match(new RegExp("^/comments/" + ID + "$"));
      if (m && method === "DELETE") return projects.deleteComment(req, env, u, m[1]);
      if (a === "/ai/breakdown" && method === "POST") return chat.breakDown(req, env, u);
      if (a === "/ai/post-copy" && method === "POST") return chat.postCopy(req, env, u);
      if (a === "/chat" && method === "POST") return chat.chat(req, env, u);

      /* the website editor */
      if (a === "/site" && method === "GET") return cms.adminSite(env, u);
      if (a === "/site/seed" && method === "POST") return cms.seedSite(req, env, u);
      if (a === "/site/settings" && method === "PUT") return cms.saveSettings(req, env, u);
      if (a === "/site/services" && method === "POST") return cms.createService(req, env, u);
      if (a === "/site/services/order" && method === "PUT") return cms.reorder(req, env, u, "services");
      m = a.match(new RegExp("^/site/services/" + ID + "$"));
      if (m && method === "PUT") return cms.updateService(req, env, u, m[1]);
      if (m && method === "DELETE") return cms.deleteService(req, env, u, m[1]);
      if (a === "/site/steps" && method === "POST") return cms.createStep(req, env, u);
      if (a === "/site/steps/order" && method === "PUT") return cms.reorder(req, env, u, "steps");
      m = a.match(new RegExp("^/site/steps/" + ID + "$"));
      if (m && method === "PUT") return cms.updateStep(req, env, u, m[1]);
      if (m && method === "DELETE") return cms.deleteStep(req, env, u, m[1]);

      if (a === "/enquiries" && method === "GET") return cms.listEnquiries(env, u);
      m = a.match(new RegExp("^/enquiries/" + ID + "$"));
      if (m && method === "PUT") return cms.updateEnquiry(req, env, u, m[1]);
      if (m && method === "DELETE") return cms.deleteEnquiry(req, env, u, m[1]);

      return fail(404, "Not found.");
    } catch (err) {
      // Fail closed: log the detail with a reference, show the visitor nothing but the reference.
      const ref = crypto.randomUUID().slice(0, 8);
      console.error("error", ref, err);
      return fail(500, `Something went wrong. Reference ${ref}.`);
    }
  },
};
