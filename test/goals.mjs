// Goals, tasks and the dashboard. Run after smoke.mjs, team.mjs and channels.mjs on the same dev server.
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
let r = await call(owner, A + "/users", J("POST", { name: "Eva Editor", email: "eva@telaris.test", role: "editor", password: "temp-password-5678" }));
let eva = await login("eva@telaris.test", "temp-password-5678");
await call(eva, A + "/password", J("POST", { current: "temp-password-5678", next: "eva-own-password-12" }));
eva = await login("eva@telaris.test", "eva-own-password-12");

console.log("dashboard");
r = await call(null, A + "/dashboard"); ok(r.s === 401, "dashboard needs login");
r = await call(owner, A + "/dashboard");
ok(r.s === 200 && typeof r.body.stage === "string" && r.body.steps.length >= 1 && r.body.steps.length <= 6, "dashboard gives a stage and next steps");
ok(r.body.steps.every((s) => s.title && s.why && s.view && s.label), "every step says what, why and where");
ok(r.body.steps.some((s) => /goal/i.test(s.title)), "no goals yet: it tells the manager to set one");

console.log("goals");
r = await call(eva, A + "/goals", J("POST", { title: "Editor goal" })); ok(r.s === 403, "editor cannot create a goal");
r = await call(owner, A + "/goals", J("POST", { title: "" })); ok(r.s === 400, "goal without a title refused");
r = await call(owner, A + "/goals", J("POST", { title: "Bad date", due: "2026-13-45" })); ok(r.s === 400, "goal with an impossible date refused");
r = await call(owner, A + "/goals", J("POST", { title: "Win 3 clients", target: "3 signed projects", due: "2027-03-31", why: "Pay the bills" }));
ok(r.s === 201 && r.body.goal.status === "active", "owner creates a goal");
const g = r.body.goal;
r = await call(owner, A + "/dashboard"); ok(r.body.steps.some((s) => /Break .* into small tasks/.test(s.title)), "a goal with no tasks prompts a breakdown");
r = await call(owner, A + `/goals/${g.id}`, J("PUT", { status: "weird", title: "Win 3 paying clients" })); ok(r.s === 200 && r.body.goal.status === "active" && r.body.goal.title === "Win 3 paying clients", "invalid status keeps the old one");
r = await call(eva, A + `/goals/${g.id}`, J("PUT", { title: "hijack" })); ok(r.s === 403, "editor cannot edit a goal");
r = await call(eva, A + `/goals/${g.id}`, { method: "DELETE" }); ok(r.s === 403, "editor cannot delete a goal");
r = await call(owner, A + "/goals/not-a-uuid", J("PUT", { title: "x" })); ok(r.s === 404, "malformed id is not found");

console.log("tasks");
r = await call(owner, A + `/goals/${g.id}/tasks`, J("POST", { title: "Write to 5 organisations", due: "2026-12-30" })); ok(r.s === 201 && r.body.tasks.length === 1, "owner adds a task");
const t1 = r.body.tasks[0];
r = await call(owner, A + `/goals/${g.id}/tasks`, J("POST", { title: "Late one", due: "2020-01-01" })); const late = r.body.tasks[0];
r = await call(owner, A + `/goals/${g.id}/tasks`, J("POST", { title: "x", due: "yesterday" })); ok(r.s === 400, "task with a bad date refused");
r = await call(owner, A + `/goals/${g.id}/tasks`, J("POST", { tasks: Array.from({ length: 20 }, (_, i) => ({ title: "bulk " + i })) })); ok(r.s === 201 && r.body.tasks.length === 12, "bulk add is capped at 12");
r = await call(owner, A + `/goals/${g.id}/tasks`, J("POST", { tasks: [{ title: "ok" }, { title: "" }] })); ok(r.s === 400, "one bad task rejects the whole batch");
r = await call(eva, A + `/goals/${g.id}/tasks`, J("POST", { title: "editor task" })); ok(r.s === 403, "editor cannot add tasks");
r = await call(eva, A + `/tasks/${t1.id}`, J("PUT", { status: "done" })); ok(r.s === 200 && r.body.task.status === "done" && r.body.task.done_at, "editor can tick a task");
r = await call(eva, A + `/tasks/${t1.id}`, J("PUT", { title: "renamed", status: "done" })); ok(r.s === 403, "editor cannot rename a task");
r = await call(eva, A + `/tasks/${t1.id}`, { method: "DELETE" }); ok(r.s === 403, "editor cannot delete a task");
r = await call(owner, A + `/tasks/${t1.id}`, J("PUT", { status: "todo" })); ok(r.body.task.done_at === null, "un-ticking clears the done time");
r = await call(owner, A + "/dashboard"); ok(r.body.steps.some((s) => /overdue/.test(s.title)) && r.body.stats.tasksOverdue >= 1, "an overdue task shows on the dashboard");
r = await call(owner, A + `/tasks/${late.id}`, J("PUT", { status: "done" })); ok(r.s === 200, "overdue task completed");
r = await call(owner, A + "/audit"); ok(JSON.stringify(r.body).includes("goal.create") && JSON.stringify(r.body).includes("task.create"), "goal and task changes are in the audit trail");
for (let i = 0; i < 4; i++) r = await call(owner, A + `/goals/${g.id}/tasks`, J("POST", { tasks: Array.from({ length: 12 }, (_, k) => ({ title: "fill " + i + k })) }));
ok(r.s === 400, "a goal cannot hold more than 60 tasks");

console.log("delete");
r = await call(owner, A + `/goals/${g.id}`, { method: "DELETE" }); ok(r.s === 200, "owner deletes the goal");
r = await call(owner, A + "/goals"); ok(!r.body.goals.some((x) => x.id === g.id) && !r.body.tasks.some((t) => t.goal_id === g.id), "its tasks go with it");
console.log(`${pass} passed, ${failn} failed`);
process.exit(failn ? 1 : 0);
