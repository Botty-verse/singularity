// docs/fo-zelfzorg.md §5 — de toets die v20 mag laten zakken.
// Eén run = één seed, één arm:  ARM = v19 | v20,  ZORG = aan (productie) | uit (zelfredzaamheid)
// Start 07:00 Amsterdam; dag 1 + nacht 1 opwarmen, daarna 3 dagen + 3 nachten meten.
// Elke 30 s een tick-verzoek (zoals zonder kijkers), elke 5 min een meting.
//   ARM=v20 ZORG=uit deno run -A --no-check tests/sim/zelfzorg-toets.ts 201
const arm = Deno.env.get("ARM") ?? "v20";
const zorgArm = Deno.env.get("ZORG") ?? "aan";
Deno.env.set("ZELFZORG", arm === "v20" ? "aan" : "uit");
Deno.env.set("OVERLEVEN", "aan");
Deno.env.set("SIM_AI_ZORG", zorgArm);
const { maakSim } = await import("./harness.ts");
const seed = Number(Deno.args[0] ?? 201);
const BARS = ["energie", "data", "fit", "geluk"];
const START = Date.UTC(2026, 5, 1, 5), UUR = 3_600_000;
const uurLokaal = (t: number) => Number(new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", hour: "numeric", hour12: false }).format(new Date(t)));
const nacht = (t: number) => { const u = uurLokaal(t); return u >= 22 || u < 7; };
const minBar = (b: any) => Math.min(...BARS.map((k) => b[k] ?? 50));

const sim = await maakSim({ seed, start: START });
await sim.verzoek(1);
const zst = () => ({ ...(sim.state.ia_bucket?.zelfzorg?.stat || {}) });
const ost = () => ({ ...(sim.state.ia_bucket?.overleven?.stat || {}) });
let uitgestorven = false;
while (sim.nu() < START + 24 * UUR) { await sim.verzoek(30); if (!sim.state.bottys.length) uitgestorven = true; }
const z0 = zst(), o0 = ost(), g0 = sim.geboorten.length, d0 = sim.sterften.length;
const nachten: { min: number; vloer: number }[] = [];
let huidig: { min: number; vloer0: number } | null = null;
let n = 0, laag = 0, wakker = 0, zz = 0, dagSom = 0, dagN = 0, dagMax = 0, barSom = 0, botMin = 0, stap = 0;
const pas: Record<string, number[]> = { jong: [0, 0], oud: [0, 0] };
const doden = { echt_uitputting: 0, ziekte: 0, rest: 0, ouderdom_label: 0, totaal: 0 };
let vorigePos: Record<string, any> = {};
const EIND = START + Number(Deno.env.get("TOETS_UREN") ?? 96) * UUR;
while (sim.nu() < EIND) {
  const snap: Record<string, any> = {};
  for (const b of sim.state.bottys) snap[b.bid] = { m: minBar(b), ziek: b.ziek, laag12: (b.laagT && sim.nu() - b.laagT < 120_000) };
  const ds = sim.sterften.length;
  await sim.verzoek(30); stap++;
  for (const x of sim.sterften.slice(ds)) {
    const s = snap[x.bid]; doden.totaal++;
    if (x.oorzaak === "ouderdom") doden.ouderdom_label++;
    if (!s) { doden.rest++; continue; }
    if (s.ziek) doden.ziekte++; else if (s.m < 12 || s.laag12) doden.echt_uitputting++; else doden.rest++;
  }
  const levend = sim.state.bottys.filter((b: any) => !b.bezigEi);
  if (!levend.length) uitgestorven = true;
  const nn = nacht(sim.nu());
  if (nn && !huidig) huidig = { min: 99, vloer0: ost().vloer || 0 };
  if (!nn && huidig) { nachten.push({ min: huidig.min, vloer: (ost().vloer || 0) - huidig.vloer0 }); huidig = null; }
  if (huidig) huidig.min = Math.min(huidig.min, levend.length);
  // pas: elke 10 min een los verzoek van 1 s (alleen de actieve tick, geen inhaal) en
  // meet de stap van wie overdag nog ver van haar object is
  if (!nn && stap % 20 === 0) {
    const voor: Record<string, any> = {};
    for (const b of sim.state.bottys) if (b.doel?.soort === "zelfzorg" && b.pos && Math.hypot(b.pos.x - b.doel.px, b.pos.y - b.doel.py) > 100) voor[b.bid] = { x: b.pos.x, y: b.pos.y, obj: b.doel.obj };
    await sim.verzoek(1);
    for (const b of sim.state.bottys) {
      const v = voor[b.bid]; if (!v || b.doel?.obj !== v.obj || !b.pos) continue;
      const k = (b.stage === "elder" || b.stage === "sage") ? "oud" : b.stage === "adult" ? "jong" : null;
      if (k) { pas[k][0] += Math.hypot(b.pos.x - v.x, b.pos.y - v.y); pas[k][1]++; }
    }
  }
  vorigePos = {}; for (const b of levend) vorigePos[b.bid] = { x: b.pos?.x, y: b.pos?.y, obj: b.doel?.obj };
  if (stap % 10) continue;
  botMin += levend.length * 5;
  if (!nn) { dagSom += levend.length; dagN++; dagMax = Math.max(dagMax, levend.length); }
  for (const b of levend) {
    n++; barSom += BARS.reduce((s, k) => s + (b[k] ?? 50), 0) / 4;
    if (minBar(b) < 12) laag++;
    if (!nn && b.doel?.soort !== "slapen") { wakker++; if (b.doel?.soort === "zelfzorg" && !b.doel.spel) zz++; }
  }
}
if (huidig) nachten.push({ min: huidig.min, vloer: (ost().vloer || 0) - huidig.vloer0 });
const z1 = zst(), o1 = ost();
const dz = (k: string) => (z1[k] || 0) - (z0[k] || 0);
// erfelijkheid: paren (kind, ouders) met bekende levensduur (sterften in de hele run)
const leeftijd: Record<string, number> = {};
for (const x of sim.sterften) if (x.bid) leeftijd[x.bid] = x.leeftijd_sec;
const paren: number[][] = [];
for (const g of sim.geboorten) if (g.oudera_id && g.ouderb_id && leeftijd[g.kind_id] != null && leeftijd[g.oudera_id] != null && leeftijd[g.ouderb_id] != null)
  paren.push([(leeftijd[g.oudera_id] + leeftijd[g.ouderb_id]) / 2, leeftijd[g.kind_id]]);
console.log(JSON.stringify({ seed, arm, zorg: zorgArm, uitgestorven,
  bar_lt12: laag / Math.max(1, n), doden, echte_uitputting: doden.echt_uitputting / Math.max(1, doden.totaal),
  ouderdom_aandeel: doden.rest / Math.max(1, doden.totaal),
  zorgafh: (dz("ai") + dz("zelf")) ? dz("ai") / (dz("ai") + dz("zelf")) : 0,
  zelfzorg_tijd: zz / Math.max(1, wakker), leer_per_botty_uur: dz("leer") / Math.max(1, botMin / 60),
  pas_oud: pas.oud[1] ? pas.oud[0] / pas.oud[1] : null, pas_jong: pas.jong[1] ? pas.jong[0] / pas.jong[1] : null,
  nacht_min: nachten.map((x) => x.min), nacht_vloer: nachten.map((x) => x.vloer > 0 ? 1 : 0),
  dag_gem: dagSom / Math.max(1, dagN), dag_max: dagMax, bars: barSom / Math.max(1, n),
  over_tijd: ((o1.vloer || 0) - (o0.vloer || 0)) / Math.max(1, botMin),
  geboorten_per_dag: (sim.geboorten.length - g0) / 3, sterften_per_dag: (sim.sterften.length - d0) / 3,
  combi: dz("combi"), paren }));
