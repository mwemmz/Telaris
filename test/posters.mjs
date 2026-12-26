// One-click import of the nine Telaris posters into the Library. Run after smoke, team and channels on the same dev server.
import fs from "node:fs";
const base = process.env.BASE || "http://localhost:8787";
const PASS = process.env.A_PASS || "a-new-long-password-1";
let pass = 0, failn = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { failn++; console.log("  FAIL", m); } };
const A = "/api/admin";
const J = (m, b) => ({ method: m, headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
async function call(cookie, path, opts = {}) {
  const r = await fetch(base + path, { ...opts, headers: { origin: base, ...(cookie ? { cookie } : {}), ...(opts.headers || {}) } });
  let body = null; try { body = await r.json(); } catch {}
  return { s: r.status, body };
}
async function login(email, password) {
  const r = await fetch(base + A + "/login", { method: "POST", headers: { origin: base, "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
  return (r.headers.get("set-cookie") || "").split(";")[0];
}
const owner = await login("owner@telaris.test", PASS);
const eva = await login("eva@telaris.test", "eva-own-password-12");
const POSTERS = { "p_onestudio.jpg": "One studio. Every digital need.", "p_websitesfound.jpg": "Websites that get you found.", "p_brand.jpg": "A brand people remember.", "p_social.jpg": "Content that gets noticed.", "p_systems.jpg": "Systems built around your business.", "p_automation.jpg": "Let the work run itself.", "p_needwebsite.jpg": "No website, no customers.", "p_stopscroll.jpg": "Posters that stop the scroll.", "p_bakery.jpg": "Concept: a website for a bakery" };

console.log("poster import: who may do it");
let r = await call(null, A + "/library/posters"); ok(r.s === 401, "status needs login");
r = await call(null, A + "/library/posters", { method: "POST" }); ok(r.s === 401, "import needs login");
r = await call(eva, A + "/library/posters"); ok(r.s === 403, "an editor cannot see the import status");
r = await call(eva, A + "/library/posters", { method: "POST" }); ok(r.s === 403, "an editor cannot run the import");
r = await call(owner, A + "/library/posters", { method: "PUT" }); ok(r.s >= 400, "other methods are refused");

// the calendar needs its starter posts (the channels test normally adds them)
r = await call(owner, A + "/posts"); if (!r.body.posts.some((p) => p.hook === POSTERS["p_brand.jpg"])) await call(owner, A + "/posts/seed", { method: "POST" });
r = await call(owner, A + "/posts");
const find = (hook) => r.body.posts.find((p) => p.hook === hook);
ok(Object.values(POSTERS).every((h) => find(h) && !find(h).asset_id), "the nine starter posts exist and have no image yet");

console.log("poster import: first run");
r = await call(owner, A + "/library/posters");
ok(r.s === 200 && r.body.total === 9 && r.body.in_library === 0 && r.body.posts_without_image === 9 && r.body.pending === true, "status says nine posters and nine posts are waiting");
r = await call(owner, A + "/library/posters", { method: "POST" });
ok(r.s === 200 && r.body.added === 9 && r.body.linked === 9 && r.body.skipped.length === 0, "owner imports: 9 added, 9 linked, nothing skipped");
const assets = (await call(owner, A + "/assets")).body.assets;
for (const [file, hook] of Object.entries(POSTERS)) {
  const a = assets.find((x) => x.name === file);
  ok(a && a.mime === "image/jpeg", `${file} is in the Library as a JPEG`);
  const bytes = Buffer.from(await (await fetch(base + A + `/assets/${a.id}/file`, { headers: { cookie: owner, origin: base } })).arrayBuffer());
  ok(bytes.equals(fs.readFileSync("public/img/" + file)), `${file} stored byte for byte as shipped`);
  const posts = (await call(owner, A + "/posts")).body.posts;
  ok(posts.find((p) => p.hook === hook).asset_id === a.id, `${file} is on the post "${hook}"`);
}
let posts = (await call(owner, A + "/posts")).body.posts;
ok(posts.filter((p) => !Object.values(POSTERS).includes(p.hook)).every((p) => !p.asset_id), "posts with no matching poster are left without an image");
r = await call(owner, A + "/library/posters"); ok(r.body.pending === false && r.body.in_library === 9 && r.body.posts_without_image === 0, "status now says nothing is pending");
r = await call(owner, A + "/audit"); ok(r.body.audit.some((x) => x.action === "asset.import_posters" && x.detail === "9 added, 9 linked"), "the import is in the activity record");

console.log("poster import: running it again");
r = await call(owner, A + "/library/posters", { method: "POST" });
ok(r.s === 200 && r.body.added === 0 && r.body.linked === 0, "a second run adds and links nothing");
ok((await call(owner, A + "/assets")).body.assets.filter((x) => /^p_.*\.jpg$/.test(x.name)).length === 9, "still exactly nine poster files in the Library");

console.log("poster import: never overwrites a person's choice");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64");
const fd = new FormData(); fd.append("file", new Blob([png], { type: "image/png" }), "my-own.png");
r = await call(owner, A + "/assets", { method: "POST", body: fd }); ok(r.s === 201, "upload a different image of my own");
const mine = r.body.assets[0].id;
posts = (await call(owner, A + "/posts")).body.posts;
const brand = posts.find((p) => p.hook === POSTERS["p_brand.jpg"]), social = posts.find((p) => p.hook === POSTERS["p_social.jpg"]);
const putPost = (p, asset_id) => call(owner, A + `/posts/${p.id}`, J("PUT", { ...p, platforms: p.platforms.split(","), asset_id }));
r = await putPost(brand, mine); ok(r.s === 200, "put my own image on one poster post");
r = await putPost(social, null); ok(r.s === 200, "take the image off another");
r = await call(owner, A + "/library/posters"); ok(r.body.pending === true && r.body.posts_without_image === 1, "status sees the one post without an image");
r = await call(owner, A + "/library/posters", { method: "POST" });
ok(r.body.added === 0 && r.body.linked === 1, "import only fills the empty post");
posts = (await call(owner, A + "/posts")).body.posts;
ok(posts.find((p) => p.hook === POSTERS["p_brand.jpg"]).asset_id === mine, "the post with my own image keeps it");
ok(posts.find((p) => p.hook === POSTERS["p_social.jpg"]).asset_id === (await call(owner, A + "/assets")).body.assets.find((x) => x.name === "p_social.jpg").id, "the empty post got its poster");

console.log("poster import: admins may, and a deleted poster comes back");
r = await call(owner, A + "/users", J("POST", { name: "Pat Admin", email: "pat@telaris.test", role: "admin", password: "temp-password-3456" }));
let pat = await login("pat@telaris.test", "temp-password-3456");
await call(pat, A + "/password", J("POST", { current: "temp-password-3456", next: "pat-own-password-12" }));
pat = await login("pat@telaris.test", "pat-own-password-12");
const au = (await call(owner, A + "/assets")).body.assets.find((x) => x.name === "p_systems.jpg");
r = await call(owner, A + `/assets/${au.id}`, { method: "DELETE" }); ok(r.s === 200, "delete one poster from the Library");
r = await call(pat, A + "/library/posters", { method: "POST" });
ok(r.s === 200 && r.body.added === 1 && r.body.linked === 1, "an admin can run it, and it restores just the missing poster");

console.log(`\n${pass} passed, ${failn} failed`);
process.exit(failn ? 1 : 0);
