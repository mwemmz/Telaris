let CONFIG = { whatsapp: "", email: "", facebook: "", instagram: "", tiktok: "" };
document.documentElement.classList.add("js");
const $ = (s, r=document) => r.querySelector(s), $$ = (s, r=document) => [...r.querySelectorAll(s)];
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const fine = matchMedia("(hover:hover) and (pointer:fine)").matches;

/* Reveal on scroll with a short stagger inside each group */
const io = new IntersectionObserver(es => es.forEach(e => { if(e.isIntersecting){ e.target.classList.add("in"); io.unobserve(e.target); } }), {threshold:.12});
const seen = new Map();
function watch(el){
  const p = el.parentElement, n = seen.get(p) || 0; seen.set(p, n + 1);
  el.style.transitionDelay = Math.min(n, 5) * 60 + "ms";
  io.observe(el);
}
$$(".rv").forEach(watch);

/* Hero poster follows the pointer a little, with easing. Decorative, so only on devices with a fine pointer. */
const poster = $("#poster");
if(poster && fine && !reduce){
  let tx = 0, ty = 0, cx = 0, cy = 0, raf = 0;
  const step = () => {
    cx += (tx - cx) * .08; cy += (ty - cy) * .08;
    poster.style.transform = `perspective(1000px) rotateY(${cx * 5}deg) rotateX(${-cy * 4}deg)`;
    raf = (Math.abs(tx - cx) + Math.abs(ty - cy) > .002) ? requestAnimationFrame(step) : 0;
  };
  $(".hero").addEventListener("pointermove", e => {
    const r = poster.getBoundingClientRect();
    tx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - .5) * 2));
    ty = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - .5) * 2));
    if(!raf) raf = requestAnimationFrame(step);
  });
  $(".hero").addEventListener("pointerleave", () => { tx = 0; ty = 0; if(!raf) raf = requestAnimationFrame(step); });
}

/* Automation demo */
const FLOWS = [
  { name:"Invoice reminders", nodes:[
      ["Trigger","An invoice is 3 days overdue","The system notices on its own."],
      ["Check","Has it been paid?","Looks at your records first."],
      ["Action","Sends a polite reminder","Uses your wording and the right amount."],
      ["Result","You hear only if they reply","A follow-up date is set automatically."]],
    log:[["08:00","Scanning invoices..."],["08:00","INV-0142 is <em>3 days overdue</em>"],["08:01","Paid? <em>No</em>"],["08:01","Reminder sent to the client"],["08:01","Next check set for Friday. <em>You were not interrupted.</em>"]] },
  { name:"Booking confirmations", nodes:[
      ["Trigger","A customer books a slot","From your site or a message."],
      ["Check","Is the time free?","Checks your calendar."],
      ["Action","Confirms and reminds","Confirmation now, reminder the day before."],
      ["Result","Records update","No double bookings, no retyping."]],
    log:[["10:12","New booking request received"],["10:12","Thursday 14:00 is <em>free</em>"],["10:12","Confirmation sent to the customer"],["10:12","Added to your calendar and records"],["Wed 14:00","Reminder sent. <em>Fewer no-shows.</em>"]] },
  { name:"Weekly report", nodes:[
      ["Trigger","Every Monday morning","On a schedule you choose."],
      ["Check","Gathers last week's numbers","Sales, stock, enquiries."],
      ["Action","Builds a short report","Charts and plain-language highlights."],
      ["Result","Lands in your inbox","Readable in two minutes."]],
    log:[["Mon 06:00","Collecting last week's data..."],["Mon 06:00","Sales, stock and enquiries <em>combined</em>"],["Mon 06:01","Report written, one page"],["Mon 06:01","Delivered to the owner. <em>No spreadsheet work.</em>"]] },
  { name:"Customer replies", nodes:[
      ["Trigger","A customer asks a common question","Prices, hours, location, status."],
      ["Check","Is the answer known?","Matches your approved answers."],
      ["Action","Replies right away","Or hands over to you if unsure."],
      ["Result","Nothing slips through","Every chat is logged for follow-up."]],
    log:[["20:47","Message: \"What time do you open?\""],["20:47","Answer found in your info: <em>match</em>"],["20:47","Reply sent in seconds"],["20:48","Unusual question? <em>Passed to you with the context.</em>"]] }
];
const tabs = $("#tabs"), flow = $("#flow"), log = $("#log");
let timer = null, step = 0, visible = false;
FLOWS.forEach((f, i) => {
  const b = document.createElement("button");
  b.type = "button"; b.setAttribute("role", "tab"); b.textContent = f.name;
  b.setAttribute("aria-selected", i === 0);
  b.addEventListener("click", () => select(i));
  tabs.appendChild(b);
});
function select(i){
  step = 0;
  $$("button", tabs).forEach((b, k) => b.setAttribute("aria-selected", k === i));
  const f = FLOWS[i];
  flow.innerHTML = f.nodes.map(n => `<div class="node"><small>${n[0]}</small><b>${n[1]}</b><p>${n[2]}</p></div>`).join("");
  log.innerHTML = f.log.map(l => `<div><span class="t">${l[0]}</span>${l[1]}</div>`).join("");
  if(reduce){ $$(".node", flow).forEach(n => n.classList.add("on")); $$("div", log).forEach(d => d.classList.add("show")); return; }
  clearInterval(timer); if(visible) run();
}
function run(){
  clearInterval(timer);
  const nodes = $$(".node", flow), lines = $$("div", log), total = Math.max(nodes.length, lines.length);
  timer = setInterval(() => {
    if(step >= total + 2){ step = 0; nodes.forEach(n => n.classList.remove("on")); lines.forEach(l => l.classList.remove("show")); return; }
    if(nodes[step]) nodes[step].classList.add("on");
    if(lines[step]) lines[step].classList.add("show");
    step++;
  }, 1100);
}
new IntersectionObserver(es => { visible = es[0].isIntersecting; if(reduce) return; visible ? run() : clearInterval(timer); }, {threshold:.25}).observe($(".demo"));
select(0);

/* Lightbox for the posters (delegated, because the cards come from the CMS) */
const lb = $("#lb"), lbi = $("img", lb);
document.addEventListener("click", e => {
  const b = e.target.closest(".shot"); if(!b) return;
  const im = $("img", b); lbi.src = im.src; lbi.alt = im.alt; lb.showModal();
});
$(".x", lb).addEventListener("click", () => lb.close());
lb.addEventListener("click", e => { if(e.target === lb || e.target === lbi) lb.close(); });

/* Brief builder */
const picks = { need: new Set(), when: null };
const biz = $("#biz"), about = $("#about"), reach = $("#reach"), out = $("#out");
$$("#need button").forEach(b => b.addEventListener("click", () => {
  const on = b.getAttribute("aria-pressed") !== "true";
  b.setAttribute("aria-pressed", on);
  on ? picks.need.add(b.textContent) : picks.need.delete(b.textContent);
  render();
}));
$$("#when button").forEach(b => b.addEventListener("click", () => {
  const same = picks.when === b.textContent;
  $$("#when button").forEach(x => x.setAttribute("aria-pressed", x === b && !same));
  picks.when = same ? null : b.textContent;
  render();
}));
[biz, about, reach].forEach(i => i.addEventListener("input", render));
function brief(){
  const L = ["Hi Telaris, I would like to start a project."];
  if(biz.value.trim()) L.push("Business: " + biz.value.trim());
  if(about.value.trim()) L.push("What we do: " + about.value.trim());
  if(picks.need.size) L.push("I need: " + [...picks.need].join(", "));
  if(picks.when) L.push("Timing: " + picks.when);
  if(reach.value.trim()) L.push("Reach me on: " + reach.value.trim());
  return L.length > 1 ? L.join("\n") : "";
}
function render(){
  const t = brief();
  if(t) out.textContent = t; else out.innerHTML = '<span class="ph">Your brief appears here as you fill it in.</span>';
  if(CONFIG.whatsapp) $("#wa").href = "https://wa.me/" + CONFIG.whatsapp.replace(/\D/g, "") + "?text=" + encodeURIComponent(t || "Hi Telaris, I would like to start a project.");
  if(CONFIG.email) $("#mail").href = "mailto:" + CONFIG.email + "?subject=" + encodeURIComponent("New project enquiry") + "&body=" + encodeURIComponent(t);
}
$("#copy").addEventListener("click", async e => {
  const t = brief() || "Hi Telaris, I would like to start a project.", b = e.currentTarget, label = $("span", b);
  try{ await navigator.clipboard.writeText(t); }catch(_){ const ta = document.createElement("textarea"); ta.value = t; document.body.appendChild(ta); ta.select(); try{ document.execCommand("copy"); }catch(_){} ta.remove(); }
  label.textContent = "Copied"; setTimeout(() => label.textContent = "Copy my brief", 1800);
});
render();

/* Send the brief to the Telaris inbox */
const sendBtn = $("#send"), msg = $("#sendmsg");
sendBtn.addEventListener("click", async () => {
  msg.textContent = "";
  if(!reach.value.trim()){ msg.textContent = "Add a phone number, WhatsApp or email so we can reply."; reach.focus(); return; }
  sendBtn.disabled = true;
  try{
    const r = await fetch("/api/public/enquiry", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
      needs: [...picks.need], business: biz.value, about: about.value, timing: picks.when || "", reach: reach.value, website: $("#hp").value }) });
    const d = await r.json().catch(() => ({}));
    msg.textContent = r.ok ? "Thank you. We have your brief and will reply soon." : (d.error || "Could not send. Please copy your brief and message us instead.");
    if(r.ok){ sendBtn.hidden = true; }
  }catch(_){ msg.textContent = "Could not send. Please copy your brief and message us instead."; }
  sendBtn.disabled = false;
});

/* Content from the CMS. Everything is written with textContent or setAttribute, never as HTML. */
const ICON = (id) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("class", "ic"); s.setAttribute("aria-hidden", "true"); const u = document.createElementNS("http://www.w3.org/2000/svg", "use"); u.setAttribute("href", "#" + id); s.appendChild(u); return s; };
const safeUrl = (u) => { try{ const x = new URL(u); return x.protocol === "https:" ? x.href : null; }catch(_){ return null; } };
const el = (tag, cls, text) => { const n = document.createElement(tag); if(cls) n.className = cls; if(text != null) n.textContent = text; return n; };

function applySite(d){
  CONFIG = Object.assign(CONFIG, d.contact || {});
  const h = d.hero || {};
  if(h.line1) $("#h1a").replaceChildren(...h.line1.split(/(?<=[.!?])\s+/).filter(Boolean).map(t => el("span", "", t)));
  if(h.line2) $("#h1b").textContent = h.line2;
  if(h.lead) $("#lead").textContent = h.lead;
  if(h.image){ const im = $("#heroimg"); im.src = h.image; im.alt = h.image_alt || "Telaris poster"; }
  if(d.footer) $("#foot").textContent = d.footer;

  const bento = $("#bento"); bento.replaceChildren();
  (d.services || []).forEach(s => {
    const a = el("article", `cell rv sz-${s.size} st-${s.style}`);
    a.appendChild(el("h3", "", s.title));
    if(s.body) a.appendChild(el("p", "", s.body));
    if(s.link && s.link_label){ const l = el("a", "more", s.link_label + " "); l.href = s.link; l.appendChild(ICON("i-arrow-right")); a.appendChild(l); }
    if(s.image){
      const b = el("button", "shot"); b.type = "button"; b.setAttribute("aria-label", "View " + s.title + " poster larger");
      const im = document.createElement("img"); im.src = s.image; im.alt = s.image_alt || s.title; im.width = 900; im.height = 1125; im.loading = "lazy";
      b.appendChild(im); a.appendChild(b);
    }
    bento.appendChild(a); watch(a);
  });
  if(!bento.children.length) bento.appendChild(el("p", "sub", "Message us to hear what we can build for you."));

  const rows = $("#rows"); rows.replaceChildren();
  (d.steps || []).forEach(s => {
    const li = el("li", "row rv"); li.appendChild(el("h3", "", s.title)); li.appendChild(el("p", "", s.body));
    rows.appendChild(li); watch(li);
  });

  const wa = $("#wa"), mail = $("#mail"), hint = $("#hint");
  if(CONFIG.whatsapp){ wa.hidden = false; hint.hidden = true; }
  if(CONFIG.email){ mail.hidden = false; hint.hidden = true; }
  const soc = $("#soc"); soc.replaceChildren();
  [["Facebook", CONFIG.facebook], ["Instagram", CONFIG.instagram], ["TikTok", CONFIG.tiktok]].forEach(([n, u]) => {
    const safe = u && safeUrl(u);
    if(safe){ const a = el("a", "", n); a.href = safe; a.target = "_blank"; a.rel = "noopener"; soc.appendChild(a); }
    else soc.appendChild(el("span", "", n));
  });
  render();
}
fetch("/api/public/site").then(r => r.ok ? r.json() : Promise.reject()).then(applySite).catch(() => {
  $("#bento").replaceChildren(el("p", "sub", "We could not load this section. Message us and we will tell you what we do."));
});
