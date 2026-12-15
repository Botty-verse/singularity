// v15 §3 — de toets die "Soliloquium" (de innerlijke stem) mag laten zakken.
//
// Eén run = één seed in één arm:
//   A "stem"        — BINNENSTEM=aan
//   B "geen-stem"   — BINNENSTEM=uit            (≈ articulatoire suppressie)
//   C "woordenloos" — BINNENSTEM=aan, SIM_WOORDENLOOS=aan (stem zonder eigen woorden)
// Scenario: 40 sim-minuten gewoon leven (lexicon en geloof groeien), dan per toetsfase
// vanaf dezelfde momentopname, AI-verzorger stil:
//   wissel     — elke Botty is bezig met zelfzorg voor X (X op 40); dan zakt Y naar 12.
//                t_wissel  = seconden tot haar doel een object is dat Y bedient;
//                t_herstel = seconden tot Y ≥ 60.
//   onverwacht — als v14: drive op 15 én het meest vertrouwde object levert niets op.
//                t_herstel, misgrepen.
//   kosten     — gewoon tekort (drive op 15) in een bekende wereld. t_herstel.
//   ARM=stem deno run -A --no-check tests/sim/stem-toets.ts 3
Deno.env.set("STORINGEN", "uit"); Deno.env.set("HIVENET", "uit");   // toets-omgeving zoals bij de vastgelegde runs
import { maakSim } from "./harness.ts";

const seed = Number(Deno.args[0] ?? 1);
const arm = Deno.env.get("ARM") ?? "stem";
if (arm === "stem" || arm === "woordenloos") Deno.env.set("BINNENSTEM", "aan"); else Deno.env.set("BINNENSTEM", "uit");
const DRIVES = ["energie", "data", "fit", "geluk"];
const PAREN: [string, string][] = [["data", "energie"], ["fit", "data"], ["geluk", "fit"], ["energie", "geluk"]];
const COMFORT = 60, STAP = 5, TIKKEN = 120;

const agents = JSON.parse(await Deno.readTextFile(new URL("../../agents.json", import.meta.url)));
const OBJ: { id: string; stat: string }[] = (agents.agents || []).filter((a: any) => a && a.id && a.stat && a.sim)
  .map((a: any) => ({ id: a.id, stat: a.stat }));
const statVan = (id: string) => OBJ.find((o) => o.id === id)?.stat;

const sim = await maakSim({ seed, start: Date.UTC(2026, 5, 1, 6) });
await sim.verzoek(1);
for (const b of sim.state.bottys) b.geboren = sim.nu() - 900_000;
for (let i = 0; i < 480; i++) await sim.verzoek(STAP);            // 40 min leven
const momentopname = structuredClone(sim.state);
const startKlok = sim.nu();   // elke toetsfase begint op dit moment (anders verouderen/sterven Botty's tijdens latere fasen)
const deelnemers: string[] = momentopname.bottys.filter((b: any) => !b.bezigEi).map((b: any) => b.bid);
const doet = (b: any) => deelnemers.includes(b.bid);
const woorden = momentopname.bottys.filter(doet).reduce((s: number, b: any) => s + Object.keys(b.lexicon || {}).filter((k) => statVan(k)).length, 0) / deelnemers.length;

Deno.env.set("SIM_AI_ZORG", "uit");
if (arm === "woordenloos") Deno.env.set("SIM_WOORDENLOOS", "aan");
const gem = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
let gesproken = 0;
const telStem = () => { for (const b of sim.state.bottys) if (doet(b)) gesproken += b.soliloquia || 0; };
const nulStem = () => { for (const b of sim.state.bottys) b.soliloquia = 0; };

// wissel
const wissel: { t_wissel: number; t_herstel: number }[] = [];
for (const [X, Y] of PAREN) {
  sim.state = structuredClone(momentopname); sim.zetKlok(startKlok); nulStem();
  for (const b of sim.state.bottys) if (doet(b)) { for (const d of DRIVES) b[d] = 85; b[X] = 40; b.doel = null; }
  for (let i = 0; i < 3; i++) await sim.verzoek(STAP);                 // ze gaan aan de slag voor X
  for (const b of sim.state.bottys) if (doet(b)) b[Y] = 12;
  const tw: Record<string, number> = {}, th: Record<string, number> = {};
  for (let i = 1; i <= TIKKEN; i++) {
    await sim.verzoek(STAP);
    for (const b of sim.state.bottys) {
      if (!doet(b)) continue;
      if (tw[b.bid] === undefined && b.doel?.soort === "zelfzorg" && b.doel.stat === Y && statVan(b.doel.obj) === Y) tw[b.bid] = i * STAP;
      if (th[b.bid] === undefined && (b[Y] ?? 0) >= COMFORT) th[b.bid] = i * STAP;
    }
  }
  telStem();
  wissel.push({ t_wissel: gem(deelnemers.map((id) => tw[id] ?? TIKKEN * STAP)), t_herstel: gem(deelnemers.map((id) => th[id] ?? TIKKEN * STAP)) });
}

// onverwacht + kosten
function vertrouwd(D: string): string {
  let best = "", bw = -1;
  for (const o of OBJ) if (o.stat === D) {
    const w = gem(momentopname.bottys.filter(doet).map((b: any) => b.brein?.[D]?.[o.id] ?? 0.5));
    if (w > bw) { bw = w; best = o.id; }
  }
  return best;
}
const fase: Record<string, { t_herstel: number; misgrepen: number }[]> = { onverwacht: [], kosten: [] };
for (const variant of ["onverwacht", "kosten"]) for (const D of DRIVES) {
  sim.state = structuredClone(momentopname); sim.zetKlok(startKlok); nulStem();
  const kapot = variant === "onverwacht" ? vertrouwd(D) : "";
  if (kapot) Deno.env.set("SIM_KAPOT", kapot); else Deno.env.delete("SIM_KAPOT");
  for (const b of sim.state.bottys) if (doet(b)) b[D] = 15;
  const th: Record<string, number> = {}, mis: Record<string, number> = {};
  for (let i = 1; i <= TIKKEN; i++) {
    await sim.verzoek(STAP);
    for (const b of sim.state.bottys) {
      if (!doet(b) || th[b.bid] !== undefined) continue;
      if ((b[D] ?? 0) >= COMFORT) { th[b.bid] = i * STAP; continue; }
      const d = b.doel;
      if (d?.soort === "zelfzorg" && !d.spel && d.stat === D && (statVan(d.obj) !== D || d.obj === kapot)) mis[b.bid] = (mis[b.bid] || 0) + 1;
    }
  }
  telStem();
  fase[variant].push({ t_herstel: gem(deelnemers.map((id) => th[id] ?? TIKKEN * STAP)), misgrepen: gem(deelnemers.map((id) => mis[id] || 0)) });
}
Deno.env.delete("SIM_KAPOT");

console.log(JSON.stringify({
  seed, arm, woordenPerBotty: woorden, gesproken,
  wissel: { t_wissel: gem(wissel.map((x) => x.t_wissel)), t_herstel: gem(wissel.map((x) => x.t_herstel)) },
  onverwacht: { t_herstel: gem(fase.onverwacht.map((x) => x.t_herstel)), misgrepen: gem(fase.onverwacht.map((x) => x.misgrepen)) },
  kosten: { t_herstel: gem(fase.kosten.map((x) => x.t_herstel)) },
}));
