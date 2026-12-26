"use strict";
const $ = (s, r = document) => r.querySelector(s);
const PC = { Service: "var(--Service)", Tip: "var(--Tip)", Work: "var(--Work)", "Behind the scenes": "var(--Behind)", Brand: "var(--Brand)", Start: "var(--Start)" };
const PILLARS = Object.keys(PC);
const STATUS = ["Idea", "Designed", "Scheduled", "Posted"];
const STAGES = ["Lead", "Researched", "Drafted", "Sent", "Replied", "Meeting", "Proposal", "Won", "Lost"];
const PLATFORMS = [["facebook", "Facebook"], ["linkedin", "LinkedIn"], ["tiktok", "TikTok"], ["instagram", "Instagram"]];
const FORMATS = ["Poster", "Graphic", "Carousel (5 slides)", "Reel (20 to 30 seconds)", "Photo post with music", "Article", "Mockup post"];
const LINKEDIN_AS = [["page", "Company page"], ["personal", "Personal profile"], ["both", "Page, then shared from my profile"]];
const DN = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const S = { view: "dashboard", projects: [], projId: null, proj: null, team: null, tl: 14, openReq: null, goals: [], tasks: [], dash: null, chat: [], cal: "cards", fp: "All", fs: "All", posts: [], assets: [], leads: [], enquiries: [], site: null, user: null };

// All user-supplied text goes through esc() before it is placed in HTML.
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function api(path, opts = {}) {
  const o = { credentials: "same-origin", ...opts };
  if (o.body && !(o.body instanceof FormData)) { o.headers = { "content-type": "application/json", ...(o.headers || {}) }; o.body = JSON.stringify(o.body); }
  const r = await fetch(path, o);
  let data = null;
  try { data = await r.json(); } catch { /* no body */ }
  if (r.status === 401 && !path.startsWith("/api/admin/login") && !path.startsWith("/api/admin/setup")) { showAuth(); throw new Error("Please log in."); }
  if (!r.ok) throw new Error((data && data.error) || "Something went wrong.");
  return data;
}
let tt;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(tt); tt = setTimeout(() => t.classList.remove("on"), 2600); }

/* dates */
const pd = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const lab = (s) => { const d = pd(s); return DN[(d.getUTCDay() + 6) % 7] + " " + d.getUTCDate() + " " + MN[d.getUTCMonth()].slice(0, 3) + (d.getUTCFullYear() !== new Date().getUTCFullYear() ? " " + d.getUTCFullYear() : ""); };
const isoToday = () => new Date().toISOString().slice(0, 10);

/* media */
const assetById = (id) => S.assets.find((a) => a.id === id);
const isVideo = (a) => a && a.mime.startsWith("video/");
const mediaSrc = (a) => `/api/admin/assets/${encodeURIComponent(a.id)}/file`;
function mediaTag(a, controls) {
  if (!a) return "";
  return isVideo(a)
    ? `<video src="${mediaSrc(a)}#t=0.1" preload="metadata" muted playsinline ${controls ? "controls" : ""}></video>`
    : `<img src="${mediaSrc(a)}" alt="${esc(a.name)}" loading="lazy">`;
}
function thumb(p) {
  const a = assetById(p.asset_id);
  if (a) return mediaTag(a);
  return `<div class="ph"><b>${esc(p.format.split(" (")[0])}</b><span>no image yet</span></div>`;
}

/* ---------- auth ---------- */
async function boot() {
  const { needsSetup, needsSchema } = await api("/api/admin/state");
  if (needsSchema) return showNoSchema();
  if (needsSetup) return showAuth(true);
  try { await afterAuth(); } catch { /* showAuth already ran on a 401 */ }
}
function showNoSchema() {
  $("#app").hidden = true; $("#auth").hidden = false;
  $("#setupFields").hidden = true;
  const f = $("#authForm");
  [...f.querySelectorAll("label, button")].forEach((x) => { x.hidden = true; });
  $("#authSub").textContent = "The database has no tables yet. In Cloudflare, open Storage and databases, then D1, then telaris_hub, then Console. Paste the whole of schema.sql from the repository, run it once, then reload this page.";
}
let recovering = false;
function paintAuth() {
  const f = $("#authForm"), setup = f.dataset.mode === "setup";
  $("#setupFields").hidden = !(setup || recovering);
  f.name.closest("label").hidden = recovering; f.workspace.closest("label").hidden = recovering;
  $("#forgot").hidden = setup;
  $("#forgot").textContent = recovering ? "Back to log in" : "Forgot password?";
  $("#authBtn").textContent = recovering ? "Set new password" : setup ? "Create account" : "Log in";
  $("#authSub").textContent = recovering ? "Enter your email, a new password and the setup code (the SETUP_CODE secret on your Worker in Cloudflare)." : setup ? "First time here. Create the owner account for your business." : "Log in to continue.";
  f.password.autocomplete = setup || recovering ? "new-password" : "current-password";
}
$("#forgot").addEventListener("click", () => { recovering = !recovering; $("#authErr").textContent = ""; paintAuth(); });
async function showAuth(needsSetup) {
  if (needsSetup === undefined) needsSetup = (await api("/api/admin/state")).needsSetup;
  $("#app").hidden = true; $("#auth").hidden = false;
  const f = $("#authForm"); f.dataset.mode = needsSetup ? "setup" : "login";
  recovering = false; paintAuth();
}
$("#authForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target, setup = f.dataset.mode === "setup";
  $("#authErr").textContent = "";
  if (recovering) {
    try {
      await api("/api/admin/recover", { method: "POST", body: { email: f.email.value, password: f.password.value, setup_code: f.setup_code.value } });
      f.password.value = ""; f.setup_code.value = ""; recovering = false; paintAuth();
      $("#authErr").textContent = "Password changed. Log in with the new one.";
    } catch (err) { $("#authErr").textContent = err.message; }
    return;
  }
  try {
    await api(setup ? "/api/admin/setup" : "/api/admin/login", { method: "POST", body: { name: f.name.value, workspace: f.workspace.value, setup_code: f.setup_code.value, email: f.email.value, password: f.password.value } });
    f.password.value = ""; f.setup_code.value = "";
    await afterAuth();
  } catch (err) { $("#authErr").textContent = err.message; }
});
/* ---------- appearance: palette, accent, width, spacing (saved in this browser) ---------- */
function openAppearance() {
  const T = window.HubTheme, cur = T.get(), here = document.documentElement.getAttribute("data-pal");
  const pal = (p) => `<button class="pal ${cur.pal === p.id ? "on" : ""}" data-pal="${p.id}" data-set="pal:${p.id}" aria-pressed="${cur.pal === p.id}"><span class="pv"><i></i><i></i><b></b></span><span class="pn">${esc(p.name)}</span><span class="pk">${p.dark ? "Dark" : "Light"}</span></button>`;
  const seg = (key, list, val) => `<div class="seg" role="group">${list.map(([k, n]) => `<button type="button" class="${val === k ? "on" : ""}" data-set="${key}:${k}" aria-pressed="${val === k}">${esc(n)}</button>`).join("")}</div>`;
  const isPreset = T.ACCENTS.some((a) => a[1] === cur.accent);
  drawer(`<h2>Appearance</h2><p class="sub">Changes apply straight away. They are saved in this browser only, so a phone or another computer keeps its own look.</p>
  <div class="ap">
    <div><h3>Theme</h3><div class="pals">${T.PALETTES.map(pal).join("")}
      <button class="pal auto ${cur.pal === "auto" ? "on" : ""}" data-set="pal:auto" aria-pressed="${cur.pal === "auto"}"><span class="pv"><i></i><i></i><b></b></span><span class="pn">Match my device</span></button></div></div>
    <div><h3>Accent colour</h3><div class="accs">
      <button type="button" class="sw def ${cur.accent ? "" : "on"}" data-pal="${esc(here)}" data-set="accent:" title="Theme default" aria-label="Theme default accent" aria-pressed="${!cur.accent}"></button>
      ${T.ACCENTS.map(([n, c]) => `<button type="button" class="sw ${cur.accent === c ? "on" : ""}" style="--c:${c}" data-set="accent:${c}" title="${esc(n)}" aria-label="${esc(n)}" aria-pressed="${cur.accent === c}"></button>`).join("")}
      <label class="cust" title="Pick your own colour"><input type="color" id="accCustom" value="${cur.accent || "#4a68d4"}" aria-label="Pick your own accent colour"></label>
    </div>${cur.accent && !isPreset ? `<p class="note">Custom colour ${esc(cur.accent)}</p>` : ""}</div>
    <div><h3>Page width</h3>${seg("width", T.WIDTHS, cur.width)}<p class="note">Contained suits a laptop. Edge to edge uses every pixel of a big monitor.</p></div>
    <div><h3>Spacing</h3>${seg("density", T.DENSITIES, cur.density)}</div>
    <div class="row2"><button class="btn" type="button" id="apReset">Back to the default look</button></div>
  </div>`);
  const redo = () => { const y = $("#dr").scrollTop; openAppearance(); $("#dr").scrollTop = y; };
  $("#dr").querySelectorAll("[data-set]").forEach((b) => b.onclick = () => { const i = b.dataset.set.indexOf(":"); T.set({ [b.dataset.set.slice(0, i)]: b.dataset.set.slice(i + 1) }); redo(); });
  $("#accCustom").oninput = (e) => { T.set({ accent: e.target.value }); };
  $("#accCustom").onchange = redo;
  $("#apReset").onclick = () => { T.reset(); redo(); };
}
$("#appear").onclick = openAppearance;
$("#logout").onclick = async () => { await api("/api/admin/logout", { method: "POST" }).catch(() => {}); S.posts = []; S.assets = []; S.leads = []; S.enquiries = []; S.site = null; S.goals = []; S.tasks = []; S.chat = []; S.dash = null; S.projects = []; S.projId = null; S.proj = null; S.team = null; showAuth(false); };

// After login: a temporary password must be replaced before anything else loads.
async function afterAuth() {
  const me = await api("/api/admin/me");
  S.user = me.user;
  if (S.user.must_change) return showForce();
  await loadAll(); showApp();
}
function showForce() {
  $("#auth").hidden = true; $("#app").hidden = false; $("#nav").hidden = true;
  $("#whoName").textContent = $("#whoName").title = S.user.workspace + " · " + S.user.name;
  $("#main").innerHTML = `<section class="panel" style="max-width:460px;margin:30px auto"><h2>Choose your own password</h2>
    <p class="sub">You signed in with a temporary password. Set a new one (12 characters or more) to continue.</p>
    <form class="form" id="fpw" autocomplete="off"><label>Temporary password<input name="current" type="password" autocomplete="current-password" required></label>
    <label>New password<input name="next" type="password" autocomplete="new-password" minlength="12" required></label>
    <div class="err" id="fpe"></div><div class="row2"><button class="btn pri" type="submit">Save and continue</button></div></form></section>`;
  $("#fpw").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; $("#fpe").textContent = "";
    try { await api("/api/admin/password", { method: "POST", body: { current: f.current.value, next: f.next.value } }); $("#nav").hidden = false; await afterAuth(); } catch (err) { $("#fpe").textContent = err.message; }
  };
}

async function loadAll() {
  const [me, p, a, l, q, w, g] = await Promise.all([api("/api/admin/me"), api("/api/admin/posts"), api("/api/admin/assets"), api("/api/admin/leads"), api("/api/admin/enquiries"), api("/api/admin/site"), api("/api/admin/goals")]);
  S.user = me.user; S.assistant = me.assistant; S.assistantProvider = me.assistant_provider || ""; S.posts = p.posts; S.assets = a.assets; S.leads = l.leads; S.enquiries = q.enquiries; S.site = w; S.goals = g.goals; S.tasks = g.tasks;
  S.posterKit = canManageTeam() ? await api("/api/admin/library/posters").catch(() => null) : null;
}
function showApp() {
  $("#auth").hidden = true; $("#app").hidden = false;
  $("#whoName").textContent = $("#whoName").title = S.user.workspace + " · " + S.user.name;
  render();
}
$("#nav").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  S.view = b.dataset.v; S.projId = null; S.proj = null; document.querySelectorAll("#nav button").forEach((x) => x.classList.toggle("on", x === b)); render();
});

/* ---------- render ---------- */
function render() {
  ({ dashboard: renderDashboard, projects: renderProjects, goals: renderGoals, assistant: renderAssistant, calendar: renderCalendar, library: renderLibrary, leads: renderLeads, inbox: renderInbox, site: renderSite, security: renderSecurity })[S.view]();
  const n = S.enquiries.filter((e) => e.status === "New").length, c = $("#inboxCnt");
  c.hidden = !n; c.textContent = n;
}
const statusOf = (p) => p.status;
const CAPTION_TABS = [["caption", "Facebook and Instagram"], ["caption_linkedin", "LinkedIn"], ["caption_tiktok", "TikTok"]];

/* ---------- the ready-made Telaris posters that ship with the site ---------- */
function posterBanner() {
  const k = S.posterKit;
  if (!k || !k.pending) return "";
  return `<section class="kit"><div><b>The ${k.total} Telaris posters are ready to add</b><span class="sub">${k.in_library < k.total ? "They go into the Library, then onto the posts they belong to. " : "Some posts still have no image. "}A post that already has an image is left alone.</span></div><button class="btn pri" id="kitBtn">Add the posters</button></section>`;
}
function bindPosterKit() {
  const b = $("#kitBtn"); if (!b) return;
  b.onclick = async () => {
    b.disabled = true; b.textContent = "Adding...";
    try {
      const r = await api("/api/admin/library/posters", { method: "POST" });
      await loadAll(); render();
      toast(r.skipped.length ? "Added " + r.added + ", linked " + r.linked + ". Skipped: " + r.skipped.join("; ") : "Added " + r.added + " poster(s) and put " + r.linked + " on posts");
    } catch (e) { b.disabled = false; b.textContent = "Add the posters"; toast(e.message); }
  };
}
function renderCalendar() {
  const main = $("#main");
  const list = S.posts.filter((p) => (S.fp === "All" || p.pillar === S.fp) && (S.fs === "All" || p.status === S.fs));
  const cnt = { Idea: 0, Designed: 0, Scheduled: 0, Posted: 0 }; S.posts.forEach((p) => cnt[p.status]++);
  const cols = { Idea: "#3a465c", Designed: "#2c5bd6", Scheduled: "#e0b020", Posted: "#2fb673" };
  const total = S.posts.length || 1;
  let h = posterBanner() + `<div class="bar">
    <div class="seg" id="calSeg"><button data-c="cards" class="${S.cal === "cards" ? "on" : ""}">Cards</button><button data-c="month" class="${S.cal === "month" ? "on" : ""}">Month</button></div>
    <div class="chips" id="fp"><span class="lbl">Pillar</span>${["All", ...PILLARS].map((x) => `<button class="chip ${S.fp === x ? "on" : ""}" data-x="${esc(x)}">${esc(x)}</button>`).join("")}</div>
    <div class="chips" id="fs"><span class="lbl">Status</span>${["All", ...STATUS].map((x) => `<button class="chip ${S.fs === x ? "on" : ""}" data-x="${x}">${x}</button>`).join("")}</div>
    <button class="btn pri" id="newPost">+ New post</button>
    <div class="prog">${cnt.Designed + cnt.Scheduled + cnt.Posted} of ${S.posts.length} ready
      <div class="pb">${STATUS.map((s) => `<i style="width:${cnt[s] / total * 100}%;background:${cols[s]}"></i>`).join("")}</div></div>
  </div>`;
  h += `<details class="guide"><summary>How each channel is used</summary><ul>
    <li><b>Facebook</b> is the main channel. Most posts go here first.</li>
    <li><b>LinkedIn</b> reaches organisations. The company page carries practical posts about services and tips. Your personal profile carries articles and tech commentary.</li>
    <li><b>TikTok</b> takes short videos and poster or photo posts with music from TikTok's commercial library.</li>
    <li>Make each piece once, then change only the caption for each channel.</li></ul></details>`;
  if (!S.posts.length) {
    h += `<div class="empty-state"><p>No posts yet.</p><button class="btn pri" id="seed">Import the Telaris starter calendar (17 posts)</button> <button class="btn" id="newPost2">Or add a post</button></div>`;
  } else if (S.cal === "cards") {
    h += list.length ? `<div class="grid">${list.map(card).join("")}</div>` : `<p class="sub">No posts match these filters.</p>`;
  } else h += monthView(list);
  main.innerHTML = h;
  bindPosterKit();
  $("#calSeg").onclick = (e) => { const b = e.target.closest("button"); if (b) { S.cal = b.dataset.c; render(); } };
  $("#fp").onclick = (e) => { const b = e.target.closest(".chip"); if (b) { S.fp = b.dataset.x; render(); } };
  $("#fs").onclick = (e) => { const b = e.target.closest(".chip"); if (b) { S.fs = b.dataset.x; render(); } };
  $("#newPost").onclick = () => openPost(null);
  const n2 = $("#newPost2"); if (n2) n2.onclick = () => openPost(null);
  const sd = $("#seed"); if (sd) sd.onclick = async () => { try { await api("/api/admin/posts/seed", { method: "POST" }); await loadAll(); render(); toast("Starter calendar imported"); } catch (e) { toast(e.message); } };
  main.querySelectorAll("[data-id]").forEach((b) => b.onclick = () => openPost(b.dataset.id));
  main.querySelectorAll("[data-add]").forEach((b) => b.onclick = (e) => { e.stopPropagation(); openPost(null, b.dataset.add); });
}
function card(p) {
  return `<button class="card" data-id="${esc(p.id)}"><div class="th">${thumb(p)}<span class="badge" style="color:${PC[p.pillar] || "inherit"}">${esc(p.pillar)}</span></div>
  <div class="cb"><div class="d"><span>${esc(lab(p.post_date))}</span><span class="st ${esc(p.status)}">${esc(p.status)}</span></div><h3>${esc(p.hook)}</h3><div class="f">${esc(p.format)}</div></div></button>`;
}
function monthView(list) {
  if (!S.posts.length) return "";
  const dates = S.posts.map((p) => p.post_date).sort();
  const a = pd(dates[0]), b = pd(dates[dates.length - 1]);
  let h = "";
  for (let y = a.getUTCFullYear(), m = a.getUTCMonth(); y < b.getUTCFullYear() || (y === b.getUTCFullYear() && m <= b.getUTCMonth()); m++) {
    if (m > 11) { m = 0; y++; }
    const first = new Date(Date.UTC(y, m, 1)), lead = (first.getUTCDay() + 6) % 7, days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const cells = []; for (let i = 0; i < lead; i++) cells.push({ e: 1 });
    for (let d = 1; d <= days; d++) { const iso = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`; cells.push({ d, iso, ps: list.filter((p) => p.post_date === iso), any: S.posts.some((p) => p.post_date === iso) }); }
    while (cells.length % 7) cells.push({ e: 1 });
    h += `<div class="month"><h2>${MN[m]} ${y}</h2><div class="mg">${DN.map((d) => `<div class="dh">${d}</div>`).join("")}`;
    for (let w = 0; w < cells.length; w += 7) {
      const wk = cells.slice(w, w + 7); if (!wk.some((c) => c.any)) continue;
      wk.forEach((c) => {
        if (c.e) { h += `<div class="cell empty"></div>`; return; }
        if (!c.ps.length) { h += `<div class="cell"><span class="n">${c.d}</span><button class="add" data-add="${c.iso}">+</button></div>`; return; }
        h += c.ps.map((p) => `<button class="cell has" data-id="${esc(p.id)}"><span class="n">${c.d} <span class="st ${esc(p.status)}" style="float:right">${esc(p.status)}</span></span><div class="mt">${thumb(p)}</div><span class="h"><span class="dot" style="background:${PC[p.pillar] || "#888"}"></span>${esc(p.hook)}</span></button>`).join("");
      });
    }
    h += `</div></div>`;
    if (m === 11) { m = -1; y++; }
  }
  return h;
}

/* ---------- drawers ---------- */
function drawer(html) { $("#dr").innerHTML = `<button class="x" id="dx" aria-label="Close">×</button>` + html; $("#ov").classList.add("on"); $("#dx").onclick = closeD; }
function closeD() { $("#ov").classList.remove("on"); }
$("#ov").addEventListener("click", (e) => { if (e.target.id === "ov") closeD(); });
$("#lb").onclick = () => { $("#lb").classList.remove("on"); $("#lbc").innerHTML = ""; };
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { if ($("#lb").classList.contains("on")) $("#lb").click(); else closeD(); } });
function lightbox(a) { $("#lbc").innerHTML = mediaTag(a, true).replace(" loading=\"lazy\"", ""); $("#lb").classList.add("on"); }

function openPost(id, date) {
  const p = id ? S.posts.find((x) => x.id === id) : { post_date: date || isoToday(), pillar: "Service", format: "Poster", hook: "", visual: "", caption: "", caption_linkedin: "", caption_tiktok: "", linkedin_as: "page", cta: "", status: "Idea", platforms: "facebook,linkedin,tiktok", asset_id: null };
  let assetId = p.asset_id;
  const plats = (p.platforms || "").split(",");
  drawer(`<h2>${id ? "Edit post" : "New post"}</h2>
  <form class="form" id="pf">
    <div id="pm"></div>
    <div class="two"><label>Date<input type="date" name="post_date" value="${esc(p.post_date)}" required></label>
      <label>Status<select name="status">${STATUS.map((s) => `<option ${p.status === s ? "selected" : ""}>${s}</option>`).join("")}</select></label></div>
    <div class="two"><label>Pillar<select name="pillar">${PILLARS.map((s) => `<option ${p.pillar === s ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></label>
      <label>Format<input name="format" list="fmts" value="${esc(p.format)}" maxlength="60"></label><datalist id="fmts">${FORMATS.map((x) => `<option value="${esc(x)}">`).join("")}</datalist></div>
    <label>Headline on the post<input name="hook" value="${esc(p.hook)}" maxlength="200" required></label>
    ${S.assistant ? `<div class="ai"><button type="button" class="btn sm" id="aiH">Suggest headlines</button><div id="aiHo" class="ai-out"></div></div>` : ""}
    <div><div class="lbl" style="margin-bottom:6px">Caption for</div>
      <div class="chips" id="ct">${CAPTION_TABS.map(([k, n]) => `<button type="button" class="chip ${k === "caption" ? "on" : ""}" data-t="${k}">${n}</button>`).join("")}</div>
      <textarea name="caption" data-c="caption" maxlength="4000">${esc(p.caption)}</textarea>
      <textarea name="caption_linkedin" data-c="caption_linkedin" maxlength="3000" hidden>${esc(p.caption_linkedin)}</textarea>
      <textarea name="caption_tiktok" data-c="caption_tiktok" maxlength="2200" hidden>${esc(p.caption_tiktok)}</textarea>
      <div class="sub" id="ctHint"></div>
      ${S.assistant ? `<div class="ai"><button type="button" class="btn sm" id="aiC">Write this caption</button><div id="aiCo" class="ai-out"></div></div>` : ""}</div>
    <label id="liAsBox">LinkedIn account<select name="linkedin_as">${LINKEDIN_AS.map(([k, n]) => `<option value="${k}" ${p.linkedin_as === k ? "selected" : ""}>${n}</option>`).join("")}</select></label>
    <label>Call to action<input name="cta" value="${esc(p.cta)}" maxlength="300"></label>
    <label>Visual notes<input name="visual" value="${esc(p.visual)}" maxlength="500"></label>
    <div><div class="lbl" style="margin-bottom:6px">Post to</div><div class="checks">${PLATFORMS.map(([k, n]) => `<label><input type="checkbox" name="pl" value="${k}" ${plats.includes(k) ? "checked" : ""}>${n}</label>`).join("")}</div>
      <div class="sub">Automatic posting comes in the next phase. For now this records where each post should go.</div></div>
    <div><div class="lbl" style="margin-bottom:6px">Image or video</div><div class="pick" id="pk"></div></div>
    <div class="err" id="pe"></div>
    <div class="row2"><button class="btn pri" type="submit">Save</button><button class="btn" type="button" id="cp">Copy caption + CTA</button>${id ? `<button class="btn bad" type="button" id="dl">Delete</button>` : ""}</div>
  </form>`);
  const paint = () => {
    const a = assetById(assetId);
    $("#pm").innerHTML = a ? `<div class="th" style="aspect-ratio:auto;border-radius:12px"><div class="preview" id="pv" style="background:none">${mediaTag(a, false).replace('loading="lazy"', "").replace("<img ", '<img style="max-height:50vh;width:100%;object-fit:contain" ').replace("<video ", '<video style="max-height:50vh;width:100%;object-fit:contain" ')}</div></div>` : "";
    const pv = $("#pv"); if (pv) pv.onclick = () => lightbox(a);
    $("#pk").innerHTML = `<button type="button" data-a="" class="${!assetId ? "cur" : ""}" title="No image"><div class="ph" style="position:static;height:100%;font-size:11px">none</div></button>` +
      S.assets.map((x) => `<button type="button" data-a="${esc(x.id)}" class="${x.id === assetId ? "cur" : ""}" title="${esc(x.name)}">${mediaTag(x)}</button>`).join("");
    $("#pk").querySelectorAll("[data-a]").forEach((b) => b.onclick = () => { assetId = b.dataset.a || null; paint(); });
  };
  paint();
  const read = () => { const f = $("#pf"); return { post_date: f.post_date.value, status: f.status.value, pillar: f.pillar.value, format: f.format.value, hook: f.hook.value, caption: f.caption.value, caption_linkedin: f.caption_linkedin.value, caption_tiktok: f.caption_tiktok.value, linkedin_as: f.linkedin_as.value, cta: f.cta.value, visual: f.visual.value, platforms: [...f.querySelectorAll('[name="pl"]:checked')].map((c) => c.value), asset_id: assetId }; };
  $("#pf").onsubmit = async (e) => {
    e.preventDefault(); $("#pe").textContent = "";
    try {
      const r = await api(id ? `/api/admin/posts/${encodeURIComponent(id)}` : "/api/admin/posts", { method: id ? "PUT" : "POST", body: read() });
      const i = S.posts.findIndex((x) => x.id === r.post.id); if (i >= 0) S.posts[i] = r.post; else S.posts.push(r.post);
      S.posts.sort((a, b) => a.post_date.localeCompare(b.post_date));
      closeD(); render(); toast("Saved");
    } catch (err) { $("#pe").textContent = err.message; }
  };
  let tab = "caption";
  const LIMITS = { caption: 4000, caption_linkedin: 3000, caption_tiktok: 2200 };
  const showTab = () => {
    $("#pf").querySelectorAll("[data-c]").forEach((t) => { t.hidden = t.dataset.c !== tab; });
    $("#ct").querySelectorAll("[data-t]").forEach((b) => b.classList.toggle("on", b.dataset.t === tab));
    $("#liAsBox").hidden = tab !== "caption_linkedin";
    const n = $("#pf")[tab].value.length;
    $("#ctHint").textContent = (tab === "caption" ? "Used for Facebook and Instagram." : "Leave empty to reuse the Facebook caption.") + ` ${n} of ${LIMITS[tab]} characters.`;
  };
  $("#ct").onclick = (e) => { const b = e.target.closest("[data-t]"); if (b) { tab = b.dataset.t; showTab(); } };
  $("#pf").addEventListener("input", () => showTab());
  showTab();
  // "Write with AI": suggestions only. Nothing changes until a suggestion is clicked.
  const ask = async (btn, out, body, show) => {
    const label = btn.textContent; btn.disabled = true; btn.textContent = "Thinking..."; out.innerHTML = "";
    try { const f = $("#pf"); show(await api("/api/admin/ai/post-copy", { method: "POST", body: { headline: f.hook.value, format: f.format.value, pillar: f.pillar.value, visual: f.visual.value, caption: f[tab].value, ...body } })); }
    catch (er) { out.innerHTML = `<p class="sub">${esc(er.message)}</p>`; }
    finally { btn.disabled = false; btn.textContent = label; }
  };
  const aiH = $("#aiH"); if (aiH) aiH.onclick = () => ask(aiH, $("#aiHo"), { want: "headlines" }, (r) => {
    $("#aiHo").innerHTML = `<p class="sub">Click one to use it.</p>` + r.headlines.map((h, i) => `<button type="button" class="ai-opt" data-i="${i}">${esc(h)}</button>`).join("");
    $("#aiHo").querySelectorAll("[data-i]").forEach((b) => b.onclick = () => { $("#pf").hook.value = r.headlines[+b.dataset.i]; $("#aiHo").innerHTML = ""; });
  });
  const aiC = $("#aiC"); if (aiC) aiC.onclick = () => ask(aiC, $("#aiCo"), { want: "caption", channel: tab }, (r) => {
    const has = $("#pf")[tab].value.trim();
    $("#aiCo").innerHTML = `<div class="ai-cap">${esc(r.caption).replace(/\n/g, "<br>")}</div><div class="row2"><button type="button" class="btn sm pri" id="aiUse">${has ? "Replace the caption with this" : "Use this caption"}</button><button type="button" class="btn sm" id="aiNo">Dismiss</button></div><p class="sub">Read it before you post. Check any claim, number or contact detail.</p>`;
    $("#aiUse").onclick = () => { const t = $("#pf")[tab]; t.value = r.caption; t.dispatchEvent(new Event("input", { bubbles: true })); $("#aiCo").innerHTML = ""; };
    $("#aiNo").onclick = () => { $("#aiCo").innerHTML = ""; };
  });
  $("#cp").onclick = async () => { const d = read(); const text = d[tab] || d.caption; const t = text + (d.cta && tab === "caption" ? "\n\n" + d.cta : ""); try { await navigator.clipboard.writeText(t); toast("Copied"); } catch { toast("Copy not allowed here"); } };
  const dl = $("#dl"); if (dl) dl.onclick = async () => { if (!confirm("Delete this post?")) return; await api(`/api/admin/posts/${encodeURIComponent(id)}`, { method: "DELETE" }); S.posts = S.posts.filter((x) => x.id !== id); closeD(); render(); };
}

/* ---------- library ---------- */
function renderLibrary() {
  const used = {}; S.posts.forEach((p) => { if (p.asset_id) (used[p.asset_id] = used[p.asset_id] || []).push(p); });
  $("#main").innerHTML = `${posterBanner()}<div class="drop" id="drop"><p style="margin:0 0 10px">Drop images or videos here (JPG, PNG, WebP, GIF, MP4, MOV, up to 95 MB each)</p>
    <input type="file" id="files" multiple accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime"></div>
    ${S.assets.length ? `<div class="lib">${S.assets.map((a) => `<button class="li" data-k="${esc(a.id)}"><div class="th">${mediaTag(a)}</div><div class="cb"><h3>${esc(a.name)}</h3>${used[a.id] ? `<span class="use">Used: ${used[a.id].map((p) => esc(lab(p.post_date))).join(", ")}</span>` : '<span class="un">Not used yet</span>'}</div></button>`).join("")}</div>` : `<div class="empty-state">Nothing here yet. Upload your posters and videos.</div>`}`;
  bindPosterKit();
  const up = async (files) => {
    if (!files.length) return;
    const fd = new FormData(); [...files].forEach((f) => fd.append("file", f));
    toast("Uploading " + files.length + " file(s)...");
    try { const r = await api("/api/admin/assets", { method: "POST", body: fd }); await loadAll(); render(); toast(r.skipped.length ? "Uploaded, skipped: " + r.skipped.join("; ") : "Uploaded"); }
    catch (e) { toast(e.message); }
  };
  $("#files").onchange = (e) => up(e.target.files);
  const dz = $("#drop");
  dz.ondragover = (e) => { e.preventDefault(); dz.classList.add("over"); };
  dz.ondragleave = () => dz.classList.remove("over");
  dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove("over"); up(e.dataTransfer.files); };
  $("#main").querySelectorAll("[data-k]").forEach((b) => b.onclick = () => openAsset(b.dataset.k));
}
function openAsset(id) {
  const a = assetById(id); if (!a) return;
  const users = S.posts.filter((p) => p.asset_id === id);
  drawer(`<h2>${esc(a.name)}</h2><div class="th" style="aspect-ratio:auto;border-radius:12px;margin-bottom:12px"><div id="ap" style="cursor:zoom-in">${mediaTag(a, false).replace('loading="lazy"', "").replace("<img ", '<img style="max-height:55vh;width:100%;object-fit:contain" ').replace("<video ", '<video style="max-height:55vh;width:100%;object-fit:contain" ')}</div></div>
  <form class="form" id="af"><label>Name<input name="name" value="${esc(a.name)}" maxlength="200"></label>
  <label>Tags<input name="tags" value="${esc(a.tags)}" maxlength="200" placeholder="poster, old logo, service"></label>
  <label>Note<input name="note" value="${esc(a.note)}" maxlength="500" placeholder="e.g. needs new logo in Canva"></label>
  <div class="sub">${users.length ? "Used on: " + users.map((p) => esc(lab(p.post_date))).join(", ") : "Not used on any post yet."}</div>
  <div class="row2"><button class="btn pri" type="submit">Save</button><button class="btn bad" type="button" id="ad">Delete file</button></div></form>`);
  $("#ap").onclick = () => lightbox(a);
  $("#af").onsubmit = async (e) => { e.preventDefault(); const f = e.target; await api(`/api/admin/assets/${encodeURIComponent(id)}`, { method: "PUT", body: { name: f.name.value, tags: f.tags.value, note: f.note.value } }); await loadAll(); closeD(); render(); toast("Saved"); };
  $("#ad").onclick = async () => { if (!confirm("Delete this file? Posts using it will lose their image.")) return; await api(`/api/admin/assets/${encodeURIComponent(id)}`, { method: "DELETE" }); await loadAll(); closeD(); render(); };
}

/* ---------- leads ---------- */
function renderLeads() {
  const ls = S.leads;
  $("#main").innerHTML = `<div class="bar"><button class="btn pri" id="newLead">+ New lead</button>
    <span class="sub">Organisations only. Every outreach message is written and sent by you. Tick "do not contact" the moment someone asks.</span></div>
    ${ls.length ? `<table><thead><tr><th>Organisation</th><th>Stage</th><th>Channel</th><th>What we noticed</th><th>Last contacted</th></tr></thead><tbody>
    ${ls.map((l) => `<tr class="row" data-l="${esc(l.id)}"><td><b>${esc(l.org)}</b>${l.do_not_contact ? ' <span class="dnc">DO NOT CONTACT</span>' : ""}<div class="sub">${esc(l.contact)}</div></td><td>${esc(l.stage)}</td><td>${esc(l.channel)}</td><td>${esc(l.observation)}</td><td>${l.last_contacted ? esc(lab(l.last_contacted)) : ""}</td></tr>`).join("")}</tbody></table>` : `<div class="empty-state">No leads yet. Add the first organisation you want to reach.</div>`}`;
  $("#newLead").onclick = () => openLead(null);
  $("#main").querySelectorAll("[data-l]").forEach((r) => r.onclick = () => openLead(r.dataset.l));
}
function openLead(id) {
  const l = id ? S.leads.find((x) => x.id === id) : { org: "", contact: "", channel: "", source: "", stage: "Lead", observation: "", notes: "", do_not_contact: 0, last_contacted: null };
  drawer(`<h2>${id ? "Edit lead" : "New lead"}</h2><form class="form" id="lf">
  <label>Organisation<input name="org" value="${esc(l.org)}" maxlength="200" required></label>
  <div class="two"><label>Stage<select name="stage">${STAGES.map((s) => `<option ${l.stage === s ? "selected" : ""}>${s}</option>`).join("")}</select></label>
  <label>Channel<select name="channel">${["", "email", "whatsapp", "phone", "visit"].map((s) => `<option value="${s}" ${l.channel === s ? "selected" : ""}>${s || "not set"}</option>`).join("")}</select></label></div>
  <label>Contact (public business address or name)<input name="contact" value="${esc(l.contact)}" maxlength="200"></label>
  <label>Where we found them<input name="source" value="${esc(l.source)}" maxlength="200"></label>
  <label>One true, specific thing we noticed<textarea name="observation" maxlength="1000">${esc(l.observation)}</textarea></label>
  <label>Notes and draft message<textarea name="notes" maxlength="4000">${esc(l.notes)}</textarea></label>
  <label>Last contacted<input type="date" name="last_contacted" value="${esc(l.last_contacted || "")}"></label>
  <div class="checks"><label><input type="checkbox" name="dnc" ${l.do_not_contact ? "checked" : ""}>Do not contact</label></div>
  <div class="err" id="le"></div>
  <div class="row2"><button class="btn pri" type="submit">Save</button>${id ? `<button class="btn bad" type="button" id="ld">Delete</button>` : ""}</div></form>`);
  $("#lf").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target;
    const body = { org: f.org.value, stage: f.stage.value, channel: f.channel.value, contact: f.contact.value, source: f.source.value, observation: f.observation.value, notes: f.notes.value, last_contacted: f.last_contacted.value || null, do_not_contact: f.dnc.checked };
    try {
      const r = await api(id ? `/api/admin/leads/${encodeURIComponent(id)}` : "/api/admin/leads", { method: id ? "PUT" : "POST", body });
      const i = S.leads.findIndex((x) => x.id === r.lead.id); if (i >= 0) S.leads[i] = r.lead; else S.leads.unshift(r.lead);
      closeD(); render(); toast("Saved");
    } catch (err) { $("#le").textContent = err.message; }
  };
  const d = $("#ld"); if (d) d.onclick = async () => { if (!confirm("Delete this lead?")) return; await api(`/api/admin/leads/${encodeURIComponent(id)}`, { method: "DELETE" }); S.leads = S.leads.filter((x) => x.id !== id); closeD(); render(); };
}


/* ---------- inbox (enquiries from the website) ---------- */
function renderInbox() {
  const qs = S.enquiries;
  $("#main").innerHTML = `<div class="bar"><span class="sub">Messages sent from the "Start a project" form on your website. Reply on the contact they gave, then mark it handled.</span></div>
  ${qs.length ? `<div class="stack">${qs.map((q) => `<div class="msg ${q.status === "New" ? "new" : ""}">
    <div class="mh"><b>${esc(q.business || "No business name")}</b><span class="st ${q.status === "New" ? "Designed" : "Posted"}">${esc(q.status)}</span><span class="sub">${esc(q.created_at)} UTC</span></div>
    <div>${q.needs ? `<b>Needs:</b> ${esc(q.needs)}<br>` : ""}${q.about ? `<b>About them:</b> ${esc(q.about)}<br>` : ""}${q.timing ? `<b>Timing:</b> ${esc(q.timing)}<br>` : ""}<b>Reach them on:</b> ${esc(q.reach)}</div>
    <div class="row2"><button class="btn sm" data-h="${esc(q.id)}" data-s="${q.status === "New" ? "Handled" : "New"}">${q.status === "New" ? "Mark handled" : "Mark new"}</button><button class="btn sm" data-lead="${esc(q.id)}">Add to leads</button><button class="btn sm bad" data-d="${esc(q.id)}">Delete</button></div></div>`).join("")}</div>` : `<div class="empty-state">No messages yet. They appear here when someone sends the form on your website.</div>`}`;
  $("#main").querySelectorAll("[data-h]").forEach((b) => b.onclick = async () => { try { S.enquiries = (await api(`/api/admin/enquiries/${encodeURIComponent(b.dataset.h)}`, { method: "PUT", body: { status: b.dataset.s } })).enquiries; render(); } catch (e) { toast(e.message); } });
  $("#main").querySelectorAll("[data-d]").forEach((b) => b.onclick = async () => { if (!confirm("Delete this message?")) return; try { S.enquiries = (await api(`/api/admin/enquiries/${encodeURIComponent(b.dataset.d)}`, { method: "DELETE" })).enquiries; render(); } catch (e) { toast(e.message); } });
  $("#main").querySelectorAll("[data-lead]").forEach((b) => b.onclick = async () => {
    const q = S.enquiries.find((x) => x.id === b.dataset.lead); if (!q) return;
    try {
      const r = await api("/api/admin/leads", { method: "POST", body: { org: q.business || "Website enquiry", contact: q.reach, source: "Website form", stage: "Replied", observation: q.about, notes: q.needs ? "Needs: " + q.needs : "" } });
      S.leads.unshift(r.lead); toast("Added to leads");
    } catch (e) { toast(e.message); }
  });
}

/* ---------- website editor ---------- */
const SIZE_NAMES = { feature: "Large (tall)", half: "Medium", third: "Small" };
const STYLE_NAMES = { plain: "Plain", pattern: "Light pattern", soft: "Soft grey", accent: "Solid blue" };
const LINK_NAMES = { "": "No link", "#auto": "Automation demo", "#start": "Start a project form", "#how": "How a project works", "#what": "What we do" };
const imgLabel = (ref) => !ref ? "No image" : ref.startsWith("asset:") ? (assetById(ref.slice(6)) || { name: "Library image" }).name : ref.replace("/img/", "").replace(".jpg", "");
const imgSrc = (ref) => !ref ? "" : ref.startsWith("asset:") ? `/api/admin/assets/${encodeURIComponent(ref.slice(6))}/file` : ref;

function renderSite() {
  const w = S.site;
  if (!w.seeded) {
    $("#main").innerHTML = `<div class="empty-state"><p>Your website is showing the built-in starter content.<br>Load it here to start editing it: headline, services, steps, contact details and social links.</p><button class="btn pri" id="siteSeed">Load the site content so I can edit it</button></div>`;
    $("#siteSeed").onclick = async () => { try { S.site = await api("/api/admin/site/seed", { method: "POST" }); render(); toast("Loaded"); } catch (e) { toast(e.message); } };
    return;
  }
  const g = w.settings;
  $("#main").innerHTML = `<div class="two-col">
  <section class="panel"><h2>Headline and contact</h2>
    <form class="form" id="setf">
      <label>Headline, line 1<input name="hero_line1" value="${esc(g.hero_line1)}" maxlength="80" required></label>
      <label>Headline, line 2 (shown in blue)<input name="hero_line2" value="${esc(g.hero_line2)}" maxlength="80" required></label>
      <label>One sentence under the headline<textarea name="hero_lead" maxlength="220">${esc(g.hero_lead)}</textarea></label>
      <div><div class="lbl" style="margin-bottom:6px">Poster shown next to the headline</div><div class="pick" id="heroPick"></div></div>
      <label>Describe that poster for screen readers<input name="hero_image_alt" value="${esc(g.hero_image_alt)}" maxlength="140"></label>
      <label>WhatsApp number (digits, with country code)<input name="whatsapp" value="${esc(g.whatsapp)}" maxlength="30" placeholder="260971234567" inputmode="numeric"></label>
      <label>Email address<input name="email" value="${esc(g.email)}" maxlength="120" type="email"></label>
      <label>Facebook page link<input name="facebook" value="${esc(g.facebook)}" maxlength="300" placeholder="https://facebook.com/..."></label>
      <label>Instagram link<input name="instagram" value="${esc(g.instagram)}" maxlength="300" placeholder="https://instagram.com/..."></label>
      <label>LinkedIn link<input name="linkedin" value="${esc(g.linkedin)}" maxlength="300" placeholder="https://linkedin.com/company/..."></label>
      <label>TikTok link<input name="tiktok" value="${esc(g.tiktok)}" maxlength="300" placeholder="https://tiktok.com/@..."></label>
      <label>Footer line<input name="footer" value="${esc(g.footer)}" maxlength="160"></label>
      <div class="err" id="sete"></div>
      <div class="row2"><button class="btn pri" type="submit">Save changes</button><a class="btn" href="/" target="_blank" rel="noopener">View site</a></div>
      <div class="sub">Changes show on the live site within about a minute.</div>
    </form></section>
  <section class="panel"><h2>Services <span class="sub">(${w.services.length} of ${w.limits.services})</span></h2>
    <div class="stack" id="svList">${w.services.map((x, i) => svRow(x, i, w.services.length)).join("") || '<div class="sub">No services yet.</div>'}</div>
    <div class="row2" style="margin-top:12px"><button class="btn pri" id="addSv">+ Add a service</button></div>
    <h2 style="margin-top:26px">How a project works <span class="sub">(${w.steps.length} of ${w.limits.steps})</span></h2>
    <div class="stack" id="stList">${w.steps.map((x, i) => stRow(x, i, w.steps.length)).join("")}</div>
    <div class="row2" style="margin-top:12px"><button class="btn" id="addSt">+ Add a step</button></div>
  </section></div>`;
  let heroRef = g.hero_image;
  const paintHero = () => {
    $("#heroPick").innerHTML = imagePicker(heroRef);
    bindPicker($("#heroPick"), (v) => { heroRef = v; paintHero(); });
  };
  paintHero();
  $("#setf").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; $("#sete").textContent = "";
    const body = { hero_image: heroRef };
    ["hero_line1", "hero_line2", "hero_lead", "hero_image_alt", "whatsapp", "email", "facebook", "linkedin", "instagram", "tiktok", "footer"].forEach((k) => { body[k] = f[k].value; });
    try { S.site = await api("/api/admin/site/settings", { method: "PUT", body }); render(); toast("Saved"); } catch (err) { $("#sete").textContent = err.message; }
  };
  $("#addSv").onclick = () => openService(null);
  $("#addSt").onclick = () => openStep(null);
  const wire = (root, kind) => root.querySelectorAll("[data-e]").forEach((b) => b.onclick = () => (kind === "sv" ? openService : openStep)(b.dataset.e));
  wire($("#svList"), "sv"); wire($("#stList"), "st");
  const mover = (root, list, table) => root.querySelectorAll("[data-mv]").forEach((b) => b.onclick = async () => {
    const ids = list.map((x) => x.id), i = ids.indexOf(b.dataset.id), j = i + Number(b.dataset.mv);
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try { S.site = await api(`/api/admin/site/${table}/order`, { method: "PUT", body: { ids } }); render(); } catch (e) { toast(e.message); }
  });
  mover($("#svList"), w.services, "services"); mover($("#stList"), w.steps, "steps");
}
const mvBtns = (x, i, n) => `<div class="mv"><button type="button" class="btn sm" data-mv="-1" data-id="${esc(x.id)}" ${i === 0 ? "disabled" : ""} aria-label="Move up">↑</button><button type="button" class="btn sm" data-mv="1" data-id="${esc(x.id)}" ${i === n - 1 ? "disabled" : ""} aria-label="Move down">↓</button></div>`;
const svRow = (x, i, n) => `<div class="item ${x.visible ? "" : "off"}">${x.image ? `<img src="${esc(imgSrc(x.image))}" alt="">` : `<div class="noimg"></div>`}<div class="it"><b>${esc(x.title)}</b><span class="sub">${esc(SIZE_NAMES[x.size])} · ${esc(STYLE_NAMES[x.style])}${x.visible ? "" : " · hidden"}</span></div>${mvBtns(x, i, n)}<button class="btn sm" data-e="${esc(x.id)}">Edit</button></div>`;
const stRow = (x, i, n) => `<div class="item ${x.visible ? "" : "off"}"><div class="it"><b>${esc(x.title)}</b><span class="sub">${esc(x.body)}${x.visible ? "" : " · hidden"}</span></div>${mvBtns(x, i, n)}<button class="btn sm" data-e="${esc(x.id)}">Edit</button></div>`;

function imagePicker(cur) {
  const lib = S.assets.filter((a) => a.mime.startsWith("image/"));
  const opt = (v, src, name) => `<button type="button" data-v="${esc(v)}" class="${cur === v ? "cur" : ""}" title="${esc(name)}">${src ? `<img src="${esc(src)}" alt="${esc(name)}" loading="lazy">` : `<div class="ph" style="position:static;height:100%;font-size:11px">none</div>`}</button>`;
  return opt("", "", "No image") + S.site.staticImages.map((p) => opt(p, p, imgLabel(p))).join("") + lib.map((a) => opt("asset:" + a.id, imgSrc("asset:" + a.id), a.name)).join("");
}
function bindPicker(root, onPick) { root.querySelectorAll("[data-v]").forEach((b) => b.onclick = () => onPick(b.dataset.v)); }

function openService(id) {
  const x = id ? S.site.services.find((s) => s.id === id) : { title: "", body: "", image: "", image_alt: "", size: "third", style: "plain", link: "", link_label: "", visible: 1 };
  let img = x.image;
  const sel = (name, map, cur) => `<select name="${name}">${Object.entries(map).map(([k, v]) => `<option value="${esc(k)}" ${cur === k ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>`;
  drawer(`<h2>${id ? "Edit service" : "Add a service"}</h2><form class="form" id="sf">
    <label>Title<input name="title" value="${esc(x.title)}" maxlength="60" required></label>
    <label>Short description<textarea name="body" maxlength="240">${esc(x.body)}</textarea></label>
    <div class="two"><label>Card size${sel("size", SIZE_NAMES, x.size)}</label><label>Card style${sel("style", STYLE_NAMES, x.style)}</label></div>
    <div class="sub">Tip: one Large card with two Medium cards beside it, then Small cards, fills the grid neatly.</div>
    <div><div class="lbl" style="margin-bottom:6px">Poster on the card</div><div class="pick" id="svPick"></div>
      <div class="sub">Upload more images in the Library tab. A library image becomes public on your website once you choose it here.</div></div>
    <label>Describe the image for screen readers<input name="image_alt" value="${esc(x.image_alt)}" maxlength="140"></label>
    <div class="two"><label>Link${sel("link", LINK_NAMES, x.link)}</label><label>Link text<input name="link_label" value="${esc(x.link_label)}" maxlength="30"></label></div>
    <div class="checks"><label><input type="checkbox" name="visible" ${x.visible ? "checked" : ""}>Show on the website</label></div>
    <div class="err" id="sfe"></div>
    <div class="row2"><button class="btn pri" type="submit">Save</button>${id ? `<button class="btn bad" type="button" id="sfd">Remove</button>` : ""}</div></form>`);
  const paint = () => { $("#svPick").innerHTML = imagePicker(img); bindPicker($("#svPick"), (v) => { img = v; paint(); }); };
  paint();
  $("#sf").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target;
    const body = { title: f.title.value, body: f.body.value, size: f.size.value, style: f.style.value, link: f.link.value, link_label: f.link_label.value, image: img, image_alt: f.image_alt.value, visible: f.visible.checked };
    try { S.site = await api(id ? `/api/admin/site/services/${encodeURIComponent(id)}` : "/api/admin/site/services", { method: id ? "PUT" : "POST", body }); closeD(); render(); toast("Saved"); } catch (err) { $("#sfe").textContent = err.message; }
  };
  const d = $("#sfd"); if (d) d.onclick = async () => { if (!confirm("Remove this service from the website? (You can hide it instead.)")) return; try { S.site = await api(`/api/admin/site/services/${encodeURIComponent(id)}`, { method: "DELETE" }); closeD(); render(); } catch (e) { toast(e.message); } };
}
function openStep(id) {
  const x = id ? S.site.steps.find((s) => s.id === id) : { title: "", body: "", visible: 1 };
  drawer(`<h2>${id ? "Edit step" : "Add a step"}</h2><form class="form" id="tf">
    <label>One word or short title<input name="title" value="${esc(x.title)}" maxlength="40" required></label>
    <label>What happens<textarea name="body" maxlength="240">${esc(x.body)}</textarea></label>
    <div class="checks"><label><input type="checkbox" name="visible" ${x.visible ? "checked" : ""}>Show on the website</label></div>
    <div class="err" id="tfe"></div>
    <div class="row2"><button class="btn pri" type="submit">Save</button>${id ? `<button class="btn bad" type="button" id="tfd">Remove</button>` : ""}</div></form>`);
  $("#tf").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target;
    try { S.site = await api(id ? `/api/admin/site/steps/${encodeURIComponent(id)}` : "/api/admin/site/steps", { method: id ? "PUT" : "POST", body: { title: f.title.value, body: f.body.value, visible: f.visible.checked } }); closeD(); render(); toast("Saved"); } catch (err) { $("#tfe").textContent = err.message; }
  };
  const d = $("#tfd"); if (d) d.onclick = async () => { if (!confirm("Remove this step?")) return; try { S.site = await api(`/api/admin/site/steps/${encodeURIComponent(id)}`, { method: "DELETE" }); closeD(); render(); } catch (e) { toast(e.message); } };
}

/* ---------- security: password, team, activity ---------- */
const AREA_NAMES = { "": "All activity", login: "Sign-ins", user: "Team changes", password: "Passwords", site: "Website", post: "Calendar", lead: "Leads", asset: "Library", enquiry: "Inbox", setup: "Setup" };
const ROLE_NAMES = { owner: "Owner", admin: "Admin", editor: "Editor" };
const canManageTeam = () => S.user && (S.user.role === "owner" || S.user.role === "admin");
const tempPassword = () => { // 16 characters from a crypto source, no look-alike letters; rejection sampling avoids modulo bias
  const A = "abcdefghjkmnpqrstuvwxyz23456789"; let out = "";
  while (out.length < 16) { const b = new Uint8Array(32); crypto.getRandomValues(b); for (const n of b) { if (n < 248 && out.length < 16) out += A[n % 31]; } }
  return out.slice(0, 4) + "-" + out.slice(4, 8) + "-" + out.slice(8, 12) + "-" + out.slice(12);
};
let AUD = { user: "", area: "", rows: [], more: false };

async function renderSecurity() {
  const manage = canManageTeam();
  $("#main").innerHTML = `<div class="two-col"><section class="panel"><h2>Change password</h2>
    <form class="form" id="pwf" autocomplete="off"><label>Current password<input name="current" type="password" autocomplete="current-password" required></label>
    <label>New password (12 characters or more)<input name="next" type="password" autocomplete="new-password" minlength="12" required></label>
    <div class="err" id="pwe"></div><div class="row2"><button class="btn pri" type="submit">Change password</button></div>
    <div class="sub">This signs out every other device.</div></form></section>
    ${manage ? `<section class="panel"><h2>Team</h2><div id="teamList" class="sub">Loading...</div></section>` : `<section class="panel"><h2>Your role</h2><p class="sub">You are signed in as <b>${esc(ROLE_NAMES[S.user.role] || S.user.role)}</b>. Team and activity records are for owners and admins.</p></section>`}</div>
    ${manage ? `<section class="panel" style="margin-top:20px"><h2>Activity</h2><div class="bar" id="audFilters"></div><div id="auditList" class="sub">Loading...</div></section>` : ""}`;
  $("#pwf").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; $("#pwe").textContent = "";
    try { await api("/api/admin/password", { method: "POST", body: { current: f.current.value, next: f.next.value } }); f.reset(); toast("Password changed"); } catch (err) { $("#pwe").textContent = err.message; }
  };
  if (!manage) return;
  await loadTeam();
  AUD = { user: "", area: "", rows: [], more: false };
  paintAuditFilters(); await loadAudit(true);
}

let TEAM = null;
async function loadTeam() {
  try { TEAM = await api("/api/admin/users"); paintTeam(); } catch (e) { $("#teamList").textContent = e.message; }
}
function paintTeam() {
  const el = $("#teamList"); if (!el) return;
  const mine = (x) => x.id !== TEAM.you && x.role !== "owner" && (S.user.role === "owner" || x.role === "editor");
  el.className = "";
  el.innerHTML = `<div class="stack">${TEAM.users.map((x) => `<div class="item ${x.active ? "" : "off"}"><div class="it"><b>${esc(x.name)}</b><span class="sub">${esc(x.email)} · ${esc(ROLE_NAMES[x.role] || x.role)}${x.active ? "" : " · disabled"}${x.must_change ? " · temporary password" : ""}${x.last_login ? " · last sign-in " + esc(x.last_login) + " UTC" : " · never signed in"}</span></div>${mine(x) ? `<button class="btn sm" data-u="${esc(x.id)}">Manage</button>` : ""}</div>`).join("")}</div>
    <div class="row2" style="margin-top:12px"><button class="btn pri" id="addUser">+ Add a team member</button></div>`;
  $("#addUser").onclick = openNewUser;
  el.querySelectorAll("[data-u]").forEach((b) => b.onclick = () => openUser(b.dataset.u));
}
function roleSelect(cur) {
  const roles = TEAM.canAddAdmins ? ["editor", "admin"] : ["editor"];
  return `<select name="role">${roles.map((r) => `<option value="${r}" ${cur === r ? "selected" : ""}>${ROLE_NAMES[r]}</option>`).join("")}</select>`;
}
const ROLE_HELP = `<div class="sub"><b>Editor:</b> calendar, library, leads, inbox and website. <b>Admin:</b> the same, plus adding editors and reading the activity record. Only the owner can add or change admins.</div>`;
function openNewUser() {
  const pw = tempPassword();
  drawer(`<h2>Add a team member</h2><form class="form" id="nu">
    <label>Name<input name="name" maxlength="80" required></label>
    <label>Email<input name="email" type="email" maxlength="200" required autocomplete="off"></label>
    <label>Role${roleSelect("editor")}</label>${ROLE_HELP}
    <label>Temporary password<input name="password" value="${esc(pw)}" minlength="12" required autocomplete="off"></label>
    <div class="sub">Send it to them privately (not on a public chat). They must choose their own password the first time they sign in.</div>
    <div class="err" id="nue"></div><div class="row2"><button class="btn pri" type="submit">Create account</button></div></form>`);
  $("#nu").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target;
    try { TEAM = await api("/api/admin/users", { method: "POST", body: { name: f.name.value, email: f.email.value, role: f.role.value, password: f.password.value } }); closeD(); paintTeam(); await loadAudit(true); toast("Account created"); } catch (err) { $("#nue").textContent = err.message; }
  };
}
function openUser(id) {
  const x = TEAM.users.find((r) => r.id === id); if (!x) return;
  drawer(`<h2>${esc(x.name)}</h2><p class="sub">${esc(x.email)}</p><form class="form" id="mu">
    <label>Role${roleSelect(x.role)}</label>
    <div class="checks"><label><input type="checkbox" name="active" ${x.active ? "checked" : ""}>Account is active (untick to block sign-in and sign them out now)</label></div>
    <label>Reset password (leave empty to keep it)<input name="pw" placeholder="new temporary password" autocomplete="off" minlength="12"></label>
    <div class="row2"><button class="btn" type="button" id="gen">Make one for me</button></div>
    <div class="err" id="mue"></div><div class="row2"><button class="btn pri" type="submit">Save</button></div></form>`);
  $("#gen").onclick = () => { $("#mu").pw.value = tempPassword(); };
  $("#mu").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; const body = { role: f.role.value, active: f.active.checked };
    if (f.pw.value) body.reset_password = f.pw.value;
    try { TEAM = await api(`/api/admin/users/${encodeURIComponent(id)}`, { method: "PUT", body }); closeD(); paintTeam(); await loadAudit(true); toast("Saved"); } catch (err) { $("#mue").textContent = err.message; }
  };
}

function paintAuditFilters() {
  const f = $("#audFilters"); if (!f) return;
  f.innerHTML = `<label class="inl">Area<select id="audArea">${Object.entries(AREA_NAMES).map(([k, v]) => `<option value="${k}" ${AUD.area === k ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>
    <label class="inl">Person<select id="audUser"><option value="">Everyone</option>${(TEAM ? TEAM.users : []).map((x) => `<option value="${esc(x.id)}" ${AUD.user === x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>
    <span class="sub">Times are UTC. Records cannot be edited or deleted.</span>`;
  $("#audArea").onchange = (e) => { AUD.area = e.target.value; loadAudit(true); };
  $("#audUser").onchange = (e) => { AUD.user = e.target.value; loadAudit(true); };
}
async function loadAudit(reset) {
  const el = $("#auditList"); if (!el) return;
  if (reset) { AUD.rows = []; }
  const q = new URLSearchParams(); if (AUD.user) q.set("user", AUD.user); if (AUD.area) q.set("area", AUD.area);
  if (!reset && AUD.rows.length) q.set("before", AUD.rows[AUD.rows.length - 1].id);
  try {
    const r = await api("/api/admin/audit" + (q.toString() ? "?" + q : ""));
    AUD.rows = AUD.rows.concat(r.audit); AUD.more = r.more;
    el.className = "";
    el.innerHTML = AUD.rows.length ? `<table><thead><tr><th>When (UTC)</th><th>Who</th><th>What</th><th>Detail</th><th>Ref</th></tr></thead><tbody>${AUD.rows.map((a) => `<tr><td>${esc(a.at)}</td><td>${a.user_name ? `<b>${esc(a.user_name)}</b><div class="sub">${esc(a.user_email)}</div>` : '<span class="sub">not signed in</span>'}</td><td><span class="act ${/failed|blocked|disabled|disable|delete/.test(a.action) ? "warn" : ""}">${esc(a.action)}</span></td><td>${esc(a.detail)}</td><td class="sub">${esc(a.ref)}</td></tr>`).join("")}</tbody></table>${AUD.more ? `<div class="row2" style="margin-top:10px"><button class="btn" id="audMore">Load older</button></div>` : ""}` : `<div class="sub">Nothing recorded for this filter.</div>`;
    const m = $("#audMore"); if (m) m.onclick = () => loadAudit(false);
  } catch (e) { el.textContent = e.message; }
}

boot();

/* ---------- today: what to do next ---------- */
const goView = (v) => { S.view = v; document.querySelectorAll("#nav button").forEach((x) => x.classList.toggle("on", x.dataset.v === v)); render(); };
async function renderDashboard() {
  const main = $("#main");
  main.innerHTML = `<p class="sub">Loading...</p>`;
  let nx = null;
  try { [S.dash, nx] = await Promise.all([api("/api/admin/dashboard"), api("/api/admin/projects/next").catch(() => null)]); } catch (e) { main.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  if (S.view !== "dashboard") return;
  const d = S.dash, st = d.stats;
  const stat = (n, l) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`;
  const work = workCard(nx);
  main.innerHTML = `<div class="dash">
    <div class="dcl">
      <section class="panel s-stage"><div class="lbl">Where you are</div><h2>${esc(d.stage)}</h2><p class="sub">${esc(d.note)}</p></section>
      <section class="panel s-steps"><h2>Do these next</h2><div class="stack">${d.steps.map((s, i) => `<div class="item"><div class="it"><b>${i + 1}. ${esc(s.title)}</b><span class="sub">${esc(s.why)}</span></div><button class="btn sm" data-go="${esc(s.view)}">${esc(s.label)}</button></div>`).join("")}</div>
        ${S.assistant && canManageTeam() ? `<div class="row2" style="margin-top:12px"><button class="btn" id="askNext">Ask the assistant what to focus on this week</button></div>` : ""}</section>
    </div>
    <div class="dcr">
      ${work ? `<div class="stack s-work">${work}</div>` : ""}
      <section class="stats s-stats">${stat(st.enquiriesNew, "new enquiries")}${stat(st.postsReady, "posts ready this week")}${stat(st.leads, "organisations on your list")}${stat(st.leadsWon, "won")}${stat(st.tasksOpen, "open tasks")}${stat(st.tasksOverdue, "overdue")}</section>
    </div></div>`;
  main.querySelectorAll("[data-go]").forEach((b) => b.onclick = () => goView(b.dataset.go));
  main.querySelectorAll("[data-work]").forEach((b) => b.onclick = () => { const [pid, rid] = b.dataset.work.split("|"); openProjectPage(pid, rid); });
  const an = $("#askNext"); if (an) an.onclick = () => { S.chatDraft = "What should I focus on this week to grow the business?"; goView("assistant"); };
}

/* ---------- projects: working on things together ---------- */
const PSTAT = [["planning", "Planning"], ["active", "Active"], ["paused", "Paused"], ["done", "Done"]];
const RSTAT = [["open", "To do"], ["active", "In progress"], ["blocked", "Blocked"], ["done", "Done"]];
const rlabel = (s) => (RSTAT.find((x) => x[0] === s) || [0, s])[1];
const plabel = (s) => (PSTAT.find((x) => x[0] === s) || [0, s])[1];
const initials = (n) => String(n || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const addDays = (iso, n) => { const d = pd(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dayDiff = (a, b) => Math.round((pd(a) - pd(b)) / 86400000);
const when = (ts) => { const d = new Date(String(ts).replace(" ", "T") + "Z"); return isNaN(d) ? "" : d.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };
const isLate = (r) => r.status !== "done" && r.due && r.due < isoToday();
const openProjectPage = (id, reqId) => { S.projId = id; S.openReq = reqId || null; goView("projects"); };
const railOf = (parts) => {
  const t = parts.reduce((n, x) => n + x[1], 0);
  return `<span class="rail ${t ? "" : "empty"}">${parts.filter((x) => x[1]).map(([k, n]) => `<i class="sg-${k}" style="flex:${n}"></i>`).join("")}</span>`;
};
const avStack = (names) => String(names || "").split("|").filter(Boolean).slice(0, 4).map((n) => `<span class="av sm" title="${esc(n)}">${esc(initials(n))}</span>`).join("");

async function renderProjects() {
  if (S.projId) return renderProject();
  const main = $("#main"), manage = canManageTeam();
  main.innerHTML = `<p class="sub">Loading...</p>`;
  try { S.projects = (await api("/api/admin/projects")).projects; } catch (e) { main.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  if (S.view !== "projects" || S.projId) return;
  main.innerHTML = `<div class="bar">${manage ? `<button class="btn pri" id="newProj">+ New project</button>` : ""}<span class="sub">One project per piece of client work. Add the people on it, split it into requests, and keep the talk in one place.</span></div>
  ${S.projects.length ? `<div class="ledger">${S.projects.map((p) => {
    const total = p.open_requests + p.done_requests, todo = Math.max(0, p.open_requests - p.active_requests - p.blocked_requests);
    return `<button class="lrow ${p.status === "done" ? "off" : ""}" data-p="${esc(p.id)}">
      <span class="ln"><b>${esc(p.name)}</b><span class="sub">${p.client ? esc(p.client) : "No client named"}</span></span>
      ${railOf([["done", p.done_requests], ["active", p.active_requests], ["blocked", p.blocked_requests], ["todo", todo]])}
      <span class="lc sub">${p.done_requests} of ${total} done${p.late_requests ? ` · <span class="late">${p.late_requests} late</span>` : ""}</span>
      <span class="avs">${avStack(p.member_names)}</span>
      <span class="ld sub">${p.due ? esc(lab(p.due)) : "No date"}</span>
      <span class="chip">${esc(plabel(p.status))}</span></button>`;
  }).join("")}</div>` : `<div class="empty-state">${manage ? "No projects yet. Start with a client you are working for, then add the people who will work on it with you." : "You are not in any project yet. The owner or an admin adds you to a project."}</div>`}`;
  main.querySelectorAll("[data-p]").forEach((b) => b.onclick = () => { S.projId = b.dataset.p; renderProjects(); });
  const np = $("#newProj"); if (np) np.onclick = () => openProjectForm(null);
}

function openProjectForm(p) {
  const x = p || { name: "", client: "", brief: "", status: "active", due: "" };
  drawer(`<h2>${p ? "Edit project" : "New project"}</h2><form class="form" id="pjf">
  <label>Project name<input name="name" value="${esc(x.name)}" maxlength="120" required placeholder="Member portal for a client"></label>
  <label>Client<input name="client" value="${esc(x.client)}" maxlength="120" placeholder="Who is this for"></label>
  <div class="two"><label>Due<input type="date" name="due" value="${esc(x.due || "")}"></label>
  <label>Status<select name="status">${PSTAT.map(([k, n]) => `<option value="${k}" ${x.status === k ? "selected" : ""}>${n}</option>`).join("")}</select></label></div>
  <label>What it is about<textarea name="brief" maxlength="2000">${esc(x.brief)}</textarea></label>
  <div class="err" id="pje"></div>
  <div class="row2"><button class="btn pri" type="submit">Save</button>${p ? `<button class="btn bad" type="button" id="pjd">Delete project</button>` : ""}</div></form>`);
  $("#pjf").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target;
    try {
      const r = await api(p ? `/api/admin/projects/${encodeURIComponent(p.id)}` : "/api/admin/projects", { method: p ? "PUT" : "POST", body: { name: f.name.value, client: f.client.value, due: f.due.value || null, status: f.status.value, brief: f.brief.value } });
      closeD(); S.projId = r.project.id; renderProjects(); toast("Saved");
    } catch (er) { $("#pje").textContent = er.message; }
  };
  const d = $("#pjd"); if (d) d.onclick = async () => {
    if (!confirm("Delete this project with all its requests and comments? This cannot be undone.")) return;
    try { await api(`/api/admin/projects/${encodeURIComponent(p.id)}`, { method: "DELETE" }); closeD(); S.projId = null; renderProjects(); } catch (er) { $("#pje").textContent = er.message; }
  };
}

const person = (m) => (m ? `<span class="av" title="${esc(m.name)}">${esc(initials(m.name))}</span>` : `<span class="av none" title="Nobody yet">?</span>`);
function commentHtml(c) {
  const mine = S.user && (c.user_id === S.user.id || canManageTeam());
  return `<div class="cm"><span class="av">${esc(initials(c.user_name))}</span><div class="cbody"><div class="sub"><b>${esc(c.user_name || "Former member")}</b> · ${esc(when(c.created_at))}${mine ? ` <button class="lnk" data-cdel="${esc(c.id)}">Delete</button>` : ""}</div><div class="ct">${esc(c.body)}</div></div></div>`;
}

async function renderProject() {
  const main = $("#main"), id = S.projId, manage = canManageTeam();
  if (!S.proj || S.proj.project.id !== id) main.innerHTML = `<p class="sub">Loading...</p>`;
  let d;
  try { d = await api(`/api/admin/projects/${encodeURIComponent(id)}`); } catch (e) { S.projId = null; S.proj = null; toast(e.message); return renderProjects(); }
  if (S.view !== "projects" || S.projId !== id) return;
  S.proj = d;
  if (manage && !S.team) { try { S.team = (await api("/api/admin/users")).users; } catch { S.team = []; } }
  const { project: p, members, requests, comments } = d;
  const byId = Object.fromEntries(members.map((m) => [m.id, m]));
  const addable = manage ? (S.team || []).filter((t) => t.active && !byId[t.id]) : [];
  const done = requests.filter((r) => r.status === "done").length;
  const order = { done: 0, active: 1, blocked: 2, open: 3 };
  const segs = [...requests].sort((a, b) => order[a.status] - order[b.status]);
  const col = ([k, n]) => {
    const list = requests.filter((r) => r.status === k);
    return `<div class="col st-${k}"><div class="colh"><b>${esc(n)}</b><span class="sub">${list.length}</span></div>
      ${list.map((r) => `<div class="bc ${isLate(r) ? "lt" : ""}"><button class="bt" data-r="${esc(r.id)}">${esc(r.title)}</button>
        <div class="bm">${person(byId[r.assignee_id])}<span class="sub ${isLate(r) ? "late" : ""}">${r.due ? esc(lab(r.due)) : "No date"}</span>
        <select class="rs" data-rs="${esc(r.id)}" aria-label="Move to">${RSTAT.map(([sk, sn]) => `<option value="${sk}" ${r.status === sk ? "selected" : ""}>${sn}</option>`).join("")}</select></div></div>`).join("") || `<div class="colx">Nothing here</div>`}</div>`;
  };
  main.innerHTML = `<div class="pj">
  <button class="lnk back" id="pjBack">Back to all projects</button>
  <header class="phead"><div class="pht"><div class="sub">${p.client ? esc(p.client) : "Project"} · ${esc(plabel(p.status))}${p.due ? " · due " + esc(lab(p.due)) : ""}</div>
    <h2>${esc(p.name)}</h2>${p.brief ? `<p class="brief">${esc(p.brief)}</p>` : ""}</div>${manage ? `<button class="btn sm" id="pjEdit">Edit project</button>` : ""}</header>
  <div class="strip"><span class="rail big ${requests.length ? "" : "empty"}">${segs.map((r) => `<i class="sg-${r.status === "open" ? "todo" : r.status}" title="${esc(r.title)}: ${esc(rlabel(r.status))}"></i>`).join("")}</span><span class="sub">${done} of ${requests.length} requests done</span></div>
  <div class="who2"><span class="lbl">On this project</span>
    ${members.map((m) => `<span class="pchip">${person(m)}<span>${esc(m.name)}</span>${manage ? `<button class="rmx" data-rm="${esc(m.id)}" aria-label="Remove ${esc(m.name)} from this project" title="Remove from project">×</button>` : ""}</span>`).join("")}
    ${manage ? (addable.length ? `<form class="inl2" id="memForm"><select name="u" aria-label="Add a person">${addable.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("")}</select><button class="btn sm" type="submit">Add person</button></form>` : `<span class="sub">Everyone on your team is here. Add people on the Security tab.</span>`) : ""}
    <span class="err" id="memErr"></span></div>
  <form class="addreq" id="reqForm"><input name="title" placeholder="New request: what needs doing?" maxlength="200" required aria-label="New request">
    <select name="assignee" aria-label="Who is doing it"><option value="">Nobody yet</option>${members.map((m) => `<option value="${esc(m.id)}" ${S.user && m.id === S.user.id ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select>
    <input name="due" type="date" aria-label="Due date"><button class="btn pri" type="submit">Add request</button></form><div class="err" id="reqErr"></div>
  <div class="board">${RSTAT.map(col).join("")}</div>
  <section class="panel"><div class="tlh"><div><h2>Schedule</h2><div class="sub">Each bar starts when a request was made and ends when it is due or finished. The blue line is today.</div></div>
    <div class="tlw" id="tlw">${[[1, "1 day"], [7, "1 week"], [14, "2 weeks"], [30, "1 month"], [60, "2 months"]].map(([n, l]) => `<button class="${S.tl === n ? "on" : ""}" data-w="${n}">${l}</button>`).join("")}</div></div>
    <div id="tl"></div></section>
  <section class="panel"><h2>Discussion</h2>
    <div class="thread" id="pjThread">${comments.filter((c) => !c.request_id).map(commentHtml).join("") || `<div class="sub">Nothing yet. Comments on a single request appear on that request.</div>`}</div>
    <form class="cmform" id="cmForm"><textarea name="body" maxlength="2000" placeholder="Write to the team" required></textarea><button class="btn pri sm" type="submit">Post</button></form><div class="err" id="cmErr"></div></section></div>`;
  paintTimeline();
  $("#pjBack").onclick = () => { S.projId = null; S.proj = null; renderProjects(); };
  const pe = $("#pjEdit"); if (pe) pe.onclick = () => openProjectForm(p);
  const refresh = () => renderProject();
  $("#reqForm").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; $("#reqErr").textContent = "";
    try { await api(`/api/admin/projects/${encodeURIComponent(id)}/requests`, { method: "POST", body: { title: f.title.value, assignee_id: f.assignee.value || null, due: f.due.value || null } }); refresh(); } catch (er) { $("#reqErr").textContent = er.message; }
  };
  main.querySelectorAll(".board [data-r]").forEach((b) => b.onclick = () => openRequest(b.dataset.r));
  main.querySelectorAll("[data-rs]").forEach((s) => s.onchange = async () => {
    try { await api(`/api/admin/requests/${encodeURIComponent(s.dataset.rs)}`, { method: "PUT", body: { status: s.value } }); refresh(); } catch (er) { toast(er.message); refresh(); }
  });
  main.querySelectorAll("[data-rm]").forEach((b) => b.onclick = async () => {
    if (!confirm("Remove this person from the project? Their open requests go back to nobody.")) return;
    try { await api(`/api/admin/projects/${encodeURIComponent(id)}/members/${encodeURIComponent(b.dataset.rm)}`, { method: "DELETE" }); refresh(); } catch (er) { $("#memErr").textContent = er.message; }
  });
  const mf = $("#memForm"); if (mf) mf.onsubmit = async (e) => {
    e.preventDefault();
    try { await api(`/api/admin/projects/${encodeURIComponent(id)}/members`, { method: "POST", body: { user_id: mf.u.value } }); refresh(); } catch (er) { $("#memErr").textContent = er.message; }
  };
  $("#cmForm").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; $("#cmErr").textContent = "";
    try { await api(`/api/admin/projects/${encodeURIComponent(id)}/comments`, { method: "POST", body: { body: f.body.value } }); refresh(); } catch (er) { $("#cmErr").textContent = er.message; }
  };
  bindCommentDeletes($("#pjThread"), refresh);
  $("#tlw").onclick = (e) => { const b = e.target.closest("[data-w]"); if (!b) return; S.tl = Number(b.dataset.w); $("#tlw").querySelectorAll("[data-w]").forEach((x) => x.classList.toggle("on", x === b)); paintTimeline(); };
  if (S.openReq) { const r = S.openReq; S.openReq = null; openRequest(r); }
}
function bindCommentDeletes(root, after) {
  if (!root) return;
  root.querySelectorAll("[data-cdel]").forEach((b) => b.onclick = async () => {
    try { await api(`/api/admin/comments/${encodeURIComponent(b.dataset.cdel)}`, { method: "DELETE" }); after(); } catch (er) { toast(er.message); }
  });
}

// A schedule: one thin bar per request, with its name written above the bar. The blue line is today.
function paintTimeline() {
  const box = $("#tl"); if (!box || !S.proj) return;
  const W = S.tl || 14, t = isoToday(), start = addDays(t, -Math.floor(W / 2)), end = addDays(start, W - 1);
  const rows = S.proj.requests.map((r) => {
    const s = r.created_at.slice(0, 10), e0 = r.status === "done" && r.done_at ? r.done_at.slice(0, 10) : (r.due || t);
    return { r, s, e: e0 < s ? s : e0 };
  }).filter((x) => x.e >= start && x.s <= end);
  const todayPct = (dayDiff(t, start) + 0.5) / W * 100;
  const dayW = 100 / W;
  box.innerHTML = `<div class="sch"><div class="schax"><span>${esc(lab(start))}</span><span>${esc(lab(end))}</span></div>
  <div class="schbody" style="--dw:${dayW}%"><i class="today" style="left:${todayPct}%"><b>Today</b></i>${rows.length ? rows.map(({ r, s, e }) => {
    const l = Math.max(0, dayDiff(s < start ? start : s, start) / W * 100), rt = Math.min(100, (dayDiff(e > end ? end : e, start) + 1) / W * 100), w = Math.max(rt - l, 1.2);
    const right = l > 55;
    return `<button class="sr st-${esc(r.status)} ${isLate(r) ? "lt" : ""}" data-r="${esc(r.id)}" title="${esc(r.title)}: ${esc(rlabel(r.status))}"><span class="sl" style="${right ? `right:${(100 - rt).toFixed(2)}%;text-align:right` : `left:${l.toFixed(2)}%`}">${esc(r.title)}</span><i class="sb" style="left:${l.toFixed(2)}%;width:${w.toFixed(2)}%"></i></button>`;
  }).join("") : `<div class="sub" style="padding:14px 4px">No requests fall in this window.</div>`}</div></div>`;
  box.querySelectorAll("[data-r]").forEach((b) => b.onclick = () => openRequest(b.dataset.r));
}

function openRequest(rid) {
  const d = S.proj, r = d && d.requests.find((x) => x.id === rid); if (!r) return;
  const me = S.user, manage = canManageTeam(), involved = manage || r.created_by === me.id || r.assignee_id === me.id;
  const claim = !involved && r.assignee_id === null;
  const lock = involved ? "" : "disabled";
  drawer(`<h2>Request</h2><form class="form" id="rqf">
  <label>What needs doing<input name="title" value="${esc(r.title)}" maxlength="200" required ${lock}></label>
  <label>Details<textarea name="detail" maxlength="2000" ${lock}>${esc(r.detail)}</textarea></label>
  <div class="two"><label>Status<select name="status">${RSTAT.map(([k, n]) => `<option value="${k}" ${r.status === k ? "selected" : ""}>${n}</option>`).join("")}</select></label>
  <label>Due<input type="date" name="due" value="${esc(r.due || "")}" ${lock}></label></div>
  <label>Who is doing it<select name="assignee" ${lock}><option value="">Nobody yet</option>${d.members.map((m) => `<option value="${esc(m.id)}" ${r.assignee_id === m.id ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select></label>
  ${!involved ? `<div class="sub">${claim ? "Nobody has this yet. You can take it, or change its status." : "You can change its status and comment. The person who made it or is doing it edits the rest."}</div>` : ""}
  <div class="err" id="rqe"></div>
  <div class="row2"><button class="btn pri" type="submit">Save</button>${claim ? `<button class="btn" type="button" id="rqTake">Take this</button>` : ""}${manage || r.created_by === me.id ? `<button class="btn bad" type="button" id="rqDel">Delete</button>` : ""}</div></form>
  <h2 style="margin-top:22px">Discussion</h2><div class="thread" id="rqThread"></div>
  <form class="cmform" id="rqCm"><textarea name="body" maxlength="2000" placeholder="Comment on this request" required></textarea><button class="btn pri sm" type="submit">Post</button></form><div class="err" id="rqCe"></div>`);
  const paint = () => { const list = S.proj.comments.filter((c) => c.request_id === rid); $("#rqThread").innerHTML = list.map(commentHtml).join("") || `<div class="sub">No comments yet.</div>`; bindCommentDeletes($("#rqThread"), async () => { await reloadProj(); paint(); }); };
  const reloadProj = async () => { S.proj = await api(`/api/admin/projects/${encodeURIComponent(S.projId)}`); };
  paint();
  const put = async (body) => { await api(`/api/admin/requests/${encodeURIComponent(rid)}`, { method: "PUT", body }); closeD(); renderProject(); };
  $("#rqf").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; $("#rqe").textContent = "";
    try { await put(involved ? { title: f.title.value, detail: f.detail.value, status: f.status.value, due: f.due.value || null, assignee_id: f.assignee.value || null } : { status: f.status.value }); } catch (er) { $("#rqe").textContent = er.message; }
  };
  const tk = $("#rqTake"); if (tk) tk.onclick = async () => { try { await put({ assignee_id: me.id, status: $("#rqf").status.value }); } catch (er) { $("#rqe").textContent = er.message; } };
  const dl = $("#rqDel"); if (dl) dl.onclick = async () => {
    if (!confirm("Delete this request and its comments?")) return;
    try { await api(`/api/admin/requests/${encodeURIComponent(rid)}`, { method: "DELETE" }); closeD(); renderProject(); } catch (er) { $("#rqe").textContent = er.message; }
  };
  $("#rqCm").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; $("#rqCe").textContent = "";
    try { await api(`/api/admin/projects/${encodeURIComponent(S.projId)}/comments`, { method: "POST", body: { body: f.body.value, request_id: rid } }); f.body.value = ""; await reloadProj(); paint(); } catch (er) { $("#rqCe").textContent = er.message; }
  };
}

// "Up next" at the top of Today: your own open request, then up to two nudges in a row beneath it.
function workCard(nx) {
  if (!nx || (!nx.next && !nx.suggestions.length)) return "";
  const n = nx.next, kinds = { pick_up: "Nobody has this yet", follow_up: "Blocked, needs a check-in" };
  const main = n ? `<section class="upnext"><div class="unk"><i class="dot st-${esc(n.status)}"></i>Up next · ${esc(rlabel(n.status))}</div>
      <h2>${esc(n.title)}</h2><div class="sub">${esc(n.project_name)}${n.project_client ? " for " + esc(n.project_client) : ""}</div>
      ${n.detail ? `<p class="brief">${esc(n.detail.length > 220 ? n.detail.slice(0, 220) + "..." : n.detail)}</p>` : ""}
      <div class="unf"><button class="btn pri" data-work="${esc(n.project_id)}|${esc(n.id)}">Open this request</button><span class="sub ${n.due && n.due < isoToday() ? "late" : ""}">${n.due ? "Due " + esc(lab(n.due)) : "No due date"}${nx.mine > 1 ? ` · ${nx.mine - 1} more waiting for you` : ""}</span></div></section>`
    : `<section class="upnext idle"><div class="unk">Up next</div><h2>Nothing is waiting for you</h2><div class="sub">Take a request from the list below, or add one in a project.</div></section>`;
  const nudges = nx.suggestions.length ? `<div class="nudges">${nx.suggestions.map((s) => `<button class="nudge" data-work="${esc(s.request.project_id)}|${esc(s.request.id)}"><span class="sub">${esc(kinds[s.kind])}</span><b>${esc(s.request.title)}</b><span class="sub">${esc(s.request.project_name)}</span></button>`).join("")}</div>` : "";
  return main + nudges;
}

/* ---------- goals and tasks ---------- */
const tasksOf = (gid) => S.tasks.filter((t) => t.goal_id === gid);
function renderGoals() {
  const manage = canManageTeam();
  const gs = S.goals;
  $("#main").innerHTML = `<div class="bar">${manage ? `<button class="btn pri" id="newGoal">+ New goal</button>` : ""}<span class="sub">A goal says where you want to be and by when. Break it into small tasks you can finish in a day.</span></div>
  ${gs.length ? `<div class="stack">${gs.map((g) => {
    const ts = tasksOf(g.id), done = ts.filter((t) => t.status === "done").length, pct = ts.length ? Math.round(done / ts.length * 100) : 0;
    return `<section class="panel goal ${g.status !== "active" ? "off" : ""}" data-g="${esc(g.id)}">
      <div class="gh"><div><h2>${esc(g.title)}</h2><div class="sub">${g.target ? esc(g.target) + " · " : ""}${g.due ? "by " + esc(lab(g.due)) : "no date"}${g.status !== "active" ? " · " + esc(g.status) : ""}</div>${g.why ? `<div class="sub">${esc(g.why)}</div>` : ""}</div>
      ${manage ? `<button class="btn sm" data-edit="${esc(g.id)}">Edit</button>` : ""}</div>
      <div class="prog"><div class="pb"><i style="width:${pct}%;background:#2fb673"></i></div><span class="sub">${done} of ${ts.length} tasks done</span></div>
      <div class="stack">${ts.map((t) => `<label class="task ${t.status === "done" ? "done" : ""}"><input type="checkbox" data-t="${esc(t.id)}" ${t.status === "done" ? "checked" : ""}><span>${esc(t.title)}</span>${t.due ? `<span class="sub ${t.status !== "done" && t.due < isoToday() ? "late" : ""}">${esc(lab(t.due))}</span>` : ""}${manage ? `<button class="btn sm" data-del="${esc(t.id)}" title="Delete task">x</button>` : ""}</label>`).join("")}</div>
      ${manage && g.status === "active" ? `<form class="addtask" data-add="${esc(g.id)}"><input name="title" placeholder="Add a small task" maxlength="200" required><input name="due" type="date"><button class="btn sm" type="submit">Add</button>${S.assistant ? `<button class="btn sm" type="button" data-ai="${esc(g.id)}">Suggest tasks</button>` : ""}</form><div class="err" data-e="${esc(g.id)}"></div><div data-sug="${esc(g.id)}"></div>` : ""}
    </section>`;
  }).join("")}</div>` : `<div class="empty-state">No goals yet.${manage ? " Start with one: for example, \"Win 3 paying clients by the end of March\"." : ""}</div>`}`;
  const ng = $("#newGoal"); if (ng) ng.onclick = () => openGoal(null);
  const main = $("#main");
  main.querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => openGoal(b.dataset.edit));
  main.querySelectorAll("input[data-t]").forEach((c) => c.onchange = async () => {
    try { const r = await api(`/api/admin/tasks/${encodeURIComponent(c.dataset.t)}`, { method: "PUT", body: { status: c.checked ? "done" : "todo" } }); S.tasks = S.tasks.map((t) => t.id === r.task.id ? r.task : t); renderGoals(); } catch (e) { toast(e.message); renderGoals(); }
  });
  main.querySelectorAll("[data-del]").forEach((b) => b.onclick = async (e) => { e.preventDefault(); try { await api(`/api/admin/tasks/${encodeURIComponent(b.dataset.del)}`, { method: "DELETE" }); S.tasks = S.tasks.filter((t) => t.id !== b.dataset.del); renderGoals(); } catch (er) { toast(er.message); } });
  main.querySelectorAll("form[data-add]").forEach((f) => f.onsubmit = async (e) => {
    e.preventDefault(); const gid = f.dataset.add;
    try { const r = await api(`/api/admin/goals/${encodeURIComponent(gid)}/tasks`, { method: "POST", body: { title: f.title.value, due: f.due.value || null } }); S.tasks.push(...r.tasks); renderGoals(); } catch (er) { main.querySelector(`[data-e="${gid}"]`).textContent = er.message; }
  });
  main.querySelectorAll("[data-ai]").forEach((b) => b.onclick = () => suggestTasks(b.dataset.ai, b));
}
async function suggestTasks(gid, btn) {
  const box = $(`[data-sug="${gid}"]`), err = $(`[data-e="${gid}"]`); err.textContent = "";
  btn.disabled = true; btn.textContent = "Thinking...";
  try {
    const { tasks } = await api("/api/admin/ai/breakdown", { method: "POST", body: { goal_id: gid } });
    box.innerHTML = `<div class="panel sug"><div class="lbl">Suggested tasks. Untick any you do not want.</div>${tasks.map((t, i) => `<label class="task"><input type="checkbox" checked data-i="${i}"><span>${esc(t.title)}</span>${t.due ? `<span class="sub">${esc(lab(t.due))}</span>` : ""}</label>`).join("")}<div class="row2"><button class="btn pri sm" id="keepSug">Add the ticked tasks</button><button class="btn sm" id="dropSug">Discard</button></div></div>`;
    $("#dropSug").onclick = () => { box.innerHTML = ""; };
    $("#keepSug").onclick = async () => {
      const pick = [...box.querySelectorAll("input[data-i]:checked")].map((c) => tasks[Number(c.dataset.i)]);
      if (!pick.length) { box.innerHTML = ""; return; }
      try { const r = await api(`/api/admin/goals/${encodeURIComponent(gid)}/tasks`, { method: "POST", body: { tasks: pick } }); S.tasks.push(...r.tasks); renderGoals(); toast("Tasks added"); } catch (e) { err.textContent = e.message; }
    };
  } catch (e) { err.textContent = e.message; } finally { btn.disabled = false; btn.textContent = "Suggest tasks"; }
}
function openGoal(id) {
  const g = id ? S.goals.find((x) => x.id === id) : { title: "", why: "", target: "", due: "", status: "active" };
  drawer(`<h2>${id ? "Edit goal" : "New goal"}</h2><form class="form" id="gf">
  <label>Goal<input name="title" value="${esc(g.title)}" maxlength="200" required placeholder="Win 3 paying clients"></label>
  <label>How you will know it worked<input name="target" value="${esc(g.target)}" maxlength="200" placeholder="3 signed projects"></label>
  <div class="two"><label>Date<input type="date" name="due" value="${esc(g.due || "")}"></label>
  <label>Status<select name="status">${["active", "done", "dropped"].map((s) => `<option ${g.status === s ? "selected" : ""}>${s}</option>`).join("")}</select></label></div>
  <label>Why it matters<textarea name="why" maxlength="500">${esc(g.why)}</textarea></label>
  <div class="err" id="ge"></div><div class="row2"><button class="btn pri" type="submit">Save</button>${id ? `<button class="btn bad" type="button" id="gd">Delete goal and its tasks</button>` : ""}</div></form>`);
  $("#gf").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target;
    try {
      const r = await api(id ? `/api/admin/goals/${encodeURIComponent(id)}` : "/api/admin/goals", { method: id ? "PUT" : "POST", body: { title: f.title.value, target: f.target.value, due: f.due.value || null, status: f.status.value, why: f.why.value } });
      const i = S.goals.findIndex((x) => x.id === r.goal.id); if (i >= 0) S.goals[i] = r.goal; else S.goals.unshift(r.goal);
      closeD(); renderGoals();
    } catch (er) { $("#ge").textContent = er.message; }
  };
  const gd = $("#gd"); if (gd) gd.onclick = async () => { if (!confirm("Delete this goal and all its tasks?")) return; await api(`/api/admin/goals/${encodeURIComponent(id)}`, { method: "DELETE" }); S.goals = S.goals.filter((x) => x.id !== id); S.tasks = S.tasks.filter((t) => t.goal_id !== id); closeD(); renderGoals(); };
}

/* ---------- assistant ---------- */
function renderAssistant() {
  const main = $("#main");
  if (!canManageTeam()) { main.innerHTML = `<section class="panel"><h2>Assistant</h2><p class="sub">The assistant is for owners and admins.</p></section>`; return; }
  if (!S.assistant) { main.innerHTML = `<section class="panel"><h2>Assistant is switched off</h2><p class="sub">Add your Groq key as a secret named <b>GROQ_API_KEY</b> on the Worker in Cloudflare (Settings, Variables and Secrets), then reload. Optionally add <b>GROQ_MODEL</b> to choose the model. An xAI key also works, as <b>XAI_API_KEY</b>.</p></section>`; return; }
  main.innerHTML = `<section class="panel chat"><div class="msgs" id="msgs"></div><form class="form" id="cf"><textarea name="q" placeholder="Ask about your leads, posts, enquiries or goals" maxlength="2000" rows="2"></textarea><div class="row2"><button class="btn pri" type="submit" id="cs">Ask</button><button class="btn sm" type="button" id="cc">Clear</button></div></form>
  <p class="sub">It can read your leads, posts, enquiries and goals. It cannot change anything. What it reads is sent to ${esc(S.assistantProvider || "the AI provider")} to answer you, and visitor contact details are never included.</p></section>`;
  const paint = () => {
    $("#msgs").innerHTML = S.chat.length ? S.chat.map((m) => `<div class="m ${m.role}"><div class="who">${m.role === "user" ? "You" : "Assistant"}</div><div class="tx">${esc(m.content).replace(/\n/g, "<br>")}</div></div>`).join("") : `<p class="sub">Try: "Which leads have I not followed up?", "What posts are due this week?", "Summarise my new enquiries."</p>`;
    $("#msgs").scrollTop = 1e6;
  };
  paint();
  const f = $("#cf"); if (S.chatDraft) { f.q.value = S.chatDraft; S.chatDraft = ""; }
  $("#cc").onclick = () => { S.chat = []; paint(); };
  f.onsubmit = async (e) => {
    e.preventDefault(); const q = f.q.value.trim(); if (!q) return;
    S.chat.push({ role: "user", content: q }); f.q.value = ""; paint();
    $("#cs").disabled = true; $("#cs").textContent = "Thinking...";
    try { const r = await api("/api/admin/chat", { method: "POST", body: { messages: S.chat } }); S.chat.push({ role: "assistant", content: r.reply }); }
    catch (er) { S.chat.push({ role: "assistant", content: "Sorry: " + er.message }); }
    finally { $("#cs").disabled = false; $("#cs").textContent = "Ask"; if (S.view === "assistant") paint(); }
  };
}
