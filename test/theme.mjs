// Hub appearance: the theme engine (public/admin/theme.js) and the palettes in style.css.
// Runs without the dev server: the script is loaded in a small fake browser.
import fs from "node:fs";
import vm from "node:vm";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ok  ", m); } else { fail++; console.log("  FAIL", m); } };

const src = fs.readFileSync("public/admin/theme.js", "utf8");
function browser({ stored, light = false } = {}) {
  const attrs = {}, style = {}, store = new Map(stored === undefined ? [] : [["telaris-hub-theme", stored]]);
  const listeners = [];
  const win = {
    document: { documentElement: { setAttribute: (k, v) => { attrs[k] = v; }, style: { setProperty: (k, v) => { style[k] = v; }, removeProperty: (k) => { delete style[k]; } } } },
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    matchMedia: () => ({ matches: light, addEventListener: (_, f) => listeners.push(f) }),
  };
  win.window = win;
  vm.runInNewContext(src, win);
  return { win, attrs, style, store, T: win.HubTheme, flip(v) { light = v; win.matchMedia = () => ({ matches: v }); } };
}

console.log("theme engine");
let b = browser();
ok(b.attrs["data-pal"] === "dusk" && b.attrs["data-width"] === "wide" && b.attrs["data-density"] === "cozy", "nothing saved gives the default look");
ok(!("--lime" in b.style), "no accent is set unless the person picks one");

b = browser({ stored: JSON.stringify({ pal: "forest", accent: "#7050D0", width: "contained", density: "compact" }) });
ok(b.attrs["data-pal"] === "forest" && b.attrs["data-width"] === "contained" && b.attrs["data-density"] === "compact", "a saved look is applied on load");
ok(b.style["--lime"] === "#7050d0", "the accent is applied, lower-cased");

for (const bad of [
  JSON.stringify({ pal: "<img src=x>", accent: "red;}body{display:none", width: "huge", density: 9 }),
  "{not json", JSON.stringify(["dusk"]), JSON.stringify({ accent: "#12345" }), JSON.stringify({ accent: "url(javascript:alert(1))" }),
]) {
  b = browser({ stored: bad });
  ok(b.attrs["data-pal"] === "dusk" && b.attrs["data-width"] === "wide" && b.attrs["data-density"] === "cozy" && !("--lime" in b.style), "unusable saved value falls back to defaults: " + bad.slice(0, 30));
}

b = browser();
b.T.set({ pal: "paper", accent: "#13897f" });
ok(JSON.parse(b.store.get("telaris-hub-theme")).pal === "paper" && b.attrs["data-pal"] === "paper", "choices are saved and applied");
b.T.set({ pal: "not-a-palette" });
ok(b.attrs["data-pal"] === "dusk", "an unknown palette is refused");
b.T.reset();
ok(!b.store.has("telaris-hub-theme") && b.attrs["data-pal"] === "dusk" && !("--lime" in b.style), "reset clears the saved look");

b = browser({ stored: JSON.stringify({ pal: "auto" }), light: true });
ok(b.attrs["data-pal"] === "daylight", "match my device picks a light theme on a light device");
b = browser({ stored: JSON.stringify({ pal: "auto" }), light: false });
ok(b.attrs["data-pal"] === "dusk", "match my device picks a dark theme on a dark device");

console.log("button text on the accent is readable");
const lum = (h) => { const c = [1, 3, 5].map((i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, c) => { const [x, y] = [lum(a), lum(c)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const T = browser().T;
for (const [name, hex] of T.ACCENTS) { const f = T.fit(hex); ok(ratio(f.bg, f.fg) >= 4.5, `${name} ${hex} gives button text at least 4.5 to 1 (${f.fg} on ${f.bg})`); }
for (const hex of ["#ffd95c", "#ffffff", "#000000", "#00ff88", "#808080", "#1f86c8"]) { const f = T.fit(hex); ok(ratio(f.bg, f.fg) >= 4.5, `extreme accent ${hex} still gets readable text`); }
let worst = 99, n = 0; for (let r = 0; r < 256; r += 51) for (let g = 0; g < 256; g += 51) for (let bl = 0; bl < 256; bl += 51) { const hex = "#" + [r, g, bl].map((v) => v.toString(16).padStart(2, "0")).join(""), f = T.fit(hex); worst = Math.min(worst, ratio(f.bg, f.fg)); n++; }
ok(worst >= 4.5, `all ${n} colours on a coarse grid end up readable (worst ratio ${worst.toFixed(2)})`);
const keep = T.fit("#4a68d4"); ok(keep.bg === "#4a68d4", "a colour that is already readable is not changed");
b = browser(); b.T.set({ accent: "#1f86c8" }); ok(b.style["--lime"] !== "#1f86c8" && ratio(b.style["--lime"], b.style["--onacc"]) >= 4.5, "the applied accent is the readable version");

console.log("palettes in the stylesheet");
const css = fs.readFileSync("public/admin/style.css", "utf8");
const block = (sel) => { const m = css.match(new RegExp("(?:^|\\n)" + sel.replace(/[.[\]=]/g, "\\$&") + "\\{([^}]*)\\}")); return m ? m[1] : null; };
const vars = (txt) => [...txt.matchAll(/--([\w-]+):/g)].map((m) => m[1]).sort();
const base = vars(block(":root,[data-pal=dusk]") || "");
ok(base.length >= 14, "the default palette defines its colours (" + base.length + " variables)");
for (const p of T.PALETTES) {
  const v = vars(block(p.id === "dusk" ? ":root,[data-pal=dusk]" : `[data-pal=${p.id}]`) || "");
  ok(v.join() === base.join(), `${p.id} defines exactly the same variables as the default`);
  ok(new RegExp(`\\[data-pal=${p.id}\\]\\{color-scheme:${p.dark ? "dark" : "light"}`).test(css) || (p.id === "dusk" && /color-scheme:dark/.test(css)), `${p.id} sets the right browser colour scheme`);
}

console.log("wiring");
const html = fs.readFileSync("public/admin/index.html", "utf8");
ok(/<script src="\/admin\/theme\.js"><\/script>/.test(html.split("</head>")[0]), "theme.js loads in the head, so there is no flash of the wrong colours");
ok(html.indexOf("/admin/theme.js") < html.indexOf("/admin/app.js"), "theme.js loads before the app");
ok(!/<script>[^<]/.test(html), "no inline script is needed (the admin security policy allows only same-origin scripts)");
const hdr = fs.readFileSync("public/_headers", "utf8").split("/admin/*")[1] || "";
ok(/script-src 'self'(;|$)/.test(hdr.split("\n").find((l) => /Content-Security-Policy/.test(l)) || ""), "the admin policy only allows scripts from the same origin");
const app = fs.readFileSync("public/admin/app.js", "utf8");
ok(!/\.dash\{max-width/.test(css) && !/\.pj\{[^}]*max-width/.test(css), "no page is pinned to a narrow column any more");
ok(app.includes("openAppearance") && html.includes('id="appear"'), "the Appearance button is in the header");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
