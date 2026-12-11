// Draait de stem-toets in drie armen over N seeds en vat samen (gemiddelde ± SE,
// gepaarde verschillen per seed + tekentoets).
//   deno run -A --no-check tests/sim/stem-rapport.ts 20 11
const N = Number(Deno.args[0] ?? 10), EERSTE = Number(Deno.args[1] ?? 1);
const deno = Deno.execPath(), toets = new URL("./stem-toets.ts", import.meta.url).pathname;
async function run(seed: number, arm: string) {
  const out = await new Deno.Command(deno, { args: ["run", "-A", "--no-check", "--quiet", toets, String(seed)],
    env: { ARM: arm }, stdout: "piped", stderr: "piped" }).output();
  const r = new TextDecoder().decode(out.stdout).trim().split("\n"); return JSON.parse(r[r.length - 1]);
}
const res: any[] = [];
for (let s = EERSTE; s < EERSTE + N; s++) {
  const [A, B, C] = await Promise.all([run(s, "stem"), run(s, "geen-stem"), run(s, "woordenloos")]);
  res.push({ seed: s, A, B, C }); console.error(`seed ${s} klaar`);
}
const gem = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
const se = (x: number[]) => { const m = gem(x); return Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1) / x.length); };
function binom(k: number, n: number) { let c = 1, t = 0; const p: number[] = []; for (let i = 0; i <= n; i++) { p.push(c); c = c * (n - i) / (i + 1); }
  for (let i = Math.max(k, n - k); i <= n; i++) t += p[i]; return Math.min(1, 2 * t / 2 ** n); }
function rij(naam: string, f: (r: any) => number, lagerBeter = true) {
  const a = res.map((r) => f(r.A)), b = res.map((r) => f(r.B)), c = res.map((r) => f(r.C));
  const tel = (x: number[], y: number[]) => { const d = x.map((v, i) => v - y[i]); const w = d.filter((v) => lagerBeter ? v < 0 : v > 0).length, l = d.filter((v) => lagerBeter ? v > 0 : v < 0).length; return `${w}–${l} (p=${binom(w, w + l).toFixed(3)})`; };
  console.log(`| ${naam} | ${gem(a).toFixed(1)} ± ${se(a).toFixed(1)} | ${gem(b).toFixed(1)} ± ${se(b).toFixed(1)} | ${gem(c).toFixed(1)} ± ${se(c).toFixed(1)} | ${tel(a, b)} | ${tel(a, c)} |`);
}
console.log(`\nN = ${N} seeds (${EERSTE}–${EERSTE + N - 1})\n`);
console.log("| maat | A stem | B geen stem | C woordenloos | A beter–slechter dan B | A beter–slechter dan C |");
console.log("|---|---|---|---|---|---|");
rij("wissel: t_wissel (s)", (x) => x.wissel.t_wissel);
rij("wissel: t_herstel (s)", (x) => x.wissel.t_herstel);
rij("onverwacht: t_herstel (s)", (x) => x.onverwacht.t_herstel);
rij("onverwacht: misgrepen", (x) => x.onverwacht.misgrepen);
rij("kosten: t_herstel (s)", (x) => x.kosten.t_herstel);
rij("eigen woorden per Botty", (x) => x.woordenPerBotty, false);
rij("keer gesproken (toets)", (x) => x.gesproken, false);
await Deno.writeTextFile(new URL(`./stem-rapport-${EERSTE}-${EERSTE + N - 1}.json`, import.meta.url), JSON.stringify(res, null, 1));
