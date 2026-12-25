// Projects the team works on together. Owners and admins create projects and choose who is in them.
// Everyone in a project can add requests (the work items), update them, and comment.
// Editors see only the projects they belong to; a project they are not in answers "not found".
import { json, fail, uid, readJson, str, oneOf, isDate, isUuid, audit } from "./util.js";

const PROJECT_STATUS = ["planning", "active", "paused", "done"];
const REQUEST_STATUS = ["open", "active", "blocked", "done"];
const MAX_PROJECTS = 100, MAX_MEMBERS = 25, MAX_REQUESTS = 300, MAX_COMMENTS = 1000, SHOW_COMMENTS = 200;
const canManage = (u) => u.role === "owner" || u.role === "admin";
const noAccess = () => fail(403, "You do not have access to this.");
const notFound = () => fail(404, "Not found.");
const now = () => new Date().toISOString().slice(0, 19).replace("T", " ");
const dateOrNull = (v, keep) => (v === undefined ? keep : v === null || v === "" ? null : isDate(v) ? v : undefined);

// The project, if this person may see it. Managers see every project in the business; others only their own.
async function access(env, u, projectId) {
  if (!isUuid(projectId)) return null;
  const p = await env.DB.prepare("SELECT * FROM projects WHERE id = ? AND workspace_id = ?").bind(projectId, u.workspace_id).first();
  if (!p) return null;
  if (canManage(u)) return p;
  const m = await env.DB.prepare("SELECT 1 AS x FROM project_members WHERE project_id = ? AND user_id = ? AND workspace_id = ?").bind(projectId, u.id, u.workspace_id).first();
  return m ? p : null;
}
const isMember = (env, u, projectId, userId) =>
  env.DB.prepare("SELECT 1 AS x FROM project_members WHERE project_id = ? AND user_id = ? AND workspace_id = ?").bind(projectId, userId, u.workspace_id).first();

export async function listProjects(env, u) {
  const mine = canManage(u) ? "" : " AND p.id IN (SELECT project_id FROM project_members WHERE user_id = ? AND workspace_id = ?)";
  const args = canManage(u) ? [u.workspace_id] : [u.workspace_id, u.id, u.workspace_id];
  const { results } = await env.DB.prepare(
    `SELECT p.*,
       (SELECT COUNT(*) FROM project_members m WHERE m.project_id = p.id) AS members,
       (SELECT COUNT(*) FROM project_requests r WHERE r.project_id = p.id AND r.status != 'done') AS open_requests,
       (SELECT COUNT(*) FROM project_requests r WHERE r.project_id = p.id AND r.status = 'done') AS done_requests,
       (SELECT COUNT(*) FROM project_requests r WHERE r.project_id = p.id AND r.status = 'active') AS active_requests,
       (SELECT COUNT(*) FROM project_requests r WHERE r.project_id = p.id AND r.status = 'blocked') AS blocked_requests,
       (SELECT group_concat(us.name, '|') FROM project_members m JOIN users us ON us.id = m.user_id WHERE m.project_id = p.id) AS member_names,
       (SELECT COUNT(*) FROM project_requests r WHERE r.project_id = p.id AND r.status != 'done' AND r.due IS NOT NULL AND r.due < date('now')) AS late_requests
     FROM projects p WHERE p.workspace_id = ?${mine}
     ORDER BY CASE p.status WHEN 'active' THEN 0 WHEN 'planning' THEN 1 WHEN 'paused' THEN 2 ELSE 3 END, p.due IS NULL, p.due, p.created_at`
  ).bind(...args).all();
  return json({ projects: results });
}

export async function createProject(req, env, u) {
  if (!canManage(u)) return noAccess();
  const b = await readJson(req, 20 * 1024);
  if (!b) return fail(400, "Invalid request.");
  const name = str(b.name, 120);
  if (!name) return fail(400, "A project needs a name.");
  const due = dateOrNull(b.due, null);
  if (due === undefined) return fail(400, "That date is not valid.");
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM projects WHERE workspace_id = ?").bind(u.workspace_id).first();
  if (n >= MAX_PROJECTS) return fail(400, `You can have ${MAX_PROJECTS} projects. Delete finished ones first.`);
  const id = uid();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO projects (id, workspace_id, name, client, brief, status, due, created_by) VALUES (?,?,?,?,?,?,?,?)")
      .bind(id, u.workspace_id, name, str(b.client, 120), str(b.brief, 2000), oneOf(b.status, PROJECT_STATUS, "active"), due, u.id),
    env.DB.prepare("INSERT INTO project_members (project_id, user_id, workspace_id) VALUES (?,?,?)").bind(id, u.id, u.workspace_id),
  ]);
  await audit(env, req, u, "project.create", name);
  return json({ project: await env.DB.prepare("SELECT * FROM projects WHERE id = ?").bind(id).first() }, 201);
}

export async function updateProject(req, env, u, id) {
  if (!canManage(u)) return noAccess();
  const cur = await access(env, u, id);
  if (!cur) return notFound();
  const b = await readJson(req, 20 * 1024);
  if (!b) return fail(400, "Invalid request.");
  const name = str(b.name, 120, cur.name);
  if (!name) return fail(400, "A project needs a name.");
  const due = dateOrNull(b.due, cur.due);
  if (due === undefined) return fail(400, "That date is not valid.");
  const status = oneOf(b.status, PROJECT_STATUS, cur.status);
  await env.DB.prepare("UPDATE projects SET name=?, client=?, brief=?, status=?, due=?, updated_at=datetime('now') WHERE id=? AND workspace_id=?")
    .bind(name, str(b.client, 120, cur.client), str(b.brief, 2000, cur.brief), status, due, id, u.workspace_id).run();
  await audit(env, req, u, "project.update", `${name} (${status})`);
  return json({ project: await env.DB.prepare("SELECT * FROM projects WHERE id = ?").bind(id).first() });
}

export async function deleteProject(req, env, u, id) {
  if (!canManage(u)) return noAccess();
  const p = await access(env, u, id);
  if (!p) return notFound();
  const w = u.workspace_id;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM project_comments WHERE project_id = ? AND workspace_id = ?").bind(id, w),
    env.DB.prepare("DELETE FROM project_requests WHERE project_id = ? AND workspace_id = ?").bind(id, w),
    env.DB.prepare("DELETE FROM project_members WHERE project_id = ? AND workspace_id = ?").bind(id, w),
    env.DB.prepare("DELETE FROM projects WHERE id = ? AND workspace_id = ?").bind(id, w),
  ]);
  await audit(env, req, u, "project.delete", p.name);
  return json({ ok: true });
}

// One project with everything on its page: people, requests, and the latest comments.
export async function getProject(env, u, id) {
  const p = await access(env, u, id);
  if (!p) return notFound();
  const w = u.workspace_id;
  const [members, requests, comments] = await Promise.all([
    env.DB.prepare("SELECT us.id, us.name, us.role, us.active FROM project_members m JOIN users us ON us.id = m.user_id WHERE m.project_id = ? AND m.workspace_id = ? ORDER BY m.added_at, us.name").bind(id, w).all(),
    env.DB.prepare("SELECT * FROM project_requests WHERE project_id = ? AND workspace_id = ? ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'open' THEN 1 WHEN 'blocked' THEN 2 ELSE 3 END, due IS NULL, due, created_at").bind(id, w).all(),
    env.DB.prepare(`SELECT * FROM (SELECT c.id, c.request_id, c.user_id, c.body, c.created_at, us.name AS user_name FROM project_comments c LEFT JOIN users us ON us.id = c.user_id WHERE c.project_id = ? AND c.workspace_id = ? ORDER BY c.created_at DESC, c.rowid DESC LIMIT ${SHOW_COMMENTS}) ORDER BY created_at, id`).bind(id, w).all(),
  ]);
  return json({ project: p, members: members.results, requests: requests.results, comments: comments.results });
}

export async function addMember(req, env, u, projectId) {
  if (!canManage(u)) return noAccess();
  const p = await access(env, u, projectId);
  if (!p) return notFound();
  const b = await readJson(req, 4 * 1024);
  if (!b || !isUuid(b.user_id)) return fail(400, "Choose a person.");
  const person = await env.DB.prepare("SELECT id, name, active FROM users WHERE id = ? AND workspace_id = ?").bind(b.user_id, u.workspace_id).first();
  if (!person || !person.active) return fail(400, "Choose an active person from your team.");
  if (await isMember(env, u, projectId, person.id)) return fail(409, "That person is already in this project.");
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM project_members WHERE project_id = ?").bind(projectId).first();
  if (n >= MAX_MEMBERS) return fail(400, `A project can have ${MAX_MEMBERS} people.`);
  await env.DB.prepare("INSERT INTO project_members (project_id, user_id, workspace_id) VALUES (?,?,?)").bind(projectId, person.id, u.workspace_id).run();
  await audit(env, req, u, "project.member_add", `${person.name} to ${p.name}`);
  return json({ member: { id: person.id, name: person.name } }, 201);
}

// Removing someone hands their open requests back to the pool, so nothing stays assigned to a person who cannot see it.
export async function removeMember(req, env, u, projectId, userId) {
  if (!canManage(u)) return noAccess();
  const p = await access(env, u, projectId);
  if (!p) return notFound();
  const person = await env.DB.prepare("SELECT u2.name AS name FROM project_members m JOIN users u2 ON u2.id = m.user_id WHERE m.project_id = ? AND m.user_id = ? AND m.workspace_id = ?").bind(projectId, userId, u.workspace_id).first();
  if (!person) return notFound();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM project_members WHERE project_id = ? AND user_id = ? AND workspace_id = ?").bind(projectId, userId, u.workspace_id),
    env.DB.prepare("UPDATE project_requests SET assignee_id = NULL, updated_at = datetime('now') WHERE project_id = ? AND assignee_id = ? AND workspace_id = ?").bind(projectId, userId, u.workspace_id),
  ]);
  await audit(env, req, u, "project.member_remove", `${person.name} from ${p.name}`);
  return json({ ok: true });
}

// An assignee must be someone in the project. Returns the id, null for nobody, or undefined when not allowed.
async function assignee(env, u, projectId, v, keep) {
  if (v === undefined) return keep;
  if (v === null || v === "") return null;
  if (!isUuid(v)) return undefined;
  return (await isMember(env, u, projectId, v)) ? v : undefined;
}

export async function createRequest(req, env, u, projectId) {
  const p = await access(env, u, projectId);
  if (!p) return notFound();
  const b = await readJson(req, 20 * 1024);
  if (!b) return fail(400, "Invalid request.");
  const title = str(b.title, 200);
  if (!title) return fail(400, "A request needs a title.");
  const due = dateOrNull(b.due, null);
  if (due === undefined) return fail(400, "That date is not valid.");
  const who = await assignee(env, u, projectId, b.assignee_id, null);
  if (who === undefined) return fail(400, "You can only assign a request to someone in this project.");
  const status = oneOf(b.status, REQUEST_STATUS, "open");
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM project_requests WHERE project_id = ?").bind(projectId).first();
  if (n >= MAX_REQUESTS) return fail(400, `A project can hold ${MAX_REQUESTS} requests. Delete finished ones first.`);
  const id = uid();
  await env.DB.prepare("INSERT INTO project_requests (id, workspace_id, project_id, title, detail, status, assignee_id, due, created_by, done_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .bind(id, u.workspace_id, projectId, title, str(b.detail, 2000), status, who, due, u.id, status === "done" ? now() : null).run();
  await audit(env, req, u, "request.create", `${title} in ${p.name}`);
  return json({ request: await env.DB.prepare("SELECT * FROM project_requests WHERE id = ?").bind(id).first() }, 201);
}

// Managers, the person who made a request and its assignee can change anything on it.
// Anyone else in the project can move its status along (for example, mark it done or blocked), or take it if nobody has.
export async function updateRequest(req, env, u, id) {
  if (!isUuid(id)) return notFound();
  const cur = await env.DB.prepare("SELECT * FROM project_requests WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).first();
  if (!cur) return notFound();
  const p = await access(env, u, cur.project_id);
  if (!p) return notFound();
  const b = await readJson(req, 20 * 1024);
  if (!b) return fail(400, "Invalid request.");
  const involved = canManage(u) || cur.created_by === u.id || cur.assignee_id === u.id;
  // Anyone in the project may also take a request that nobody has picked up.
  const claim = cur.assignee_id === null && b.assignee_id === u.id;
  if (!involved && Object.keys(b).some((k) => k !== "status" && !(k === "assignee_id" && claim))) return noAccess();
  const title = str(b.title, 200, cur.title);
  if (!title) return fail(400, "A request needs a title.");
  const due = dateOrNull(b.due, cur.due);
  if (due === undefined) return fail(400, "That date is not valid.");
  const who = await assignee(env, u, cur.project_id, b.assignee_id, cur.assignee_id);
  if (who === undefined) return fail(400, "You can only assign a request to someone in this project.");
  const status = oneOf(b.status, REQUEST_STATUS, cur.status);
  const doneAt = status === "done" ? (cur.done_at || now()) : null;
  await env.DB.prepare("UPDATE project_requests SET title=?, detail=?, status=?, assignee_id=?, due=?, done_at=?, updated_at=datetime('now') WHERE id=? AND workspace_id=?")
    .bind(title, str(b.detail, 2000, cur.detail), status, who, due, doneAt, id, u.workspace_id).run();
  if (status !== cur.status) await audit(env, req, u, "request.update", `${title} (${status}) in ${p.name}`);
  else if (who !== cur.assignee_id) await audit(env, req, u, "request.assign", `${title} in ${p.name}`);
  return json({ request: await env.DB.prepare("SELECT * FROM project_requests WHERE id = ?").bind(id).first() });
}

export async function deleteRequest(req, env, u, id) {
  if (!isUuid(id)) return notFound();
  const cur = await env.DB.prepare("SELECT * FROM project_requests WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).first();
  if (!cur) return notFound();
  const p = await access(env, u, cur.project_id);
  if (!p) return notFound();
  if (!canManage(u) && cur.created_by !== u.id) return noAccess();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM project_comments WHERE request_id = ? AND workspace_id = ?").bind(id, u.workspace_id),
    env.DB.prepare("DELETE FROM project_requests WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id),
  ]);
  await audit(env, req, u, "request.delete", `${cur.title} in ${p.name}`);
  return json({ ok: true });
}

// Comments are plain text, never edited. The author or a manager can remove one.
export async function addComment(req, env, u, projectId) {
  const p = await access(env, u, projectId);
  if (!p) return notFound();
  const b = await readJson(req, 10 * 1024);
  if (!b) return fail(400, "Invalid request.");
  const body = str(b.body, 2000);
  if (!body) return fail(400, "Write something first.");
  let requestId = null;
  if (b.request_id !== undefined && b.request_id !== null && b.request_id !== "") {
    if (!isUuid(b.request_id)) return fail(400, "That request is not in this project.");
    const r = await env.DB.prepare("SELECT id FROM project_requests WHERE id = ? AND project_id = ? AND workspace_id = ?").bind(b.request_id, projectId, u.workspace_id).first();
    if (!r) return fail(400, "That request is not in this project.");
    requestId = r.id;
  }
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM project_comments WHERE project_id = ?").bind(projectId).first();
  if (n >= MAX_COMMENTS) return fail(400, "This project's discussion is full.");
  const id = uid();
  await env.DB.prepare("INSERT INTO project_comments (id, workspace_id, project_id, request_id, user_id, body) VALUES (?,?,?,?,?,?)").bind(id, u.workspace_id, projectId, requestId, u.id, body).run();
  await audit(env, req, u, "comment.create", `in ${p.name}`);
  return json({ comment: await env.DB.prepare("SELECT c.id, c.request_id, c.user_id, c.body, c.created_at, us.name AS user_name FROM project_comments c LEFT JOIN users us ON us.id = c.user_id WHERE c.id = ?").bind(id).first() }, 201);
}

export async function deleteComment(req, env, u, id) {
  if (!isUuid(id)) return notFound();
  const c = await env.DB.prepare("SELECT id, project_id, user_id FROM project_comments WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).first();
  if (!c) return notFound();
  const p = await access(env, u, c.project_id);
  if (!p) return notFound();
  if (!canManage(u) && c.user_id !== u.id) return noAccess();
  await env.DB.prepare("DELETE FROM project_comments WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).run();
  await audit(env, req, u, "comment.delete", `in ${p.name}`);
  return json({ ok: true });
}

// "Work on this next" for the person who is signed in: their own open requests first, then two nudges.
export async function nextWork(env, u) {
  const w = u.workspace_id, mgr = canManage(u);
  const scope = mgr ? "" : " AND p.id IN (SELECT project_id FROM project_members WHERE user_id = ? AND workspace_id = ?)";
  const scopeArgs = mgr ? [] : [u.id, u.workspace_id];
  const cols = "r.id, r.project_id, r.title, r.detail, r.status, r.due, r.assignee_id, p.name AS project_name, p.client AS project_client";
  const live = "p.status != 'done'";
  const next = await env.DB.prepare(
    `SELECT ${cols} FROM project_requests r JOIN projects p ON p.id = r.project_id
      WHERE r.workspace_id = ? AND r.assignee_id = ? AND r.status != 'done' AND ${live}
        AND EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = r.project_id AND m.user_id = r.assignee_id)
      ORDER BY CASE r.status WHEN 'active' THEN 0 WHEN 'open' THEN 1 ELSE 2 END, r.due IS NULL, r.due, r.created_at LIMIT 1`
  ).bind(w, u.id).first();
  const [pool, stuck, mine, late] = await Promise.all([
    env.DB.prepare(`SELECT ${cols} FROM project_requests r JOIN projects p ON p.id = r.project_id WHERE r.workspace_id = ? AND r.assignee_id IS NULL AND r.status IN ('open','active') AND ${live}${scope} ORDER BY r.created_at DESC LIMIT 1`).bind(w, ...scopeArgs).first(),
    env.DB.prepare(`SELECT ${cols} FROM project_requests r JOIN projects p ON p.id = r.project_id WHERE r.workspace_id = ? AND r.status = 'blocked' AND ${live}${scope} ORDER BY r.updated_at LIMIT 1`).bind(w, ...scopeArgs).first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM project_requests r JOIN projects p ON p.id = r.project_id WHERE r.workspace_id = ? AND r.assignee_id = ? AND r.status != 'done' AND p.status != 'done'").bind(w, u.id).first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM project_requests r JOIN projects p ON p.id = r.project_id WHERE r.workspace_id = ? AND r.assignee_id = ? AND r.status != 'done' AND p.status != 'done' AND r.due IS NOT NULL AND r.due < date('now')").bind(w, u.id).first(),
  ]);
  const suggestions = [];
  if (pool) suggestions.push({ kind: "pick_up", request: pool });
  if (stuck) suggestions.push({ kind: "follow_up", request: stuck });
  return json({ next: next || null, suggestions, mine: mine.n, late: late.n });
}
