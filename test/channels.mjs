// Channels: LinkedIn, per-channel captions, validation. Run after smoke.mjs and team.mjs on the same dev server.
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
console.log("channels");
let r = await call(owner, A + "/posts");
const first = r.body.posts.find((p) => p.post_date === "2026-12-21");
ok(first && first.caption_linkedin.includes("Telaris is now on LinkedIn") && first.platforms.includes("linkedin"), "first post carries a LinkedIn caption and channel");
r = await call(owner, A + "/posts", J("POST", { post_date: "2026-12-30", hook: "Test article", format: "Article", platforms: ["linkedin", "tiktok", "myspace"], caption_linkedin: "LI text", caption_tiktok: "TT text", linkedin_as: "personal" }));
ok(r.s === 201 && r.body.post.platforms.split(",").sort().join() === "linkedin,tiktok" && r.body.post.linkedin_as === "personal" && r.body.post.caption_tiktok === "TT text", "post saves per-channel captions; unknown platform dropped");
const id = r.body.post.id;
r = await call(owner, A + "/posts/" + id, J("PUT", { linkedin_as: "everyone" }));
ok(r.s === 200 && r.body.post.linkedin_as === "personal", "invalid LinkedIn account choice keeps the old value");
r = await call(owner, A + "/posts/" + id, J("PUT", { caption_linkedin: "x".repeat(5000) }));
ok(r.s === 200 && r.body.post.caption_linkedin.length <= 3000, "over-long LinkedIn caption is capped");
r = await call(null, A + "/posts/" + id, J("PUT", { caption_linkedin: "no login" }));
ok(r.s === 401, "editing a post needs login");
r = await call(owner, A + "/posts/seed", { method: "POST", headers: { origin: base } });
ok(r.s === 409, "seeding twice is refused");
console.log("website links");
r = await call(owner, A + "/site/settings", J("PUT", { linkedin: "https://evil.example/linkedin.com" }));
ok(r.s === 400, "LinkedIn link on another domain refused");
r = await call(owner, A + "/site/settings", J("PUT", { linkedin: "javascript:alert(1)" }));
ok(r.s === 400, "javascript link refused");
r = await call(owner, A + "/site/settings", J("PUT", { linkedin: "https://www.linkedin.com/company/telaris-enterprise" }));
ok(r.s === 200, "LinkedIn company link accepted");
r = await call(null, "/api/public/site");
ok(r.body.contact && r.body.contact.linkedin === "https://www.linkedin.com/company/telaris-enterprise", "public site serves the LinkedIn link");
await call(owner, A + "/posts/" + id, { method: "DELETE" });
console.log("password recovery");
const CODE = process.env.SETUP_CODE || "local-dev-setup-code";
const rec = (b) => call(null, A + "/recover", J("POST", b));
r = await rec({ email: "owner@telaris.test", password: "recovered-password-9" }); ok(r.s === 403, "recovery without the setup code refused");
r = await rec({ setup_code: "wrong-code-wrong", email: "owner@telaris.test", password: "recovered-password-9" }); ok(r.s === 403, "recovery with a wrong code refused");
r = await rec({ setup_code: CODE, email: "owner@telaris.test", password: "short" }); ok(r.s === 400, "weak new password refused");
r = await rec({ setup_code: CODE, email: "nobody@telaris.test", password: "recovered-password-9" }); ok(r.s === 404, "unknown email reported only after the code is right");
r = await call(null, A + "/recover", { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" }, body: JSON.stringify({ setup_code: CODE, email: "owner@telaris.test", password: "recovered-password-9" }) }); ok(r.s === 403, "recovery from another site refused");
r = await rec({ setup_code: CODE, email: "owner@telaris.test", password: "recovered-password-9" }); ok(r.s === 200, "right code resets the password");
r = await call(owner, A + "/posts"); ok(r.s === 401, "old session is signed out");
ok((await fetch(base + A + "/login", { method: "POST", headers: { origin: base, "content-type": "application/json" }, body: JSON.stringify({ email: "owner@telaris.test", password: PASS }) })).status === 401, "old password no longer works");
const again = await login("owner@telaris.test", "recovered-password-9"); ok(!!again, "new password works");
r = await call(again, A + "/audit"); ok(JSON.stringify(r.body).includes("password.recovered"), "recovery is in the audit trail");
r = await call(again, A + "/password", J("POST", { current: "recovered-password-9", next: PASS, password: PASS })); 
console.log("database not set up");
if (process.env.EMPTY_BASE) {
  const e = await (await fetch(process.env.EMPTY_BASE + A + "/state")).json();
  ok(e.needsSchema === true && Object.keys(e).length === 2, "a database with no tables says so, with no detail");
}
console.log(`${pass} passed, ${failn} failed`);
process.exit(failn ? 1 : 0);
