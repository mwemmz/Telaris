// Team accounts, roles and the audit trail. Run after smoke.mjs against the same dev server.
const base = process.env.BASE || "http://localhost:8787";
const OWNER_PASS = process.env.A_PASS || "a-new-long-password-1";
let pass = 0, failn = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { failn++; console.log("  FAIL", m); } };
const A = "/api/admin";
const J = (m, b) => ({ method: m, headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
async function call(cookie, path, opts = {}) {
  const r = await fetch(base + path, { ...opts, headers: { origin: base, ...(cookie ? { cookie } : {}), ...(opts.headers || {}) } });
  let body = null; try { body = await r.json(); } catch {}
  return { s: r.status, body, r };
}
async function login(email, password) {
  const r = await fetch(base + A + "/login", { method: "POST", headers: { origin: base, "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
  return { s: r.status, cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
}

const owner = (await login("owner@telaris.test", OWNER_PASS)).cookie;
let r = await call(owner, A + "/users"); ok(r.s === 200 && r.body.users.length >= 1 && r.body.users[0].role === "owner", "owner sees the team");
r = await call(owner, A + "/users", J("POST", { name: "Edie Editor", email: "edie@telaris.test", role: "editor", password: "temp-password-1234" })); ok(r.s === 200, "owner adds an editor");
r = await call(owner, A + "/users", J("POST", { name: "Edie Again", email: "EDIE@telaris.test", role: "editor", password: "temp-password-1234" })); ok(r.s === 409, "duplicate email refused");
r = await call(owner, A + "/users", J("POST", { name: "Bad", email: "bad@telaris.test", role: "owner", password: "temp-password-1234" })); ok(r.s === 400, "cannot create a second owner");
r = await call(owner, A + "/users", J("POST", { name: "Weak", email: "weak@telaris.test", role: "editor", password: "short" })); ok(r.s === 400, "weak temporary password refused");
r = await call(owner, A + "/users", J("POST", { name: "Adam Admin", email: "adam@telaris.test", role: "admin", password: "temp-password-1234" })); ok(r.s === 200, "owner adds an admin");
const users = (await call(owner, A + "/users")).body.users;
const edie = users.find((x) => x.email === "edie@telaris.test"), adam = users.find((x) => x.email === "adam@telaris.test"), own = users.find((x) => x.role === "owner");

console.log("temporary password");
let e = await login("edie@telaris.test", "temp-password-1234"); ok(e.s === 200, "editor signs in with the temporary password");
r = await call(e.cookie, A + "/posts"); ok(r.s === 403 && r.body.must_change === true, "nothing works until a new password is set");
r = await call(e.cookie, A + "/me"); ok(r.body.user.must_change === true && r.body.user.role === "editor", "me shows the forced change");
r = await call(e.cookie, A + "/password", J("POST", { current: "temp-password-1234", next: "editor-own-password-9" })); ok(r.s === 200, "editor sets their own password");
e = await login("edie@telaris.test", "editor-own-password-9"); ok(e.s === 200, "signs in with the new password");
r = await call(e.cookie, A + "/posts"); ok(r.s === 200, "editor can now use the calendar");

console.log("editor limits");
r = await call(e.cookie, A + "/users"); ok(r.s === 403, "editor cannot list the team");
r = await call(e.cookie, A + "/audit"); ok(r.s === 403, "editor cannot read the audit trail");
r = await call(e.cookie, A + "/users", J("POST", { name: "X", email: "x@telaris.test", role: "editor", password: "temp-password-1234" })); ok(r.s === 403, "editor cannot add people");
r = await call(e.cookie, A + `/users/${adam.id}`, J("PUT", { active: false })); ok(r.s === 403, "editor cannot disable anyone");
r = await call(e.cookie, A + `/users/${own.id}`, J("PUT", { reset_password: "hijack-password-123" })); ok(r.s === 403, "editor cannot reset the owner's password");
r = await call(e.cookie, A + "/site"); ok(r.s === 200, "editor can use the website editor");

console.log("admin limits");
let ad = await login("adam@telaris.test", "temp-password-1234");
await call(ad.cookie, A + "/password", J("POST", { current: "temp-password-1234", next: "admin-own-password-9" }));
ad = await login("adam@telaris.test", "admin-own-password-9");
r = await call(ad.cookie, A + "/users"); ok(r.s === 200, "admin sees the team");
r = await call(ad.cookie, A + "/audit"); ok(r.s === 200, "admin reads the audit trail");
r = await call(ad.cookie, A + "/users", J("POST", { name: "Evil", email: "evil@telaris.test", role: "admin", password: "temp-password-1234" })); ok(r.s === 403, "admin cannot add another admin");
r = await call(ad.cookie, A + `/users/${own.id}`, J("PUT", { active: false })); ok(r.s === 403, "admin cannot disable the owner");
r = await call(ad.cookie, A + `/users/${adam.id}`, J("PUT", { role: "editor" })); ok(r.s === 400, "nobody changes their own account here");
r = await call(ad.cookie, A + `/users/${edie.id}`, J("PUT", { role: "admin" })); ok(r.s === 403, "admin cannot promote to admin");
r = await call(owner, A + `/users/${own.id}`, J("PUT", { active: false })); ok(r.s === 400, "owner cannot lock themselves out");
r = await call(owner, A + `/users/${adam.id}`, J("PUT", { role: "owner" })); ok(r.s === 400, "owner role cannot be handed out");

console.log("disable and reset");
r = await call(ad.cookie, A + `/users/${edie.id}`, J("PUT", { active: false })); ok(r.s === 200, "admin disables an editor");
r = await call(e.cookie, A + "/posts"); ok(r.s === 401, "the editor's open session ended immediately");
r = await login("edie@telaris.test", "editor-own-password-9"); ok(r.s === 401, "disabled account cannot sign in");
r = await call(ad.cookie, A + `/users/${edie.id}`, J("PUT", { active: true, reset_password: "second-temp-password-1" })); ok(r.s === 200, "admin re-enables and resets the password");
r = await login("edie@telaris.test", "editor-own-password-9"); ok(r.s === 401, "old password no longer works after reset");
r = await login("edie@telaris.test", "second-temp-password-1"); ok(r.s === 200, "temporary password works");
r = await call(r.cookie, A + "/posts"); ok(r.s === 403 && r.body.must_change, "and forces another change");

console.log("audit trail");
r = await call(owner, A + "/audit"); const rows = r.body.audit;
ok(rows.some((a) => a.action === "user.create" && a.user_name && a.detail.includes("edie@")), "records who created an account");
ok(rows.some((a) => a.action === "user.disable" && a.user_email === "adam@telaris.test"), "records who disabled an account");
ok(rows.some((a) => a.action === "user.reset_password"), "records a password reset");
ok(rows.some((a) => a.action === "login.disabled"), "records a sign-in attempt on a disabled account");
ok(rows.every((a) => !("ip_hash" in a) && (!a.ref || a.ref.length <= 8)), "shows only a short reference, never an address");
r = await call(owner, A + `/audit?user=${adam.id}`); ok(r.body.audit.length > 0 && r.body.audit.every((a) => a.user_email === "adam@telaris.test"), "filter by person");
r = await call(owner, A + "/audit?area=user"); ok(r.body.audit.length > 0 && r.body.audit.every((a) => a.action.startsWith("user.")), "filter by area");
r = await call(owner, A + "/audit?area=%25"); ok(r.s === 400, "area filter is an allowlist");
r = await call(owner, A + "/audit?user=1%27%20OR%201%3D1"); ok(r.s === 400, "person filter must be an id");
const page1 = (await call(owner, A + "/audit")).body; const last = page1.audit[page1.audit.length - 1].id;
r = await call(owner, A + `/audit?before=${last}`); ok(r.body.audit.every((a) => a.id < last), "paging goes to older records");
r = await call(owner, A + "/audit", { method: "DELETE" }); ok(r.s === 404, "no way to delete the trail");
r = await call(owner, A + "/audit", J("PUT", { x: 1 })); ok(r.s === 404, "no way to edit the trail");
const before = (await call(owner, A + "/audit")).body.audit.length;
r = await call(owner, A + "/posts", J("POST", { hook: "Audit me", post_date: "2026-12-22" })); const pid = r.body.post.id;
await call(owner, A + `/posts/${pid}`, J("PUT", { status: "Designed" })); await call(owner, A + `/posts/${pid}`, { method: "DELETE" });
r = await call(owner, A + "/audit"); ok(["post.create", "post.update", "post.delete"].every((x) => r.body.audit.some((a) => a.action === x)), "calendar changes are recorded");

console.log("password-guessing and audit flooding");
const sec = await login("adam@telaris.test", "admin-own-password-9");
let blocked = 0, guessed = 0;
for (let i = 0; i < 8; i++) { r = await call(sec.cookie, A + "/password", J("POST", { current: "wrong-guess-" + i, next: "another-long-password-1" })); if (r.s === 403) guessed++; if (r.s === 429) blocked++; }
ok(guessed === 5 && blocked === 3, "a session cannot guess the current password more than 5 times in 15 minutes");
r = await call(sec.cookie, A + "/password", J("POST", { current: "admin-own-password-9", next: "another-long-password-1" })); ok(r.s === 429, "even the right password is refused while locked");
r = await call(owner, A + "/audit?area=password"); ok(r.body.audit.filter((a) => a.action === "password.failed" && a.user_email === "adam@telaris.test").length === 5, "failed password changes are recorded");
const rep = []; for (let i = 0; i < 40; i++) rep.push(await fetch(base + A + "/login", { method: "POST", headers: { origin: base, "content-type": "application/json" }, body: JSON.stringify({ email: "flood@telaris.test", password: "x" + i }) }).then((x) => x.status));
ok(rep.includes(429), "repeated bad logins get blocked");
r = await call(owner, A + "/audit?area=login"); const blk = r.body.audit.filter((a) => a.action === "login.blocked" && a.detail === "acct" );
ok(blk.length <= 1, "a flood of blocked logins writes one record per limit, not one per request");

console.log(`\n${pass} passed, ${failn} failed`);
process.exit(failn ? 1 : 0);
