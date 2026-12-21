// docs/fo-overleven.md §5 — de toets die "Overleven" mag laten zakken.
// Eén run = één seed, één arm:  ARM = uit (huidig: vloer van 4) | aan (v19)
// Productie-achtig (verzorger aan, Hivenet kritisch, Onderwatertaal adaptief), geen bezoekers.
// Start 07:00 Amsterdam; dag 1 + nacht 1 = opwarmen (leeftijden lopen uiteen),
// daarna 3 dagen + 3 nachten meten. Elke 30 s een tick-verzoek, elke 5 min een meting.
//   ARM=aan deno run -A --no-check tests/sim/overleven-toets.ts 101
const arm = Deno.env.get("ARM") ?? "aan";
Deno.env.set("OVERLEVEN", arm);
const { maakSim } = await import("./harness.ts");
const seed = Number(Deno.args[0] ?? 101);
const BARS = ["energie", "data", "fit", "geluk"];
const START = Date.UTC(2026, 5, 1, 5);   // 07:00 CEST
const UUR = 3_600_000;
const uurLokaal = (t: number) => Number(new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", hour: "numeric", hour12: false }).format(new Date(t)));
const nacht = (t: number) => { const u = uurLokaal(t); return u >= 22 || u < 7; };

const sim = await maakSim({ seed, start: START });
await sim.verzoek(1);
const stat = () => ({ ...(sim.state.ia_bucket?.overleven?.stat || {}) });
let uitgestorven = false;
while (sim.nu() < START + 24 * UUR) { await sim.verzoek(30); if (!sim.state.bottys.length) uitgestorven = true; }
const s0 = stat();
const g0 = sim.geboorten.length, d0 = sim.sterften.length;
const nachten: { min: number; vloer: number }[] = [];
let dagSom = 0, dagN = 0, dagMax = 0, barSom = 0, barN = 0, botMin = 0, vloerVoor = s0.vloer || 0;
let huidig: { min: number; vloer0: number } | null = null;
let stap = 0;
while (sim.nu() < START + 96 * UUR) {
  await sim.verzoek(30); stap++;
  const levend = sim.state.bottys.filter((b: any) => !b.bezigEi);
  if (!levend.length) uitgestorven = true;
  const n = nacht(sim.nu());
  if (n && !huidig) huidig = { min: 99, vloer0: stat().vloer || 0 };
  if (!n && huidig) { nachten.push({ min: huidig.min, vloer: (stat().vloer || 0) - huidig.vloer0 }); huidig = null; }
  if (huidig) huidig.min = Math.min(huidig.min, levend.length);
  if (stap % 10) continue;                       // elke 5 min meten
  botMin += levend.length * 5;
  if (!n) { dagSom += levend.length; dagN++; dagMax = Math.max(dagMax, levend.length); }
  for (const b of levend) { barSom += BARS.reduce((s, k) => s + (b[k] ?? 50), 0) / 4; barN++; }
}
if (huidig) nachten.push({ min: huidig.min, vloer: (stat().vloer || 0) - huidig.vloer0 });
const s1 = stat();
const d = (k: string) => (s1[k] || 0) - (s0[k] || 0);
const sterf = sim.sterften.slice(d0);
const oorzaak: Record<string, number> = {};
for (const x of sterf) oorzaak[x.oorzaak] = (oorzaak[x.oorzaak] || 0) + 1;
const leeftijdOud = sterf.filter((x: any) => x.oorzaak === "ouderdom").map((x: any) => x.leeftijd_sec / 3600);
console.log(JSON.stringify({ seed, arm, uitgestorven,
  nacht_min: nachten.map((x) => x.min), nacht_vloer: nachten.map((x) => x.vloer > 0 ? 1 : 0),
  dag_gem: dagSom / dagN, dag_max: dagMax, bars: barSom / barN,
  over_tijd: d("vloer") / Math.max(1, botMin),   // minuten gerekt leven / Botty-minuten
  geboorten_per_dag: (sim.geboorten.length - g0) / 3, sterften_per_dag: sterf.length / 3, oorzaak,
  ouderdom_uur_gem: leeftijdOud.length ? leeftijdOud.reduce((a: number, b: number) => a + b, 0) / leeftijdOud.length : null,
  ouderdom_uur_sd: leeftijdOud.length > 1 ? Math.sqrt(leeftijdOud.reduce((a: number, b: number, _i: number, r: number[]) => a + (b - r.reduce((p, q) => p + q, 0) / r.length) ** 2, 0) / (leeftijdOud.length - 1)) : null,
  zwervers: d("zwerver"), nesten: d("nest"), dageraad: d("dageraad"), vloer_min: d("vloer") }));
