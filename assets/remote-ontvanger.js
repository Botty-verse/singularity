/*
 * remote-ontvanger.js — de Construct luistert naar de geluids-afstandsbediening.
 * ------------------------------------------------------------------
 * Zet de microfoon aan, decodeert commando's van /remote/ (via RemoteGeluid) en voert
 * ze uit via window.ConstructAPI — precies dezelfde acties als de knoppen op het scherm.
 * Na elke uitvoering: een groot bericht in beeld + hetzelfde melodietje als de knop,
 * zodat iedereen in de ruimte hoort én ziet dat het commando is aangekomen.
 *
 * Bediening:
 *   - knop #remote-aan (in het geluid-paneel) zet de ontvanger aan/uit;
 *   - #remote-qr toont een QR-code naar de remote;
 *   - construct.html?remote = kiosk-modus voor een groot scherm: één tik start de
 *     ontvanger, daarna blijft rechtsonder een QR-kaartje staan voor bezoekers.
 */
(function () {
  "use strict";
  var RG = window.RemoteGeluid;
  if (!RG) return;
  var REMOTE_URL = "https://hive.ramonmoorlag.nl/remote/";

  // Koppelcode van dít scherm (blijft bewaard): telefoons die via de QR binnenkomen of
  // "Verbind" drukken sturen hem mee, zodat twee Constructs in één ruimte niet allebei reageren.
  var KAMER = "";
  try { KAMER = RG.schoonKamer(localStorage.getItem("remote-kamer")); } catch (_) {}
  if (!KAMER) { KAMER = RG.nieuweKamer(); try { localStorage.setItem("remote-kamer", KAMER); } catch (_) {} }
  var KOPPEL_URL = REMOTE_URL + "?k=" + KAMER;

  function nl() { try { return window.SiteLang && SiteLang.get() === "nl"; } catch (_) { return false; } }
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

  // ── stijl (zelf-bevattend) ──────────────────────────────────────────────────
  var css = [
    "#remote-toast{position:fixed;left:50%;top:18px;transform:translate(-50%,-140%);z-index:10001;",
    "font-family:'Nunito',sans-serif;font-weight:900;font-size:clamp(1.1rem,2.6vw,2rem);color:#ffe6a8;",
    "background:linear-gradient(180deg,#241a10,#1c130b);border:3px solid #f6c75a;border-radius:18px;",
    "padding:.7rem 1.3rem;box-shadow:0 14px 40px rgba(0,0,0,.55);transition:transform .35s cubic-bezier(.2,1.3,.4,1);",
    "max-width:92vw;text-align:center;pointer-events:none;}",
    "#remote-toast.zicht{transform:translate(-50%,0);}",
    "#remote-toast.nee{border-color:#ff9db0;}",
    "#remote-toast small{display:block;font-size:.55em;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#a3ffce;}",
    "#remote-pil{position:fixed;left:14px;top:14px;z-index:10000;display:flex;align-items:center;gap:.45rem;",
    "font-family:'Nunito',sans-serif;font-weight:800;font-size:.8rem;color:#a3ffce;background:rgba(13,9,4,.85);",
    "border:1px solid #2e8f63;border-radius:999px;padding:.35rem .7rem;}",
    "#remote-pil .m{width:46px;height:6px;border-radius:999px;background:#0d0904;overflow:hidden;}",
    "#remote-pil .m i{display:block;height:100%;width:0;background:linear-gradient(90deg,#39ff85,#f6c75a);}",
    "#remote-pil .d{width:8px;height:8px;border-radius:50%;background:#39ff85;box-shadow:0 0 8px #39ff85;}",
    ".remote-qr-box{background:#fff;border-radius:12px;padding:8px;line-height:0;display:inline-block;}",
    ".remote-qr-box svg{width:100%;height:auto;display:block;}",
    "#remote-hoek{position:fixed;right:16px;bottom:16px;z-index:9999;width:150px;text-align:center;",
    "font-family:'Nunito',sans-serif;background:linear-gradient(180deg,#241a10,#1c130b);border:2px solid #6b4a2b;",
    "border-radius:16px;padding:.6rem;color:#ffe6a8;font-weight:900;font-size:.82rem;box-shadow:0 10px 30px rgba(0,0,0,.5);}",
    "#remote-hoek .remote-qr-box{width:124px;margin:.35rem 0 .2rem;}",
    "#remote-hoek small{display:block;color:#9c8560;font-weight:700;font-size:.62rem;word-break:break-all;}",
    "#remote-kiosk{position:fixed;inset:0;z-index:10002;background:rgba(8,5,2,.86);display:flex;align-items:center;",
    "justify-content:center;cursor:pointer;font-family:'Nunito',sans-serif;padding:1rem;}",
    "#remote-kiosk .kaart{background:linear-gradient(180deg,#241a10,#1c130b);border:3px solid #f6c75a;border-radius:24px;",
    "padding:1.6rem 2rem;text-align:center;max-width:560px;color:#f3e6cf;}",
    "#remote-kiosk h2{font-size:clamp(1.4rem,3.5vw,2.2rem);font-weight:900;color:#ffe6a8;margin-bottom:.3rem;}",
    "#remote-kiosk p{color:#cbb189;margin:.3rem 0;}",
    "#remote-kiosk .remote-qr-box{width:min(260px,60vw);margin:.8rem 0;}",
    "#remote-kiosk .start{display:inline-block;margin-top:.6rem;background:linear-gradient(135deg,#f6c75a,#ffe6a8);",
    "color:#1a1206;font-weight:900;border-radius:12px;padding:.7rem 1.4rem;font-size:1.1rem;}",
    "#remote-aan.aan{background:#39ff85!important;color:#07240f!important;border-color:#2fe074!important;}",
    ".remote-kamer{display:inline-block;font-family:ui-monospace,monospace;font-weight:900;letter-spacing:.18em;",
    "background:#0d0904;color:#f6c75a;border:1px solid #6b4a2b;border-radius:8px;padding:.05rem .4rem;}",
    "#remote-hoek .remote-kamer{font-size:1.15rem;margin-top:.25rem;}",
    "#remote-kiosk .remote-kamer{font-size:1.6rem;}"
  ].join("");
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  // ── QR ────────────────────────────────────────────────────────────────────
  function qrSvg() {
    if (typeof window.qrcode !== "function") return "";
    try { var q = window.qrcode(0, "M"); q.addData(KOPPEL_URL); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
    catch (_) { return ""; }
  }
  function vulQr(el) { if (el) el.innerHTML = '<span class="remote-qr-box">' + qrSvg() + "</span>"; }
  vulQr(document.getElementById("remote-qr"));
  var kamerEl = document.getElementById("remote-kamer");
  if (kamerEl) kamerEl.innerHTML = '<span class="remote-kamer">' + KAMER + "</span>";

  // ── toast + statuspil ─────────────────────────────────────────────────────
  var toast = document.createElement("div"); toast.id = "remote-toast"; document.body.appendChild(toast);
  var toastT = null;
  function toon(html, ok) {
    toast.innerHTML = html;
    toast.className = "zicht" + (ok ? "" : " nee");
    clearTimeout(toastT);
    toastT = setTimeout(function () { toast.className = ok ? "" : "nee"; }, 3200);
  }
  var pil = document.createElement("div"); pil.id = "remote-pil"; pil.hidden = true;
  pil.innerHTML = '<span class="d"></span><span class="t"></span><span class="m"><i></i></span>';
  document.body.appendChild(pil);
  function pilTekst() { pil.querySelector(".t").textContent = (nl() ? "📱 remote luistert · code " : "📱 remote listening · code ") + KAMER; }

  // ── commando uitvoeren ────────────────────────────────────────────────────
  // Antwoord terug naar de telefoon (ack / info / lijst), met hetzelfde id en onze kamer.
  // Na elkaar (nooit twee chirps tegelijk) en pas na een korte pauze, zodat de telefoon
  // zijn microfoon open heeft.
  var antwoordRij = Promise.resolve();
  function antwoord(actie, arg, id) {
    if (!id) return;
    antwoordRij = antwoordRij.then(function () {
      return new Promise(function (r) { setTimeout(r, 650); });
    }).then(function () {
      return RG.zend(actie, arg, { id: id, kamer: KAMER, toon: false });
    }).catch(function (e) { console.warn("remote-antwoord:", e); });
  }
  function bevestig(c, ok) {
    var d = RG.CMDS[c.actie]; if (d) antwoord("ack", d.c + (ok ? "1" : "0"), c.id);
  }

  function voerUit(c) {
    // antwoorden (ook onze eigen echo) negeren
    if (c.actie === "ack" || c.actie === "info" || c.actie === "lijst") return;
    if (c.kamer && c.kamer !== KAMER) return;   // gekoppeld aan een ander scherm
    var API = window.ConstructAPI; if (!API) return;
    if (c.actie === "hallo") {
      toon("<small>" + (nl() ? "📱 via geluid" : "📱 via sound") + "</small>📡 " + (nl() ? "Telefoon verbonden · code " : "Phone connected · code ") + KAMER, true);
      antwoord("lijst", API.lijst(), c.id);
      return;
    }
    var d = RG.CMDS[c.actie] || {};
    var label = (nl() ? d.nl : d.en) || c.actie;
    var ok = false, extra = "";
    switch (c.actie) {
      case "sel":      ok = API.selecteer(c.arg); extra = c.arg; break;
      case "aai": case "voer": case "medicijn":
                       ok = API.interactie(c.arg, c.actie); extra = c.arg; break;
      case "woord":    ok = API.woord(c.arg); extra = "“" + c.arg + "”"; break;
      case "broed":    ok = API.broed(); break;
      case "stem":     var aan = API.stem(); ok = aan !== null; extra = aan ? (nl() ? "aan" : "on") : (nl() ? "uit" : "off"); break;
    }
    if (ok) {
      try { RG.speelToon(c.actie, { volume: 0.16 }); } catch (_) {}
      toon("<small>" + (nl() ? "📱 via geluid" : "📱 via sound") + "</small>" + (d.em || "") + " " + esc(label) + (extra ? " → " + esc(extra) : ""), true);
    } else {
      var waarom = (c.actie === "broed") ? (nl() ? "nog geen rijp ei" : "no ripe egg yet")
        : (c.arg ? esc(c.arg) + (nl() ? " is er niet (meer)" : " isn’t here (anymore)") : (nl() ? "lukte niet" : "didn’t work"));
      toon("<small>" + (nl() ? "📱 via geluid" : "📱 via sound") + "</small>" + (d.em || "") + " " + waarom, false);
    }
    if (c.actie === "sel" && ok && API.info) antwoord("info", API.info(c.arg), c.id);
    else bevestig(c, !!ok);
  }

  // ── ontvanger aan/uit ─────────────────────────────────────────────────────
  var knop = document.getElementById("remote-aan");
  var stopper = null, raf = 0;
  function zetKnop() {
    if (!knop) return;
    knop.classList.toggle("aan", !!stopper);
    knop.textContent = stopper ? (nl() ? "📡 Ontvanger uit" : "📡 Receiver off") : (nl() ? "📡 Ontvanger aan" : "📡 Receiver on");
  }
  function meter() {
    if (!stopper) return;
    var i = pil.querySelector(".m i");
    if (i && stopper.niveau) i.style.width = Math.round(stopper.niveau() * 100) + "%";
    raf = requestAnimationFrame(meter);
  }
  function start() {
    if (stopper) return Promise.resolve();
    try { RG.audioCtx(); } catch (_) {}   // binnen het klik-gebaar
    return RG.luister(voerUit).then(function (h) {
      stopper = h; pil.hidden = false; pilTekst(); zetKnop(); meter();
      toon("<small>" + (nl() ? "afstandsbediening" : "remote control") + "</small>" + (nl() ? "📡 Ik luister — pak je telefoon!" : "📡 Listening — grab your phone!"), true);
    }).catch(function (e) {
      console.error("remote-ontvanger:", e);
      toon((nl() ? "🎙️ Microfoon niet beschikbaar: " : "🎙️ Microphone unavailable: ") + esc(e.message || e), false);
    });
  }
  function stop() {
    if (stopper) { stopper(); stopper = null; }
    cancelAnimationFrame(raf); pil.hidden = true; zetKnop();
  }
  if (knop) { knop.addEventListener("click", function () { stopper ? stop() : start(); }); zetKnop(); }
  if (window.SiteLang && SiteLang.onChange) SiteLang.onChange(function () { zetKnop(); pilTekst(); });

  // ── kiosk-modus: construct.html?remote ─────────────────────────────────────
  if (/[?&]remote\b/.test(location.search)) {
    var hoek = document.createElement("div"); hoek.id = "remote-hoek";
    hoek.innerHTML = (nl() ? "📱 Bedien mij!" : "📱 Control me!") + '<div class="q"></div><small>' + REMOTE_URL.replace("https://", "") + "</small>"
      + '<div><span class="remote-kamer">' + KAMER + "</span></div>";
    document.body.appendChild(hoek); vulQr(hoek.querySelector(".q"));

    var ov = document.createElement("div"); ov.id = "remote-kiosk";
    ov.innerHTML = '<div class="kaart"><h2>' + (nl() ? "📱 Bedien The Construct met je telefoon" : "📱 Control The Construct with your phone") + "</h2>"
      + "<p>" + (nl() ? "Scan de code, kies een Botty en druk op een knop — je telefoon praat via geluid met dit scherm."
                      : "Scan the code, pick a Botty and press a button — your phone talks to this screen through sound.") + "</p>"
      + '<div class="q"></div><p>' + (nl() ? "Koppelcode: " : "Pairing code: ") + '<span class="remote-kamer">' + KAMER + "</span></p>"
      + '<div><span class="start">' + (nl() ? "▶ Tik om de ontvanger te starten" : "▶ Tap to start the receiver") + "</span></div></div>";
    document.body.appendChild(ov); vulQr(ov.querySelector(".q"));
    ov.addEventListener("click", function () { start().then(function () { if (stopper) ov.remove(); }); });
  }

  window.RemoteOntvanger = { start: start, stop: stop, voerUit: voerUit, kamer: KAMER };
})();
