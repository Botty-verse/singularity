// Draait de Hivenet-toets: 3 armen × 2 werelden × N seeds; gepaarde tekentoets per seed.
//   deno run -A --no-check tests/sim/hivenet-rapport.ts 20 1
const N = Number(Deno.args[0] ?? 20), EERSTE = Number(Deno.args[1] ?? 1);
const deno = Deno.execPath(), toets = new URL("./hivenet-toets.ts", import.meta.url).pathname;
async function run(seed: number, arm: string, wereld: string) {
  const out = await new Deno.Command(deno, { args: ["run", "-A", "--no-check", "--quiet", toets, String(seed)],
    env: { ARM: arm, WERELD: wereld }, stdout: "piped", stderr: "piped" }).output();
  const r = new TextDecoder().decode(out.stdout).trim().split("\n"); return JSON.parse(r[r.length - 1]);
}
const res: any[] = [];
for (let s = EERSTE; s < EERSTE + N; s++) {
  const runs = await Promise.all(["stil", "veranderlijk"].flatMap((w) => ["zelf", "blind", "kritisch"].map((a) => run(s, a, w))));
  res.push(runs); console.error(`seed ${s} klaar`);
}
const gem = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
function binom(k: number, n: number) { let c = 1, t = 0; const p: number[] = []; for (let i = 0; i <= n; i++) { p.push(c); c = c * (n - i) / (i + 1); }
  for (let i = Math.max(k, n - k); i <= n; i++) t += p[i]; return n ? Math.min(1, 2 * t / 2 ** n) : 1; }
const pak = (w: string, a: string, m: string) => res.map((rs) => rs.find((r: any) => r.wereld === w && r.arm === a)[m]);
function vergelijk(x: number[], y: number[], lagerBeter: boolean) {
  const d = x.map((v, i) => v - y[i]); const w = d.filter((v) => lagerBeter ? v < 0 : v > 0).length, l = d.filter((v) => lagerBeter ? v > 0 : v < 0).length;
  return `${w}–${l} (p=${binom(w, w + l).toFixed(3)})`;
}
console.log(`\nN = ${N} seeds (${EERSTE}–${EERSTE + N - 1})\n`);
for (const w of ["stil", "veranderlijk"]) {
  console.log(`### wereld: ${w}\n\n| maat | zelf | blind | kritisch | kritisch vs zelf | blind vs zelf | kritisch vs blind |\n|---|---|---|---|---|---|---|`);
  for (const [m, lb] of [["nieuwkomer_mis", true], ["na_wissel_mis", true], ["bars", false], ["raadpleeg", false]] as [string, boolean][]) {
    if (w === "stil" && m === "na_wissel_mis") continue;
    const Z = pak(w, "zelf", m), B = pak(w, "blind", m), K = pak(w, "kritisch", m);
    console.log(`| ${m} | ${gem(Z).toFixed(3)} | ${gem(B).toFixed(3)} | ${gem(K).toFixed(3)} | ${vergelijk(K, Z, lb)} | ${vergelijk(B, Z, lb)} | ${vergelijk(K, B, lb)} |`);
  }
  console.log("");
}
await Deno.writeTextFile(new URL(`./hivenet-rapport-${EERSTE}-${EERSTE + N - 1}.json`, import.meta.url), JSON.stringify(res, null, 1));
