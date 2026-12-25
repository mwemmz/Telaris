import { json, fail, uid, readJson, str, oneOf, isUuid, safeEqual, audit, hashPassword } from "./util.js";

// Three roles. The owner (created at setup) cannot be changed or disabled through the app.
//   owner:  everything, including adding admins
//   admin:  everything except changing other admins or the owner; can add and manage editors; can read the audit trail
//   editor: calendar, library, leads, inbox and website; cannot see or manage people or the audit trail
const ASSIGNABLE = ["admin", "editor"];
const MIN_PASSWORD = 12;
const AREAS = ["login", "user", "password", "site", "post", "lead", "asset", "enquiry", "setup", "goal", "task", "chat", "ai", "project", "request", "comment"];
const canManage = (u) => u.role === "owner" || u.role === "admin";
const noAccess = () => fail(403, "You do not have access to this.");

export async function listUsers(env, u) {
  if (!canManage(u)) return noAccess();
  const { results } = await env.DB.prepare("SELECT id, email, name, role, active, must_change, last_login, created_at FROM users WHERE workspace_id = ? ORDER BY created_at, id").bind(u.workspace_id).all();
  return json({ users: results, you: u.id, canAddAdmins: u.role === "owner" });
}

export async function createUser(req, env, u) {
  if (!canManage(u)) return noAccess();
  const b = await readJson(req, 10 * 1024);
  if (!b) return fail(400, "Invalid request.");
  const name = str(b.name, 80), email = str(b.email, 200).toLowerCase(), role = oneOf(b.role, ASSIGNABLE, "");
  const password = typeof b.password === "string" ? b.password : "";
  if (!name || !/^[^@\s<>"']+@[^@\s<>"']+\.[^@\s<>"']+$/.test(email)) return fail(400, "A name and a valid email are required.");
  if (!role) return fail(400, "Choose a role.");
  if (role === "admin" && u.role !== "owner") return fail(403, "Only the owner can add admins.");
  if (password.length < MIN_PASSWORD || password.length > 200) return fail(400, `The temporary password needs at least ${MIN_PASSWORD} characters.`);
  if (await env.DB.prepare("SELECT 1 FROM users WHERE email = ?").bind(email).first()) return fail(409, "That email already has an account.");
  const id = uid(), { salt, hash } = await hashPassword(password);
  await env.DB.prepare("INSERT INTO users (id, workspace_id, email, name, role, pw_salt, pw_hash, must_change) VALUES (?,?,?,?,?,?,?,1)")
    .bind(id, u.workspace_id, email, name, role, salt, hash).run();
  await audit(env, req, u, "user.create", `${email} as ${role}`);
  return listUsers(env, u);
}

export async function updateUser(req, env, u, id) {
  if (!canManage(u)) return noAccess();
  const t = await env.DB.prepare("SELECT id, email, role, active FROM users WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).first();
  if (!t) return fail(404, "Not found.");
  if (t.id === u.id) return fail(400, "You cannot change your own account here. Use Change password.");
  if (t.role === "owner") return fail(403, "The owner account cannot be changed.");
  if (u.role === "admin" && t.role !== "editor") return fail(403, "Only the owner can change admins.");
  const b = await readJson(req, 10 * 1024);
  if (!b) return fail(400, "Invalid request.");
  const stmts = [], notes = [];
  let endSessions = false;
  if ("role" in b) {
    const role = oneOf(b.role, ASSIGNABLE, "");
    if (!role) return fail(400, "Choose a role.");
    if (role === "admin" && u.role !== "owner") return fail(403, "Only the owner can make someone an admin.");
    if (role !== t.role) { stmts.push(env.DB.prepare("UPDATE users SET role = ? WHERE id = ?").bind(role, id)); notes.push(["user.role", `${t.email}: ${t.role} to ${role}`]); }
  }
  if ("active" in b) {
    const active = b.active ? 1 : 0;
    if (active !== t.active) { stmts.push(env.DB.prepare("UPDATE users SET active = ? WHERE id = ?").bind(active, id)); notes.push([active ? "user.enable" : "user.disable", t.email]); if (!active) endSessions = true; }
  }
  if ("reset_password" in b) {
    const pw = typeof b.reset_password === "string" ? b.reset_password : "";
    if (pw.length < MIN_PASSWORD || pw.length > 200) return fail(400, `The temporary password needs at least ${MIN_PASSWORD} characters.`);
    const { salt, hash } = await hashPassword(pw);
    stmts.push(env.DB.prepare("UPDATE users SET pw_salt = ?, pw_hash = ?, must_change = 1 WHERE id = ?").bind(salt, hash, id));
    notes.push(["user.reset_password", t.email]); endSessions = true;
  }
  if (endSessions) stmts.push(env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id));
  if (stmts.length) await env.DB.batch(stmts);
  for (const [a, d] of notes) await audit(env, req, u, a, d);
  return listUsers(env, u);
}

// Newest first, 50 at a time. Filter by person and by area; `before` is the id of the last row you already have.
export async function listAudit(env, u, url) {
  if (!canManage(u)) return noAccess();
  const q = url.searchParams, where = ["a.workspace_id = ?"], args = [u.workspace_id];
  const who = q.get("user"), area = q.get("area"), before = Number(q.get("before"));
  if (who) { if (!isUuid(who)) return fail(400, "Invalid filter."); where.push("a.user_id = ?"); args.push(who); }
  if (area) { if (!AREAS.includes(area)) return fail(400, "Invalid filter."); where.push("a.action LIKE ?"); args.push(area + ".%"); }
  if (Number.isInteger(before) && before > 0) { where.push("a.id < ?"); args.push(before); }
  const { results } = await env.DB.prepare(
    `SELECT a.id, a.action, a.detail, a.at, substr(a.ip_hash, 1, 8) AS ref, u.name AS user_name, u.email AS user_email
       FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
      WHERE ${where.join(" AND ")} ORDER BY a.id DESC LIMIT 51`
  ).bind(...args).all();
  return json({ audit: results.slice(0, 50), more: results.length > 50 });
}
