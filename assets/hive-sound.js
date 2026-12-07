/*
 * hive-sound.js — "de hive klinkt levend": continue ambient-sonificatie van de
 * live-staat van de Construct (Web Audio, clientside, geen bestanden).
 *
 *   • populatie  → hoeveel pad-stemmen klinken (meer Bottys = voller akkoord)
 *   • ziekte     → een lage drone zwelt aan naarmate er meer ziek zijn
 *   • geboorte   → een heldere bel-chime
 *   • overlijden → een zachte lage toon
 *   • generatie-mijlpaal (elke 25) → een kort pentatonisch arpeggio
 *   • trage filter-LFO → het geheel ademt
 *
 * Staat standaard UIT (browsers staan geluid pas toe ná een klik). Toggle via
 * #hivesound-toggle. Leest de staat via BottyDB (PostgREST, anon) elke ~4s.
 */
(function () {
  "use strict";

  var KEY = "hive-sound";
  var btn = document.getElementById("hivesound-toggle");
  if (!btn) return;

  // A-majeur-pentatonische spreiding → klinkt altijd welluidend samen.
  var PENT = [220.00, 277.18, 329.63, 440.00, 554.37, 659.25, 880.00];

  var ctx = null, master = null, filter = null, lfo = null;
  var voices = [], droneGain = null;
  var timer = null, aan = false, vorigeBids = null, vorigeMaxGen = null;

  function nl() { try { return !!(window.SiteLang && SiteLang.get() === "nl"); } catch (_) { return false; } }
  function setBtn() {
    btn.textContent = aan ? (nl() ? "🔇 Zet hive-geluid uit" : "🔇 Turn hive sound off")
                          : (nl() ? "🎵 Zet hive-geluid aan" : "🎵 Turn hive sound on");
    btn.classList.toggle("aan", aan);
  }

  function toon(freq, type) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || "sine"; o.frequency.value = freq; g.gain.value = 0;
    o.connect(g); g.connect(filter); o.start();
    return { o: o, g: g };
  }

  function bouw() {
    var AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0;
    filter = ctx.createBiquadFilter(); filter.type = "lowpass"; filter.frequency.value = 700; filter.Q.value = 3;
    filter.connect(master); master.connect(ctx.destination);
    // trage filter-LFO (ademhaling)
    lfo = ctx.createOscillator(); var lfoGain = ctx.createGain();
    lfo.frequency.value = 0.06; lfoGain.gain.value = 320;
    lfo.connect(lfoGain); lfoGain.connect(filter.frequency); lfo.start();
    // 6 pad-stemmen (stil tot de populatie ze aanzet)
    for (var i = 0; i < 6; i++) voices.push(toon(PENT[i], i < 2 ? "triangle" : "sine"));
    // drone voor ziekte
    droneGain = toon(110, "sawtooth").g;
  }

  function start() {
    if (aan) return;
    if (!ctx) bouw();
    if (ctx.state === "suspended") ctx.resume();
    aan = true; setBtn();
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.linearRampToValueAtTime(0.14, ctx.currentTime + 1.5);
    try { localStorage.setItem(KEY, "aan"); } catch (_) {}
    poll(); timer = setInterval(poll, 4000);
  }
  function stop() {
    aan = false; setBtn();
    try { localStorage.setItem(KEY, "uit"); } catch (_) {}
    if (timer) { clearInterval(timer); timer = null; }
    if (master && ctx) { master.gain.cancelScheduledValues(ctx.currentTime); master.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.8); }
  }

  function bel(freq, piek, duur) {   // korte uitstervende toon
    if (!ctx) return;
    var o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.type = "sine"; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(piek, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0008, t + duur);
    o.connect(g); g.connect(filter); o.start(t); o.stop(t + duur + 0.05);
  }
  function arp() {
    if (!ctx) return; var t = ctx.currentTime;
    PENT.forEach(function (f, i) {
      var o = ctx.createOscillator(), g = ctx.createGain(), s = t + i * 0.09;
      o.type = "triangle"; o.frequency.value = f * 2;
      g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.2, s + 0.02); g.gain.exponentialRampToValueAtTime(0.0008, s + 0.5);
      o.connect(g); g.connect(filter); o.start(s); o.stop(s + 0.55);
    });
  }

  function poll() {
    if (!window.BottyDB || !ctx) return;
    BottyDB.select("hive_state", { select: "bottys", eq: { id: "main" }, limit: 1 }).then(function (rows) {
      var d = rows && rows[0], alle = (d && d.bottys) || [];
      var bottys = alle.filter(function (b) { return b && !b.bezigEi; });
      var pop = bottys.length;
      var sick = bottys.filter(function (b) { return b.ziek; }).length;
      var maxGen = bottys.reduce(function (m, b) { return Math.max(m, b.generatie || 0); }, 0);
      var bids = {}; bottys.forEach(function (b) { bids[b.bid || b.naam] = 1; });

      // pad: aantal hoorbare stemmen ~ populatie (totaalvolume ongeveer constant)
      var actief = Math.max(1, Math.min(6, pop));
      voices.forEach(function (v, i) {
        var doel = i < actief ? 0.09 / Math.sqrt(actief) : 0;
        v.g.gain.setTargetAtTime(doel, ctx.currentTime, 1.2);
      });
      // drone: ziekte-fractie
      var frac = pop ? sick / pop : 0;
      droneGain.gain.setTargetAtTime(Math.min(0.12, frac * 0.25), ctx.currentTime, 1.0);

      // events t.o.v. vorige meting
      if (vorigeBids) {
        var geboortes = 0, sterf = 0, x;
        for (x in bids) if (!vorigeBids[x]) geboortes++;
        for (x in vorigeBids) if (!bids[x]) sterf++;
        for (var i = 0; i < Math.min(geboortes, 3); i++) bel(PENT[4 + (i % 3)] * 2, 0.25, 1.6);   // geboorte-chime
        for (var j = 0; j < Math.min(sterf, 3); j++) bel(110, 0.18, 2.2);                          // overlijden
        if (vorigeMaxGen != null && Math.floor(maxGen / 25) > Math.floor(vorigeMaxGen / 25)) arp();  // mijlpaal
      }
      vorigeBids = bids; vorigeMaxGen = maxGen;
    }).catch(function () { /* stil */ });
  }

  btn.addEventListener("click", function () { aan ? stop() : start(); });
  try { if (window.SiteLang && SiteLang.onChange) SiteLang.onChange(setBtn); } catch (_) {}
  setBtn();
})();
