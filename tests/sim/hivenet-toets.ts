// docs/fo-hivenet.md §8 — de toets die het Hivenet mag laten zakken.
// Eén run = één seed, één arm, één wereld:
//   ARM   = zelf (HIVENET=uit) | blind | kritisch
//   WERELD= stil | veranderlijk (elke 15 sim-min valt het meest vertrouwde object van een
//           drive uit via SIM_KAPOT; het vorige werkt weer)
// Productie-achtig (verzorger aan). 30 min opwarmen (het Hivenet vult zich), dan 60 min meten
// met elke 5 min een nieuwkomer (verse Botty zonder ervaring).
// Maten (vooraf vastgelegd):
//   nieuwkomer_mis — aandeel zelfzorg-tikken van nieuwkomers (eerste 10 min) bij een object dat
//                    die drive niet (meer) bedient;
//   na_wissel_mis  — idem voor iedereen, in de 5 min na elke verandering (alleen veranderlijk);
//   bars           — gemiddelde bar van de populatie; raadpleeg — keer geraadpleegd.
//   ARM=kritisch WERELD=veranderlijk deno run -A --no-check tests/sim/hivenet-toets.ts 3
const arm = Deno.env.get("ARM") ?? "kritisch", wereld = Deno.env.get("WERELD") ?? "stil";
Deno.env.set("HIVENET", arm === "zelf" ? "uit" : arm);
Deno.env.set("STORINGEN", "uit");   // toets-omgeving zoals bij de vastgelegde runs (storingen via SIM_KAPOT)
const { maakSim } = await import("./harness.ts");
const seed = Number(Deno.args[0] ?? 1);
const BARS = ["energie", "data", "fit", "geluk"];
const agents = JSON.parse(await Deno.readTextFile(new URL("../../agents.json", import.meta.url)));
const OBJ: { id: string; stat: string }[] = (agents.agents || []).filter((a: any) => a.stat && a.sim).map((a: any) => ({ id: a.id, stat: a.stat }));
const statVan = (id: string) => OBJ.find((o) => o.id === id)?.stat;

const sim = await maakSim({ seed, start: Date.UTC(2026, 5, 1, 6) });
await sim.verzoek(1);
for (const b of sim.state.bottys) b.geboren = sim.nu() - 900_000;
for (let i = 0; i < 360; i++) await sim.verzoek(5);              // 30 min opwarmen

let kapot = "", wisselTot = 0;
const nieuw: Record<string, number> = {};                        // bid → tijd van aankomst
let nMis = 0, nZorg = 0, wMis = 0, wZorg = 0, barSom = 0, barN = 0;
const zeef = new Set<string>();
for (let i = 1; i <= 720; i++) {                                   // 60 min meten
  const t = i * 5;
  if (wereld === "veranderlijk" && t % 900 === 0) {                // elke 15 min: vertrouwd object stuk
    const D = BARS[(t / 900) % 4];
    let best = "", bw = -1;
    for (const o of OBJ) if (o.stat === D && o.id !== kapot) {
      const w = sim.state.bottys.reduce((s: number, b: any) => s + (b.brein?.[D]?.[o.id] ?? 0.5), 0);
      if (w > bw) { bw = w; best = o.id; }
    }
    kapot = best; Deno.env.set("SIM_KAPOT", kapot); wisselTot = t + 300;
  }
  let body: any = undefined;
  if (t % 300 === 0) {                                             // elke 5 min een nieuwkomer
    const levend = sim.state.bottys.filter((b: any) => !b.bezigEi);
    if (levend.length >= 12) { const oud = levend.sort((a: any, b: any) => a.geboren - b.geboren)[0]; sim.state.bottys.splice(sim.state.bottys.indexOf(oud), 1); }
    body = { actie: "nieuwe_botty", aantal: 1 };
  }
  const voor = new Set(sim.state.bottys.map((b: any) => b.bid));
  await sim.verzoek(5, body);
  for (const b of sim.state.bottys) if (!voor.has(b.bid) && body) { nieuw[b.bid] = t; b.data = 25; }   // nieuwkomer met leerhonger
  for (const b of sim.state.bottys) {
    if (b.bezigEi) continue;
    barSom += BARS.reduce((s, k) => s + (b[k] ?? 50), 0) / 4; barN++;
    const d = b.doel;
    if (d?.soort !== "zelfzorg" || d.spel || !BARS.includes(d.stat)) continue;
    const fout = statVan(d.obj) !== d.stat || d.obj === kapot;
    if (nieuw[b.bid] !== undefined && t - nieuw[b.bid] <= 600) { nZorg++; if (fout) nMis++; }
    if (wereld === "veranderlijk" && t < wisselTot) { wZorg++; if (fout) wMis++; }
  }
}
Deno.env.delete("SIM_KAPOT");
const raadpleeg = sim.state.bottys.reduce((s: number, b: any) => s + (b.hivenetGelezen || 0), 0);
console.log(JSON.stringify({ seed, arm, wereld, nieuwkomer_mis: nZorg ? nMis / nZorg : 0, nieuwkomer_zorg: nZorg,
  na_wissel_mis: wZorg ? wMis / wZorg : 0, bars: barSom / barN, raadpleeg }));
