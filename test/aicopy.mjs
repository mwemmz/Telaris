// "Write with AI" in the post drawer: headline and caption suggestions. Needs the dev server started with a fake provider
// (see test/assistant.mjs). Without a key it only checks that the feature says it is switched off.
import http from "node:http";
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
const seen = [];
const server = http.createServer((req, res) => {
  let raw = ""; req.on("data", (c) => raw += c); req.on("end", () => {
    const body = JSON.parse(raw); seen.push(body);
    const post = JSON.parse(body.messages[body.messages.length - 1].content);
    const reply = (content) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ choices: [{ message: { content } }] })); };
    if (post.headline === "garbage") return reply("Sorry, I cannot help with that.");
    if (/headlines/.test(body.messages[0].content)) return reply('Here you go: {"headlines":["Need a website that works?","Need a website that works?","A site \u2014 built to sell","","Get found online"]}');
    if (post.headline === "long") return reply(JSON.stringify({ caption: "x".repeat(9000) }));
    reply(JSON.stringify({ caption: "Good websites load fast \u2014 on any phone.\n\nRange 1\u20133 days.\n\n#Telaris" }));
  });
});
await new Promise((r) => server.listen(8799, "127.0.0.1", r));
const me = (await call(owner, A + "/me")).body;
const ask = (b, c = owner) => call(c, A + "/ai/post-copy", J("POST", b));

console.log("write with AI");
let r = await call(null, A + "/ai/post-copy", J("POST", { want: "headlines", headline: "x" })); ok(r.s === 401, "needs login");
if (!me.assistant) {
  r = await ask({ want: "headlines", headline: "x" }); ok(r.s === 503, "without a key it says it is switched off");
} else {
  r = await ask({ want: "headlines", headline: "Websites that sell", format: "Poster", pillar: "Service" });
  ok(r.s === 200 && Array.isArray(r.body.headlines), "headlines come back as a list");
  ok(r.body.headlines.length === 3, "duplicates and empty options are removed");
  ok(!r.body.headlines.join("").includes("\u2014") && r.body.headlines.includes("A site, built to sell"), "em dashes are removed from headlines");
  r = await ask({ want: "headlines", headline: "Websites that sell" }, eva); ok(r.s === 200, "an editor can use it too");
  r = await ask({ want: "caption", channel: "caption_linkedin", headline: "Websites that sell", caption: "old text" });
  ok(r.s === 200 && typeof r.body.caption === "string" && !/[\u2014\u2013]/.test(r.body.caption), "a caption comes back without em or en dashes");
  ok(r.body.caption.includes("1-3 days"), "an en dash in a range becomes a hyphen");
  r = await ask({ want: "caption", channel: "caption_tiktok", headline: "long" }); ok(r.body.caption.length === 2200, "a caption is cut to the channel's limit");
  r = await ask({ want: "caption", channel: "caption", headline: "garbage" }); ok(r.s === 502, "unusable model output is refused");
  r = await ask({ want: "headlines" }); ok(r.s === 400, "an empty post is refused before asking the model");
  r = await ask({ want: "poems", headline: "x" }); ok(r.s === 400, "an unknown request is refused");
  r = await ask({ want: "caption", channel: "caption", headline: "Websites that sell", idea: "x".repeat(5000) }); ok(r.s === 200, "oversized text is trimmed, not rejected");
  // what the provider was sent
  const sent = JSON.stringify(seen);
  ok(!sent.includes("owner@telaris.test") && !/secret-person|reach/.test(sent), "no contact details or enquiry data reach the provider");
  ok(seen.every((b) => !b.tools), "the model gets no tools here: it cannot read or change anything");
  const last = seen[seen.length - 1], user = JSON.parse(last.messages[1].content);
  ok(user.idea.length === 300, "the note is limited to 300 characters before it is sent");
  r = await call(owner, A + "/audit"); ok(r.body.audit.some((x) => x.action === "ai.post_copy"), "requests are in the activity record");
  ok(!JSON.stringify(r.body.audit).includes("Websites that sell"), "the activity record does not store the text");
  console.log("write with AI: limits");
  let last429 = 0; for (let i = 0; i < 25; i++) { const x = await ask({ want: "headlines", headline: "limit test" }); if (x.s === 429) { last429 = i; break; } }
  ok(last429 > 0 && last429 <= 20, "after about 20 requests it asks you to wait");
}
server.close();
console.log(`\n${pass} passed, ${failn} failed`);
process.exit(failn ? 1 : 0);
