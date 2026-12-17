// Beslisregels uit docs/fo-zelfzorg.md §5.  deno run -A tests/sim/zelfzorg-rapport.ts zelfzorg-data-201-220.jsonl
const pad = Deno.args[0] ?? "zelfzorg-data-201-220.jsonl";
const rijen = (await Deno.readTextFile(new URL(pad, import.meta.url))).trim().split("\n").map((l) => JSON.parse(l));
const gem = (v: number[]) => v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN;
function slope(p: number[][]) {   // kind op midouder
  const mx = gem(p.map((x) => x[0])), my = gem(p.map((x) => x[1]));
  let sxy = 0, sxx = 0; for (const [x, y] of p) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; }
  return sxx ? sxy / sxx : NaN;
}
const samen: Record<string, any> = {};
for (const arm of ["v19", "v20"]) for (const zorg of ["aan", "uit"]) {
  const R = rijen.filter((r) => r.arm === arm && r.zorg === zorg);
  if (!R.length) continue;
  const mins = R.flatMap((r) => r.nacht_min), vloer = R.flatMap((r) => r.nacht_vloer), paren = R.flatMap((r) => r.paren);
  samen[arm + "_zorg_" + zorg] = {
    runs: R.length, bar_lt12: gem(R.map((r) => r.bar_lt12)), echte_uitputting: gem(R.map((r) => r.echte_uitputting)),
    ouderdom_aandeel: gem(R.map((r) => r.ouderdom_aandeel)), zorgafh: gem(R.map((r) => r.zorgafh)),
    zelfzorg_tijd: gem(R.map((r) => r.zelfzorg_tijd)), leer_per_botty_uur: gem(R.map((r) => r.leer_per_botty_uur)),
    pas_oud_t_jong: gem(R.map((r) => r.pas_oud).filter((x) => x != null)) / gem(R.map((r) => r.pas_jong).filter((x) => x != null)),
    h2: slope(paren), paren: paren.length,
    vloer_nachten: gem(vloer), nacht_min_gem: gem(mins), nacht_min_waarden: new Set(mins).size,
    over_tijd: gem(R.map((r) => r.over_tijd)), dag_gem: gem(R.map((r) => r.dag_gem)), dag_max: Math.max(...R.map((r) => r.dag_max)),
    bars: gem(R.map((r) => r.bars)), uitgestorven: R.filter((r) => r.uitgestorven).length,
    geboorten_per_dag: gem(R.map((r) => r.geboorten_per_dag)), sterften_per_dag: gem(R.map((r) => r.sterften_per_dag)),
  };
}
const A = samen.v20_zorg_aan, U = samen.v20_zorg_uit, B = samen.v19_zorg_aan;
const eisen = {
  Z1_zonder_zorg_bar_lt12_lt_2pct: U.bar_lt12 < 0.02,
  Z2_echte_uitputting_lt_5pct_ouderdom_ge_85pct: A.echte_uitputting < 0.05 && A.ouderdom_aandeel >= 0.85,
  Z3_zorgafh_lt_25pct: A.zorgafh < 0.25,
  Z4_zelfzorg_tijd_15_40pct: A.zelfzorg_tijd >= 0.15 && A.zelfzorg_tijd <= 0.40,
  Z5_h2_0_1_tot_0_4_ge_200_paren: A.paren >= 200 && A.h2 >= 0.1 && A.h2 <= 0.4,
  Z6_v19_eisen: A.vloer_nachten < 0.10 && A.nacht_min_gem >= 5 && A.nacht_min_waarden >= 3 && A.over_tijd < 0.01
    && A.dag_gem >= 7 && A.dag_gem <= 10 && A.dag_max <= 12 && A.bars >= B.bars - 2 && A.uitgestorven === 0,
  Z7_leren_ge_90pct: A.leer_per_botty_uur >= 0.9 * B.leer_per_botty_uur,
  Z8_oud_trager_le_80pct: A.pas_oud_t_jong <= 0.8,
};
console.log(JSON.stringify({ samen, eisen, besluit: Object.values(eisen).every(Boolean) ? "AAN" : "UIT" }, null, 1));
