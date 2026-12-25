// Hub appearance: palette, accent colour, page width and spacing.
// Saved in this browser only. Loaded in <head> so the right colours are there before the first paint.
(function () {
  var KEY = "telaris-hub-theme";
  var PALETTES = [
    { id: "dusk", name: "Dusk", dark: true },
    { id: "graphite", name: "Graphite", dark: true },
    { id: "forest", name: "Forest", dark: true },
    { id: "daylight", name: "Daylight", dark: false },
    { id: "paper", name: "Paper", dark: false },
  ];
  var ACCENTS = [
    ["Blue", "#4a68d4"], ["Sky", "#1f86c8"], ["Teal", "#13897f"], ["Green", "#2d8a62"],
    ["Violet", "#7050d0"], ["Rose", "#c93f68"], ["Amber", "#b87a0c"], ["Slate", "#566480"],
  ];
  var WIDTHS = [["contained", "Contained"], ["wide", "Wide"], ["full", "Edge to edge"]];
  var DENSITIES = [["cozy", "Comfortable"], ["compact", "Compact"]];
  var DEFAULTS = { pal: "dusk", accent: "", width: "wide", density: "cozy" };

  var ids = PALETTES.map(function (p) { return p.id; }).concat(["auto"]);
  var inList = function (list, v) { return list.some(function (x) { return (Array.isArray(x) ? x[0] : x) === v; }); };

  function clean(o) {
    o = o && typeof o === "object" ? o : {};
    return {
      pal: ids.indexOf(o.pal) >= 0 ? o.pal : DEFAULTS.pal,
      accent: typeof o.accent === "string" && /^#[0-9a-f]{6}$/i.test(o.accent) ? o.accent.toLowerCase() : "",
      width: inList(WIDTHS, o.width) ? o.width : DEFAULTS.width,
      density: inList(DENSITIES, o.density) ? o.density : DEFAULTS.density,
    };
  }

  function load() {
    try { return clean(JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) { return clean({}); }
  }

  // Text colour that is readable on top of the accent (WCAG contrast against white or near-black).
  function lum(hex) {
    var c = [1, 3, 5].map(function (i) {
      var v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  var contrast = function (a, b) { var x = Math.max(a, b), y = Math.min(a, b); return (x + 0.05) / (y + 0.05); };
  function onAccent(hex) {
    var l = lum(hex);
    return contrast(1, l) >= contrast(l, lum("#111827")) ? "#ffffff" : "#111827";
  }
  // The accent colour and the text on it. If no text colour reaches 4.5 to 1 on the chosen colour,
  // the colour is darkened a little, step by step, so buttons stay readable.
  function fit(hex) {
    var rgb = [1, 3, 5].map(function (i) { return parseInt(hex.slice(i, i + 2), 16); });
    for (var k = 0; k <= 25; k++) {
      var f = 1 - k * 0.04;
      var c = "#" + rgb.map(function (v) { var n = Math.round(v * f).toString(16); return n.length < 2 ? "0" + n : n; }).join("");
      var fg = onAccent(c);
      if (contrast(lum(fg), lum(c)) >= 4.5) return { bg: c, fg: fg };
    }
    return { bg: "#000000", fg: "#ffffff" };
  }

  var mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;
  function resolve(pal) { return pal === "auto" ? (mq && mq.matches ? "daylight" : "dusk") : pal; }

  function apply(s) {
    s = clean(s);
    var el = document.documentElement;
    el.setAttribute("data-pal", resolve(s.pal));
    el.setAttribute("data-width", s.width);
    el.setAttribute("data-density", s.density);
    if (s.accent) { var a = fit(s.accent); el.style.setProperty("--lime", a.bg); el.style.setProperty("--onacc", a.fg); }
    else { el.style.removeProperty("--lime"); el.style.removeProperty("--onacc"); }
    return s;
  }

  var state = apply(load());
  if (mq && mq.addEventListener) mq.addEventListener("change", function () { if (state.pal === "auto") apply(state); });

  window.HubTheme = {
    PALETTES: PALETTES, ACCENTS: ACCENTS, WIDTHS: WIDTHS, DENSITIES: DENSITIES,
    onAccent: onAccent, fit: fit, clean: clean,
    get: function () { return state; },
    set: function (patch) {
      state = apply(Object.assign({}, state, patch));
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* private mode: still applies for this visit */ }
      return state;
    },
    reset: function () {
      state = apply(DEFAULTS);
      try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
      return state;
    },
  };
})();
