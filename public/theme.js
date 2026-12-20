/* Theme: follows the device setting until the visitor picks one, then remembers the pick. Loaded in the head so the page never flashes the wrong theme. */
(function () {
  var d = document.documentElement, KEY = "tl-theme";
  var mq = window.matchMedia ? matchMedia("(prefers-color-scheme: dark)") : null;
  function saved() { try { var v = localStorage.getItem(KEY); return v === "light" || v === "dark" ? v : null; } catch (e) { return null; } }
  function apply(t) {
    d.setAttribute("data-theme", t);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", t === "dark" ? "#1A2E68" : "#E3ECFA");
    var b = document.getElementById("tt");
    if (b) {
      var next = t === "dark" ? "light" : "dark";
      b.setAttribute("aria-label", "Switch to " + next + " mode");
      b.setAttribute("title", "Switch to " + next + " mode");
    }
  }
  apply(saved() || (mq && mq.matches ? "dark" : "light"));
  if (mq && mq.addEventListener) mq.addEventListener("change", function (e) { if (!saved()) apply(e.matches ? "dark" : "light"); });
  document.addEventListener("DOMContentLoaded", function () {
    var b = document.getElementById("tt");
    if (!b) return;
    apply(d.getAttribute("data-theme"));
    b.addEventListener("click", function () {
      var t = d.getAttribute("data-theme") === "dark" ? "light" : "dark";
      try { localStorage.setItem(KEY, t); } catch (e) {}
      apply(t);
    });
  });
})();
