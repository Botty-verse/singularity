// v16 §3 T2 — gereedschap voor de binnenwereld.
// Armen (één run = één seed in één arm):
//   met       — de vier gevoel-objecten staan er én gevoelens zijn leerbare drives (GEVOEL_DRIVES=aan)
//   zonder    — de vier gevoel-objecten zijn uit de wereld gehaald (SIM_ZONDER_OBJ)
//   controle  — de objecten staan er, maar gevoelens zijn géén drive: alleen wie er toevallig komt
// Gewoon leven, AI-verzorger aan (zoals in productie): 20 sim-min opwarmen, dan 40 sim-min meten.
// Maten (vooraf vastgelegd in v16.md §3): gemiddelde vermoeidheid/angst/verveling/eenzaamheid,
// valentie, en als kostencontrole de gemiddelde en laagste bar.
//   ARM=met deno run -A --no-check tests/sim/gevoel-toets.ts 3
const arm = Deno.env.get("ARM") ?? "met";
const GEVOEL_OBJ = ["slaapbank", "tuintafel", "puzzel", "prieel"];
if (arm === "met") Deno.env.set("GEVOEL_DRIVES", "aan"); else Deno.env.set("GEVOEL_DRIVES", "uit");
if (arm === "zonder") Deno.env.set("SIM_ZONDER_OBJ", GEVOEL_OBJ.join(","));
Deno.env.set("STORINGEN", "uit"); Deno.env.set("HIVENET", "uit");   // toets-omgeving zoals bij de vastgelegde runs
const { maakSim } = await import("./harness.ts");

const seed = Number(Deno.args[0] ?? 1);
const GEV = ["vermoeidheid", "angst", "verveling", "eenzaamheid"], BARS = ["energie", "data", "fit", "geluk"];
const JUIST: Record<string, string> = { vermoeidheid: "slaapbank", angst: "tuintafel", verveling: "puzzel", eenzaamheid: "prieel" };
const sim = await maakSim({ seed, start: Date.UTC(2026, 5, 1, 6) });
await sim.verzoek(1);
for (const b of sim.state.bottys) b.geboren = sim.nu() - 900_000;
for (let i = 0; i < 240; i++) await sim.verzoek(5);   // 20 min opwarmen

const som: Record<string, number> = {}; let n = 0, laagsteBar = 0, gevoelDoelen = 0, doelen = 0;
for (let i = 0; i < 480; i++) {                         // 40 min meten
  await sim.verzoek(5);
  for (const b of sim.state.bottys) {
    if (b.bezigEi) continue;
    n++;
    for (const g of GEV) som[g] = (som[g] || 0) + (b.chem?.[g] ?? 0);
    som.valentie = (som.valentie || 0) + (b.valentie ?? 0);
    const bars = BARS.map((k) => b[k] ?? 50);
    som.bars = (som.bars || 0) + bars.reduce((x, y) => x + y, 0) / 4;
    laagsteBar += Math.min(...bars);
    if (b.doel?.soort === "zelfzorg") { doelen++; if (String(b.doel.stat).startsWith("g:")) gevoelDoelen++; }
  }
}
const levend = sim.state.bottys.filter((b: any) => !b.bezigEi);
const geleerd = GEV.reduce((s, g) => s + levend.filter((b: any) => (b.brein?.["g:" + g]?.[JUIST[g]] ?? 0.5) > 0.6).length, 0) / Math.max(1, levend.length * 4);
const uit: Record<string, number> = {};
for (const k of Object.keys(som)) uit[k] = som[k] / n;
console.log(JSON.stringify({ seed, arm, ...uit, laagsteBar: laagsteBar / n, gevoelDoelen: doelen ? gevoelDoelen / doelen : 0, geleerd }));
