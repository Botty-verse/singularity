// Beslisregels uit docs/fo-overleven.md §5.  deno run -A tests/sim/overleven-rapport.ts overleven-data-101-120.jsonl
const pad = Deno.args[0] ?? "overleven-data-101-120.jsonl";
const rijen = (await Deno.readTextFile(new URL(pad, import.meta.url))).trim().split("\n").map((l) => JSON.parse(l));
const gem = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
const arm = (a: string) => rijen.filter((r) => r.arm === a).sort((p, q) => p.seed - q.seed);
const samen: Record<string, any> = {};
for (const a of ["uit", "aan"]) {
  const R = arm(a);
  const mins = R.flatMap((r) => r.nacht_min), vloer = R.flatMap((r) => r.nacht_vloer);
  const verdeling: Record<number, number> = {};
  for (const m of mins) verdeling[m] = (verdeling[m] || 0) + 1;
  samen[a] = {
    runs: R.length, nachten: mins.length,
    vloer_nachten: gem(vloer), nacht_min_gem: gem(mins), nacht_min_waarden: Object.keys(verdeling).length, nacht_min_verdeling: verdeling,
    over_tijd: gem(R.map((r) => r.over_tijd)), dag_gem: gem(R.map((r) => r.dag_gem)), dag_max: Math.max(...R.map((r) => r.dag_max)),
    bars: gem(R.map((r) => r.bars)), uitgestorven: R.filter((r) => r.uitgestorven).length,
    geboorten_per_dag: gem(R.map((r) => r.geboorten_per_dag)), sterften_per_dag: gem(R.map((r) => r.sterften_per_dag)),
    ouderdom_uur_gem: gem(R.map((r) => r.ouderdom_uur_gem).filter((x) => x != null)), ouderdom_uur_sd: gem(R.map((r) => r.ouderdom_uur_sd).filter((x) => x != null)),
    zwervers_per_run: gem(R.map((r) => r.zwervers)), nesten_per_run: gem(R.map((r) => r.nesten)),
    uitputting_aandeel: gem(R.map((r) => (r.oorzaak.uitputting || 0) / Math.max(1, Object.values(r.oorzaak as Record<string, number>).reduce((a, b) => a + b, 0)))),
  };
}
const A = samen.aan, U = samen.uit;
const eisen = {
  K1_vangnet_lt_10pct_nachten: A.vloer_nachten < 0.10,
  K2_nachtmin_gem_ge_5_en_3_waarden: A.nacht_min_gem >= 5 && A.nacht_min_waarden >= 3,
  K3_gerekt_lt_1pct: A.over_tijd < 0.01,
  K4_dag_7_10_max_12: A.dag_gem >= 7 && A.dag_gem <= 10 && A.dag_max <= 12,
  K5_bars_niet_2_slechter: A.bars >= U.bars - 2,
  K6_niet_uitgestorven: A.uitgestorven === 0,
};
console.log(JSON.stringify({ samen, eisen, besluit: Object.values(eisen).every(Boolean) ? "AAN" : "UIT" }, null, 1));
