import { json, fail, uid, readJson, str, oneOf, isUuid, ipHash, hits, recordHit, audit } from "./util.js";
import { STATIC_IMAGES, DEFAULT_SETTINGS, DEFAULT_SERVICES, DEFAULT_STEPS } from "./site-defaults.js";

const SIZES = ["feature", "half", "third"];
const STYLES = ["plain", "pattern", "soft", "accent"];
const LINKS = ["", "#auto", "#start", "#how", "#what"];
const NEEDS = ["Posters and design", "Brand kit", "Social media", "Website", "Business system", "Automation", "Not sure yet"];
const TIMINGS = ["", "As soon as possible", "Within 3 months", "Just exploring"];
const MAX_SERVICES = 24, MAX_STEPS = 8;
const SOCIAL_HOSTS = {
  facebook: ["facebook.com", "fb.com", "fb.me"],
  instagram: ["instagram.com"],
  tiktok: ["tiktok.com"],
};

/* ---------- validation ---------- */

// Social links must be https and on the platform's own domain, so a typo or a hijacked account
// can never put a javascript: or look-alike link on the public site.
function cleanSocial(kind, v) {
  const s = str(v, 300);
  if (!s) return "";
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  const h = u.hostname.toLowerCase();
  return SOCIAL_HOSTS[kind].some((d) => h === d || h.endsWith("." + d)) ? u.href : null;
}

// An image reference is empty, one of the shipped posters, or an image from the media library.
async function cleanImage(env, wid, v) {
  const s = str(v, 120);
  if (!s) return "";
  if (STATIC_IMAGES.includes(s)) return s;
  const m = s.match(/^asset:([0-9a-f-]{36})$/);
  if (!m || !isUuid(m[1])) return null;
  const a = await env.DB.prepare("SELECT mime FROM assets WHERE id = ? AND workspace_id = ?").bind(m[1], wid).first();
  return a && a.mime.startsWith("image/") ? s : null;
}

const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS);

async function cleanSettings(env, wid, b) {
  const out = {}, errors = [];
  for (const k of SETTING_KEYS) {
    if (!(k in b)) continue;
    const v = b[k];
    switch (k) {
      case "hero_line1": case "hero_line2": out[k] = str(v, 80); if (!out[k]) errors.push("Headline lines cannot be empty."); break;
      case "hero_lead": out[k] = str(v, 220); break;
      case "hero_image_alt": out[k] = str(v, 140); break;
      case "footer": out[k] = str(v, 160); break;
      case "hero_image": { const i = await cleanImage(env, wid, v); if (i === null) errors.push("That hero image is not allowed."); else out[k] = i; break; }
      case "whatsapp": { const d = str(v, 30).replace(/[\s+()-]/g, ""); if (d && !/^\d{8,15}$/.test(d)) errors.push("WhatsApp number: digits only, with country code, for example 260971234567."); else out[k] = d; break; }
      case "email": { const e = str(v, 120).toLowerCase(); if (e && !/^[^@\s<>"']+@[^@\s<>"']+\.[^@\s<>"']+$/.test(e)) errors.push("Email address is not valid."); else out[k] = e; break; }
      case "facebook": case "instagram": case "tiktok": { const l = cleanSocial(k, v); if (l === null) errors.push(`${k}: use a full https link on ${SOCIAL_HOSTS[k][0]}.`); else out[k] = l; break; }
    }
  }
  return { out, errors };
}

async function cleanService(env, wid, b, cur = {}) {
  const f = {
    title: str(b.title, 60, cur.title),
    body: str(b.body, 240, cur.body || ""),
    image_alt: str(b.image_alt, 140, cur.image_alt || ""),
    size: oneOf(b.size, SIZES, cur.size || "third"),
    style: oneOf(b.style, STYLES, cur.style || "plain"),
    link: oneOf(b.link, LINKS, cur.link || ""),
    link_label: str(b.link_label, 30, cur.link_label || ""),
    visible: "visible" in b ? (b.visible ? 1 : 0) : cur.visible ?? 1,
    image: cur.image || "",
  };
  if ("image" in b) { const i = await cleanImage(env, wid, b.image); if (i === null) return { error: "That image is not allowed." }; f.image = i; }
  if (!f.title) return { error: "A title is required." };
  if (f.link && !f.link_label) f.link_label = "Learn more";
  if (!f.link) f.link_label = "";
  return { f };
}

/* ---------- reading the site ---------- */

async function publicWorkspaceId(env) {
  const w = await env.DB.prepare("SELECT id FROM workspaces ORDER BY created_at, id LIMIT 1").first();
  return w ? w.id : null;
}
const imgUrl = (ref) => (ref && ref.startsWith("asset:") ? "/media/" + ref.slice(6) : ref || "");

async function loadSite(env, wid) {
  const [s, sv, st] = await Promise.all([
    env.DB.prepare("SELECT key, value FROM site_settings WHERE workspace_id = ?").bind(wid).all(),
    env.DB.prepare("SELECT * FROM site_services WHERE workspace_id = ? ORDER BY sort, rowid").bind(wid).all(),
    env.DB.prepare("SELECT * FROM site_steps WHERE workspace_id = ? ORDER BY sort, rowid").bind(wid).all(),
  ]);
  const settings = {}; s.results.forEach((r) => { settings[r.key] = r.value; });
  return { settings, services: sv.results, steps: st.results, seeded: settings._seeded === "1" };
}

function shape(site) {
  const g = site.settings;
  return {
    hero: { line1: g.hero_line1, line2: g.hero_line2, lead: g.hero_lead, image: imgUrl(g.hero_image), image_alt: g.hero_image_alt },
    contact: { whatsapp: g.whatsapp || "", email: g.email || "", facebook: g.facebook || "", instagram: g.instagram || "", tiktok: g.tiktok || "" },
    footer: g.footer,
    services: site.services.filter((x) => x.visible).map((x) => ({
      title: x.title, body: x.body, image: imgUrl(x.image), image_alt: x.image_alt, size: x.size, style: x.style, link: x.link, link_label: x.link_label,
    })),
    steps: site.steps.filter((x) => x.visible).map((x) => ({ title: x.title, body: x.body })),
  };
}

// Public: what visitors see. Before the owner has loaded or edited content, the built-in defaults are shown.
export async function publicSite(env) {
  const wid = await publicWorkspaceId(env);
  const site = wid ? await loadSite(env, wid) : null;
  const headers = { "cache-control": "public, max-age=60, stale-while-revalidate=300" };
  if (!site || !site.seeded) {
    const d = { settings: { ...DEFAULT_SETTINGS, ...(site ? site.settings : {}) }, services: DEFAULT_SERVICES.map(([title, body, image, size, style, link, link_label]) => ({ title, body, image, image_alt: "", size, style, link, link_label, visible: 1 })), steps: DEFAULT_STEPS.map(([title, body]) => ({ title, body, visible: 1 })) };
    return json(shape(d), 200, headers);
  }
  site.settings = { ...DEFAULT_SETTINGS, ...site.settings };
  return json(shape(site), 200, headers);
}

// Public: an image from the media library, but only while the live site is actually using it.
export async function publicMedia(env, id) {
  if (!isUuid(id)) return fail(404, "Not found.");
  const a = await env.DB.prepare(
    `SELECT a.r2_key, a.mime FROM assets a
      WHERE a.id = ? AND a.mime LIKE 'image/%'
        AND ( EXISTS (SELECT 1 FROM site_services s WHERE s.workspace_id = a.workspace_id AND s.visible = 1 AND s.image = 'asset:' || a.id)
           OR EXISTS (SELECT 1 FROM site_settings t WHERE t.workspace_id = a.workspace_id AND t.key = 'hero_image' AND t.value = 'asset:' || a.id) )`
  ).bind(id).first();
  if (!a) return fail(404, "Not found.");
  const obj = await env.MEDIA.get(a.r2_key);
  if (!obj) return fail(404, "Not found.");
  return new Response(obj.body, { headers: {
    "content-type": a.mime, "x-content-type-options": "nosniff", "cache-control": "public, max-age=3600",
    "content-security-policy": "default-src 'none'; sandbox", "cross-origin-resource-policy": "same-origin",
  } });
}

/* ---------- public enquiry form ---------- */

export async function publicEnquiry(req, env) {
  const b = await readJson(req, 8 * 1024);
  if (!b) return fail(400, "Invalid request.");
  const ip = await ipHash(req, env);
  // Limits: 5 an hour per visitor, 100 a day for the whole site, so the inbox cannot be flooded.
  if ((await hits(env, `enq:ip:${ip}`, 60)) >= 5 || (await hits(env, "enq:all", 1440)) >= 100) return fail(429, "Too many messages. Please try again later.");
  await recordHit(env, `enq:ip:${ip}`); await recordHit(env, "enq:all");
  if (typeof b.website === "string" && b.website.trim()) return json({ ok: true }); // honeypot: pretend success, store nothing
  const reach = str(b.reach, 120);
  const isEmail = /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(reach);
  const isPhone = /^[+()\d\s-]{7,20}$/.test(reach);
  if (!isEmail && !isPhone) return fail(400, "Please give a phone number, WhatsApp number or email so we can reply.");
  const needs = (Array.isArray(b.needs) ? b.needs : []).filter((n) => NEEDS.includes(n)).slice(0, 7).join(", ");
  const wid = await publicWorkspaceId(env);
  if (!wid) return fail(503, "Not available yet.");
  await env.DB.prepare("INSERT INTO enquiries (id, workspace_id, needs, business, about, timing, reach, ip_hash) VALUES (?,?,?,?,?,?,?,?)")
    .bind(uid(), wid, needs, str(b.business, 120), str(b.about, 300), oneOf(b.timing, TIMINGS, ""), reach, ip).run();
  return json({ ok: true }, 201);
}

/* ---------- admin: site content ---------- */

export async function adminSite(env, u) {
  const site = await loadSite(env, u.workspace_id);
  return json({
    seeded: site.seeded,
    settings: { ...DEFAULT_SETTINGS, ...site.settings },
    services: site.services, steps: site.steps,
    staticImages: STATIC_IMAGES, limits: { services: MAX_SERVICES, steps: MAX_STEPS },
  });
}

// Copies the built-in content into the database so it can be edited. Owner only, once.
export async function seedSite(req, env, u) {
  if (u.role !== "owner") return fail(403, "Owners only.");
  const site = await loadSite(env, u.workspace_id);
  if (site.seeded) return fail(409, "The site content is already loaded.");
  const wid = u.workspace_id;
  const stmts = [];
  for (const [k, v] of Object.entries({ ...DEFAULT_SETTINGS, ...site.settings })) {
    stmts.push(env.DB.prepare("INSERT OR REPLACE INTO site_settings (workspace_id, key, value) VALUES (?,?,?)").bind(wid, k, v));
  }
  DEFAULT_SERVICES.forEach(([title, body, image, size, style, link, label], i) =>
    stmts.push(env.DB.prepare("INSERT INTO site_services (id, workspace_id, title, body, image, size, style, link, link_label, sort) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(uid(), wid, title, body, image, size, style, link, label, i)));
  DEFAULT_STEPS.forEach(([title, body], i) =>
    stmts.push(env.DB.prepare("INSERT INTO site_steps (id, workspace_id, title, body, sort) VALUES (?,?,?,?,?)").bind(uid(), wid, title, body, i)));
  stmts.push(env.DB.prepare("INSERT OR REPLACE INTO site_settings (workspace_id, key, value) VALUES (?, '_seeded', '1')").bind(wid));
  await env.DB.batch(stmts);
  await audit(env, req, u, "site.seed");
  return adminSite(env, u);
}

async function requireSeeded(env, u) {
  const r = await env.DB.prepare("SELECT value FROM site_settings WHERE workspace_id = ? AND key = '_seeded'").bind(u.workspace_id).first();
  return r && r.value === "1";
}

export async function saveSettings(req, env, u) {
  const b = await readJson(req);
  if (!b) return fail(400, "Invalid request.");
  if (!(await requireSeeded(env, u))) return fail(409, "Load the starter content first.");
  const { out, errors } = await cleanSettings(env, u.workspace_id, b);
  if (errors.length) return fail(400, errors[0]);
  const stmts = Object.entries(out).map(([k, v]) => env.DB.prepare("INSERT OR REPLACE INTO site_settings (workspace_id, key, value) VALUES (?,?,?)").bind(u.workspace_id, k, v));
  if (stmts.length) await env.DB.batch(stmts);
  await audit(env, req, u, "site.settings", Object.keys(out).join(","));
  return adminSite(env, u);
}

export async function createService(req, env, u) {
  const b = await readJson(req);
  if (!b) return fail(400, "Invalid request.");
  if (!(await requireSeeded(env, u))) return fail(409, "Load the starter content first.");
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM site_services WHERE workspace_id = ?").bind(u.workspace_id).first();
  if (n >= MAX_SERVICES) return fail(400, `You can have up to ${MAX_SERVICES} services.`);
  const { f, error } = await cleanService(env, u.workspace_id, b);
  if (error) return fail(400, error);
  const id = uid();
  await env.DB.prepare("INSERT INTO site_services (id, workspace_id, title, body, image, image_alt, size, style, link, link_label, sort, visible) VALUES (?,?,?,?,?,?,?,?,?,?, (SELECT COALESCE(MAX(sort),0)+1 FROM site_services WHERE workspace_id = ?), ?)")
    .bind(id, u.workspace_id, f.title, f.body, f.image, f.image_alt, f.size, f.style, f.link, f.link_label, u.workspace_id, f.visible).run();
  await audit(env, req, u, "site.service.create", f.title);
  return adminSite(env, u);
}
export async function updateService(req, env, u, id) {
  const cur = await env.DB.prepare("SELECT * FROM site_services WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).first();
  if (!cur) return fail(404, "Not found.");
  const b = await readJson(req);
  if (!b) return fail(400, "Invalid request.");
  const { f, error } = await cleanService(env, u.workspace_id, b, cur);
  if (error) return fail(400, error);
  await env.DB.prepare("UPDATE site_services SET title=?, body=?, image=?, image_alt=?, size=?, style=?, link=?, link_label=?, visible=?, updated_at=datetime('now') WHERE id=? AND workspace_id=?")
    .bind(f.title, f.body, f.image, f.image_alt, f.size, f.style, f.link, f.link_label, f.visible, id, u.workspace_id).run();
  await audit(env, req, u, "site.service.update", f.title);
  return adminSite(env, u);
}
export async function deleteService(req, env, u, id) {
  const r = await env.DB.prepare("DELETE FROM site_services WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).run();
  if (!r.meta.changes) return fail(404, "Not found.");
  await audit(env, req, u, "site.service.delete", id);
  return adminSite(env, u);
}

export async function createStep(req, env, u) {
  const b = await readJson(req);
  if (!b) return fail(400, "Invalid request.");
  if (!(await requireSeeded(env, u))) return fail(409, "Load the starter content first.");
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM site_steps WHERE workspace_id = ?").bind(u.workspace_id).first();
  if (n >= MAX_STEPS) return fail(400, `You can have up to ${MAX_STEPS} steps.`);
  const title = str(b.title, 40);
  if (!title) return fail(400, "A title is required.");
  await env.DB.prepare("INSERT INTO site_steps (id, workspace_id, title, body, sort, visible) VALUES (?,?,?,?, (SELECT COALESCE(MAX(sort),0)+1 FROM site_steps WHERE workspace_id = ?), 1)")
    .bind(uid(), u.workspace_id, title, str(b.body, 240), u.workspace_id).run();
  await audit(env, req, u, "site.step.create", title);
  return adminSite(env, u);
}
export async function updateStep(req, env, u, id) {
  const cur = await env.DB.prepare("SELECT * FROM site_steps WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).first();
  if (!cur) return fail(404, "Not found.");
  const b = await readJson(req);
  if (!b) return fail(400, "Invalid request.");
  const title = str(b.title, 40, cur.title);
  if (!title) return fail(400, "A title is required.");
  await env.DB.prepare("UPDATE site_steps SET title=?, body=?, visible=? WHERE id=? AND workspace_id=?")
    .bind(title, str(b.body, 240, cur.body), "visible" in b ? (b.visible ? 1 : 0) : cur.visible, id, u.workspace_id).run();
  await audit(env, req, u, "site.step.update", title);
  return adminSite(env, u);
}
export async function deleteStep(req, env, u, id) {
  const r = await env.DB.prepare("DELETE FROM site_steps WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).run();
  if (!r.meta.changes) return fail(404, "Not found.");
  await audit(env, req, u, "site.step.delete", id);
  return adminSite(env, u);
}

// Reorder: the body is the full list of ids in the new order. Every id must belong to this workspace.
export async function reorder(req, env, u, table) {
  const b = await readJson(req);
  const ids = b && Array.isArray(b.ids) ? b.ids.filter(isUuid) : [];
  const t = table === "services" ? "site_services" : "site_steps";
  const own = await env.DB.prepare(`SELECT id FROM ${t} WHERE workspace_id = ?`).bind(u.workspace_id).all();
  const have = new Set(own.results.map((r) => r.id));
  if (!ids.length || ids.length !== have.size || !ids.every((i) => have.has(i)) || new Set(ids).size !== ids.length) return fail(400, "Invalid order.");
  await env.DB.batch(ids.map((id, i) => env.DB.prepare(`UPDATE ${t} SET sort = ? WHERE id = ? AND workspace_id = ?`).bind(i, id, u.workspace_id)));
  await audit(env, req, u, "site.reorder", table);
  return adminSite(env, u);
}

/* ---------- admin: enquiries ---------- */
export async function listEnquiries(env, u) {
  const { results } = await env.DB.prepare("SELECT id, needs, business, about, timing, reach, status, created_at FROM enquiries WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 200").bind(u.workspace_id).all();
  return json({ enquiries: results });
}
export async function updateEnquiry(req, env, u, id) {
  const b = await readJson(req);
  if (!b) return fail(400, "Invalid request.");
  const r = await env.DB.prepare("UPDATE enquiries SET status = ? WHERE id = ? AND workspace_id = ?").bind(oneOf(b.status, ["New", "Handled"], "New"), id, u.workspace_id).run();
  if (!r.meta.changes) return fail(404, "Not found.");
  return listEnquiries(env, u);
}
export async function deleteEnquiry(req, env, u, id) {
  await env.DB.prepare("DELETE FROM enquiries WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).run();
  await audit(env, req, u, "enquiry.delete", id);
  return listEnquiries(env, u);
}

export async function listAudit(env, u) {
  const { results } = await env.DB.prepare("SELECT action, detail, at FROM audit_log WHERE workspace_id = ? ORDER BY id DESC LIMIT 100").bind(u.workspace_id).all();
  return json({ audit: results });
}
