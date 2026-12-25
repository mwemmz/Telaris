// Shared projects: membership, roles, requests, comments. Run after smoke.mjs, team.mjs, channels.mjs and goals.mjs on the same dev server.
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
let r = await call(owner, A + "/users");
const evaId = r.body.users.find((x) => x.email === "eva@telaris.test").id;
const ownerId = r.body.users.find((x) => x.role === "owner").id;
// a second editor, to prove someone outside a project cannot see it
r = await call(owner, A + "/users", J("POST", { name: "Sam Outsider", email: "sam@telaris.test", role: "editor", password: "temp-password-9012" }));
let sam = await login("sam@telaris.test", "temp-password-9012");
await call(sam, A + "/password", J("POST", { current: "temp-password-9012", next: "sam-own-password-12" }));
sam = await login("sam@telaris.test", "sam-own-password-12");
const samId = (await call(owner, A + "/users")).body.users.find((x) => x.email === "sam@telaris.test").id;

console.log("projects: create and see");
r = await call(null, A + "/projects"); ok(r.s === 401, "projects need login");
r = await call(eva, A + "/projects", J("POST", { name: "Editor project" })); ok(r.s === 403, "editor cannot create a project");
r = await call(owner, A + "/projects", J("POST", { name: "" })); ok(r.s === 400, "project without a name refused");
r = await call(owner, A + "/projects", J("POST", { name: "Bad date", due: "2026-02-31x" })); ok(r.s === 400, "project with a bad date refused");
r = await call(owner, A + "/projects", J("POST", { name: "ZICA member portal", client: "ZICA", brief: "Scope a portal", due: "2027-02-15" }));
ok(r.s === 201 && r.body.project.status === "active", "owner creates a project");
const P = r.body.project;
r = await call(owner, A + `/projects/${P.id}`); ok(r.body.members.length === 1 && r.body.members[0].id === ownerId, "creator is the first member");
r = await call(eva, A + "/projects"); ok(r.body.projects.length === 0, "editor not in the project does not see it in the list");
r = await call(eva, A + `/projects/${P.id}`); ok(r.s === 404, "editor outside the project gets not found, not forbidden");
r = await call(eva, A + `/projects/${P.id}/requests`, J("POST", { title: "sneak" })); ok(r.s === 404, "outsider cannot add a request");
r = await call(eva, A + `/projects/${P.id}/comments`, J("POST", { body: "sneak" })); ok(r.s === 404, "outsider cannot comment");
r = await call(eva, A + `/projects/${P.id}`, J("PUT", { name: "hijack" })); ok(r.s === 403, "editor cannot rename a project");

console.log("members");
r = await call(eva, A + `/projects/${P.id}/members`, J("POST", { user_id: evaId })); ok(r.s === 403, "editor cannot add themselves");
r = await call(owner, A + `/projects/${P.id}/members`, J("POST", { user_id: "not-a-uuid" })); ok(r.s === 400, "bad person id refused");
r = await call(owner, A + `/projects/${P.id}/members`, J("POST", { user_id: crypto.randomUUID() })); ok(r.s === 400, "unknown person refused");
r = await call(owner, A + `/projects/${P.id}/members`, J("POST", { user_id: evaId })); ok(r.s === 201, "owner adds Eva");
r = await call(owner, A + `/projects/${P.id}/members`, J("POST", { user_id: evaId })); ok(r.s === 409, "adding twice is refused");
r = await call(eva, A + "/projects"); ok(r.body.projects.length === 1 && r.body.projects[0].id === P.id, "Eva now sees the project");
r = await call(sam, A + "/projects"); ok(r.body.projects.length === 0, "Sam, not in it, still sees nothing");

console.log("requests");
r = await call(eva, A + `/projects/${P.id}/requests`, J("POST", { title: "Draft the scope", assignee_id: evaId, due: "2026-12-30", status: "active" }));
ok(r.s === 201 && r.body.request.assignee_id === evaId, "member adds a request assigned to herself");
const q1 = r.body.request;
r = await call(eva, A + `/projects/${P.id}/requests`, J("POST", { title: "Assign to outsider", assignee_id: samId })); ok(r.s === 400, "cannot assign to someone outside the project");
r = await call(eva, A + `/projects/${P.id}/requests`, J("POST", { title: "Bad date", due: "soon" })); ok(r.s === 400, "request with a bad date refused");
r = await call(eva, A + `/projects/${P.id}/requests`, J("POST", { title: "" })); ok(r.s === 400, "request without a title refused");
r = await call(owner, A + `/projects/${P.id}/requests`, J("POST", { title: "Review pricing", assignee_id: ownerId })); const q2 = r.body.request;
r = await call(owner, A + `/projects/${P.id}/requests`, J("POST", { title: "Collect logos" })); const q3 = r.body.request;
r = await call(owner, A + `/projects/${P.id}/requests`, J("POST", { title: "Waiting on client data", status: "blocked" })); const q4 = r.body.request;
r = await call(eva, A + `/requests/${q2.id}`, J("PUT", { status: "done" })); ok(r.s === 200 && r.body.request.done_at, "a member can move any request's status");
r = await call(eva, A + `/requests/${q2.id}`, J("PUT", { title: "renamed", status: "done" })); ok(r.s === 403, "but cannot edit other fields of someone else's request");
r = await call(eva, A + `/requests/${q3.id}`, J("PUT", { assignee_id: ownerId })); ok(r.s === 403, "cannot assign an unclaimed request to someone else");
r = await call(eva, A + `/requests/${q3.id}`, J("PUT", { assignee_id: evaId, title: "renamed" })); ok(r.s === 403, "taking a request does not allow other edits");
r = await call(eva, A + `/requests/${q3.id}`, J("PUT", { assignee_id: evaId })); ok(r.s === 200 && r.body.request.assignee_id === evaId, "a member can take a request nobody has");
r = await call(owner, A + `/requests/${q3.id}`, J("PUT", { assignee_id: null })); ok(r.s === 200 && r.body.request.assignee_id === null, "owner puts it back in the pool");
r = await call(eva, A + `/requests/${q2.id}`, { method: "DELETE" }); ok(r.s === 403, "and cannot delete someone else's request");
r = await call(eva, A + `/requests/${q1.id}`, J("PUT", { title: "Draft the scope (v2)", detail: "Two pages" })); ok(r.s === 200 && r.body.request.title.endsWith("(v2)"), "assignee edits her own request");
r = await call(eva, A + `/requests/${q1.id}`, J("PUT", { assignee_id: samId })); ok(r.s === 400, "cannot hand a request to an outsider");
r = await call(sam, A + `/requests/${q1.id}`, J("PUT", { status: "done" })); ok(r.s === 404, "outsider cannot change a request's status");
r = await call(sam, A + `/requests/${q1.id}`, { method: "DELETE" }); ok(r.s === 404, "outsider cannot delete a request");
r = await call(eva, A + `/requests/${q1.id}`, J("PUT", { status: "weird" })); ok(r.s === 200 && r.body.request.status === "active", "invalid status keeps the old one");
r = await call(owner, A + `/requests/${q2.id}`, J("PUT", { status: "open" })); ok(r.body.request.done_at === null, "reopening clears the done time");

console.log("work on this next");
r = await call(eva, A + "/projects/next");
ok(r.s === 200 && r.body.next && r.body.next.id === q1.id && r.body.next.project_name === "ZICA member portal", "Eva's next work is her active request");
ok(r.body.suggestions.some((s) => s.kind === "pick_up" && s.request.id === q3.id), "an unassigned request is offered to pick up");
ok(r.body.suggestions.some((s) => s.kind === "follow_up" && s.request.id === q4.id), "a blocked request is offered to follow up");
r = await call(sam, A + "/projects/next"); ok(r.body.next === null && r.body.suggestions.length === 0 && r.body.mine === 0, "someone outside every project gets nothing");

console.log("comments");
r = await call(eva, A + `/projects/${P.id}/comments`, J("POST", { body: "Scope draft is in the Library." })); ok(r.s === 201 && r.body.comment.user_name === "Eva Editor", "member comments on the project");
const c1 = r.body.comment;
r = await call(eva, A + `/projects/${P.id}/comments`, J("POST", { body: "On the request", request_id: q1.id })); ok(r.s === 201 && r.body.comment.request_id === q1.id, "member comments on a request");
r = await call(eva, A + `/projects/${P.id}/comments`, J("POST", { body: "x", request_id: crypto.randomUUID() })); ok(r.s === 400, "comment on a request from nowhere refused");
r = await call(eva, A + `/projects/${P.id}/comments`, J("POST", { body: "   " })); ok(r.s === 400, "empty comment refused");
r = await call(sam, A + `/comments/${c1.id}`, { method: "DELETE" }); ok(r.s === 404, "outsider cannot delete a comment");
r = await call(owner, A + `/projects/${P.id}/members`, J("POST", { user_id: samId }));
r = await call(sam, A + `/comments/${c1.id}`, { method: "DELETE" }); ok(r.s === 403, "a member cannot delete someone else's comment");
r = await call(owner, A + `/projects/${P.id}`); ok(r.body.comments.length === 2 && r.body.requests.length === 4 && r.body.members.length === 3, "the project page returns people, requests and comments");
ok(JSON.stringify(r.body.members).indexOf("@") === -1, "member list does not expose email addresses");

console.log("removing a member");
r = await call(owner, A + `/projects/${P.id}/requests`, J("POST", { title: "Sam's job", assignee_id: samId })); const q5 = r.body.request;
r = await call(eva, A + `/projects/${P.id}/members/${samId}`, { method: "DELETE" }); ok(r.s === 403, "editor cannot remove a member");
r = await call(owner, A + `/projects/${P.id}/members/${samId}`, { method: "DELETE" }); ok(r.s === 200, "owner removes Sam");
r = await call(owner, A + `/projects/${P.id}`); ok(r.body.requests.find((x) => x.id === q5.id).assignee_id === null, "Sam's request goes back to the pool");
r = await call(sam, A + `/projects/${P.id}`); ok(r.s === 404, "Sam can no longer open the project");
r = await call(sam, A + "/projects/next"); ok(r.body.next === null, "and has no next work from it");

console.log("audit and delete");
r = await call(owner, A + "/audit"); const txt = JSON.stringify(r.body);
ok(txt.includes("project.create") && txt.includes("project.member_add") && txt.includes("request.create") && txt.includes("comment.create"), "projects, members, requests and comments are in the audit trail");
ok(!txt.includes("Scope draft is in the Library"), "comment text is not copied into the audit trail");
r = await call(eva, A + `/projects/${P.id}`, { method: "DELETE" }); ok(r.s === 403, "editor cannot delete a project");
r = await call(owner, A + "/projects/not-a-uuid"); ok(r.s === 404, "malformed id is not found");
r = await call(owner, A + `/projects/${P.id}`, { method: "DELETE" }); ok(r.s === 200, "owner deletes the project");
r = await call(owner, A + `/projects/${P.id}`); ok(r.s === 404, "it is gone");
r = await call(owner, A + `/requests/${q1.id}`, J("PUT", { status: "done" })); ok(r.s === 404, "its requests are gone too");
console.log(`\n${pass} passed, ${failn} failed`);
process.exit(failn ? 1 : 0);
