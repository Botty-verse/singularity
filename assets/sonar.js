/*
 * sonar.js — data-over-geluid voor The Construct (computer ↔ computer).
 *
 * Zendt tekst (of een korte hive-ping) als hoorbare tonen uit via de speakers en
 * luistert via de microfoon om binnenkomende berichten te decoderen. Gebruikt
 * ggwave (WASM, data-over-sound) dat als los <script> geladen wordt en de global
 * `ggwave_factory` levert. Alles clientside; geen server.
 *
 * Twee computers: op de één "Luister" aanzetten, op de ander "Zend" — het bericht
 * reist door de lucht. Werkt het best dicht bij elkaar en met wat volume.
 *
 * Verwacht deze elementen in de pagina:
 *   #sonar-tekst #sonar-zend #sonar-ping #sonar-luister #sonar-status #sonar-log
 */
(function () {
  "use strict";

  var FEED_JSON = "https://oblzouaapvdippyhxmpo.supabase.co/functions/v1/rss?format=json&limit=1";
  var MAX_LEN = 140;   // kort houden = betrouwbaarder over de lucht

  function nl() {
    try { if (window.SiteLang && SiteLang.get) return SiteLang.get() === "nl"; } catch (_) {}
    return (document.documentElement.getAttribute("data-lang") === "nl");
  }
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

  var el = {};
  ["tekst", "zend", "ping", "luister", "status", "log", "meter"].forEach(function (k) {
    el[k] = document.getElementById("sonar-" + k);
  });
  if (!el.zend) return;   // paneel niet aanwezig

  function status(t) { if (el.status) el.status.textContent = t; }
  function rust() { status(luisterActief ? (nl() ? "luistert…" : "listening…") : (nl() ? "klaar" : "ready")); }
  function log(richting, tekst) {
    if (!el.log) return;
    var row = document.createElement("div");
    row.className = "sonar-rij " + (richting === "uit" ? "uit" : "in");
    var pijl = richting === "uit" ? "➡️" : "⬅️";
    row.innerHTML = '<span class="sonar-pijl">' + pijl + '</span><span class="sonar-msg">' + esc(tekst) +
      '</span><span class="sonar-tijd">' + new Date().toLocaleTimeString() + "</span>";
    el.log.prepend(row);
    while (el.log.children.length > 40) el.log.removeChild(el.log.lastChild);
  }

  // ── Geluidsmeter: zichtbaar bewijs dat er audio stroomt (uit bij zenden, in bij luisteren) ──
  var analyser = null, meterData = null, meterRaf = 0;
  function startMeter() {
    if (!analyser || meterRaf) return;
    if (!meterData) meterData = new Uint8Array(analyser.fftSize);
    var loop = function () {
      analyser.getByteTimeDomainData(meterData);
      var peak = 0;
      for (var i = 0; i < meterData.length; i++) { var v = Math.abs(meterData[i] - 128); if (v > peak) peak = v; }
      var pct = Math.min(100, Math.round((peak / 128) * 160));
      if (el.meter) el.meter.style.width = pct + "%";
      if (zendBezig || luisterActief) { meterRaf = requestAnimationFrame(loop); }
      else { meterRaf = 0; if (el.meter) el.meter.style.width = "0%"; }
    };
    meterRaf = requestAnimationFrame(loop);
  }

  // ── ggwave + audiocontext (lui geïnitialiseerd binnen een gebruikersgebaar) ──
  var ctx = null, gg = null, instance = null, ggBezig = false, ggWacht = [];
  function convert(src, Type) {
    var buf = new ArrayBuffer(src.byteLength);
    new src.constructor(buf).set(src);
    return new Type(buf);
  }
  function ensure() {
    return new Promise(function (resolve, reject) {
      try {
        if (instance) return resolve();
        if (typeof ggwave_factory !== "function") return reject(new Error(nl() ? "geluid-lib niet geladen" : "sound lib not loaded"));
        if (!ctx) {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return reject(new Error("Web Audio?"));
          ctx = new AC();
        }
        if (!analyser) { analyser = ctx.createAnalyser(); analyser.fftSize = 512; }
        if (ctx.state === "suspended") ctx.resume();
        ggWacht.push({ resolve: resolve, reject: reject });
        if (ggBezig) return;
        ggBezig = true;
        ggwave_factory().then(function (obj) {
          gg = obj;
          var p = gg.getDefaultParameters();
          p.sampleRateInp = ctx.sampleRate;
          p.sampleRateOut = ctx.sampleRate;
          instance = gg.init(p);
          ggBezig = false;
          ggWacht.forEach(function (w) { w.resolve(); }); ggWacht = [];
        }).catch(function (e) {
          ggBezig = false;
          ggWacht.forEach(function (w) { w.reject(e); }); ggWacht = [];
        });
      } catch (e) { reject(e); }
    });
  }

  // ggwave.encode-signatuur verschilt per build: sommige verwachten (instance, text, …),
  // andere (text, …). Eerste keer detecteren en onthouden.
  var _enc = null;
  function encodeSafe(text, proto, vol) {
    if (_enc === "inst") return gg.encode(instance, text, proto, vol);
    if (_enc === "plain") return gg.encode(text, proto, vol);
    try { var w = gg.encode(instance, text, proto, vol); _enc = "inst"; return w; }
    catch (_) { var w2 = gg.encode(text, proto, vol); _enc = "plain"; return w2; }
  }

  // ── Zenden ──────────────────────────────────────────────────────────────────
  var zendBezig = false;
  function zend(tekst) {
    tekst = String(tekst || "").trim();
    if (!tekst) return;
    if (tekst.length > MAX_LEN) tekst = tekst.slice(0, MAX_LEN);
    ensure().then(function () {
      if (zendBezig) return;
      zendBezig = true;
      status(nl() ? "zendt…" : "transmitting…");
      var waveform = encodeSafe(tekst, gg.ProtocolId.GGWAVE_PROTOCOL_AUDIBLE_FAST, 15);
      var buf = convert(waveform, Float32Array);
      var audioBuf = ctx.createBuffer(1, buf.length, ctx.sampleRate);
      audioBuf.getChannelData(0).set(buf);
      var src = ctx.createBufferSource();
      src.buffer = audioBuf;
      src.connect(analyser); analyser.connect(ctx.destination);   // via meter → speakers
      src.onended = function () { zendBezig = false; rust(); };
      src.start(0);
      startMeter();
      log("uit", tekst);
    }).catch(function (e) { zendBezig = false; status((nl() ? "fout: " : "error: ") + e.message); });
  }

  // ── Luisteren ───────────────────────────────────────────────────────────────
  var luisterActief = false, stream = null, srcNode = null, proc = null;
  function startLuisteren() {
    ensure().then(function () {
      return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    }).then(function (s) {
      stream = s;
      srcNode = ctx.createMediaStreamSource(stream);
      proc = ctx.createScriptProcessor(8192, 1, 1);
      proc.onaudioprocess = function (e) {
        if (!instance) return;
        var samples = e.inputBuffer.getChannelData(0);
        var res = gg.decode(instance, convert(new Float32Array(samples), Int8Array));
        if (res && res.length > 0) {
          try { log("in", new TextDecoder("utf-8").decode(res)); } catch (_) {}
        }
      };
      srcNode.connect(proc);
      proc.connect(ctx.destination);   // nodig om de processor te laten draaien
      srcNode.connect(analyser);       // tap voor de meter (niet naar speakers → geen feedback)
      luisterActief = true;
      startMeter();
      if (el.luister) { el.luister.classList.add("aan"); el.luister.textContent = nl() ? "⏹ Stop luisteren" : "⏹ Stop listening"; }
      status(nl() ? "luistert…" : "listening…");
    }).catch(function (e) { status((nl() ? "microfoon: " : "mic: ") + e.message); });
  }
  function stopLuisteren() {
    luisterActief = false;
    try { if (proc) { proc.disconnect(); proc.onaudioprocess = null; } } catch (_) {}
    try { if (srcNode) srcNode.disconnect(); } catch (_) {}
    try { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); } catch (_) {}
    proc = srcNode = stream = null;
    if (el.luister) { el.luister.classList.remove("aan"); el.luister.textContent = nl() ? "🎧 Luister" : "🎧 Listen"; }
    status(nl() ? "klaar" : "ready");
  }

  // ── Hive-ping: korte momentopname van de hive als geluid ──────────────────────
  function hivePing() {
    status(nl() ? "hive-ping ophalen…" : "fetching hive ping…");
    fetch(FEED_JSON).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      var it = d && d.items && d.items[0];
      if (it) {
        var wat = it.kind === "birth" ? (nl() ? "geboren" : "born") : (nl() ? "overleden" : "died");
        zend("The Construct · gen " + (it.generatie != null ? it.generatie : "?") + " · " + it.naam + " " + wat);
      } else { zend("The Construct · ping"); }
    }).catch(function () { zend("The Construct · ping"); });
  }

  // ── Bediening ─────────────────────────────────────────────────────────────────
  el.zend.addEventListener("click", function () { zend(el.tekst ? el.tekst.value : ""); });
  if (el.tekst) el.tekst.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); zend(el.tekst.value); } });
  if (el.ping) el.ping.addEventListener("click", hivePing);
  if (el.luister) el.luister.addEventListener("click", function () { luisterActief ? stopLuisteren() : startLuisteren(); });

  status(nl() ? "klaar" : "ready");
})();
