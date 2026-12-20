// Run with the dev server up (npm run dev) and a fresh local database. Needs SETUP_CODE in .dev.vars.
// Every test that says "refused" tries something an attacker would try and expects a rejection.
const base = process.env.BASE || "http://localhost:8787";
const CODE = process.env.SETUP_CODE || "local-dev-setup-code";
let cookie = "";
let pass = 0, failn = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { failn++; console.log("  FAIL", m); } };
async function api(path, opts = {}) {
  const headers = { origin: base, ...(opts.headers || {}) };
  if (cookie && !opts.nocookie) headers.cookie = cookie;
  for (const k of Object.keys(headers)) if (headers[k] === null) delete headers[k];
  const r = await fetch(base + path, { ...opts, headers, redirect: "manual" });
  const sc = r.headers.get("set-cookie");
  if (sc && !opts.nocookie) cookie = sc.split(";")[0];
  let body = null; const ct = r.headers.get("content-type") || "";
  if (ct.includes("json")) body = await r.json(); else if (!(opts.raw)) await r.arrayBuffer();
  return { s: r.status, body, r };
}
const J = (b, extra = {}) => ({ method: "POST", headers: { "content-type": "application/json", ...extra }, body: JSON.stringify(b) });
const put = (b) => ({ method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
const A = "/api/admin";

console.log("public site before anything is set up");
let r = await api("/api/public/site", { nocookie: true }); ok(r.s === 200 && r.body.services.length === 6 && r.body.steps.length === 3, "built-in content is served");
ok(r.body.services.every((s) => !s.image || s.image.startsWith("/img/")), "built-in images are shipped files only");
r = await api("/", { raw: true }); const csp = r.r.headers.get("content-security-policy") || "";
ok(r.s === 200, "home page loads"); 
console.log("  (headers on static pages come from public/_headers; wrangler dev applies them)");
ok(/script-src 'self'/.test(csp) && !/unsafe-inline/.test(csp.split("style-src")[0] || ""), "home page CSP has no inline scripts");
r = await api("/admin/", { raw: true }); ok((r.r.headers.get("x-robots-tag") || "").includes("noindex"), "admin page is noindex");

console.log("login and setup");
r = await api(A + "/state"); ok(r.body.needsSetup === true, "fresh db needs setup");
r = await api(A + "/posts"); ok(r.s === 401, "posts need login");
r = await api(A + "/site"); ok(r.s === 401, "site editor needs login");
r = await api(A + "/enquiries"); ok(r.s === 401, "enquiries need login");
r = await api(A + "/audit"); ok(r.s === 401, "audit needs login");
r = await api(A + "/setup", J({ name: "Chim", workspace: "Telaris", email: "owner@telaris.test", password: "a-long-test-password" })); ok(r.s === 403, "setup without the code refused");
r = await api(A + "/setup", J({ setup_code: "wrong-code-wrong", name: "Chim", workspace: "Telaris", email: "owner@telaris.test", password: "a-long-test-password" })); ok(r.s === 403, "setup with a wrong code refused");
r = await api(A + "/setup", J({ setup_code: CODE, name: "Chim", workspace: "Telaris", email: "a@b.co", password: "short" })); ok(r.s === 400, "short password refused");
r = await api(A + "/setup", { ...J({ setup_code: CODE, name: "Chim", workspace: "Telaris", email: "owner@telaris.test", password: "a-long-test-password" }), headers: { "content-type": "application/json", origin: null }, nocookie: true }); ok(r.s === 403, "setup with no Origin header refused");
r = await api(A + "/setup", J({ setup_code: CODE, name: "Chim", workspace: "Telaris", email: "owner@telaris.test", password: "a-long-test-password" }, { origin: "https://evil.example" })); ok(r.s === 403, "setup from another site refused");
r = await api(A + "/setup", J({ setup_code: CODE, name: "Chim", workspace: "Telaris", email: "owner@telaris.test", password: "a-long-test-password" })); ok(r.s === 200, "setup works with the code and logs in");
r = await api(A + "/setup", J({ setup_code: CODE, name: "X", workspace: "Y", email: "x@y.co", password: "another-long-password" })); ok(r.s === 409, "setup only once");
r = await api(A + "/me"); ok(r.body.user.workspace === "Telaris", "me returns workspace");
r = await api(A + "/posts", J({ hook: "x", post_date: "2026-12-21" }, { origin: "https://evil.example" })); ok(r.s === 403, "write from another site refused (CSRF)");
r = await api(A + "/posts", { method: "POST", headers: { "content-type": "application/json", origin: null }, body: "{}" }); ok(r.s === 403, "write with no Origin refused");
{
  const saved = cookie; cookie = "";
  for (let i = 0; i < 5; i++) await api(A + "/login", J({ email: "nobody@telaris.test", password: "wrong-wrong-wrong" }));
  r = await api(A + "/login", J({ email: "nobody@telaris.test", password: "wrong-wrong-wrong" })); ok(r.s === 429, "login locked after repeated failures");
  r = await api(A + "/login", J({ email: "owner@telaris.test", password: "not-the-password" })); ok(r.s === 401, "wrong password refused");
  r = await api(A + "/login", J({ email: "owner@telaris.test", password: "a-long-test-password" })); ok(r.s === 200, "right password logs in");
  cookie = cookie || saved;
}

console.log("calendar, library, leads");
r = await api(A + "/posts/seed", { method: "POST" }); ok(r.body.added === 17, "starter calendar imported (17)");
r = await api(A + "/posts"); ok(r.body.posts.length === 17, "17 posts listed");
const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
const up = async (bytes, name, type) => { const fd = new FormData(); fd.append("file", new Blob([bytes], { type }), name); return api(A + "/assets", { method: "POST", body: fd }); };
r = await up(png, "tiny.png", "image/png"); ok(r.s === 201, "real PNG uploaded");
const assetId = r.body.assets[0].id;
r = await up(new TextEncoder().encode("<script>alert(1)</script>"), "evil.png", "image/png"); ok(r.s === 400 && r.body.skipped[0].includes("do not match"), "script disguised as PNG refused");
r = await up(new TextEncoder().encode("<svg onload=alert(1)>"), "x.svg", "image/svg+xml"); ok(r.s === 400, "SVG upload refused");
r = await api(`${A}/assets/${assetId}/file`, { raw: true }); ok(r.s === 200 && r.r.headers.get("x-content-type-options") === "nosniff" && /sandbox/.test(r.r.headers.get("content-security-policy") || ""), "admin file served nosniff + sandbox");
r = await api(`/media/${assetId}`, { nocookie: true, raw: true }); ok(r.s === 404, "library image is private until the site uses it");
r = await api(`${A}/posts/00000000-0000-0000-0000-000000000000`, put({ hook: "x" })); ok(r.s === 404, "unknown post is 404");

console.log("website editor");
r = await api(A + "/site/settings", put({ hero_line1: "Hi" })); ok(r.s === 409, "cannot save before loading content");
r = await api(A + "/site"); ok(r.body.seeded === false, "site not loaded yet");
r = await api(A + "/site/seed", { method: "POST" }); ok(r.s === 200 && r.body.seeded && r.body.services.length === 6, "starter site content loaded");
r = await api(A + "/site/seed", { method: "POST" }); ok(r.s === 409, "load only once");
r = await api(A + "/site/settings", put({ facebook: "javascript:alert(1)" })); ok(r.s === 400, "javascript: link refused");
r = await api(A + "/site/settings", put({ facebook: "https://evil.example/facebook.com" })); ok(r.s === 400, "look-alike domain refused");
r = await api(A + "/site/settings", put({ instagram: "http://instagram.com/telaris" })); ok(r.s === 400, "non-https link refused");
r = await api(A + "/site/settings", put({ whatsapp: "abc" })); ok(r.s === 400, "bad WhatsApp number refused");
r = await api(A + "/site/settings", put({ email: "not an email" })); ok(r.s === 400, "bad email refused");
r = await api(A + "/site/settings", put({ hero_image: "/img/../../etc/passwd" })); ok(r.s === 400, "path trick in image refused");
r = await api(A + "/site/settings", put({ hero_image: "https://evil.example/x.png" })); ok(r.s === 400, "outside image refused");
r = await api(A + "/site/settings", put({ hero_image: "asset:00000000-0000-0000-0000-000000000000" })); ok(r.s === 400, "unknown library image refused");
r = await api(A + "/site/settings", put({ hero_line1: "Brand. Build.", whatsapp: "+260 97 123 4567", email: "Hello@Telaris.test", facebook: "https://www.facebook.com/telaris", instagram: "https://instagram.com/telaris", tiktok: "https://www.tiktok.com/@telaris" })); ok(r.s === 200 && r.body.settings.whatsapp === "260971234567" && r.body.settings.email === "hello@telaris.test", "valid settings saved and cleaned");
r = await api("/api/public/site", { nocookie: true }); ok(r.body.hero.line1 === "Brand. Build." && r.body.contact.tiktok.includes("tiktok.com"), "public site shows the edit");
r = await api(A + "/site/settings", put({ hero_image: "asset:" + assetId })); ok(r.s === 200, "library image set as hero");
r = await api(`/media/${assetId}`, { nocookie: true, raw: true }); ok(r.s === 200 && r.r.headers.get("content-type") === "image/png" && /sandbox/.test(r.r.headers.get("content-security-policy") || ""), "image is public only while the site uses it");
let site = (await api(A + "/site")).body;
const sv = site.services;
r = await api(A + "/site/services", J({ title: "<img src=x onerror=alert(1)>", body: "b", size: "huge", style: "neon", link: "javascript:alert(1)", link_label: "Go" })); site = r.body;
const added = site.services[site.services.length - 1];
ok(r.s === 200 && added.size === "third" && added.style === "plain" && added.link === "", "bad size, style and link fall back to safe values");
ok(added.title === "<img src=x onerror=alert(1)>", "text is stored as text (the pages show it with textContent, never as HTML)");
r = await api(A + "/site/services", J({ title: "No" , image: "/img/not-shipped.jpg" })); ok(r.s === 400, "image not in the shipped list refused");
r = await api(A + "/site/services/order", put({ ids: [added.id] })); ok(r.s === 400, "order with missing items refused");
r = await api(A + "/site/services/order", put({ ids: [...sv.map((s) => s.id).reverse(), added.id, added.id].slice(0, sv.length + 2) })); ok(r.s === 400, "order with duplicates refused");
r = await api(A + "/site/services/order", put({ ids: [added.id, ...sv.map((s) => s.id)] })); ok(r.s === 200 && r.body.services[0].id === added.id, "reorder works");
r = await api(A + `/site/services/${added.id}`, put({ visible: false })); ok(r.s === 200, "hide a service");
r = await api("/api/public/site", { nocookie: true }); ok(!r.body.services.some((s) => s.title.startsWith("<img")), "hidden service is not public");
r = await api(A + `/site/services/${added.id}`, { method: "DELETE" }); ok(r.s === 200 && r.body.services.length === 6, "remove a service");
r = await api(A + `/site/services/${added.id}`, { method: "DELETE" }); ok(r.s === 404, "removing twice is 404");
r = await api(A + "/site/steps", J({ title: "Support", body: "We stay in touch." })); ok(r.s === 200 && r.body.steps.length === 4, "add a step");
r = await api(A + "/site/steps/order", put({ ids: ["x"] })); ok(r.s === 400, "bad step order refused");
r = await api(`${A}/assets/${assetId}`, { method: "DELETE" }); ok(r.s === 200, "delete library image");
r = await api("/api/public/site", { nocookie: true }); ok(r.body.hero.image === "", "deleted image disappears from the website");
r = await api(`/media/${assetId}`, { nocookie: true, raw: true }); ok(r.s === 404, "and its public URL stops working");

console.log("website enquiries");
r = await api("/api/public/enquiry", { ...J({ reach: "0971234567" }), headers: { "content-type": "application/json", origin: null }, nocookie: true }); ok(r.s === 403, "enquiry from outside the site refused");
r = await api("/api/public/enquiry", { ...J({ reach: "x" }), nocookie: true }); ok(r.s === 400, "enquiry without a way to reply refused");
r = await api("/api/public/enquiry", { ...J({ reach: "0971234567", website: "http://spam.example" }), nocookie: true }); ok(r.s === 200, "honeypot answered politely");
r = await api(A + "/enquiries"); ok(r.body.enquiries.length === 0, "honeypot stored nothing");
r = await api("/api/public/enquiry", { ...J({ needs: ["Website", "<b>hack</b>"], business: "Mulenga Auto", about: "Car parts", timing: "Just exploring", reach: "0971234567" }), nocookie: true }); ok(r.s === 201, "real enquiry accepted");
r = await api(A + "/enquiries"); ok(r.body.enquiries.length === 1 && r.body.enquiries[0].needs === "Website", "stored, unknown options dropped");
const qid = r.body.enquiries[0].id;
r = await api(A + `/enquiries/${qid}`, put({ status: "Handled" })); ok(r.body.enquiries[0].status === "Handled", "mark handled");
let codes = [];
for (let i = 0; i < 6; i++) codes.push((await api("/api/public/enquiry", { ...J({ reach: "0971234567" }), nocookie: true })).s);
ok(codes.includes(429), "enquiry flood is limited");
r = await api(A + `/enquiries/${qid}`, { method: "DELETE" }); ok(r.s === 200, "delete an enquiry");

console.log("account");
r = await api(A + "/password", J({ current: "wrong-password-wrong", next: "a-new-long-password-1" })); ok(r.s === 403, "password change needs the current password");
r = await api(A + "/password", J({ current: "a-long-test-password", next: "short" })); ok(r.s === 400, "weak new password refused");
r = await api(A + "/password", J({ current: "a-long-test-password", next: "a-new-long-password-1" })); ok(r.s === 200, "password changed");
r = await api(A + "/audit"); ok(r.body.audit.some((a) => a.action === "password.changed") && r.body.audit.some((a) => a.action === "login.failed"), "audit log records logins and changes");
r = await api(A + "/logout", { method: "POST" }); r = await api(A + "/me"); ok(r.s === 401, "logout ends the session");

console.log(`\n${pass} passed, ${failn} failed`);
process.exit(failn ? 1 : 0);
