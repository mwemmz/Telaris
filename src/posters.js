// The Telaris posters that ship with the site (public/img). One click copies them into the Library
// and puts each on the starter post it belongs to. Nothing here comes from the request, so there is no
// file name or path for a caller to influence.
import { json, fail, uid, audit } from "./util.js";

export const POSTERS = [
  ["p_onestudio.jpg", "One studio. Every digital need."],
  ["p_websitesfound.jpg", "Websites that get you found."],
  ["p_brand.jpg", "A brand people remember."],
  ["p_social.jpg", "Content that gets noticed."],
  ["p_systems.jpg", "Systems built around your business."],
  ["p_automation.jpg", "Let the work run itself."],
  ["p_needwebsite.jpg", "No website, no customers."],
  ["p_stopscroll.jpg", "Posters that stop the scroll."],
  ["p_bakery.jpg", "Concept: a website for a bakery"],
];
const MAX_POSTER = 5 * 1024 * 1024;
const canManage = (u) => u.role === "owner" || u.role === "admin";
const marks = (n) => Array(n).fill("?").join(",");

export async function status(env, u) {
  if (!canManage(u)) return fail(403, "Owners and admins only.");
  const files = POSTERS.map((p) => p[0]), hooks = POSTERS.map((p) => p[1]);
  const inLib = (await env.DB.prepare(`SELECT COUNT(DISTINCT name) AS n FROM assets WHERE workspace_id = ? AND name IN (${marks(files.length)})`).bind(u.workspace_id, ...files).first()).n;
  const open = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM posts WHERE workspace_id = ? AND hook IN (${marks(hooks.length)}) AND (asset_id IS NULL OR asset_id = '')`).bind(u.workspace_id, ...hooks).first()).n;
  return json({ total: POSTERS.length, in_library: inLib, posts_without_image: open, pending: inLib < POSTERS.length || open > 0 });
}

export async function importPosters(req, env, u) {
  if (!canManage(u)) return fail(403, "Owners and admins only.");
  const w = u.workspace_id;
  let added = 0, linked = 0;
  const skipped = [];
  for (const [file, hook] of POSTERS) {
    let asset = await env.DB.prepare("SELECT id FROM assets WHERE workspace_id = ? AND name = ? ORDER BY created_at LIMIT 1").bind(w, file).first();
    if (!asset) {
      let res;
      try { res = await env.ASSETS.fetch(new Request(new URL("/img/" + file, req.url))); } catch { res = null; }
      if (!res || !res.ok || !(res.headers.get("content-type") || "").startsWith("image/jpeg")) { skipped.push(`${file}: not found in the site files`); continue; }
      const buf = await res.arrayBuffer(), b = new Uint8Array(buf.slice(0, 3));
      if (buf.byteLength > MAX_POSTER || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) { skipped.push(`${file}: not a usable JPEG`); continue; }
      const id = uid(), key = `${w}/${id}.jpg`;
      await env.MEDIA.put(key, buf, { httpMetadata: { contentType: "image/jpeg" } });
      await env.DB.prepare("INSERT INTO assets (id, workspace_id, r2_key, name, mime, size, tags) VALUES (?,?,?,?,?,?,?)").bind(id, w, key, file, "image/jpeg", buf.byteLength, "poster").run();
      asset = { id };
      added++;
    }
    // Only posts that have no image yet; a post that already has one is never changed.
    const r = await env.DB.prepare("UPDATE posts SET asset_id = ?, updated_at = datetime('now') WHERE workspace_id = ? AND hook = ? AND (asset_id IS NULL OR asset_id = '')").bind(asset.id, w, hook).run();
    linked += (r.meta && r.meta.changes) || 0;
  }
  await audit(env, req, u, "asset.import_posters", `${added} added, ${linked} linked`);
  return json({ added, linked, skipped, total: POSTERS.length });
}
