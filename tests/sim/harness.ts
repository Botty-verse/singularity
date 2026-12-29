// Headless simulatie-harnas voor supabase/functions/hive-tick/index.ts.
//
// Laadt de ECHTE tick-code, maar vervangt alles wat naar buiten gaat:
//   - fetch → een nep-database in het geheugen (hive_state, tick-gate, namenregister),
//     agents.json komt uit de repo, broadcasts worden weggegooid;
//   - Date.now → een gesimuleerde klok die het scenario zelf vooruitzet;
//   - Math.random → een geseede generator, zodat elke run reproduceerbaar is.
// Er wordt nooit met productie verbonden.
//
// Gebruik (één proces per run, want vlaggen zoals SPEL_MOTOR worden bij import gelezen):
//   const sim = await maakSim({ seed: 1, start: Date.UTC(2026, 5, 1, 6) });
//   await sim.verzoek(5);          // 5 sim-seconden verder + één tick-verzoek
//   sim.state.bottys[0].energie = 20;

const REPO = new URL("../../", import.meta.url);

function mulberry32(a: number) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Sim = {
  state: any;
  nu: () => number;
  /** Zet de gesimuleerde klok terug/vooruit (bv. elke toetsfase vanaf hetzelfde moment). */
  zetKlok: (ms: number) => void;
  verzoek: (seconden: number, body?: unknown) => Promise<any>;
  geboorten: any[];
  sterften: any[];
  brieven: Map<string, any>;
};

export async function maakSim(opties: { seed: number; start: number }): Promise<Sim> {
  // Klok + toeval
  let klok = opties.start;
  Date.now = () => klok;
  Math.random = mulberry32(opties.seed);
  // Ook ID's (maakId → crypto.randomUUID) uit de seed, anders is een run niet reproduceerbaar.
  const idRng = mulberry32(opties.seed * 7919 + 1);
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(idRng() * 16).toString(16)).join("");
  (crypto as any).randomUUID = () => `${hex(8)}-${hex(4)}-4${hex(3)}-8${hex(3)}-${hex(12)}`;

  Deno.env.set("SUPABASE_URL", "http://sim.local");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "sim-sleutel");

  const db: { state: any; namen: Set<string> } = { state: null, namen: new Set() };
  const geboorten: any[] = [];
  const sterften: any[] = [];
  const brieven = new Map<string, any>();   // v21: het archief (tabel brieven)
  // SIM_ZONDER_OBJ=id,id haalt objecten uit de wereld (toets-armen "zonder").
  const zonder = (Deno.env.get("SIM_ZONDER_OBJ") || "").split(",").filter(Boolean);
  const agentsCat = JSON.parse(await Deno.readTextFile(new URL("agents.json", REPO)));
  if (zonder.length) agentsCat.agents = agentsCat.agents.filter((a: any) => !zonder.includes(a.id));
  const agents = JSON.stringify(agentsCat);

  const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", ...extra } });

  globalThis.fetch = async (invoer: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const req = invoer instanceof Request ? invoer : new Request(String(invoer), init);
    const url = new URL(req.url);
    const pad = url.pathname;
    if (pad.endsWith("/agents.json")) return new Response(agents, { headers: { "Content-Type": "application/json" } });
    if (pad.startsWith("/realtime/")) return new Response(null, { status: 202 });
    const lees = async () => { const t = await req.text(); return t ? JSON.parse(t) : {}; };
    if (pad === "/rest/v1/rpc/acquire_hive_tick") return json(true);
    if (pad === "/rest/v1/rpc/release_hive_tick") return new Response(null, { status: 204 });
    if (pad === "/rest/v1/rpc/commit_hive_tick") {
      const p = await lees();
      db.state = structuredClone(p.p_state);
      for (const g of p.p_births || []) geboorten.push({ ...g, t: klok });
      for (const d of p.p_deaths || []) sterften.push({ ...d, t: klok });
      return json(true);
    }
    if (pad === "/rest/v1/rpc/claim_botty_naam") {
      const p = await lees();
      for (const k of p.p_kandidaten || []) {
        if (!/^[A-Z][a-z]{2,8}$/.test(k) || db.namen.has(k.toLowerCase())) continue;
        db.namen.add(k.toLowerCase()); return json(k);
      }
      return json(null);
    }
    if (pad === "/rest/v1/hive_state") {
      if (!db.state) return json({ code: "PGRST116", message: "geen rij", details: null, hint: null }, 406);
      return json(structuredClone(db.state));
    }
    if (pad === "/rest/v1/brieven") { for (const r of [await lees()].flat()) if (r?.id) brieven.set(r.id, r); return json([], 201); }
    if (pad === "/rest/v1/bezoeker_pings") return new Response(null, { status: 200, headers: { "Content-Range": "*/1" } });
    return json([]);
  };

  // Deno.serve onderscheppen: we willen de handler, geen poort.
  let handler: ((req: Request) => Promise<Response>) | null = null;
  (Deno as any).serve = (h: any) => { handler = typeof h === "function" ? h : h.handler; return { finished: Promise.resolve(), shutdown() {} }; };

  await import(new URL("supabase/functions/hive-tick/index.ts", REPO).href);
  if (!handler) throw new Error("hive-tick registreerde geen handler");

  const sim: Sim = {
    get state() { return db.state; },
    set state(s: any) { db.state = s; },
    nu: () => klok,
    zetKlok: (ms: number) => { klok = ms; },
    geboorten, sterften, brieven,
    async verzoek(seconden: number, body?: unknown) {
      klok += Math.round(seconden * 1000);
      const res = await handler!(new Request("http://sim.local/hive-tick", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: body === undefined ? "" : JSON.stringify(body),
      }));
      const t = await res.text();
      try { return JSON.parse(t); } catch (_) { return { status: res.status, tekst: t }; }
    },
  } as Sim;
  return sim;
}
