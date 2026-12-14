// docs/fo-onderwatertaal.md §8 — de toets die de Onderwatertaal mag laten zakken.
// Eén run = één seed, één arm:  ARM = uit (A, telepathie) | oppervlakte (B) | vast (C) | adaptief (D)
// Productie-achtig (verzorger aan, Hivenet kritisch). 30 min opwarmen, dan 120 min meten met elke
// 5 min een nieuwkomer. De wereld verandert: elke 15 min valt het meest vertrouwde object van een
// drive uit (SIM_KAPOT, zoals in de Hivenet-toets), zodat er storingen te melden zijn.
// Maten (vooraf vastgelegd):
//   lg_per_kennis — lettergrepen (incl. echo's, herhalingen, aanwijzen) per overgedragen overtuiging
//   echo_ok       — aandeel geslaagde echo's (eerste poging)
//   zipf_rho      — Spearman(gebruiksfrequentie, lengte) over het woordenboek van de hive (einde)
//   nieuwkomer_mis, na_storing_mis, bars — zoals in de Hivenet-toets
//   ARM=adaptief deno run -A --no-check tests/sim/onderwater-toets.ts 41
const arm = Deno.env.get("ARM") ?? "adaptief";
Deno.env.set("ONDERWATERTAAL", arm);
Deno.env.set("STORINGEN", "uit");   // storingen komen hier gecontroleerd via SIM_KAPOT
const { maakSim } = await import("./harness.ts");
const seed = Number(Deno.args[0] ?? 41);
const BARS = ["energie", "data", "fit", "geluk"];
const agents = JSON.parse(await Deno.readTextFile(new URL("../../agents.json", import.meta.url)));
const OBJ: { id: string; stat: string }[] = (agents.agents || []).filter((a: any) => a.stat && a.sim).map((a: any) => ({ id: a.id, stat: a.stat }));
const statVan = (id: string) => OBJ.find((o) => o.id === id)?.stat;

const sim = await maakSim({ seed, start: Date.UTC(2026, 5, 1, 6) });
await sim.verzoek(1);
for (const b of sim.state.bottys) b.geboren = sim.nu() - 900_000;
for (let i = 0; i < 360; i++) await sim.verzoek(5);              // 30 min opwarmen
const stat0 = { ...(sim.state.ia_bucket?.onderwater?.stat || {}) };

let kapot = "", wisselTot = 0;
const nieuw: Record<string, number> = {};
let nMis = 0, nZorg = 0, wMis = 0, wZorg = 0, barSom = 0, barN = 0;
for (let i = 1; i <= 1440; i++) {                                  // 120 min meten
  const t = i * 5;
  if (t % 900 === 0) {
    const D = BARS[(t / 900) % 4];
    let best = "", bw = -1;
    for (const o of OBJ) if (o.stat === D && o.id !== kapot) {
      const w = sim.state.bottys.reduce((s: number, b: any) => s + (b.brein?.[D]?.[o.id] ?? 0.5), 0);
      if (w > bw) { bw = w; best = o.id; }
    }
    kapot = best; Deno.env.set("SIM_KAPOT", kapot); wisselTot = t + 300;
  }
  let body: any = undefined;
  if (t % 300 === 0) {
    const levend = sim.state.bottys.filter((b: any) => !b.bezigEi);
    if (levend.length >= 12) { const oud = levend.sort((a: any, b: any) => a.geboren - b.geboren)[0]; sim.state.bottys.splice(sim.state.bottys.indexOf(oud), 1); }
    body = { actie: "nieuwe_botty", aantal: 1 };
  }
  const voor = new Set(sim.state.bottys.map((b: any) => b.bid));
  await sim.verzoek(5, body);
  for (const b of sim.state.bottys) if (!voor.has(b.bid) && body) { nieuw[b.bid] = t; b.data = 25; }
  for (const b of sim.state.bottys) {
    if (b.bezigEi) continue;
    barSom += BARS.reduce((s, k) => s + (b[k] ?? 50), 0) / 4; barN++;
    const d = b.doel;
    if (d?.soort !== "zelfzorg" || d.spel || !BARS.includes(d.stat)) continue;
    const fout = statVan(d.obj) !== d.stat || d.obj === kapot;
    if (nieuw[b.bid] !== undefined && t - nieuw[b.bid] <= 600) { nZorg++; if (fout) nMis++; }
    if (t < wisselTot) { wZorg++; if (d.obj === kapot) wMis++; }
  }
}
Deno.env.delete("SIM_KAPOT");
const ow = sim.state.ia_bucket?.onderwater || {};
const s1 = ow.stat || {};
const d = (k: string) => (s1[k] || 0) - (stat0[k] || 0);
// Spearman over het woordenboek van de hive (alleen gebruikte betekenissen)
const wb = Object.values(ow.wb || {}).filter((x: any) => x[1] > 0) as [string, number, number][];
function rang(v: number[]) { const idx = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]); const r = new Array(v.length);
  for (let i = 0; i < idx.length;) { let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++; for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2; i = j + 1; } return r; }
function spearman(x: number[], y: number[]) { if (x.length < 4) return 0; const rx = rang(x), ry = rang(y), n = x.length;
  const mx = rx.reduce((a, b) => a + b, 0) / n, my = ry.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sx = 0, sy = 0; for (let i = 0; i < n; i++) { sxy += (rx[i] - mx) * (ry[i] - my); sx += (rx[i] - mx) ** 2; sy += (ry[i] - my) ** 2; }
  return sx && sy ? sxy / Math.sqrt(sx * sy) : 0; }
const zipf = spearman(wb.map((x) => x[1]), wb.map((x) => Math.round(x[0].length / 2)));
const lengte = wb.length ? wb.reduce((s, x) => s + x[0].length / 2, 0) / wb.length : 0;
console.log(JSON.stringify({ seed, arm, lg_per_kennis: d("kennis") ? d("lg") / d("kennis") : null, kennis: d("kennis"),
  echo_ok: d("echoN") ? d("echoOk") / d("echoN") : null, ostensie: d("ost"), afk: d("afk"), afkOk: d("afkOk"), vraag: d("vraag"), antw: d("antw"),
  storing: d("storing"), idioom: d("idioom"), zipf_rho: zipf, woorden: wb.length, gem_lengte: lengte,
  nieuwkomer_mis: nZorg ? nMis / nZorg : 0, nieuwkomer_zorg: nZorg, na_storing_mis: wZorg ? wMis / wZorg : 0, bars: barSom / barN,
  kort: wb.sort((a, b) => b[1] - a[1]).slice(0, 8).map((x) => x[0] + ":" + x[1]) }));
