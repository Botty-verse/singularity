/*
 * remote-geluid.js — de "geluidscodes" van de Construct-afstandsbediening.
 * ------------------------------------------------------------------
 * Eén module, gedeeld door zender (telefoon, /remote/) en ontvanger (construct.html),
 * zodat beide kanten exact dezelfde taal spreken.
 *
 * Elke knop klinkt in twee lagen:
 *   1. een MOTIEFJE (earcon): een kort, herkenbaar muziekje per knop, zodat mensen
 *      in de ruimte horen wát er gebeurt (aai = warm oplopend, medicijn = belletje…).
 *      De telefoon speelt het vóór de data; de Construct speelt het terug als
 *      bevestiging zodra het commando is uitgevoerd.
 *   2. een DATACHIRP: het eigenlijke commando, als ggwave-geluid (data-over-sound,
 *      met foutcorrectie). Compact formaat:  B1|<code>|<argument>[|<id>[|<kamer>]]
 *         B1|a|Zap  → aai Zap        B1|w|hallo → roep "hallo"
 *      "B1" = protocolversie; alles wat daar niet mee begint wordt genegeerd
 *      (zo botst het niet met gewone sonar-berichten).
 *
 * Vereist ggwave.js (global ggwave_factory) vóór dit script.
 */
(function (global) {
  "use strict";

  var PREFIX = "B1";

  // toon: [vorm, frequentie(Hz), duur(s)] — vorm null = rust. "bel" = sinus + boventoon.
  var CMDS = {
    sel:      { c: "s", em: "👉", nl: "Toon op scherm", en: "Show on screen",
                toon: [["triangle", 1568, .05], ["triangle", 2093, .08]] },
    aai:      { c: "a", em: "🖐", nl: "Aai",           en: "Stroke",
                toon: [["sine", 523, .09], ["sine", 659, .09], ["sine", 784, .16]] },
    voer:     { c: "v", em: "🍎", nl: "Voer",          en: "Feed",
                toon: [["triangle", 392, .06], [null, 0, .03], ["triangle", 523, .06], [null, 0, .03], ["triangle", 659, .1]] },
    medicijn: { c: "m", em: "💊", nl: "Medicijn",      en: "Medicine",
                toon: [["bel", 1319, .55]] },
    woord:    { c: "w", em: "🗣️", nl: "Roep woord",    en: "Call word",
                toon: [["square", 440, .06], ["square", 554, .06], ["square", 440, .09]] },
    broed:    { c: "e", em: "🥚", nl: "Broed uit",     en: "Hatch",
                toon: [["sine", 262, .07], ["sine", 1047, .18]] },
    stem:     { c: "g", em: "🔊", nl: "Stemmen aan/uit", en: "Voices on/off",
                toon: [["square", 880, .05], [null, 0, .03], ["square", 660, .07]] },
    // Bevestiging terug (scherm → telefoon): arg = <code van het commando><1|0>
    ack:      { c: "k", em: "✅", nl: "Bevestiging (scherm → telefoon)", en: "Confirmation (screen → phone)",
                toon: [["sine", 1175, .07], ["sine", 1568, .14]] },
    // Verbinden: telefoon vraagt "wie ben jij?", scherm antwoordt met lijst (rijp/totaal eieren;namen, * = ziek)
    hallo:    { c: "h", em: "📡", nl: "Verbind met scherm", en: "Connect to screen",
                toon: [["triangle", 784, .06], ["triangle", 1175, .06], ["triangle", 1568, .1]] },
    lijst:    { c: "l", em: "📋", nl: "Botty-lijst (scherm → telefoon)", en: "Botty list (screen → phone)", max: 130,
                toon: [["sine", 1568, .06], ["sine", 1175, .06], ["sine", 1568, .12]] },
    // Status van één Botty (antwoord op "Toon op scherm"): naam;stage;sekse;ziek;energie,data,fit,geluk;doel
    info:     { c: "i", em: "📊", nl: "Botty-status (scherm → telefoon)", en: "Botty status (screen → phone)", max: 70,
                toon: [["sine", 1319, .07], ["sine", 1760, .12]] }
  };
  var PER_CODE = {};
  Object.keys(CMDS).forEach(function (k) { PER_CODE[CMDS[k].c] = k; });

  // Volledig formaat: B1|<code>|<arg>|<id>|<kamer>
  //   id    = 2 hex, koppelt een commando aan zijn antwoord (B1|a|Spark|3c → B1|k|a1|3c)
  //   kamer = 2 tekens, de koppelcode van één scherm (B1|a|Spark|3c|7Q); zonder kamer
  //           luistert elk scherm, met kamer alleen het scherm met die code.
  var KAMER_TEKENS = "ACDEFHJKMNPRTUVWXY34679";
  function schoonKamer(k) {
    k = String(k || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 2);
    return k.length === 2 ? k : "";
  }
  function nieuweKamer() {
    var t = ""; for (var i = 0; i < 2; i++) t += KAMER_TEKENS.charAt(Math.floor(Math.random() * KAMER_TEKENS.length));
    return t;
  }
  function encode(actie, arg, id, kamer) {
    var d = CMDS[actie];
    if (!d) throw new Error("onbekend commando: " + actie);
    var t = PREFIX + "|" + d.c + "|" + String(arg == null ? "" : arg).replace(/\|/g, "").trim().slice(0, d.max || 24);
    id = String(id || "").replace(/[^0-9a-f]/gi, "").slice(0, 4);
    kamer = schoonKamer(kamer);
    if (id || kamer) t += "|" + id;
    if (kamer) t += "|" + kamer;
    return t;
  }
  function nieuwId() { return ("0" + Math.floor(Math.random() * 256).toString(16)).slice(-2); }
  function parse(tekst) {
    var p = String(tekst || "").trim().split("|");
    if (p.length < 2 || p[0] !== PREFIX) return null;
    var actie = PER_CODE[p[1]];
    if (!actie) return null;
    return { actie: actie, arg: (p[2] || "").trim(), id: (p[3] || "").trim() || null, kamer: schoonKamer(p[4]) || null };
  }

  // ── Audio ──────────────────────────────────────────────────────────────────
  var ctx = null;
  function audioCtx() {
    if (!ctx) {
      var AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) throw new Error("Web Audio niet beschikbaar");
      ctx = new AC();
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  // Speelt het motiefje van een commando; geeft de duur (s) terug.
  function speelToon(actie, opties) {
    var d = CMDS[actie]; if (!d) return 0;
    var c = audioCtx(), v = (opties && opties.volume) || 0.22;
    var t0 = c.currentTime + 0.02, t = t0;
    d.toon.forEach(function (n) {
      var vorm = n[0], f = n[1], duur = n[2];
      if (vorm) {
        var o = c.createOscillator(), g = c.createGain();
        o.type = vorm === "bel" ? "sine" : vorm;
        o.frequency.value = f;
        var piek = vorm === "square" ? v * 0.35 : v;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(piek, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0005, t + duur);
        o.connect(g); g.connect(c.destination);
        o.start(t); o.stop(t + duur + 0.03);
        if (vorm === "bel") {   // boventoon voor een glazig belletje
          var o2 = c.createOscillator(), g2 = c.createGain();
          o2.type = "sine"; o2.frequency.value = f * 2.76;
          g2.gain.setValueAtTime(v * 0.3, t);
          g2.gain.exponentialRampToValueAtTime(0.0005, t + duur * 0.6);
          o2.connect(g2); g2.connect(c.destination);
          o2.start(t); o2.stop(t + duur);
        }
      }
      t += duur;
    });
    return t - t0;
  }

  // ── ggwave ─────────────────────────────────────────────────────────────────
  var gg = null, inst = null, laden = null;
  function klaar() {
    if (inst) return Promise.resolve();
    if (laden) return laden;
    if (typeof global.ggwave_factory !== "function") return Promise.reject(new Error("ggwave niet geladen"));
    audioCtx();
    laden = global.ggwave_factory().then(function (o) {
      gg = o;
      var p = gg.getDefaultParameters();
      p.sampleRateInp = ctx.sampleRate;
      p.sampleRateOut = ctx.sampleRate;
      inst = gg.init(p);
    }).catch(function (e) { laden = null; throw e; });
    return laden;
  }
  function conv(src, Type) {
    var buf = new ArrayBuffer(src.byteLength);
    new src.constructor(buf).set(src);
    return new Type(buf);
  }
  function protocol(modus) {
    var P = gg.ProtocolId;
    if (modus === "ultrasoon" && P.GGWAVE_PROTOCOL_ULTRASOUND_FAST != null) return P.GGWAVE_PROTOCOL_ULTRASOUND_FAST;
    return P.GGWAVE_PROTOCOL_AUDIBLE_FAST;
  }
  function golfvorm(tekst, modus, volume) {
    var proto = protocol(modus), vol = volume || 40;
    try { return gg.encode(inst, tekst, proto, vol); }
    catch (_) { return gg.encode(tekst, proto, vol); }
  }

  // Zend een commando: motiefje + datachirp. Resolvet na afloop met {tekst, duur}.
  function zend(actie, arg, opties) {
    opties = opties || {};
    var c;
    try { c = audioCtx(); } catch (e) { return Promise.reject(e); }   // binnen het klik-gebaar
    return klaar().then(function () {
      var tekst = encode(actie, arg, opties.id, opties.kamer);
      var voorloop = opties.toon === false ? 0 : speelToon(actie, { volume: 0.2 }) + 0.15;
      var buf = conv(golfvorm(tekst, opties.modus, opties.volume), Float32Array);
      var ab = c.createBuffer(1, buf.length, c.sampleRate);
      ab.getChannelData(0).set(buf);
      var bron = c.createBufferSource();
      bron.buffer = ab;
      bron.connect(c.destination);
      bron.start(c.currentTime + voorloop);
      var duur = voorloop + buf.length / c.sampleRate;
      return new Promise(function (res) { bron.onended = function () { res({ tekst: tekst, duur: duur }); }; });
    });
  }

  // Luister via de microfoon. onCmd({actie,arg}, rauweTekst) per herkend commando
  // (dubbele binnen 2,5 s worden genegeerd). Resolvet met een stop()-functie;
  // het object heeft ook niveau() → 0..1 voor een meter.
  function luister(onCmd, onRaw) {
    return klaar().then(function () {
      return navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });
    }).then(function (stream) {
      var src = ctx.createMediaStreamSource(stream);
      var an = ctx.createAnalyser(); an.fftSize = 512;
      var data = new Uint8Array(an.fftSize);
      var proc = ctx.createScriptProcessor(4096, 1, 1);
      var laatst = { t: "", ms: 0 };
      proc.onaudioprocess = function (e) {
        var s = e.inputBuffer.getChannelData(0);
        var r = gg.decode(inst, conv(new Float32Array(s), Int8Array));
        if (!r || !r.length) return;
        var tekst;
        try { tekst = new TextDecoder("utf-8").decode(r); } catch (_) { return; }
        var nu = Date.now();
        if (tekst === laatst.t && nu - laatst.ms < 2500) return;
        laatst = { t: tekst, ms: nu };
        if (onRaw) try { onRaw(tekst); } catch (_) {}
        var cmd = parse(tekst);
        if (cmd && onCmd) try { onCmd(cmd, tekst); } catch (err) { console.error(err); }
      };
      src.connect(an);
      src.connect(proc);
      proc.connect(ctx.destination);   // nodig om de processor te laten draaien (stil)
      var handle = function stop() {
        try { proc.disconnect(); proc.onaudioprocess = null; } catch (_) {}
        try { src.disconnect(); } catch (_) {}
        try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (_) {}
      };
      handle.niveau = function () {
        an.getByteTimeDomainData(data);
        var p = 0; for (var i = 0; i < data.length; i++) { var v = Math.abs(data[i] - 128); if (v > p) p = v; }
        return Math.min(1, p / 90);
      };
      return handle;
    });
  }

  // Eenmalig luisteren: opent de microfoon, resolvet met het eerste commando waarvoor
  // filter(cmd) true is, of met null na ms milliseconden. Sluit de microfoon altijd weer
  // (op iPhones gaat het speakervolume omlaag zolang de microfoon open staat).
  function wachtOp(filter, ms) {
    return new Promise(function (res) {
      var klaarMet = false, stopper = null, timer = null;
      function einde(waarde) {
        if (klaarMet) return; klaarMet = true;
        clearTimeout(timer); if (stopper) stopper();
        res(waarde);
      }
      timer = setTimeout(function () { einde(null); }, ms || 6000);
      luister(function (cmd) { if (filter(cmd)) einde(cmd); })
        .then(function (h) { stopper = h; if (klaarMet) h(); })
        .catch(function (e) { einde({ fout: e }); });
    });
  }

  // Alleen voor tests/tools: de ruwe golfvorm van een commando als Float32Array.
  function golfvormVan(actie, arg, modus, id, kamer) {
    return klaar().then(function () { return conv(golfvorm(encode(actie, arg, id, kamer), modus), Float32Array); });
  }

  global.RemoteGeluid = {
    CMDS: CMDS, encode: encode, parse: parse,
    audioCtx: audioCtx, klaar: klaar, speelToon: speelToon,
    zend: zend, luister: luister, wachtOp: wachtOp, nieuwId: nieuwId, golfvormVan: golfvormVan,
    schoonKamer: schoonKamer, nieuweKamer: nieuweKamer
  };
})(window);
