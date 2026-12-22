// Goals, tasks and the "what should I do next" dashboard. Managers (owner, admin) set goals; everyone signed in can see them.
import { json, fail, uid, readJson, str, oneOf, isDate, audit } from "./util.js";

const GOAL_STATUS = ["active", "done", "dropped"];
const TASK_STATUS = ["todo", "doing", "done"];
const MAX_TASKS_PER_GOAL = 60;
const canManage = (u) => u.role === "owner" || u.role === "admin";
const noAccess = () => fail(403, "You do not have access to this.");
const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

// An optional date: empty means none, anything else must be a real date.
const dateOrNull = (v, keep) => (v === undefined ? keep : v === null || v === "" ? null : isDate(v) ? v : undefined);

export async function listGoals(env, u) {
  const goals = (await env.DB.prepare("SELECT * FROM goals WHERE workspace_id = ? ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, due IS NULL, due, created_at").bind(u.workspace_id).all()).results;
  const tasks = (await env.DB.prepare("SELECT * FROM tasks WHERE workspace_id = ? ORDER BY goal_id, sort, created_at").bind(u.workspace_id).all()).results;
  return json({ goals, tasks });
}

export async function createGoal(req, env, u) {
  if (!canManage(u)) return noAccess();
  const b = await readJson(req, 20 * 1024);
  if (!b) return fail(400, "Invalid request.");
  const title = str(b.title, 200);
  if (!title) return fail(400, "A goal needs a title.");
  const due = dateOrNull(b.due, null);
  if (due === undefined) return fail(400, "That date is not valid.");
  const id = uid();
  await env.DB.prepare("INSERT INTO goals (id, workspace_id, title, why, target, due, created_by) VALUES (?,?,?,?,?,?,?)")
    .bind(id, u.workspace_id, title, str(b.why, 500), str(b.target, 200), due, u.id).run();
  await audit(env, req, u, "goal.create", title);
  return json({ goal: await env.DB.prepare("SELECT * FROM goals WHERE id = ?").bind(id).first() }, 201);
}

export async function updateGoal(req, env, u, id) {
  if (!canManage(u)) return noAccess();
  const cur = await env.DB.prepare("SELECT * FROM goals WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).first();
  if (!cur) return fail(404, "Goal not found.");
  const b = await readJson(req, 20 * 1024);
  if (!b) return fail(400, "Invalid request.");
  const title = str(b.title, 200, cur.title);
  if (!title) return fail(400, "A goal needs a title.");
  const due = dateOrNull(b.due, cur.due);
  if (due === undefined) return fail(400, "That date is not valid.");
  const status = oneOf(b.status, GOAL_STATUS, cur.status);
  await env.DB.prepare("UPDATE goals SET title=?, why=?, target=?, due=?, status=?, updated_at=datetime('now') WHERE id=? AND workspace_id=?")
    .bind(title, str(b.why, 500, cur.why), str(b.target, 200, cur.target), due, status, id, u.workspace_id).run();
  await audit(env, req, u, "goal.update", `${title} (${status})`);
  return json({ goal: await env.DB.prepare("SELECT * FROM goals WHERE id = ?").bind(id).first() });
}

export async function deleteGoal(req, env, u, id) {
  if (!canManage(u)) return noAccess();
  const g = await env.DB.prepare("SELECT title FROM goals WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).first();
  if (!g) return fail(404, "Goal not found.");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM tasks WHERE goal_id = ? AND workspace_id = ?").bind(id, u.workspace_id),
    env.DB.prepare("DELETE FROM goals WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id),
  ]);
  await audit(env, req, u, "goal.delete", g.title);
  return json({ ok: true });
}

// Adds one task ({title, due}) or up to 12 at once ({tasks: [...]}), for example the ones the assistant suggested.
export async function addTasks(req, env, u, goalId) {
  if (!canManage(u)) return noAccess();
  const g = await env.DB.prepare("SELECT id FROM goals WHERE id = ? AND workspace_id = ?").bind(goalId, u.workspace_id).first();
  if (!g) return fail(404, "Goal not found.");
  const b = await readJson(req, 30 * 1024);
  if (!b) return fail(400, "Invalid request.");
  const list = Array.isArray(b.tasks) ? b.tasks.slice(0, 12) : [b];
  const items = [];
  for (const t of list) {
    if (!t || typeof t !== "object") return fail(400, "Invalid task.");
    const title = str(t.title, 200);
    const due = dateOrNull(t.due, null);
    if (!title) return fail(400, "Every task needs a title.");
    if (due === undefined) return fail(400, "That date is not valid.");
    items.push({ title, due });
  }
  const { n, top } = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(MAX(sort), 0) AS top FROM tasks WHERE goal_id = ? AND workspace_id = ?").bind(goalId, u.workspace_id).first();
  if (n + items.length > MAX_TASKS_PER_GOAL) return fail(400, `A goal can hold ${MAX_TASKS_PER_GOAL} tasks. Finish or delete some first.`);
  const ids = items.map(() => uid());
  await env.DB.batch(items.map((t, i) =>
    env.DB.prepare("INSERT INTO tasks (id, workspace_id, goal_id, title, due, sort) VALUES (?,?,?,?,?,?)").bind(ids[i], u.workspace_id, goalId, t.title, t.due, top + 1 + i)));
  await audit(env, req, u, "task.create", `${items.length} on goal ${goalId.slice(0, 8)}`);
  const { results } = await env.DB.prepare(`SELECT * FROM tasks WHERE workspace_id = ? AND id IN (${ids.map(() => "?").join(",")}) ORDER BY sort`).bind(u.workspace_id, ...ids).all();
  return json({ tasks: results }, 201);
}

// Managers change anything about a task. Editors may only tick it off or move it along.
export async function updateTask(req, env, u, id) {
  const cur = await env.DB.prepare("SELECT * FROM tasks WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).first();
  if (!cur) return fail(404, "Task not found.");
  const b = await readJson(req, 10 * 1024);
  if (!b) return fail(400, "Invalid request.");
  const manager = canManage(u);
  if (!manager && Object.keys(b).some((k) => k !== "status")) return noAccess();
  const title = manager ? str(b.title, 200, cur.title) : cur.title;
  if (!title) return fail(400, "A task needs a title.");
  const due = manager ? dateOrNull(b.due, cur.due) : cur.due;
  if (due === undefined) return fail(400, "That date is not valid.");
  const status = oneOf(b.status, TASK_STATUS, cur.status);
  const doneAt = status === "done" ? (cur.done_at || new Date().toISOString().slice(0, 19).replace("T", " ")) : null;
  await env.DB.prepare("UPDATE tasks SET title=?, due=?, status=?, done_at=? WHERE id=? AND workspace_id=?").bind(title, due, status, doneAt, id, u.workspace_id).run();
  if (status !== cur.status) await audit(env, req, u, "task.update", `${title} (${status})`);
  return json({ task: await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first() });
}

export async function deleteTask(req, env, u, id) {
  if (!canManage(u)) return noAccess();
  const t = await env.DB.prepare("SELECT title FROM tasks WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).first();
  if (!t) return fail(404, "Task not found.");
  await env.DB.prepare("DELETE FROM tasks WHERE id = ? AND workspace_id = ?").bind(id, u.workspace_id).run();
  await audit(env, req, u, "task.delete", t.title);
  return json({ ok: true });
}

/* ---------- dashboard: what to do next ---------- */
// Plain rules over the data already in the Hub. Nothing here calls an AI, so it always works and is always the same for the same data.
export async function dashboard(env, u) {
  const w = u.workspace_id, now = today(), soon = plusDays(7);
  const [posts, leads, enq, settings, assets, goals, tasks] = await Promise.all([
    env.DB.prepare("SELECT post_date, status FROM posts WHERE workspace_id = ?").bind(w).all(),
    env.DB.prepare("SELECT stage, do_not_contact, updated_at FROM leads WHERE workspace_id = ?").bind(w).all(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM enquiries WHERE workspace_id = ? AND status = 'New'").bind(w).first(),
    env.DB.prepare("SELECT key, value FROM site_settings WHERE workspace_id = ?").bind(w).all(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM assets WHERE workspace_id = ?").bind(w).first(),
    env.DB.prepare("SELECT id, title, status FROM goals WHERE workspace_id = ?").bind(w).all(),
    env.DB.prepare("SELECT goal_id, due, status FROM tasks WHERE workspace_id = ?").bind(w).all(),
  ]);
  const set = Object.fromEntries(settings.results.map((r) => [r.key, r.value]));
  const hasSite = settings.results.length > 0;
  const reachable = !!(set.whatsapp || set.email);
  const social = !!(set.linkedin || set.facebook);

  const P = posts.results;
  const overdue = P.filter((p) => p.post_date < now && p.status !== "Posted").length;
  const ready = P.filter((p) => p.post_date >= now && p.post_date <= soon && (p.status === "Designed" || p.status === "Scheduled")).length;
  const L = leads.results.filter((l) => !l.do_not_contact);
  const won = L.filter((l) => l.stage === "Won").length;
  const open = L.filter((l) => !["Won", "Lost"].includes(l.stage));
  const warm = open.filter((l) => ["Meeting", "Proposal"].includes(l.stage)).length;
  const weekAgo = plusDays(-7);
  const stale = open.filter((l) => ["Sent", "Replied"].includes(l.stage) && String(l.updated_at).slice(0, 10) <= weekAgo).length;
  const activeGoals = goals.results.filter((g) => g.status === "active");
  const T = tasks.results.filter((t) => t.status !== "done");
  const tOverdue = T.filter((t) => t.due && t.due < now).length;
  const tSoon = T.filter((t) => t.due && t.due >= now && t.due <= soon).length;
  const bare = activeGoals.filter((g) => !T.some((t) => t.goal_id === g.id));

  const steps = [];
  const add = (p, title, why, view, label) => steps.push({ p, title, why, view, label });
  if (!hasSite) add(1, "Load your website content into the Hub", "Until you do, the public site shows built-in text and you cannot edit it.", "site", "Open Website");
  else if (!reachable) add(1, "Add a WhatsApp number or email for visitors", "Without one, the site has no way for a client to reach you.", "site", "Open Website");
  if (enq.n > 0) add(1, `Reply to ${enq.n} new ${enq.n === 1 ? "enquiry" : "enquiries"}`, "A reply within a day is what turns a visitor into a client.", "inbox", "Open Inbox");
  if (tOverdue > 0) add(1, `${tOverdue} ${tOverdue === 1 ? "task is" : "tasks are"} overdue`, "Finish them, or move the date if the plan changed.", "goals", "Open Goals");
  if (overdue > 0) add(2, `${overdue} ${overdue === 1 ? "post is" : "posts are"} past ${overdue === 1 ? "its" : "their"} date and not marked Posted`, "Post them, or move the date, so the calendar matches reality.", "calendar", "Open Calendar");
  if (!P.length) add(2, "Import the starter content calendar", "It gives you a month of posts to design and publish.", "calendar", "Open Calendar");
  else if (!ready) add(2, "Nothing is ready to post in the next 7 days", "Design the next few posts so your channels do not go quiet.", "calendar", "Open Calendar");
  if (stale > 0) add(2, `Follow up with ${stale} ${stale === 1 ? "organisation" : "organisations"} you wrote to over a week ago`, "Most replies come after the second message.", "leads", "Open Leads");
  if (warm > 0) add(2, `${warm} ${warm === 1 ? "organisation is" : "organisations are"} at meeting or proposal stage`, "These are your closest chances. Move each one forward today.", "leads", "Open Leads");
  if (!activeGoals.length) add(2, "Set your first goal", "A goal with a number and a date tells you whether this week went well.", "goals", "Open Goals");
  if (bare.length) add(2, `Break "${bare[0].title}" into small tasks`, "A goal with no tasks never gets started.", "goals", "Open Goals");
  if (L.length < 10 && won === 0) add(3, `Add organisations you want as clients (${L.length} of 10)`, "Ten real names is enough to start reaching out each week.", "leads", "Open Leads");
  if (hasSite && !social) add(3, "Add your Facebook and LinkedIn links to the site", "Visitors who like the work look for you on social media.", "site", "Open Website");
  if (tSoon > 0) add(3, `${tSoon} ${tSoon === 1 ? "task is" : "tasks are"} due this week`, "Check what is next on each goal.", "goals", "Open Goals");
  if (!assets.n) add(3, "Add your posters to the Library", "Posts and the website can only use images that are in the Library.", "library", "Open Library");
  steps.sort((a, b) => a.p - b.p);
  if (!steps.length) add(9, "The basics are covered", "Review the week, then set a new goal that stretches you a little.", "goals", "Open Goals");

  const stage = !hasSite || !reachable ? "Setting up" : won > 0 ? "Growing" : "Finding your first clients";
  const note = {
    "Setting up": "Get the site and the ways to reach you in place first. Everything else builds on that.",
    "Finding your first clients": "Your job right now is conversations. Be seen on Facebook and LinkedIn, and write to organisations one at a time.",
    "Growing": "You have won work. Turn it into repeat clients, referrals and proof that others can see.",
  }[stage];
  return json({
    stage, note, steps: steps.slice(0, 6),
    stats: { enquiriesNew: enq.n, postsReady: ready, leads: L.length, leadsWon: won, goalsActive: activeGoals.length, tasksOpen: T.length, tasksOverdue: tOverdue },
  });
}
