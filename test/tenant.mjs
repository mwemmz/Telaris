// Tenant isolation: a second business's user must not reach the first business's data.
// Needs the dev server and `npm test` already run once (so business A has data). Creates business B directly in the local database.
import { execSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
const base = process.env.BASE || "http://localhost:8787";
let pass = 0, failn = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { failn++; console.log("  FAIL", m); } };
const A = "/api/admin";
async function call(cookie, path, opts = {}) {
  const r = await fetch(base + path, { ...opts, headers: { origin: base, cookie, ...(opts.headers || {}) } });
  let body = null; try { body = await r.json(); } catch {}
  return { s: r.status, body, r };
}
const J = (m, b) => ({ method: m, headers: { "content-type": "application/json" }, body: JSON.stringify(b) });

// log in as A
let r = await fetch(base + A + "/login", { method: "POST", headers: { origin: base, "content-type": "application/json" }, body: JSON.stringify({ email: "owner@telaris.test", password: process.env.A_PASS || "a-new-long-password-1" }) });
const ca = r.headers.get("set-cookie").split(";")[0];
const aPosts = (await call(ca, A + "/posts")).body.posts, aSite = (await call(ca, A + "/site")).body, aLeads = (await call(ca, A + "/leads")).body.leads;
const fd = new FormData(); fd.append("file", new Blob([Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0))], { type: "image/png" }), "a.png");
const aAsset = (await call(ca, A + "/assets", { method: "POST", body: fd })).body.assets[0];
const lead = (await call(ca, A + "/leads", J("POST", { org: "Org A" }))).body.lead;

// create business B and a session for it, straight in the database
const token = randomBytes(32).toString("hex"), th = createHash("sha256").update(token).digest("hex");
const sql = `INSERT INTO workspaces (id,name) VALUES ('wsB','Business B'); INSERT INTO users (id,workspace_id,email,name,role,pw_salt,pw_hash) VALUES ('uB','wsB','b@b.test','B','owner','00','00'); INSERT INTO sessions (token_hash,user_id,expires_at) VALUES ('${th}','uB',datetime('now','+1 day')); INSERT OR REPLACE INTO site_settings (workspace_id,key,value) VALUES ('wsB','_seeded','1');`;
execSync(`npx wrangler d1 execute telaris_hub --local --command "${sql}"`, { stdio: "pipe" });
const cb = "tl_session=" + token;

r = await call(cb, A + "/me"); ok(r.body.user.workspace === "Business B", "B is logged in as B");
r = await call(cb, A + "/posts"); ok(r.body.posts.length === 0, "B sees none of A's posts");
r = await call(cb, A + "/leads"); ok(r.body.leads.length === 0, "B sees none of A's leads");
r = await call(cb, A + "/assets"); ok(r.body.assets.length === 0, "B sees none of A's files");
r = await call(cb, A + "/site"); ok(r.body.services.length === 0, "B sees none of A's website content");
r = await call(cb, A + "/audit"); ok(r.body.audit.length === 0, "B sees none of A's audit log");
r = await call(cb, A + `/posts/${aPosts[0].id}`, J("PUT", { hook: "hacked" })); ok(r.s === 404, "B cannot edit A's post");
r = await call(cb, A + `/posts/${aPosts[0].id}`, { method: "DELETE" }); r = await call(ca, A + "/posts"); ok(r.body.posts.length === aPosts.length, "B cannot delete A's post");
r = await call(cb, A + `/leads/${lead.id}`, J("PUT", { org: "hacked" })); ok(r.s === 404, "B cannot edit A's lead");
r = await call(cb, A + `/assets/${aAsset.id}/file`); ok(r.s === 404, "B cannot read A's file");
r = await call(cb, A + `/assets/${aAsset.id}`, { method: "DELETE" }); ok(r.s === 404, "B cannot delete A's file");
{
  const pa = await call(ca, A + "/projects", J("POST", { name: "Tenant project" }));
  const pid = pa.body.project.id;
  const qa = await call(ca, A + `/projects/${pid}/requests`, J("POST", { title: "Tenant request" }));
  r = await call(cb, A + "/projects"); ok(r.body.projects.length === 0, "B sees none of A's projects");
  r = await call(cb, A + `/projects/${pid}`); ok(r.s === 404, "B cannot open A's project");
  r = await call(cb, A + `/projects/${pid}/requests`, J("POST", { title: "x" })); ok(r.s === 404, "B cannot add a request to A's project");
  r = await call(cb, A + `/projects/${pid}/comments`, J("POST", { body: "x" })); ok(r.s === 404, "B cannot comment on A's project");
  r = await call(cb, A + `/requests/${qa.body.request.id}`, J("PUT", { status: "done" })); ok(r.s === 404, "B cannot change A's request");
  r = await call(cb, A + `/projects/${pid}`, { method: "DELETE" }); ok(r.s === 404, "B cannot delete A's project");
  r = await call(ca, A + `/projects/${pid}`, { method: "DELETE" });
}
r = await call(cb, A + `/site/services/${aSite.services[0].id}`, J("PUT", { title: "hacked" })); ok(r.s === 404, "B cannot edit A's service");
r = await call(cb, A + `/site/services/${aSite.services[0].id}`, { method: "DELETE" }); ok(r.s === 404, "B cannot delete A's service");
r = await call(cb, A + "/site/services", J("POST", { title: "mine", image: "asset:" + aAsset.id })); ok(r.s === 400, "B cannot put A's file on B's website");
r = await call(cb, A + "/site/settings", J("PUT", { hero_image: "asset:" + aAsset.id })); ok(r.s === 400, "B cannot use A's file as a hero image");
r = await call(cb, A + "/site/services/order", J("PUT", { ids: aSite.services.map((s) => s.id) })); ok(r.s === 400, "B cannot reorder A's services");
r = await call(cb, A + "/posts", J("POST", { hook: "x", post_date: "2026-12-21", asset_id: aAsset.id })); ok(r.s === 400, "B cannot attach A's file to a post");
r = await call(ca, A + "/site"); ok(r.body.services.length === aSite.services.length && r.body.services[0].title === aSite.services[0].title, "A's website content is unchanged");
const goal = (await call(ca, A + "/goals", J("POST", { title: "A goal" }))).body.goal;
const task = (await call(ca, A + `/goals/${goal.id}/tasks`, J("POST", { title: "A task" }))).body.tasks[0];
r = await call(cb, A + "/goals"); ok(r.body.goals.length === 0 && r.body.tasks.length === 0, "B sees none of A's goals or tasks");
r = await call(cb, A + `/goals/${goal.id}`, J("PUT", { title: "hacked" })); ok(r.s === 404, "B cannot edit A's goal");
r = await call(cb, A + `/goals/${goal.id}`, { method: "DELETE" }); ok(r.s === 404, "B cannot delete A's goal");
r = await call(cb, A + `/goals/${goal.id}/tasks`, J("POST", { title: "planted" })); ok(r.s === 404, "B cannot add a task to A's goal");
r = await call(cb, A + `/tasks/${task.id}`, J("PUT", { status: "done" })); ok(r.s === 404, "B cannot change A's task");
r = await call(cb, A + `/tasks/${task.id}`, { method: "DELETE" }); ok(r.s === 404, "B cannot delete A's task");
r = await call(cb, A + "/dashboard"); ok(r.body.stats.leads === 0 && r.body.stats.tasksOpen === 0, "B's dashboard counts only B's data");
r = await call(ca, A + "/goals"); ok(r.body.tasks.some((t) => t.id === task.id && t.status === "todo"), "A's task is unchanged");
await call(ca, A + `/goals/${goal.id}`, { method: "DELETE" });
console.log(`\n${pass} passed, ${failn} failed`);
process.exit(failn ? 1 : 0);
