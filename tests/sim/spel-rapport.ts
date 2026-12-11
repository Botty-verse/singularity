// Draait de spel-toets over N seeds in beide armen en vat samen (gemiddelde ± SE,
// gepaarde verschillen per seed, en een eenvoudige tekentoets).
//   deno run -A --no-check tests/sim/spel-rapport.ts 10
const N = Number(Deno.args[0] ?? 10);
const EERSTE = Number(Deno.args[1] ?? 1);   // eerste seed (nieuwe seeds = geen afstemming op gezien toeval)
const deno = Deno.execPath();
const toets = new URL("./spel-toets.ts", import.meta.url).pathname;

async function run(seed: number, arm: "aan" | "uit") {
  const out = await new Deno.Command(deno, {
    args: ["run", "-A", "--no-check", "--quiet", toets, String(seed)],
    env: { SPEL_MOTOR: arm }, stdout: "piped", stderr: "piped",
  }).output();
  const regels = new TextDecoder().decode(out.stdout).trim().split("\n");
  return JSON.parse(regels[regels.length - 1]);
}

const res: { seed: number; spel: any; geen: any }[] = [];
for (let s = EERSTE; s < EERSTE + N; s++) {
  const [spel, geen] = await Promise.all([run(s, "aan"), run(s, "uit")]);
  res.push({ seed: s, spel, geen });
  console.error(`seed ${s} klaar`);
}

const gem = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const se = (xs: number[]) => { const m = gem(xs); return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1) / xs.length); };
const f = (x: number) => x.toFixed(2);
function regel(naam: string, a: number[], b: number[], lagerBeter: boolean) {
  const d = a.map((x, i) => x - b[i]);
  const winst = d.filter((x) => (lagerBeter ? x < 0 : x > 0)).length;
  const verlies = d.filter((x) => (lagerBeter ? x > 0 : x < 0)).length;
  console.log(`| ${naam} | ${f(gem(a))} ± ${f(se(a))} | ${f(gem(b))} ± ${f(se(b))} | ${f(gem(d))} ± ${f(se(d))} | ${winst}–${verlies} |`);
}

console.log(`\nN = ${N} seeds per arm (seeds ${EERSTE}–${EERSTE + N - 1})\n`);
console.log("| maat | spel | geen spel | verschil (spel − geen) | seeds beter–slechter voor spel |");
console.log("|---|---|---|---|---|");
regel("dekking geldige paren", res.map((r) => r.spel.dekking.geldig), res.map((r) => r.geen.dekking.geldig), false);
regel("ongeldige paren afgewezen", res.map((r) => r.spel.dekking.ongeldigAfgewezen), res.map((r) => r.geen.dekking.ongeldigAfgewezen), false);
for (const v of ["tekort", "onverwacht"]) {
  const tA = res.map((r) => gem(Object.values(r.spel.varianten[v]).map((x: any) => x.t_herstel)));
  const tB = res.map((r) => gem(Object.values(r.geen.varianten[v]).map((x: any) => x.t_herstel)));
  const mA = res.map((r) => gem(Object.values(r.spel.varianten[v]).map((x: any) => x.misgrepen)));
  const mB = res.map((r) => gem(Object.values(r.geen.varianten[v]).map((x: any) => x.misgrepen)));
  regel(`${v}: t_herstel (s)`, tA, tB, true);
  regel(`${v}: misgrepen`, mA, mB, true);
}
regel("speelfase: speel-doelen", res.map((r) => r.spel.speelfase.spelDoelen), res.map((r) => r.geen.speelfase.spelDoelen), false);
await Deno.writeTextFile(new URL(`./spel-rapport-${EERSTE}-${EERSTE + N - 1}.json`, import.meta.url), JSON.stringify(res, null, 1));
