// Vat brieven-toets.ts samen tegen docs/fo-brieven.md §5.
//   deno run -A tests/sim/brieven-rapport.ts tests/sim/brieven-data-301-320.jsonl
const rijen = (await Deno.readTextFile(Deno.args[0])).trim().split("\n").map((r) => JSON.parse(r));
const aan = rijen.filter((r) => r.arm === "aan"), uit = rijen.filter((r) => r.arm === "uit");
const gem = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const som = (rs: any[], f: (r: any) => number) => rs.reduce((a, r) => a + f(r), 0);
const g = (rs: any[], k: string) => gem(rs.map((r) => r[k]));
// gepaard bootstrap-interval van het verschil aan − uit
let zaad = 7; const rnd = () => (zaad = (zaad * 1103515245 + 12345) % 2147483648) / 2147483648;
function bi(f: (r: any) => number) {
  const d = aan.map((r) => f(r) - f(uit.find((u) => u.seed === r.seed)));
  const b = Array.from({ length: 4000 }, () => gem(d.map(() => d[Math.floor(rnd() * d.length)]))).sort((p, q) => p - q);
  return { verschil: +gem(d).toFixed(3), bi95: [+b[100].toFixed(3), +b[3899].toFixed(3)] };
}
const nm = (r: any) => gem(r.nacht_min);
const B6 = { bars: bi((r) => r.bars), uitputting: bi((r) => r.uitputting), dag: bi((r) => r.dag_gem), nacht: bi(nm), geboorten: g(aan, "geboorten") / g(uit, "geboorten") };
const w = { B1: som(aan, (r) => r.n_fouten), B2: som(aan, (r) => r.rijp24_af) / som(aan, (r) => r.rijp24), B3: g(aan, "per_dag"),
  B4: aan.filter((r) => r.max_levens >= 2).length / aan.length, B5: som(aan, (r) => r.licht_af) / som(aan, (r) => r.licht_schemer), B7: g(aan, "brieftijd") };
console.log(JSON.stringify({ runs: [aan.length, uit.length], beweringen: som(aan, (r) => r.beweringen), waarden: w, B6,
  gehaald: { B1: w.B1 === 0, B2: w.B2 >= .8, B3: w.B3 >= 3, B4: w.B4 >= .5, B5: w.B5 >= .7,
    B6: B6.bars.verschil >= -1.5 && B6.uitputting.verschil <= .01 && B6.dag.verschil >= -.5 && B6.nacht.verschil >= -.5 && B6.geboorten >= .9, B7: w.B7 <= .08 },
  verkennend: { objecten: bi((r) => r.objecten), objecten_gem: [g(uit, "objecten"), g(aan, "objecten")], brieven: som(aan, (r) => r.brieven), rijp24: som(aan, (r) => r.rijp24),
    licht_schemer: som(aan, (r) => r.licht_schemer), max_levens: Math.max(...aan.map((r) => r.max_levens)), max_levens_gem: g(aan, "max_levens"), wacht_med_min: g(aan, "wacht_med"),
    zon_metingen: som(aan, (r) => r.claude), bars: [g(uit, "bars"), g(aan, "bars")], dag: [g(uit, "dag_gem"), g(aan, "dag_gem")], nacht: [gem(uit.map(nm)), gem(aan.map(nm))], uitgestorven: rijen.filter((r) => r.leeg).length } }, null, 1));
