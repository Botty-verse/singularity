// v14 §3 — de toets die "spel als vaardigheidsmotor" mag laten zakken.
//
// Eén run = één seed in één arm (SPEL_MOTOR=aan of uit, via de omgeving):
//   1. leven      — 25 sim-minuten gewone dynamiek (er wordt geleefd en geleerd);
//   2. speelfase  — 30 sim-minuten met alle bars op 85 (structureel overschot);
//   3. toetsfase  — per drive apart, vanaf dezelfde momentopname, AI-verzorger stil
//                   (SIM_AI_ZORG=uit) zodat we de eigen zelfzorg meten. Twee varianten:
//        A "tekort"     — alleen die bar zakt naar 15;
//        B "onverwacht" — én het object waar de deelnemers voor die drive gemiddeld het
//                         meest op vertrouwen levert niets meer op (SIM_KAPOT). Dit is de
//                         eigenlijke toets van "training for the unexpected" (Špinka 2001).
// Uitkomstmaten (vooraf vastgelegd in v14.md §3):
//   t_herstel  — seconden tot de bar weer ≥ COMFORT (60); niet hersteld = 600;
//   misgrepen  — actieve tikken met een zelfzorgdoel voor die drive bij een object dat
//                die drive niet (meer) bedient, vóór herstel;
//   dekking    — aandeel geldige (drive, object)-paren met geloof > 0,6 bij de start van
//                de toetsfase (plus: aandeel ongeldige paren met geloof < 0,4).
//
//   SPEL_MOTOR=aan deno run -A --no-check tests/sim/spel-toets.ts 3
Deno.env.set("STORINGEN", "uit"); Deno.env.set("HIVENET", "uit");   // toets-omgeving zoals bij de vastgelegde runs
import { maakSim } from "./harness.ts";

const seed = Number(Deno.args[0] ?? 1);
const arm = (Deno.env.get("SPEL_MOTOR") ?? "aan") !== "uit" ? "spel" : "geen-spel";
const DRIVES = ["energie", "data", "fit", "geluk"];
const COMFORT = 60, STAP = 5, TOETS_TIKKEN = 120;

const agents = JSON.parse(await Deno.readTextFile(new URL("../../agents.json", import.meta.url)));
const OBJ: { id: string; stat: string }[] = (agents.agents || []).filter((a: any) => a && a.id && a.stat && a.sim)
  .map((a: any) => ({ id: a.id, stat: a.stat }));
const statVan = (id: string) => OBJ.find((o) => o.id === id)?.stat;

const sim = await maakSim({ seed, start: Date.UTC(2026, 5, 1, 6) });   // 08:00 NL: overdag
await sim.verzoek(1);
for (const b of sim.state.bottys) b.geboren = sim.nu() - 900_000;       // net volwassen

// 1. leven
for (let i = 0; i < 300; i++) await sim.verzoek(STAP);

// 2. speelfase
let spelDoelen = 0, zorgDoelen = 0;
for (let i = 0; i < 360; i++) {
  for (const b of sim.state.bottys) if (!b.bezigEi) for (const d of DRIVES) b[d] = 85;
  await sim.verzoek(STAP);
  for (const b of sim.state.bottys) {
    if (b.doel?.soort === "zelfzorg") { if (b.doel.spel) spelDoelen++; else zorgDoelen++; }
  }
}
const momentopname = structuredClone(sim.state);
const startKlok = sim.nu();   // elke toetsfase begint op dit moment (anders verouderen/sterven Botty's tijdens latere fasen)
const deelnemers: string[] = momentopname.bottys.filter((b: any) => !b.bezigEi).map((b: any) => b.bid);
const deelnemend = (b: any) => deelnemers.includes(b.bid);

// dekking bij de start van de toetsfase
let geldigGoed = 0, geldigN = 0, ongeldigGoed = 0, ongeldigN = 0, proefjes = 0;
for (const b of momentopname.bottys) {
  if (!deelnemend(b)) continue;
  proefjes += b.spelProefjes || 0;
  for (const d of DRIVES) for (const o of OBJ) {
    const w = b.brein?.[d]?.[o.id] ?? 0.5;
    if (o.stat === d) { geldigN++; if (w > 0.6) geldigGoed++; }
    else { ongeldigN++; if (w < 0.4) ongeldigGoed++; }
  }
}

function vertrouwdObject(D: string): string {
  let best = "", bw = -1;
  for (const o of OBJ) {
    if (o.stat !== D) continue;
    const ws = momentopname.bottys.filter(deelnemend).map((b: any) => b.brein?.[D]?.[o.id] ?? 0.5);
    const gem = ws.reduce((x: number, y: number) => x + y, 0) / Math.max(1, ws.length);
    if (gem > bw) { bw = gem; best = o.id; }
  }
  return best;
}

// 3. toetsfase
type Uitkomst = { t_herstel: number; misgrepen: number; n: number; kapot?: string };
const varianten: Record<string, Record<string, Uitkomst>> = { tekort: {}, onverwacht: {} };
Deno.env.set("SIM_AI_ZORG", "uit");
for (const variant of ["tekort", "onverwacht"]) for (const D of DRIVES) {
  sim.state = structuredClone(momentopname); sim.zetKlok(startKlok);
  const kapot = variant === "onverwacht" ? vertrouwdObject(D) : "";
  if (kapot) Deno.env.set("SIM_KAPOT", kapot); else Deno.env.delete("SIM_KAPOT");
  for (const b of sim.state.bottys) if (deelnemend(b)) b[D] = 15;
  const hersteld: Record<string, number> = {};
  const mis: Record<string, number> = {};
  for (let i = 1; i <= TOETS_TIKKEN; i++) {
    await sim.verzoek(STAP);
    for (const b of sim.state.bottys) {
      if (!deelnemend(b) || hersteld[b.bid] !== undefined) continue;
      if ((b[D] ?? 0) >= COMFORT) { hersteld[b.bid] = i * STAP; continue; }
      const doel = b.doel;
      if (doel?.soort === "zelfzorg" && !doel.spel && doel.stat === D && (statVan(doel.obj) !== D || doel.obj === kapot))
        mis[b.bid] = (mis[b.bid] || 0) + 1;
    }
  }
  const n = deelnemers.length;
  varianten[variant][D] = {
    ...(kapot ? { kapot } : {}),
    t_herstel: deelnemers.reduce((s, id) => s + (hersteld[id] ?? TOETS_TIKKEN * STAP), 0) / n,
    misgrepen: deelnemers.reduce((s, id) => s + (mis[id] || 0), 0) / n,
    n,
  };
}
Deno.env.delete("SIM_KAPOT");

console.log(JSON.stringify({
  seed, arm,
  speelfase: { spelDoelen, zorgDoelen, proefjes },
  dekking: { geldig: geldigN ? geldigGoed / geldigN : 0, ongeldigAfgewezen: ongeldigN ? ongeldigGoed / ongeldigN : 0 },
  varianten,
}));
