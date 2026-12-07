/* event-popup.js — toont op een gewone pagina (niet hive/construct) een klein
 * live-gebeurtenis-popupje uit de hive: korte tekst + personage-sprite. Eén klik
 * brengt je naar The Construct. Tweetalig via SiteLang (i18n.js), en netjes stil
 * als de feed onbereikbaar is.
 *
 * Bron: de publieke rss-edgefunctie in JSON-modus (?format=json). Insluiten met:
 *   <script src="assets/event-popup.js" defer></script>
 */
(function () {
  "use strict";

  var FEED = "https://oblzouaapvdippyhxmpo.supabase.co/functions/v1/rss?format=json&limit=12";
  var DOEL = "construct.html";
  var VERSCHIJN_NA = 900;   // ms voor de popup binnenschuift
  var KIES_UIT = 12;        // kies willekeurig uit de zoveel nieuwste gebeurtenissen

  // Veiligheidsrem: niet op de hive- of construct-pagina (voor het geval het script
  // daar per ongeluk toch wordt ingesloten).
  var pad = (location.pathname || "").toLowerCase();
  if (pad === "/" || /\/(index|construct)\.html$/.test(pad) || pad.endsWith("/construct.html")) return;

  function taal() {
    try { if (window.SiteLang && SiteLang.get) return SiteLang.get(); } catch (e) {}
    return (document.documentElement.getAttribute("data-lang") === "nl") ? "nl" : "en";
  }

  var OORZAAK_EN = { ouderdom: "old age", ziekte: "illness", honger: "hunger", uitputting: "exhaustion", onbekend: "unknown" };

  function teksten(ev, lang) {
    var g = ev.generatie;
    if (ev.kind === "birth") {
      return {
        hoofd: "👶 " + ev.naam + (lang === "nl" ? " is geboren" : " was born"),
        sub: lang === "nl"
          ? ("generatie " + g + " · kind van " + (ev.ouders || "onbekend"))
          : ("generation " + g + " · child of " + (ev.ouders || "unknown")),
      };
    }
    var emoji = ev.oorzaak === "ziekte" ? "🦠" : "🕯️";
    var oorz = lang === "nl" ? (ev.oorzaak || "onbekend") : (OORZAAK_EN[ev.oorzaak] || ev.oorzaak || "unknown");
    return {
      hoofd: emoji + " " + ev.naam + (lang === "nl" ? " is overleden" : " has died"),
      sub: lang === "nl" ? (oorz + " · generatie " + g) : (oorz + " · generation " + g),
    };
  }

  function injectCSS() {
    if (document.getElementById("hev-style")) return;
    var css = [
      "#hive-event-popup{position:fixed;right:18px;bottom:18px;z-index:9998;width:320px;max-width:calc(100vw - 32px);",
      "font-family:'Nunito',system-ui,sans-serif;background:linear-gradient(180deg,#241a10,#1c130b);",
      "border:2px solid #6b4a2b;border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.5);color:#f3e6cf;",
      "cursor:pointer;overflow:hidden;opacity:0;transform:translateY(16px) scale(.98);",
      "transition:opacity .35s ease,transform .35s ease;}",
      "#hive-event-popup.in{opacity:1;transform:none;}",
      "#hive-event-popup .hev-kop{display:flex;align-items:center;gap:.4rem;padding:.55rem .8rem .3rem;",
      "font-size:.62rem;font-weight:900;letter-spacing:.14em;text-transform:uppercase;color:#f6c75a;}",
      "#hive-event-popup .hev-dot{width:8px;height:8px;border-radius:50%;background:#39ff85;box-shadow:0 0 7px #39ff85;}",
      "#hive-event-popup .hev-body{display:flex;gap:.7rem;align-items:center;padding:.1rem .8rem .5rem;}",
      "#hive-event-popup .hev-port{flex:0 0 auto;width:60px;height:60px;border-radius:10px;",
      "background:radial-gradient(60% 55% at 50% 42%,#2b3a46,#0c1116);border:1px solid #4a3a28;",
      "display:flex;align-items:center;justify-content:center;overflow:hidden;}",
      "#hive-event-popup .hev-port img{width:56px;height:56px;object-fit:contain;display:block;}",
      "#hive-event-popup .hev-tekst{min-width:0;flex:1;}",
      "#hive-event-popup .hev-hoofd{font-weight:900;font-size:.95rem;color:#ffe6a8;line-height:1.2;",
      "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      "#hive-event-popup .hev-sub{font-size:.78rem;color:#cbb189;margin-top:.1rem;",
      "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      "#hive-event-popup .hev-cta{font-size:.74rem;font-weight:800;color:#a3ffce;margin-top:.25rem;}",
      "#hive-event-popup .hev-x{position:absolute;top:5px;right:7px;width:22px;height:22px;border:0;",
      "background:transparent;color:#9c8560;font-size:1.05rem;line-height:1;cursor:pointer;border-radius:6px;}",
      "#hive-event-popup .hev-x:hover{color:#ffe6a8;background:rgba(255,255,255,.06);}",
      "@media (max-width:520px){#hive-event-popup{right:12px;left:12px;bottom:12px;width:auto;}}",
      "@media (prefers-reduced-motion:reduce){#hive-event-popup{transition:opacity .2s ease;transform:none;}}",
    ].join("");
    var st = document.createElement("style");
    st.id = "hev-style";
    st.appendChild(document.createTextNode(css));
    document.head.appendChild(st);
  }

  function toon(ev) {
    injectCSS();
    var lang = taal();
    var t = teksten(ev, lang);

    var box = document.createElement("div");
    box.id = "hive-event-popup";
    box.setAttribute("role", "link");
    box.setAttribute("tabindex", "0");
    box.setAttribute("aria-label", (lang === "nl" ? "Bekijk live in The Construct: " : "Watch live in The Construct: ") + t.hoofd);

    var sluitLabel = lang === "nl" ? "Sluiten" : "Close";
    var cta = lang === "nl" ? "Bekijk live in The Construct →" : "Watch live in The Construct →";

    box.innerHTML =
      '<button class="hev-x" type="button" aria-label="' + sluitLabel + '">×</button>' +
      '<div class="hev-kop"><span class="hev-dot"></span><span class="hev-label">THE CONSTRUCT · LIVE</span></div>' +
      '<div class="hev-body">' +
        '<div class="hev-port"><img alt="" src="' + ev.img + '" /></div>' +
        '<div class="hev-tekst">' +
          '<div class="hev-hoofd"></div>' +
          '<div class="hev-sub"></div>' +
          '<div class="hev-cta"></div>' +
        '</div>' +
      '</div>';

    box.querySelector(".hev-hoofd").textContent = t.hoofd;
    box.querySelector(".hev-sub").textContent = t.sub;
    box.querySelector(".hev-cta").textContent = cta;

    var img = box.querySelector(".hev-port img");
    img.addEventListener("error", function () { var p = box.querySelector(".hev-port"); if (p) p.style.display = "none"; });

    function ga() { location.href = DOEL; }
    function sluit(e) { if (e) { e.stopPropagation(); } box.classList.remove("in"); setTimeout(function () { box.remove(); }, 350); }

    box.addEventListener("click", ga);
    box.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ga(); }
      else if (e.key === "Escape") { sluit(); }
    });
    box.querySelector(".hev-x").addEventListener("click", sluit);

    // Tekst meewisselen als de bezoeker de taal omzet terwijl de popup open is.
    try {
      if (window.SiteLang && SiteLang.onChange) {
        SiteLang.onChange(function (l) {
          var tt = teksten(ev, l);
          var h = box.querySelector(".hev-hoofd"), s = box.querySelector(".hev-sub"), c = box.querySelector(".hev-cta");
          if (h) h.textContent = tt.hoofd;
          if (s) s.textContent = tt.sub;
          if (c) c.textContent = (l === "nl" ? "Bekijk live in The Construct →" : "Watch live in The Construct →");
        });
      }
    } catch (e) {}

    document.body.appendChild(box);
    requestAnimationFrame(function () { setTimeout(function () { box.classList.add("in"); }, VERSCHIJN_NA); });
  }

  function start() {
    fetch(FEED, { headers: { accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        var items = d && Array.isArray(d.items) ? d.items : [];
        if (!items.length) return;
        var n = Math.min(KIES_UIT, items.length);
        var ev = items[Math.floor(Math.random() * n)];
        if (ev && ev.naam) toon(ev);
      })
      .catch(function () { /* feed onbereikbaar → stil */ });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
