// docs/fo-brieven.md §5 — toets voor v21 De open vraag.
//   BRIEVEN=aan|uit deno run -A --no-check tests/sim/brieven-toets.ts 301
// Start 07:00 Amsterdam; dag 1 + nacht 1 opwarmen, daarna 3 etmalen meten. Elke STAP s een verzoek
// (standaard 120: het ritme van de cron als niemand kijkt).
// De waarheid (B1) wordt gecontroleerd door een waarnemer die zelf bijhoudt wat er gebeurt, uit
// posities, doelen, de geboorten- en sterftenlijst en de klok; b.brf gebruikt hij niet.
const arm = Deno.env.get("BRIEVEN") ?? "aan";
Deno.env.set("BRIEVEN", arm);
const { maakSim } = await import("./harness.ts");
const STAP = Number(Deno.env.get("STAP") ?? 120);
const seed = Number(Deno.args[0] ?? 301);
const BARS = ["energie", "data", "fit", "geluk"];
const START = Date.UTC(2026, 5, 1, 5), UUR = 3_600_000;
const fmt = new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", hour: "numeric", hour12: false });
const uurLokaal = (t: number) => Number(fmt.format(new Date(t)));
const nacht = (t: number) => { const u = uurLokaal(t); return u >= 22 || u < 7; };
const minBar = (b: any) => Math.min(...BARS.map((k) => b[k] ?? 50));
const cat = JSON.parse(await Deno.readTextFile(new URL("../../agents.json", import.meta.url))).agents;
const OBJ: Record<string, any> = {}; for (const a of cat) if (a.sim) OBJ[a.id] = a.sim;

const sim = await maakSim({ seed, start: START });
await sim.verzoek(1);
const eerste: Record<string, number> = {}, gebruikt: Record<string, Set<string>> = {}, laatst: Record<string, number> = {};
const nachtGezien: Record<string, boolean> = {}, versch: number[] = [];
const fouten: string[] = []; let beweringen = 0;
const gezien = new Map<string, string>();   // id → laatst gecontroleerde status
const klopt = (ok: boolean, wat: string) => { beweringen++; if (!ok) fouten.push(wat); };
let vorig: any[] = [];
function waarneem() {
  const t = sim.nu();
  for (const b of sim.state.bottys) {
    eerste[b.bid] ??= t; laatst[b.bid] = t; gebruikt[b.bid] ??= new Set();
    if (nacht(t)) nachtGezien[b.bid] = true;
    const o = b.doel?.soort === "zelfzorg" && OBJ[b.doel.obj];
    if (o && b.pos && Math.hypot(b.pos.x - o.x, b.pos.y - o.y) <= 75) gebruikt[b.bid].add(b.doel.obj);
  }
}
function controleer() {
  const nu = sim.nu();
  for (const [id, rij] of sim.brieven) {
    const l = rij.inhoud, was = gezien.get(id);
    if (was === l.status + l.v) continue; gezien.set(id, l.status + l.v);
    if (id === "claude") continue;
    // beginbewoners staan niet in de geboortelijst: zij begonnen bij het eerste verzoek
    const geb = sim.geboorten.find((g: any) => g.kind_id === l.bid) ?? (eerste[l.bid] === START + 1000 ? { t: START + 1000, immigrant: false } : undefined), t = l.geschreven;
    if (!was) {
      const f = l.feiten || {};
      if (f.min != null) klopt(!!geb && Math.abs((t - geb.t) / 60000 - f.min) <= 1.1, `${id} min ${f.min}`);
      if (f.kind != null) {
        const eigen = sim.geboorten.filter((g: any) => g.t <= t && (g.oudera_id === l.bid || g.ouderb_id === l.bid));
        // komt een ei uit in dezelfde tick als waarin ze schrijft, dan zijn beide aantallen waar
        const vooraf = eigen.filter((g: any) => g.t < t).length;
        klopt(f.kind >= vooraf && f.kind <= eigen.length, `${id} kind ${f.kind} (${vooraf}-${eigen.length})`);
        if (Deno.env.get("TOON_KIND") && vooraf !== eigen.length) console.error(id, "kind in zelfde tick:", f.kind, vooraf, eigen.length);
      }
      if (f.sinds) klopt((f.sinds === "aankomst") === !!geb?.immigrant || !!sim.state.bottys.find((b: any) => b.bid === l.bid)?.zwerver === (f.sinds === "aankomst"), `${id} sinds`);
      if (f.vriend) klopt(eerste[f.vriend.bid] != null && laatst[f.vriend.bid] >= t - (STAP + 1) * 1000, `${id} vriend`);
      if (f.nacht) klopt(!!nachtGezien[l.bid], `${id} nacht`);
      if (l.vraag.soort === "ding" && !l.vraag.van) klopt(!!geb && !gebruikt[l.bid]?.has(l.vraag.obj), `${id} nooit ${l.vraag.obj}`);
      if (l.vraag.soort === "licht" && !l.vraag.van) {
        let donker = false; for (let x = geb?.t ?? 0; x <= t && geb; x += 60_000) if (nacht(x)) donker = true;
        klopt(!!geb && !donker, `${id} licht`);
      }
      if (l.vraag.van) { const o = sim.brieven.get(l.vraag.van)?.inhoud; klopt(!!o && o.naar === id && (l.levens || []).some((x: any) => x.bid === l.bid), `${id} van`); }
    }
    if (l.geopend) klopt(!sim.state.bottys.some((b: any) => b.bid === l.bid), `${id} open terwijl schrijver leeft`);
    if (l.donker) klopt(nacht(l.donker.t), `${id} donker`);
    const a = l.antwoord;
    if (a && l.status === "beantwoord") {
      klopt(eerste[a.bid] != null && laatst[a.bid] >= a.t - (STAP + 1) * 1000, `${id} antwoorder`);
      if (l.vraag.soort === "licht") klopt(!nacht(a.t) && !!nachtGezien[a.bid], `${id} ochtend`);
      if (l.vraag.soort === "vriend") klopt(laatst[l.vraag.bid] >= a.t - (STAP + 1) * 1000, `${id} vriend leeft bij antwoord`);
      if (l.vraag.soort !== "vriend") klopt((sim.geboorten.find((g: any) => g.kind_id === a.bid)?.t ?? 0) > t || a.bid === l.bid, `${id} lezer was er al`);
      if (l.vraag.soort === "ding") klopt(a.obj === l.vraag.obj, `${id} object`);
    }
    if (l.status === "gesloten") klopt(!sim.state.bottys.some((b: any) => b.bid === l.vraag.bid), `${id} gesloten`);
  }
  vorig = sim.state.bottys.map((b: any) => ({ bid: b.bid, m: minBar(b), laag: b.laagT && nu - b.laagT < 120_000, n: b.brf?.echt ? Object.keys(b.brf.n || {}).length : null }));
}
waarneem(); controleer();
const EIND = START + Number(Deno.env.get("TOETS_UREN") ?? 96) * UUR, METEN = START + 24 * UUR;
let n = 0, barSom = 0, wakker = 0, brieftijd = 0, dagSom = 0, dagN = 0, uitp = 0, dood = 0, g0 = 0, stap = 0, leeg = false;
const nachten: number[] = []; let nm = 99, wasNacht = false;
const lichtSchemer = new Set<string>();
while (sim.nu() < EIND) {
  const meet = sim.nu() >= METEN, ds = sim.sterften.length;
  if (!meet) g0 = sim.geboorten.length;
  await sim.verzoek(STAP); stap++;
  const nn = nacht(sim.nu()), lev = sim.state.bottys.filter((b: any) => !b.bezigEi);
  if (!lev.length) leeg = true;
  if (meet) for (const x of sim.sterften.slice(ds)) {
    const v = vorig.find((y) => y.bid === x.bid); dood++;
    if (v && (v.m < 12 || v.laag)) uitp++;
    if (v?.n != null) versch.push(v.n);
  }
  if (nn && !wasNacht) for (const [id, r] of sim.brieven) if (r.vraag_soort === "licht" && (r.status === "open" || r.status === "dicht")) lichtSchemer.add(id);
  if (!nn && wasNacht && meet) { nachten.push(nm); nm = 99; }
  if (nn) nm = Math.min(nm, lev.length); wasNacht = nn;
  waarneem(); controleer();
  if (!meet) continue;
  for (const b of lev) if (!nn && b.doel?.soort !== "slapen") { wakker++; if (b.doel?.soort === "brief") brieftijd++; }
  if (stap % Math.max(1, Math.round(300 / STAP))) continue;
  if (!nn) { dagSom += lev.length; dagN++; }
  for (const b of lev) { n++; barSom += BARS.reduce((s, k) => s + (b[k] ?? 50), 0) / 4; }
}
const alle = [...sim.brieven.values()].filter((r) => r.id !== "claude").map((r) => r.inhoud);
const wortel = (l: any): any => { let x = l; while (x.naar && sim.brieven.has(x.naar)) x = sim.brieven.get(x.naar).inhoud; return x; };
const rijp24 = alle.filter((l) => ["ding", "vriend"].includes(l.vraag.soort) && l.geopend && l.geopend <= EIND - 24 * UUR || (["ding", "vriend"].includes(l.vraag.soort) && l.status === "gesloten" && l.geschreven <= EIND - 24 * UUR));
const licht = [...lichtSchemer].map((id) => wortel(sim.brieven.get(id).inhoud)).filter((l) => l.status !== "dicht" && l.status !== "open" || EIND - l.geschreven > 12 * UUR);
const tel = (xs: any[], f: (x: any) => string) => xs.reduce((o: any, x) => (o[f(x)] = (o[f(x)] || 0) + 1, o), {});
const wacht = alle.filter((l) => l.status === "beantwoord" && l.vraag.soort !== "licht" && l.geopend).map((l) => (l.beantwoord - l.geopend) / 60000).sort((a, b) => a - b);
console.log(JSON.stringify({ seed, arm, leeg, beweringen, fouten: fouten.slice(0, 12), n_fouten: fouten.length,
  brieven: alle.length, per_dag: alle.filter((l) => l.geschreven >= METEN).length / ((EIND - METEN) / (24 * UUR)), soorten: tel(alle, (l) => l.vraag.soort), status: tel(alle, (l) => l.vraag.soort + ":" + l.status),
  rijp24: rijp24.length, rijp24_af: rijp24.filter((l) => l.status !== "open" && l.status !== "dicht").length,
  max_levens: Math.max(0, ...alle.map((l) => (l.levens || []).length)), keten2: alle.filter((l) => (l.levens || []).length >= 2).length,
  licht_schemer: licht.length, licht_af: licht.filter((l) => l.status === "beantwoord").length, wacht_med: wacht[Math.floor(wacht.length / 2)] ?? null,
  claude: sim.brieven.get("claude")?.inhoud?.aantal ?? 0, stat: sim.state.ia_bucket?.brieven?.stat,
  vloer: sim.state.ia_bucket?.overleven?.stat?.vloer ?? 0, zorg_ai: (() => { const z = sim.state.ia_bucket?.zelfzorg?.stat || {}; return z.ai / Math.max(1, z.ai + z.zelf); })(),
  bars: barSom / Math.max(1, n), uitputting: uitp / Math.max(1, dood), dood, dag_gem: dagSom / Math.max(1, dagN), nacht_min: nachten,
  geboorten: sim.geboorten.length - g0, brieftijd: brieftijd / Math.max(1, wakker), objecten: versch.length ? versch.reduce((a, b) => a + b, 0) / versch.length : null }));
if (Deno.env.get("TOON")) for (const l of alle.slice(-Number(Deno.env.get("TOON")))) console.error(JSON.stringify(l));

if (Deno.env.get("DUMP")) await Deno.writeTextFile(Deno.env.get("DUMP")!, JSON.stringify([...sim.brieven.values()]));
