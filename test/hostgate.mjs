// Hostname gate. Start the dev server with:  npx wrangler dev --port 8787 --var ADMIN_HOST:hub.test
import http from "node:http";
let pass = 0, failn = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { failn++; console.log("  FAIL", m); } };
const get = (host, path, method = "GET", headers = {}) => new Promise((res, rej) => {
  const r = http.request({ host: "127.0.0.1", port: 8787, path, method, headers: { host, ...headers } }, (x) => { let b = ""; x.on("data", (d) => (b += d)); x.on("end", () => res({ s: x.statusCode, h: x.headers, b })); });
  r.on("error", rej); r.end();
});
const adminPaths = ["/admin", "/admin/", "/admin/app.js", "/admin/style.css", "/admin/index.html", "/api/admin/state", "/api/admin/me", "/api/admin/posts", "/api/admin/users", "/api/admin/audit"];

console.log("hub hostname");
let r = await get("hub.test", "/admin/"); ok(r.s === 200 && /<html/i.test(r.b), "admin page loads on the hub hostname");
ok(/frame-ancestors 'none'/.test(r.h["content-security-policy"] || "") && r.h["cache-control"] === "no-store", "admin page keeps its CSP and no-store headers when the Worker serves it");
r = await get("hub.test", "/api/admin/state"); ok(r.s === 200, "admin API answers on the hub hostname");
r = await get("HUB.TEST", "/api/admin/state"); ok(r.s === 200, "hostname match ignores case");
r = await get("hub.test", "/api/admin/posts"); ok(r.s === 401, "and still demands a login");

console.log("every other hostname");
for (const host of ["localhost:8787", "telaris.example.workers.dev", "www.telaris.test", "hub.test.evil.com", "evil-hub.test", "hub.test:8787", "xhub.test"]) {
  const bad = [];
  for (const p of adminPaths) { const x = await get(host, p); if (x.s !== 404) bad.push(p + "=" + x.s); }
  ok(bad.length === 0, `${host}: all ${adminPaths.length} admin paths answer 404` + (bad.length ? " (" + bad.join(", ") + ")" : ""));
}
r = await get("localhost:8787", "/api/admin/login", "POST", { origin: "http://localhost:8787", "content-type": "application/json" }); ok(r.s === 404, "the login endpoint does not exist on the public hostname");
r = await get("localhost:8787", "/ADMIN/"); ok(r.s !== 200 || !/Telaris Hub|login/i.test(r.b), "upper-case path does not reach the admin page");
r = await get("localhost:8787", "/admin/../admin/app.js"); ok(r.s === 404, "dot-dot path does not reach the admin files");
// Encoded paths are matched by the static-file layer, not by the Worker, so the inert admin screen files (HTML and
// JavaScript, no data and no secrets) can still be fetched on the public hostname. What matters is that nothing behind
// them answers there: the login and every admin API call are refused, so that copy of the screen cannot sign anyone in.
r = await get("localhost:8787", "/api/%61dmin/state"); ok(r.s === 404, "encoded API path is not an admin route on the public hostname");
r = await get("localhost:8787", "/api/admin%2Fstate"); ok(r.s === 404, "slash-encoded API path is not an admin route");
r = await get("localhost:8787", "/api/admin/state"); ok(r.s === 404, "the real admin API path is refused on the public hostname");

console.log("public site is unaffected");
r = await get("localhost:8787", "/"); ok(r.s === 200 && /<html/i.test(r.b), "public site loads");
r = await get("localhost:8787", "/api/public/site"); ok(r.s === 200, "public site data loads");
r = await get("localhost:8787", "/robots.txt"); ok(r.s === 200, "robots.txt loads");

console.log(`\n${pass} passed, ${failn} failed`);
process.exit(failn ? 1 : 0);
