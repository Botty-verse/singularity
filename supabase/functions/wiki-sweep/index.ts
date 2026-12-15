// wiki-sweep — vult de encyclopedie van de hive met Nederlandse Wikipedia-samenvattingen.
// Draait elk uur via pg_cron (beschermd met x-sweep-key). Per run hooguit ~20 titels:
//   1. objecten  — elk Construct-object met een "wiki"-titel in agents.json (ververst na 7 dagen);
//   2. woorden   — woorden die bezoekers de hive aanleerden (tabel gevoerd), gefilterd;
//   3. links     — een paar artikelen waar de object-artikelen naar verwijzen (verkennen).
// Veiligheid (klaslokaal): alleen nl.wikipedia, alleen de inleiding (1–2 zinnen, platte tekst),
// doorverwijspagina's overgeslagen, filter op ongepaste woorden in titel én tekst.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SWEEP_KEY = Deno.env.get("SWEEP_KEY") ?? "";
const API = "https://nl.wikipedia.org/w/api.php";
const UA = "BottyVerse-Hive/1.0 (https://hive.ramonmoorlag.nl)";
const AGENTS_URL = "https://hive.ramonmoorlag.nl/agents.json";
const VERS_DAGEN = 7, MAX_PER_RUN = 20;
const VERBODEN = ["kut", "lul", "hoer", "slet", "neuk", "fuck", "shit", "cunt", "dick", "cock", "porno", "porn", "seks", "sex",
  "nazi", "hitler", "neger", "nigg", "homo", "fag", "verkracht", "rape", "anus", "penis", "vagina", "tering", "kanker",
  "zelfmoord", "suïcide", "moord", "drug", "cocaïne", "heroïne", "terror", "oorlog", "genocide", "bitch", "erotiek", "prostitu"];

function veilig(t: string): boolean { const s = (t || "").toLowerCase(); return !VERBODEN.some((v) => s.includes(v)); }
function kort(t: string): string {
  const zinnen = (t || "").replace(/\s+/g, " ").trim().match(/[^.!?]+[.!?]+/g) || [t];
  let uit = ""; for (const z of zinnen) { if ((uit + z).length > 300) break; uit += z; if (uit.length > 120) break; }
  return (uit || t.slice(0, 300)).trim();
}
// Beleefd naar Wikipedia: hooguit ~1 verzoek per 1,2 s, en bij 429 de gevraagde wachttijd
// respecteren (max 30 s) en hooguit 2× opnieuw proberen.
let laatsteVerzoek = 0;
const slaap = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function api(params: Record<string, string>) {
  const u = new URL(API); for (const [k, v] of Object.entries({ format: "json", formatversion: "2", maxlag: "5", ...params })) u.searchParams.set(k, v);
  for (let poging = 0; poging < 3; poging++) {
    const wacht = laatsteVerzoek + 1200 - Date.now(); if (wacht > 0) await slaap(wacht);
    laatsteVerzoek = Date.now();
    const r = await fetch(u, { headers: { "User-Agent": UA, "Api-User-Agent": UA }, signal: AbortSignal.timeout(8000) });
    if (r.status === 429 || r.status === 503) {
      const na = Math.min(30, Number(r.headers.get("retry-after")) || 10);
      await r.body?.cancel(); await slaap(na * 1000); continue;
    }
    if (!r.ok) throw new Error("wiki " + r.status);
    return await r.json();
  }
  throw new Error("wiki: te vaak 429");
}
type Samenvatting = { gevraagd: string; titel: string; tekst: string | null; url: string | null };
function lees(p: any, gevraagd: string): Samenvatting {
  const doorverwijs = p.pageprops && "disambiguation" in p.pageprops;
  const tekst = !p.missing && !doorverwijs && p.extract ? kort(p.extract) : null;
  const ok = !!tekst && tekst.length >= 30 && veilig(p.title) && veilig(tekst);
  return { gevraagd, titel: p.title, tekst: ok ? tekst : null, url: ok ? p.fullurl : null };
}
const EXTRACT = { prop: "extracts|pageprops|info", exintro: "1", explaintext: "1", exlimit: "20", inprop: "url", redirects: "1" };
// Samenvattingen voor een lijst titels (≤ 20 per verzoek); doorverwijspagina's en lege vallen uit.
async function samenvattingen(titels: string[]): Promise<Samenvatting[]> {
  if (!titels.length) return [];
  // TextExtracts levert bij veel titels niet alles in één keer: volg "excontinue" (max 4 rondes).
  let d = await api({ action: "query", ...EXTRACT, titles: titels.join("|") });
  for (let i = 0; i < 4 && d.continue?.excontinue; i++) {
    const meer = await api({ action: "query", ...EXTRACT, titles: titels.join("|"), excontinue: String(d.continue.excontinue) });
    const extra = new Map((meer.query?.pages || []).filter((p: any) => p.extract).map((p: any) => [p.title, p.extract]));
    for (const p of d.query?.pages || []) if (!p.extract && extra.has(p.title)) p.extract = extra.get(p.title);
    d = { ...d, continue: meer.continue };
  }
  const omleiding: Record<string, string> = {};
  for (const n of d.query?.normalized || []) omleiding[n.to] = n.from;
  for (const r of d.query?.redirects || []) omleiding[r.to] = omleiding[r.from] || r.from;
  return (d.query?.pages || []).map((p: any) => lees(p, omleiding[p.title] || p.title));
}
// Zoeken: het eerste bruikbare (geen doorverwijspagina, veilig) artikel bij een zoekterm.
// Met strikt=true moet het eerste woord van de titel gelijk zijn aan dat van de zoekterm
// (voorkomt dat "tafel" uitkomt bij een tv-programma).
async function zoek(term: string, strikt = false): Promise<Samenvatting | null> {
  const eerste = (t: string) => t.toLowerCase().split(/[\s(]+/)[0];
  const d = await api({ action: "query", ...EXTRACT, generator: "search", gsrsearch: term, gsrlimit: "5", gsrnamespace: "0" });
  const pages = (d.query?.pages || []).sort((a: any, b: any) => (a.index ?? 0) - (b.index ?? 0));
  for (const p of pages) { const s = lees(p, term); if (s.tekst && (!strikt || eerste(s.titel) === eerste(term))) return s; }
  return null;
}
// "Kast (meubel)" → zoekterm "kast meubel"
const zoekterm = (titel: string) => titel.replace(/[()]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();

Deno.serve(async (req) => {
  if (!SWEEP_KEY || req.headers.get("x-sweep-key") !== SWEEP_KEY) return new Response("forbidden", { status: 403 });
  const supa = createClient(SUPABASE_URL, SERVICE_ROLE);
  const nu = Date.now(), log: Record<string, number> = { object: 0, woord: 0, link: 0, overgeslagen: 0 };
  try {
    const { data: bestaand } = await supa.from("wiki_artikelen").select("titel,zoekterm,bron,object_id,opgehaald_op");
    // bekend op artikeltitel én op de oorspronkelijke zoekterm (objecttitel of aangeleerd woord)
    const bekend = new Map<string, any>();
    for (const r of bestaand || []) { bekend.set(r.titel.toLowerCase(), r); if (r.zoekterm) bekend.set(r.zoekterm.toLowerCase(), r); }
    const rijen: any[] = [];
    let budget = MAX_PER_RUN;

    // 1. objecten (titel uit agents.json; is die een doorverwijspagina of ontbreekt hij, dan zoeken)
    const cat = await (await fetch(AGENTS_URL, { signal: AbortSignal.timeout(6000) })).json();
    const objTitels = (cat.agents || []).filter((a: any) => a.wiki).map((a: any) => ({ titel: a.wiki, obj: a.id }));
    const teDoen = objTitels.filter((o: any) => { const r: any = bekend.get(o.titel.toLowerCase());
      return !r || nu - Date.parse(r.opgehaald_op) > VERS_DAGEN * 864e5; }).slice(0, budget);
    for (const s0 of await samenvattingen(teDoen.map((o: any) => o.titel))) {
      const o = teDoen.find((x: any) => x.titel === s0.gevraagd || x.titel === s0.titel);
      let s = s0;
      if (!s.tekst && o) s = (await zoek(zoekterm(o.titel), true)) ?? s;
      rijen.push({ titel: s.tekst ? s.titel : (o?.titel ?? s.titel), zoekterm: o?.titel ?? null, samenvatting: s.tekst, url: s.url,
        bron: "object", object_id: o?.obj ?? null, opgehaald_op: new Date().toISOString() });
      s.tekst ? log.object++ : log.overgeslagen++;
    }
    budget -= teDoen.length;

    // 2. woorden die bezoekers aanleerden (laatste 7 dagen), via zoeken naar de beste titel
    if (budget > 0) {
      const { data: g } = await supa.from("gevoerd").select("inhoud").eq("soort", "woord").gte("ts", new Date(nu - 7 * 864e5).toISOString()).limit(200);
      const woorden = [...new Set((g || []).map((x: any) => String(x.inhoud || "").trim().toLowerCase()))]
        .filter((w) => w.length >= 3 && /^[\p{L} -]+$/u.test(w) && veilig(w) && !bekend.has(w)).slice(0, Math.min(5, budget));
      for (const w of woorden) {
        const z = await zoek(w);
        rijen.push({ titel: z ? z.titel : w, zoekterm: w, samenvatting: z?.tekst ?? null, url: z?.url ?? null, bron: "woord", opgehaald_op: new Date().toISOString() });
        z ? log.woord++ : log.overgeslagen++;
        budget--;
      }
    }

    // 3. verkennen: een paar links vanuit een (bruikbaar) object-artikel
    const bronnen = [...rijen.filter((r) => r.bron === "object" && r.samenvatting),
      ...(bestaand || []).filter((r: any) => r.bron === "object" && r.object_id)].map((r: any) => ({ titel: r.titel, obj: r.object_id }));
    if (budget > 0 && bronnen.length) {
      const bron = bronnen[Math.floor(Math.random() * bronnen.length)];
      const l = await api({ action: "query", prop: "links", plnamespace: "0", pllimit: "80", titles: bron.titel });
      const links = (l.query?.pages?.[0]?.links || []).map((x: any) => x.title)
        .filter((t: string) => !bekend.has(t.toLowerCase()) && veilig(t) && !/\d{3,}|lijst van|\(doorverwijspagina\)/i.test(t));
      const kies = links.sort(() => Math.random() - 0.5).slice(0, Math.min(3, budget));
      for (const s of await samenvattingen(kies)) {
        if (!s.tekst) { log.overgeslagen++; continue; }
        rijen.push({ titel: s.titel, zoekterm: null, samenvatting: s.tekst, url: s.url, bron: "link", object_id: bron.obj, opgehaald_op: new Date().toISOString() });
        log.link++;
      }
    }

    // één rij per titel (upsert mag een rij niet twee keer raken); bruikbare tekst wint
    const perTitel = new Map<string, any>();
    for (const r of rijen) { const k = r.titel.toLowerCase(); if (!perTitel.has(k) || (r.samenvatting && !perTitel.get(k).samenvatting)) perTitel.set(k, r); }
    if (perTitel.size) {
      const { error } = await supa.from("wiki_artikelen").upsert([...perTitel.values()], { onConflict: "titel" });
      if (error) throw error;
    }
    return new Response(JSON.stringify({ ok: true, ...log }), { headers: { "Content-Type": "application/json" } });
  } catch (e) {
    console.error("wiki-sweep:", e);
    return new Response(JSON.stringify({ ok: false, ...log }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
});
