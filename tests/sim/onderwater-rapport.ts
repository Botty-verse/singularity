// Rapport bij tests/sim/onderwater-toets.ts — beslisregels uit docs/fo-onderwatertaal.md §8.
//   deno run -A tests/sim/onderwater-rapport.ts tests/sim/onderwater-data-41-60.jsonl
const rijen = (await Deno.readTextFile(Deno.args[0])).trim().split("\n").map((l) => JSON.parse(l));
const arm = (a: string) => new Map(rijen.filter((r) => r.arm === a).map((r) => [r.seed, r]));
const A = arm("uit"), B = arm("oppervlakte"), C = arm("vast"), D = arm("adaptief");
const seeds = [...D.keys()].filter((s) => A.has(s) && B.has(s) && C.has(s)).sort((x, y) => x - y);
const gem = (m: Map<number, any>, k: string) => seeds.reduce((s, x) => s + (m.get(x)[k] ?? 0), 0) / seeds.length;
const tel = (f: (s: number) => boolean) => seeds.filter(f).length;
console.log("seeds:", seeds.length);
console.log("gemiddelden        A uit   B opp   C vast  D adapt");
for (const k of ["lg_per_kennis", "echo_ok", "zipf_rho", "gem_lengte", "nieuwkomer_mis", "na_storing_mis", "bars", "kennis", "ostensie", "storing", "antw", "idioom"])
  console.log(k.padEnd(18), [A, B, C, D].map((m) => gem(m, k).toFixed(3).padStart(7)).join(" "));
const h1n = tel((s) => D.get(s).lg_per_kennis <= 0.7 * C.get(s).lg_per_kennis);
const echoD = gem(D, "echo_ok");
console.log(`H1 D ≥30% minder lg/kennis dan C: ${h1n}/${seeds.length} seeds (eis ≥15) · echo_ok D gem ${(echoD * 100).toFixed(1)}% (eis ≥90%) → ${h1n >= 15 && echoD >= 0.9 ? "GEHAALD" : "NIET gehaald"}`);
const h2n = tel((s) => D.get(s).zipf_rho <= -0.3);
console.log(`H2 zipf_rho ≤ −0,3 in D: ${h2n}/${seeds.length} (eis ≥15) → ${h2n >= 15 ? "GEHAALD" : "NIET gehaald"}`);
const h3n = tel((s) => D.get(s).nieuwkomer_mis < B.get(s).nieuwkomer_mis);
console.log(`H3 D minder nieuwkomer_mis dan B: ${h3n}/${seeds.length} (eis ≥14) → ${h3n >= 14 ? "GEHAALD" : "NIET gehaald"}`);
const h4n = tel((s) => D.get(s).na_storing_mis < A.get(s).na_storing_mis);
console.log(`H4 D minder na_storing_mis dan A: ${h4n}/${seeds.length} (eis: meerderheid) → ${h4n > seeds.length / 2 ? "GEHAALD" : "NIET gehaald"}`);
const f1 = echoD < 0.8, f2n = tel((s) => D.get(s).bars < A.get(s).bars - 1);
console.log(`Faalregel echo_ok D < 80%: ${f1 ? "GERAAKT" : "niet geraakt"} · bars D >1 punt onder A: ${f2n}/${seeds.length} (≥14 = geraakt) → ${f2n >= 14 ? "GERAAKT" : "niet geraakt"}`);
const dc = tel((s) => D.get(s).lg_per_kennis < C.get(s).lg_per_kennis);
console.log(`(info) D zuiniger dan C: ${dc}/${seeds.length} · D vs C lg/kennis −${((1 - gem(D, "lg_per_kennis") / gem(C, "lg_per_kennis")) * 100).toFixed(1)}%`);
