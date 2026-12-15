// v17 fase 4 — rooktoets voor de encyclopedie (wandplaat) en het gevoerd-register.
// Geen gedragshypothese: lezen verandert geen geloof, drive of keuze. De toets controleert
//   1. functioneel — Botty's gebruiken de wandplaat en lezen er (b.gelezen, 📖-events);
//   2. onschadelijk — bars/sterfte met en zonder artikelen (zelfde seed) blijven gelijkwaardig;
//   3. register — bezoekersacties komen als insert in de tabel gevoerd terecht.
//   WIKI=aan|uit deno run -A --no-check tests/sim/wiki-toets.ts 3
const aan = (Deno.env.get("WIKI") ?? "aan") === "aan";
if (aan) Deno.env.set("SIM_WIKI", JSON.stringify([
  { titel: "Zon", samenvatting: "De Zon is de ster die het dichtst bij de aarde staat. Ze geeft licht.", bron: "object", object_id: "zon" },
  { titel: "Schoolbord", samenvatting: "Een schoolbord bestaat uit een of meerdere panelen. Je schrijft erop met krijt.", bron: "object", object_id: "bord" },
  { titel: "Banaan (vrucht)", samenvatting: "Een banaan is een langwerpige, licht gebogen vrucht. Hij is geel.", bron: "woord", object_id: null },
  { titel: "Krijt", samenvatting: "Krijt is een zacht, wit gesteente. Het wordt gebruikt om op borden te schrijven.", bron: "link", object_id: "bord" },
]));
Deno.env.set("STORINGEN", "uit"); Deno.env.set("HIVENET", "kritisch");
const { maakSim } = await import("./harness.ts");
const seed = Number(Deno.args[0] ?? 1);
const BARS = ["energie", "data", "fit", "geluk"];
const sim = await maakSim({ seed, start: Date.UTC(2026, 5, 1, 6) });
// na maakSim: de harnas-fetch omwikkelen zodat inserts in gevoerd zichtbaar worden
const inserts: any[] = [];
const harnasFetch = globalThis.fetch;
globalThis.fetch = async (i: any, init?: any) => {
  const r = i instanceof Request ? i : new Request(String(i), init);
  if (new URL(r.url).pathname === "/rest/v1/gevoerd" && r.method === "POST") { inserts.push(JSON.parse(await r.text())); return new Response(null, { status: 201 }); }
  return harnasFetch(r);
};
await sim.verzoek(1);
let barSom = 0, barN = 0, bijPlaat = 0, wikiEv = 0;
const lezers = new Set<string>(), titels = new Set<string>();
for (let i = 1; i <= 1440; i++) {                                    // 2 uur
  const body = i % 120 === 0 ? { actie: "woord", woord: "banaan" } : i % 90 === 0 ? { actie: "voer" } : undefined;
  const r: any = await sim.verzoek(5, body);
  for (const b of sim.state.bottys) {
    if (b.bezigEi) continue;
    barSom += BARS.reduce((s, k) => s + (b[k] ?? 50), 0) / 4; barN++;
    if (b.doel?.obj === "wandplaat") bijPlaat++;
    if (b.gelezen) { lezers.add(b.bid); titels.add(b.gelezen.titel); }
  }
  wikiEv += r?.events ?? 0;
}
const levend = sim.state.bottys.filter((b: any) => !b.bezigEi);
const gelezen = levend.reduce((s: number, b: any) => s + (b.wikiGelezen || 0), 0);
const herinnering = levend.flatMap((b: any) => (b.herinneringen || []).map((h: any) => h.soort)).reduce((m: any, k: string) => (m[k] = (m[k] || 0) + 1, m), {});
console.log(JSON.stringify({ seed, wiki: aan, bars: +(barSom / barN).toFixed(1), sterften: sim.sterften.length, geboorten: sim.geboorten.length,
  bijPlaat, lezers: lezers.size, gelezen, titels: [...titels], herinnering,
  gevoerd: inserts.map((x) => x.soort + (x.inhoud ? ":" + x.inhoud : "")).reduce((m: any, k: string) => (m[k] = (m[k] || 0) + 1, m), {}) }));
