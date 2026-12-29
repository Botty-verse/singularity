// hive-tick — genoom-evolutie: gedrag + kleur + grootte evolueren mee
// ---------------------------------------------------------------------------
// CANONIEKE BRON van de edge function. Dit bestand = de gedeployde versie.
// Deploy:  supabase functions deploy hive-tick
// (of via de Supabase MCP deploy-tool met exact deze inhoud)
// Houd de gen-layout gelijk aan assets/genome.js (clientside weergave).

import { acquireTick, releaseTick } from "../_shared/tick-gate.ts";

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL      = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_KEY      = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const INTERVAL          = 1000;
const BROADCAST_MIN_MS  = 5500;   // egress-throttle: hoogstens ~1 live-broadcast per 6s, globaal
// CORS: de Construct/hive-pagina roept deze function cross-origin aan
// (hive.ramonmoorlag.nl → *.supabase.co). Zonder deze headers blokkeert een strikte
// browser (Safari) elke fetch en sneuvelt de preflight van interacties (aai/voer/woord).
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const VERVAL_INTERVAL   = 2000;
const ZORG_PER_TICK     = 2;   // ondergrens: ook een piepkleine hive krijgt twee beurten
// De AI-verzorger SCHAALT MEE met de populatie. Met een vast quotum van 2 zat de hive
// bij 9 Botty's exact op break-even (verval ≈ zorg); omdat klem() op 0 vloert zakten
// alle meters naar nul. Gevolg: overF = 0, en daarmee lag de hele "spontaniteit leeft
// in het overschot"-laag stil — nieuwsgierigheid, spel én de spiegel konden nooit meer
// winnen (bewustzijn.md §4). ceil(N/3) houdt de capaciteit op ~1,5× break-even bij elke
// populatiegrootte, zodat een goed verzorgde hive weer overschot kent — en een hive die
// het zwaar heeft (ziekte, nacht, een geboortegolf) nog steeds zichtbaar terugvalt.
// Tot hoever vult de AI-verzorger bij. Stond op 90 — en dat bleek te gul: de meters
// bleven daar hangen, ruim boven de comfortdrempel (60) waaronder een Botty zichzelf
// gaat verzorgen. Geen zelfzorg betekent geen breinLeer, dus ook geen homeostatische
// beloning (§1), geen leerprogressie (§2) en geen gedrag om een buur aan af te lezen
// (§5). In productie stond het aantal geleerde ervaringen hive-breed op NUL.
// Met 58 werkt de verzorger als VANGNET in plaats van als kindermeisje: hij vangt wie
// wegzakt, maar het dagelijks onderhoud doen de Botty's zelf — precies waar het leren
// gebeurt. Model (N=11): meters stabiel rond 61, overF 0,52 (dus ruim overschot voor
// nieuwsgierigheid, spel en de spiegel) en zelfzorg op ~76% van de tikken.
const ZORG_PLAFOND = 58;

function zorgPerTick(bottys: any[]): number {
  const levend = bottys.filter(b => !b.bezigEi).length;
  return Math.max(ZORG_PER_TICK, Math.ceil(levend / 3));
}
const MAX_CATCHUP_TICKS = 5000;
// Alleen voor headless toetsen (tests/sim): met SIM_AI_ZORG=uit valt de AI-verzorger stil,
// zodat een toets het zelfzorg-gedrag van de Botty's meet en niet de wachtrij van de
// verzorger. In productie is deze variabele nooit gezet → de verzorger staat altijd aan.
function aiZorg(): boolean { return (Deno.env.get("SIM_AI_ZORG") ?? "aan") !== "uit"; }
// Idem: SIM_KAPOT=objId[,objId] laat een object tijdelijk niets meer opleveren ("de wereld
// verandert") — de toets van v14 §3 meet daarmee hoe snel een Botty een alternatief vindt.
function simKapot(objId: string): boolean {
  if (STORING && STORING.obj === objId && Date.now() < STORING.tot) return true;   // v17: echte storing in de wereld
  const k = Deno.env.get("SIM_KAPOT"); return !!k && k.split(",").includes(objId);
}
// Inteelt: ouders met een kleinere genetische afstand dan dit krijgen een
// zwakker, vaker ziek kind (inteelt-depressie). Schaal: Manhattan over 16 genen.
const INTEELT_DREMPEL      = 170;
const INTEELT_MAX_STRAF    = 20;   // max punten van datakwaliteit/efficiëntie
// Diversiteits-alarm: zakt de gemiddelde paarsgewijze afstand hieronder, dan
// injecteert de hive een verse mutant i.p.v. nóg een inteelt-kind.
const DIVERSITEIT_DREMPEL  = 130;
// Slimme partnerkeuze: weeg genetische afstand mee in de keuze, zodat de hive
// fitte én niet-verwante ouders koppelt (en inteelt-depressie ontwijkt).
const PARTNER_DIVERSITEIT_GEWICHT = 0.12;
// IQ telt ook mee in de partnerkeuze: slimme Bottys zijn aantrekkelijker.
const PARTNER_IQ_GEWICHT = 0.2;
// Agency: een ouder die zélf een kind wil, telt zwaarder mee in de partnerkeuze.
const PARTNER_WIL_GEWICHT = 30;
// Fertiliteit: gestreste Bottys zijn minder vruchtbaar → minder aantrekkelijk als ouder.
const PARTNER_STRESS_GEWICHT = 0.35;
// §3.4: de AI koppelt bij voorkeur ♂×♀. Een bonus (geen harde eis) zodat een
// kleine of eenzijdige populatie niet vastloopt.
const PARTNER_SEKSE_GEWICHT = 45;
// De Construct: een 2D-arena waarin de Botty's rondlopen (top-down, units).
const WERELD_B = 1000;          // breedte
const WERELD_H = 600;           // hoogte
const WERELD_STAP = 55;         // max verplaatsing per actieve tick
const WERELD_NABIJ = 90;        // afstand waarop Botty's elkaars gezelschap voelen
const RUSTPLEK = { x: 500, y: 430 }; // rustige hoek bij de vloer (voor zieke Botty's)
// Affordance-objecten (Creatures-stijl): elk object in het lokaal verhelpt één
// drive. Een Botty met een tekort zweeft er zelf naartoe en reguleert zichzelf —
// de AI-zorgronde blijft alleen als vangnet. Coördinaten matchen construct.html.
// Losse object-agents (Creatures-stijl OBs): elk heeft een "script" — een effect op
// een drive als een Botty het gebruikt. De CENTRALE agent-laag staat in /agents.json
// (één bron voor server + Construct). Bij het opstarten laadt de tick die catalogus;
// lukt dat niet, dan valt hij terug op deze ingebouwde kopie zodat de sim nooit breekt.
const OBJECTEN_FALLBACK = [
  { id: "laadkruk",  stat: "energie", kort: "de laadcomputer", x: 250, y: 450, icoon: "⚡", doe: "opladen bij de laadcomputer", actie: "laadt zichzelf op bij de steampunk-computer", leer: "de computer me kan opladen" },
  { id: "bord",      stat: "data",    kort: "het schoolbord",  x: 510, y: 240, icoon: "💾", doe: "leren van het schoolbord",    actie: "leert van de sommen op het bord",             leer: "de sommen op het bord me slimmer maken" },
  { id: "bal",       stat: "fit",     kort: "de wereldbol",    x: 700, y: 470, icoon: "🏃", doe: "de wereldbol ronddraaien",    actie: "laat de wereldbol tollen",                    leer: "de wereldbol me fit en nieuwsgierig houdt" },
  { id: "deur",      stat: "geluk",   kort: "de open deur",    x: 920, y: 400, icoon: "🌲", doe: "het bos ruiken bij de deur",  actie: "snuift de bosgeur bij de open deur",          leer: "de bosgeur bij de deur me blij maakt" },
  { id: "boekenkast", stat: "data",   kort: "de boekenkast",   x: 340, y: 240, icoon: "📚", doe: "bladeren in de boekenkast",   actie: "bladert door de boeken in de kast",           leer: "de boeken me kennis geven" },
  { id: "lessenaar",  stat: "data",   kort: "de lessenaar",    x: 610, y: 250, icoon: "✒️", doe: "schrijven aan de lessenaar",  actie: "krast aantekeningen op de lessenaar",         leer: "schrijven mijn gedachten ordent" },
  { id: "kastje",     stat: "energie", kort: "het kastje",     x: 200, y: 455, icoon: "🗄️", doe: "iets pakken uit het kastje",  actie: "rommelt wat in het kastje",                   leer: "het kastje me nieuwe energie geeft" },
  { id: "kruk",       stat: "fit",    kort: "de kruk",         x: 780, y: 460, icoon: "🪑", doe: "rekken bij de kruk",          actie: "rekt zich uit bij de kruk",                   leer: "even rekken me soepel houdt" },
  { id: "bloempot",   stat: "energie", kort: "de bloempot",    x: 300, y: 250, icoon: "🌼", doe: "knabbelen aan de plant",      actie: "knabbelt aan een blaadje van de plant",       leer: "de plant eetbaar en voedzaam is" },
  { id: "stolp",      stat: "geluk",  kort: "de stolp",        x: 1000, y: 250, icoon: "🔬", doe: "turen naar het wezen in de stolp", actie: "tuurt gefascineerd naar het wezen onder de stolp", leer: "het wezen onder de stolp me boeit" },
];
let OBJECTEN: any[] = OBJECTEN_FALLBACK;
let HIVENET_PLEK = { x: 680, y: 250 };   // v17: het prikbord (agents.json functie "hivenet")

// v17 fase 4 — De encyclopedie. wiki-sweep vult de tabel wiki_artikelen met korte, gefilterde
// samenvattingen van nl.wikipedia (objecten, aangeleerde woorden, verkende links). De hive leest
// die lijst hooguit eens per 10 min in; een Botty die de wandplaat gebruikt leest er één stukje van.
// Puur weergave + herinnering: het verandert geen geloof, drive of keuze (geen nieuwe beslisvariabele).
type WikiArtikel = { titel: string; samenvatting: string; bron: string; object_id: string | null };
let WIKI: WikiArtikel[] = [];
let WIKI_GELADEN = 0;
const WIKI_VERS_MS = 10 * 60 * 1000, WIKI_LEES_PAUZE_MS = 3 * 60 * 1000;
async function laadWiki(db: any) {
  const sim = Deno.env.get("SIM_WIKI");            // test: vaste artikelen (JSON) i.p.v. de database
  if (sim) { if (!WIKI.length) WIKI = JSON.parse(sim); return; }
  if (Date.now() - WIKI_GELADEN < WIKI_VERS_MS) return;
  WIKI_GELADEN = Date.now();
  try {
    const { data } = await db.from("wiki_artikelen").select("titel,samenvatting,bron,object_id")
      .not("samenvatting", "is", null).order("opgehaald_op", { ascending: false }).limit(300);
    if (Array.isArray(data)) WIKI = data.filter((a: any) => a && a.titel && a.samenvatting);
  } catch (_) { /* encyclopedie is niet kritisch */ }
}
// Kies wat een Botty leest: liefst iets over een object dat hij kent of een woord dat de klas
// hem leerde; anders iets nieuws (verkende link). Nooit twee keer achter elkaar hetzelfde.
function kiesArtikel(b: any): WikiArtikel | null {
  if (!WIKI.length) return null;
  const vorige = b.gelezen?.titel;
  const lex = b.lexicon || {};
  const gewogen = WIKI.filter(a => a.titel !== vorige).map(a => {
    let w = 1;
    if (a.object_id && lex[a.object_id]) w += 2;                               // ken ik dat ding?
    if (a.bron === "woord" && Object.keys(lex).some(k => k.startsWith("mens:") && a.titel.toLowerCase().startsWith(k.slice(5)))) w += 3;
    if (a.bron === "link") w += 0.5;                                           // een beetje nieuwsgierig
    return { a, w };
  });
  let r = Math.random() * gewogen.reduce((t, x) => t + x.w, 0);
  for (const x of gewogen) { r -= x.w; if (r <= 0) return x.a; }
  return gewogen.length ? gewogen[gewogen.length - 1].a : null;
}
function eersteZin(t: string): string {
  const z = (t || "").match(/^.+?[.!?](\s|$)/);
  return (z ? z[0] : t).trim().slice(0, 160);
}
function leesWandplaat(b: any, obj: any, events: object[] | null) {
  if (obj.functie !== "wiki") return;
  const nu = Date.now();
  if (b.gelezen && nu - (b.gelezen.t || 0) < WIKI_LEES_PAUZE_MS) return;
  const a = kiesArtikel(b);
  if (!a) return;
  const zin = eersteZin(a.samenvatting);
  b.gelezen = { titel: a.titel, zin, t: nu };
  b.wikiGelezen = (b.wikiGelezen || 0) + 1;
  onthoud(b, "gelezen", "op de wandplaat las ik over " + a.titel.replace(/\s*\(.*\)$/, "") + ": " + zin);
  if (events && Math.random() < 0.5) events.push({ soort: "wiki", naam: b.naam, label: "📖", kleur: "#8fd0ff", animeer: true,
    tekst: "📖 <b>" + b.naam + "</b> leest over " + a.titel.replace(/\s*\(.*\)$/, "") + ": “" + zin + "”" });
}
// Register van wat bezoekers de hive geven (tabel gevoerd). Best-effort, na de commit.
async function registreerGevoerd(db: any, actie: string, ev: any) {
  try {
    const inhoud = ev?.woord ?? ev?.obj ?? (Array.isArray(ev?.namen) ? ev.namen.join(", ") : null) ?? (ev?.aantal != null ? String(ev.aantal) : null);
    await db.from("gevoerd").insert({ soort: actie, inhoud: inhoud == null ? null : String(inhoud).slice(0, 80), bot: ev?.naam ?? null });
  } catch (_) { /* register is niet kritisch */ }
}

// Centrale agent-laag laden (één keer per cold start). agents.json → sim-vorm.
const AGENTS_URL = "https://hive.ramonmoorlag.nl/agents.json";
try {
  const r = await fetch(AGENTS_URL, { signal: AbortSignal.timeout(4000) });
  if (r.ok) {
    const cat = await r.json();
    const geladen = (cat.agents || [])
      .filter((a: any) => a && a.id && (a.stat || a.gevoel) && a.sim)
      .map((a: any) => ({ id: a.id, stat: a.stat, kort: a.kort, icoon: a.icoon,
        doe: a.doe, actie: a.actie, leer: a.leer, klasse: a.klasse,
        // v16: gevoel-objecten en profielen (zie v16.md §2.2–2.3)
        gevoel: a.gevoel, voorwaarde: a.voorwaarde, bijeffect: a.bijeffect, factor: a.factor, kost: a.kost,
        functie: a.functie,   // v17 fase 4: "wiki" = de wandplaat (encyclopedie)
        x: a.sim.x, y: a.sim.y }));
    if (geladen.length >= 4) OBJECTEN = geladen;   // sanity: nooit een lege wereld
    const pb = (cat.agents || []).find((a: any) => a && a.functie === "hivenet" && a.sim);
    if (pb) HIVENET_PLEK = { x: pb.sim.x, y: pb.sim.y };
  }
} catch (_) { /* fallback blijft staan */ }

const DRIVE_STATS: string[] = ["energie", "data", "fit", "geluk"];
const DRIVE_LABEL: Record<string, string> = { energie: "een leeg gevoel", data: "leerhonger", fit: "een slap lijf", geluk: "somberheid",
  // v16: gevoelens als leerbare drives
  "g:vermoeidheid": "moeheid", "g:angst": "angst", "g:verveling": "verveling", "g:eenzaamheid": "eenzaamheid" };
const ZELFZORG_START = 55;   // laagste bar hieronder → zelf naar een object
const ZELFZORG_KLAAR = 80;   // bar hierboven → klaar, weer wat anders gaan doen
const COMFORT = 60;          // bewustzijn.md stap 1 — boven dit voelt een drive 'op orde';
                             // eronder bouwt de zelfzorg-salience vloeiend op (anticiperend)
const GEBRUIK_AFSTAND = 80;  // dicht genoeg bij het object om het te gebruiken
// v11 "De Spiegel" — de spiegeltest. Positie in sim-coördinaten (waar b.pos leeft);
// de Construct tekent de spiegel op de bijpassende wereld-plek. Een jonge Botty ziet
// er een vreemde in, een rijpere herkent zichzelf — de mijlpaal van zelfbewustzijn.
const SPIEGEL_POS = { x: 430, y: 250 };
// v12 "De Merkproef" — de gouden standaard van spiegel-zelfherkenning. Een Botty
// kan een smetje op haar eigen lijf oplopen dat ze niet dírect ziet (het zit op
// haar hoofd); alleen via de spiegel kan ze het ontdekken. Een rijp zelf beseft
// "dat zit op míj" en poetst het weg (merk-gericht gedrag) — de mark test. Een
// jong zelf schrijft de smet toe aan "die ander" in het glas en raakt zichzelf nooit aan.
const SMET_KLEUREN = ["#d94f7a", "#e0a13a", "#5fb0e0", "#8ad06a", "#c77dff"];
const SMET_KANS = 0.06;      // kans/tick dat een schone, actieve Botty een smetje oploopt
const ZON_LAAD = 1.4;        // ☀️ energie/tick voor een Botty die overdag buiten "zonnebadet"

// ── Lerend brein (Creatures-stijl reward/punishment) ────────────────────────────
// Wélk object een drive oplost staat NIET vast: elke Botty leert het zelf. Per
// drive houdt hij een geloof (0..1) bij per object. Een object dat de drive-bar
// echt liet stijgen wordt beloond (geloof↑), iets dat niets deed bestraft
// (geloof↓). Zo ontstaan individuele gewoontes, "bijgeloof" en fouten — en dat
// zonder gebruiker: de omgeving zelf is de leraar. Groentjes exploreren veel,
// experts exploiteren hun sterkste geloof (maar blijven een beetje nieuwsgierig).
const BREIN_LEER     = 0.28;  // leersnelheid: hoe hard één ervaring het geloof bijstelt
const BREIN_NEUTRAAL = 0.5;   // startgeloof voor een nog onbeproefd object
const BREIN_EPS_MAX  = 0.4;   // exploratiekans van een groentje
const BREIN_EPS_MIN  = 0.06;  // exploratiekans van een expert
const BREIN_OPGEVEN  = 3;     // mislukte pogingen bij één object → iets anders proberen
const BREIN_ATROFIE  = 0.012; // ongebruikte overtuigingen zakken langzaam terug naar neutraal

// ── Instincten (aangeleerd tijdens slaap) ───────────────────────────────────────
// Een instinct is een gekristalliseerde reflex: situatie(drive)→actie(object). Het
// ontstaat NIET bij de geboorte maar wordt 's nachts gevormd, wanneer een Botty een
// drive→object-verband sterk én consistent genoeg geleerd heeft. Daarna kort de
// reflex de afweging af (de Botty gaat vrijwel meteen naar het juiste object, zonder
// de exploratie-loterij). Verandert de wereld en faalt de reflex herhaaldelijk, dan
// slijt het instinct weer weg en leert de Botty opnieuw.
const INSTINCT_DREMPEL  = 0.85; // geloof dat het top-object nodig heeft om reflex te worden
const INSTINCT_ERVARING = 6;    // minimale leerervaring (breinN[drive]) vóór kristallisatie
const INSTINCT_VERVAL   = 0.55; // zakt het geloof hieronder → de reflex breekt (wereld veranderd)
const INSTINCT_VOLG     = 0.90; // kans dat de reflex de keuze bepaalt (rest = ruimte om bij te leren)

// ── Laag B: Baldwin-overerving van geleerd uiterlijk ────────────────────────────
// Wat de ouders tijdens hun leven leerden (hun gloed, 0..1) kleurt licht het
// ERFELIJKE uiterlijk van het kind. We centreren rond een basis-gloed: ouders die
// bovengemiddeld leerden geven nakomelingen die van nature iets groter, uitgesprokener
// en anders getint zijn; ondergemiddelde leerders drijven de andere kant op. Zo wordt
// aangeleerd uiterlijk over generaties genetisch geassimileerd (Baldwin-effect / zachte
// overerving), terwijl de centrering de populatie-variatie bewaart i.p.v. iedereen naar
// de limiet te laten kruipen. Alleen de drie uiterlijk-genen schuiven — nooit overlevings-
// of zorg-genen — en elke stap is klein en begrensd (0..255), dus het is een trage drift.
const LEER_BASIS = 0.35;          // referentie-gloed: hierboven duwt leren het uiterlijk op, eronder omlaag
const LEER_ERF = { 12: 8, 13: 14, 14: 10 } as Record<number, number>; // kracht per uiterlijk-gen (tint, grootte, expressie)

function breinGeloof(b: any, drive: string, objId: string): number {
  return b.brein?.[drive]?.[objId] ?? BREIN_NEUTRAAL;
}

// ── v13 §1 — Homeostatische beloning (Keramati & Gutkin, 2014, eLife) ────────────
// De WAARDE van een uitkomst = de daling van het (convex gewogen) tekort tot de
// streefwaarde. Diep tekort verlichten is veel waard; een bijna-volle bar aanvullen
// bijna niets. Zo stuurt de behoefte niet alleen de KEUZE (welk object) maar ook de
// WAARDE van het resultaat — en, via de endorfine→plasticiteitspoort, hoe hard er
// van geleerd wordt. Met de vlag uit valt het terug op de oude vaste beloning
// (alleen succes/mislukking), zodat we de twee kunnen vergelijken (ablatie, v13 §8).
const HOMEO_BELONING = true;   // v13 §1 aan (false = ablatie: toestand-onafhankelijk)
const HOMEO_DOEL = 100;        // streefwaarde per drive-bar
const HOMEO_VLAK = 0.10;       // vaste waarde in de ablatie-variant (toestand-onafhankelijk)
function tekortKost(waarde: number): number {
  const t = Math.max(0, Math.min(1, (HOMEO_DOEL - waarde) / 100));  // 0..1 afstand tot streefwaarde
  return t * t;                                                     // convex: diep tekort weegt zwaarder
}
// 0..1: hoeveel dichter bij de streefwaarde deze uitkomst de Botty bracht (gewogen).
function homeoBeloning(voor: number, na: number): number {
  return Math.max(0, tekortKost(voor) - tekortKost(na));
}

// ── v13 §2 — Eerlijke nieuwsgierigheid: leerprogressie, niet louter verrassing ────
// Oudeyer/Kaplan/Hafner (2007), Graves et al. (2017), Burda et al. (2019): een grote
// voorspelfout (verrassing) is géén bewijs dat een ervaring leerzaam is — een
// willekeurig ("noisy-TV") object blijft eeuwig verrassen zonder dat je iets leert.
// Daarom meten we LEERPROGRESSIE = daalt mijn voorspelfout over de tijd? We houden per
// (drive, object) twee EMA's van de fout bij: een snelle en een trage. Zakt de fout,
// dan loopt de snelle EMA onder de trage → positieve leerwinst. Bij ruis zitten beide
// op hetzelfde hoge niveau → leerwinst ≈ 0. Precies de "noisy-TV"-controle.
const LEERWINST_NIEUWSGIER = true;  // v13 §2 aan (false = ablatie: nieuwsgierigheid op verrassing)
const LP_SNEL = 0.35, LP_TRAAG = 0.10;   // EMA-snelheden van de snelle/trage foutschatting
function leerwinstUpdate(b: any, drive: string, objId: string, fout: number): number {
  b.leerfoutSnel = b.leerfoutSnel || {};   b.leerfoutSnel[drive]  = b.leerfoutSnel[drive]  || {};
  b.leerfoutTraag = b.leerfoutTraag || {}; b.leerfoutTraag[drive] = b.leerfoutTraag[drive] || {};
  const snelOud  = b.leerfoutSnel[drive][objId]  ?? fout;
  const traagOud = b.leerfoutTraag[drive][objId] ?? fout;
  const snel  = snelOud  + LP_SNEL  * (fout - snelOud);
  const traag = traagOud + LP_TRAAG * (fout - traagOud);
  b.leerfoutSnel[drive][objId]  = +snel.toFixed(3);
  b.leerfoutTraag[drive][objId] = +traag.toFixed(3);
  return Math.max(0, traag - snel);   // leerwinst: de fout daalt sneller dan de trage EMA volgt
}

// ── v13 §3 — Een geleerd lichaamsmodel (Bongard, Zykov & Lipson, 2006, Science) ──
// Een robot die zijn eigen lijf modelleert uit actie↔waarneming kan zich aanpassen
// als dat lijf verandert. Botty leert hetzelfde, maar klein: "hoe ver kom ik met één
// volle pas?" Verandert haar lijf (trager, geblokkeerd), dan loopt de voorspelfout op,
// mérkt ze dat, en stelt ze haar verwachting bij. Dat zelfmodel is ook de fundering
// onder §4: pas wie z'n eigen lijf kent, kan een merk daarop als het zíjne herkennen.
const LIJFMODEL   = true;   // v13 §3 aan (false = ablatie: geen geleerd lichaamsmodel)
const LIJF_LR     = 0.25;   // leersnelheid van de staplengte-schatting
const LIJF_FOUT_A = 0.20;   // EMA-snelheid van de voorspelfout
const LIJF_SCHRIK = 12;     // fout (px) waarboven het lijf merkbaar "anders" voelt

function lijfVerwacht(b: any): number {
  return b.lijf?.stap ?? WERELD_STAP;
}
// Leert uit één volle pas hoe ver dit lijf komt; levert de voorspelfout terug.
function lijfLeer(b: any, werkelijk: number): number {
  b.lijf = b.lijf || { stap: WERELD_STAP, fout: 0, n: 0 };
  const verwacht = b.lijf.stap;
  const fout = Math.abs(werkelijk - verwacht);
  b.lijf.stap = +(verwacht + LIJF_LR * (werkelijk - verwacht)).toFixed(2);
  b.lijf.fout = +(b.lijf.fout + LIJF_FOUT_A * (fout - b.lijf.fout)).toFixed(2);
  b.lijf.n = (b.lijf.n || 0) + 1;
  return fout;
}
// Het zelfmodel maakt een doel "bereikbaar" of niet: met een kortere pas kost een ver
// doel meer tikken. Dempt alléén vrijwillige doelen — de nood wint altijd
// (bewustzijn.md §4), dus honger stuurt haar ook naar een ver object.
function bereikbaar(b: any, px: number, py: number): number {
  if (!LIJFMODEL || !b.pos) return 1;
  const p = plekVan(b);
  const tikken = Math.hypot(px - p.x, py - p.y) / Math.max(8, lijfVerwacht(b));
  return 1 / (1 + tikken * 0.06);
}

// ── v13 §4 — De spiegeltest, van gescript naar geleerd (Hoffmann et al., 2021) ───
// v11/v12 kende de uitkomst al: zelfherkenning was een tabel op levensfase. Dat is
// de schijn van de proef. Hoffmann ontleedt spiegel-zelfherkenning in (a) een
// geleerde verwachting over het eigen beeld, (b) detectie van een visuele afwijking,
// (c) een actie gericht op de eigen lichaamsplek. Hier leert een Botty (a) zelf:
// aan de spiegel valt haar op dat het beeld precies meebeweegt met wat ZIJ verwacht
// te bewegen — en hoe scherp ze dat ziet, hangt af van hoe goed ze haar eigen lijf
// kent (§3). Rijpheid bepaalt alleen hoe SNEL ze dit oppikt, niet de uitkomst.
// Wie nooit in de spiegel kijkt, leert het dus ook nooit — precies zoals het hoort.
const SPIEGEL_GELEERD = true;   // v13 §4 aan (false = ablatie: oude gescripte tabel)
const SPIEGEL_LR      = 0.30;   // basis-leersnelheid van de contingentie
const ZH_DREMPEL      = 0.6;    // hierboven schrijft ze het spiegelbeeld aan zichzelf toe

// Alleen te leren mét een lichaamsmodel: de contingentie ("dat beweegt zoals ík
// beweeg") valt op bij een scherp model en gaat verloren bij een vaag model.
function spiegelContingentie(b: any): number {
  b.spiegel = b.spiegel || { cont: 0, n: 0 };
  const lijfScherp = (b.lijf && (b.lijf.n ?? 0) >= 2)
    ? Math.max(0, 1 - (b.lijf.fout ?? LIJF_SCHRIK) / LIJF_SCHRIK)
    : 0;
  const rijp = (({ born: 0.25, young: 0.4, teen: 0.6, adult: 0.9, elder: 1, sage: 1 }) as Record<string, number>)[b.stage] ?? 0.7;
  const cont = b.spiegel.cont + SPIEGEL_LR * rijp * (lijfScherp - b.spiegel.cont);
  b.spiegel.cont = +Math.max(0, Math.min(1, cont)).toFixed(3);
  b.spiegel.n = (b.spiegel.n || 0) + 1;
  return b.spiegel.cont;
}
// ── v13 §7b — Metacognitie: weten wat je kunt (Gaven et al., 2025, MAGELLAN) ─────
// MAGELLAN laat een agent haar EIGEN competentie voorspellen en die schatting gebruiken
// om doelen te kiezen. v10 had hier alleen een tekstregel over twijfel — dat was de
// schíjn van metacognitie. Nu is het een echte, bijgestelde schatting per drive, en de
// toets is KALIBRATIE: wie zegt "dit lukt me meestal" moet dat ook waarmaken.
// Functioneel gevolg: wie zichzelf laag inschat zoekt eerder een ander op in plaats
// van alleen door te modderen — waar het doelgerichte helpen uit §5 haar opvangt.
const METACOGNITIE = true;   // v13 §7b aan (false = ablatie: geen zelfinschatting)
const META_LR      = 0.25;   // hoe hard één uitkomst de schatting bijstelt

function competentieVan(b: any, drive: string): number {
  if (!METACOGNITIE) return 0.5;
  return b.competentie?.[drive] ?? 0.5;   // nog onbekend = eerlijk in het midden
}
// ── v14 §2 — Spel als vaardigheidsmotor (Špinka et al., 2001; Schulz & Bonawitz, 2007) ──
// Het oude spel trok uniform uit wat een Botty al beheerste (b.zelfzorgGeleerd) en
// speelde altijd de "juiste" drive bij het object: bevestigen wat er al stond. Nu:
//   §2.1 spel mikt op het competentiegat — gewogen naar leerwinst, het gat in de eigen
//        competentie en de onzekerheid van het geloof, over álle combinaties
//        (bekend object × elke drive), ook nooit geprobeerde; ruis-paren krijgen niets;
//   §2.2 spel is oefenen zonder inzet — de Botty leert wát een object zou doen voor die
//        drive, maar de bar stijgt niet, de endorfine is klein en vlak, en het kost wat
//        energie. Competentie (metacognitie) telt alleen échte zelfzorg mee, zodat de
//        kalibratie van §7b zuiver blijft (bewuste afwijking van v14.md, zie naschrift);
//   §2.3 een spelend ontdekte koppeling laat een herinnering en een event achter.
// Standaard AAN sinds de toets van v14 §3 slaagde (seeds 11–30, zie v14.md §5);
// SPEL_MOTOR=uit zet het oude spel terug (ablatie).
const SPEL_MOTOR      = (Deno.env.get("SPEL_MOTOR") ?? "aan") !== "uit";
const SPEL_GAT_K      = 0.6;    // gewicht van het competentiegat in de trekking
const SPEL_KOST       = 0.6;    // energie die één speel-proefje kost
const SPEL_ENDORFINE  = 3;      // kleine, vlakke plasticiteits-meevaller (nooit 0: §2.2)
const SPEL_RUIS_FOUT  = 0.4;    // trage fout hierboven én geen leerwinst = ruis-paar
const SPEL_SESSIE     = 3;      // v14-vervolg: een speelsessie = 3 proefjes bij hetzelfde object
                                //  (vooraf vastgelegd vóór de herhaalde toets op seeds 11–30)
function spelGewicht(b: any, drive: string, objId: string): number {
  const traag = b.leerfoutTraag?.[drive]?.[objId];
  const snel  = b.leerfoutSnel?.[drive]?.[objId];
  const leerwinst = (traag != null && snel != null) ? Math.max(0, traag - snel) : 0;
  if (traag != null && traag > SPEL_RUIS_FOUT && leerwinst < 0.02) return 0;   // noisy-TV-controle
  const onzeker = 1 - Math.abs(breinGeloof(b, drive, objId) - BREIN_NEUTRAAL) * 2;   // 1 = nooit geprobeerd
  return leerwinst + (1 - competentieVan(b, drive)) * SPEL_GAT_K * onzeker;
}
// v16: met gevoel-drives aan oefent spel ook "welk object helpt tegen welk gevoel".
function spelDrives(): string[] { return GEVOEL_DRIVES ? [...DRIVE_STATS, ...GEVOELENS.map(g => "g:" + g)] : DRIVE_STATS; }
// Kies een (drive, object)-paar om mee te spelen, of null als er niets te leren valt.
function kiesSpelPaar(b: any): { drive: string; obj: any } | null {
  const bekend = new Set<string>(Object.keys(b.zelfzorgGeleerd || {}));
  for (const d of DRIVE_STATS) for (const id of Object.keys(b.brein?.[d] || {})) bekend.add(id);
  const paren: { drive: string; obj: any; w: number }[] = [];
  let som = 0;
  for (const id of bekend) {
    const o = OBJECTEN.find((z: any) => z.id === id); if (!o) continue;
    for (const d of spelDrives()) { const w = spelGewicht(b, d, id); if (w > 0.01) { paren.push({ drive: d, obj: o, w }); som += w; } }
  }
  if (!paren.length) return null;
  let r = Math.random() * som;
  for (const p of paren) { r -= p.w; if (r <= 0) return p; }
  return paren[paren.length - 1];
}

// ── v15 "Soliloquium" — de innerlijke stem (zie v15.md) ────────────────────────────
// Augustinus' woord voor het spreken met jezelf. Geen verteller achteraf (dat is
// b.gedachte), maar een korte keten in de EIGEN woorden van de Botty die de keuze
// werkelijk maakt — trouw per constructie (Turpin et al., 2023: uitgeschreven redeneren
// is anders niet gegarandeerd de echte oorzaak). De stem spreekt alleen bij conflict:
//   - WISSEL: ze is bezig met zelfzorg voor X terwijl Y veel erger werd. Met een eigen
//     woord voor iets dat Y helpt, roept de stem dat doel op en breekt ze de vastgehouden
//     taak af (zelf-aanwijzing bij taakwisselen; Emerson & Miyake, 2003);
//   - TWIJFEL: twee opties liggen dicht bij elkaar, of ze heeft er weinig ervaring mee;
//   - SCHRIK: iets werkte net onverwacht niet.
// Keten: benoemen (een woord haalt de laatste geslaagde plek op; Lupyan, 2012) →
// twee opties afwegen (een woord haalt de laatste ervaring mét dat object op) → besluiten.
// Denken kost iets (Pipitone & Chella, 2021): één stap blijft ze staan.
// Vorm groeit mee (Vygotsky, Fernyhough 2004): jong = hardop, tiener = uitgebreid,
// volwassen = verdicht (bij stress of schrik weer uitgebreid).
// Standaard UIT tot de toets van v15 §3 slaagt; BINNENSTEM=aan zet hem aan.
const BINNENSTEM      = (Deno.env.get("BINNENSTEM") ?? "uit") === "aan";
const WISSEL_DREMPEL  = 30;     // een andere drive hieronder …
const WISSEL_GAT      = 15;     // … én zoveel lager dan de huidige taak → wissel-conflict
const TWIJFEL_MARGE   = 0.12;   // twee beste opties dichter bij elkaar dan dit = twijfel
const TWIJFEL_PLAUSIBEL = 0.55; // beide opties moeten ergens op rusten (boven neutraal)
const STEM_RUST       = 30000;  // niet opnieuw over dezelfde drive nadenken binnen 30 s
// Toets-arm "woordenloos" (v15 §3, arm C): de stem werkt, maar zonder eigen woorden.
function stemWoordenloos(): boolean { return Deno.env.get("SIM_WOORDENLOOS") === "aan"; }
const DRIVE_KORT: Record<string, string> = { energie: "moe", data: "leeg hoofd", fit: "stijf", geluk: "somber",
  "g:vermoeidheid": "slaap", "g:angst": "bang", "g:verveling": "saai", "g:eenzaamheid": "alleen" };
function stemVorm(b: any): "hardop" | "uitgebreid" | "verdicht" {
  const s = huidigeStage(b);
  if (s === "born" || s === "young") return "hardop";
  if (s === "teen") return "uitgebreid";
  return ((b.chem?.stress ?? 0) > 55 || (b.verrassing ?? 0) > 0.5) ? "uitgebreid" : "verdicht";
}
function stemWoord(b: any, objId: string): string | null {
  if (stemWoordenloos()) return null;
  const w = b.lexicon?.[objId];
  return typeof w === "string" && w ? w : null;
}
// Wat gebeurde er de laatste keer bij dit object voor deze drive? Alleen bereikbaar via
// een eigen woord ervoor (het woord is de sleutel tot de herinnering).
function stemHerinner(b: any, drive: string, objId: string): number | null {
  if (!stemWoord(b, objId) || !Array.isArray(b.episodes)) return null;
  for (let i = b.episodes.length - 1; i >= 0; i--) {
    const e = b.episodes[i];
    if (e.d === drive && e.o === objId) return e.g ? 1 : 0;
  }
  return null;
}
// Kan de stem een wissel naar deze drive aanwijzen? Ja, als ze een eigen woord heeft
// voor een object waarvan ze gelooft dat het deze drive helpt.
function stemKanAanwijzen(b: any, drive: string): boolean {
  if (stemWoordenloos()) return false;
  return OBJECTEN.some((o: any) => stemWoord(b, o.id) && breinGeloof(b, drive, o.id) > 0.6);
}
// Twijfel = twee PLAUSIBELE opties die concurreren. Zonder kennis valt er niets af te wegen
// (dan verkent het gewone brein), en een vastgelegd instinct beslist zelf al.
// (Run 1 van de toets liet zien dat twijfelen-zonder-kennis de verkenning smoort.)
function stemTwijfelt(b: any, drive: string): boolean {
  if (b.instinct?.[drive]) return false;
  const ws = OBJECTEN.map((o: any) => breinGeloof(b, drive, o.id)).sort((x: number, y: number) => y - x);
  return ws.length > 1 && ws[1] > TWIJFEL_PLAUSIBEL && ws[0] - ws[1] < TWIJFEL_MARGE;
}
// De keten zelf. Levert het gekozen object; b.binnenstem bewaart exact hoe dat ging.
function soliloquium(b: any, drive: string, aanleiding: "wissel" | "twijfel" | "schrik"): any {
  const vorm = stemVorm(b);
  const lbl = (o: any) => stemWoord(b, o.id) || o.kort;
  const stappen: { soort: string; tekst: string; obj?: string; waarde?: number }[] = [];
  // 1. benoemen — met een woord haalt de stem de laatst geslaagde plek voor deze drive op
  let opgehaald: any = null;
  if (Array.isArray(b.episodes)) for (let i = b.episodes.length - 1; i >= 0; i--) {
    const e = b.episodes[i];
    if (e.d === drive && e.g && stemWoord(b, e.o)) { opgehaald = OBJECTEN.find((o: any) => o.id === e.o) ?? null; break; }
  }
  const nood = DRIVE_LABEL[drive] || drive;
  const voor = aanleiding === "wissel" ? (vorm === "verdicht" ? "Wacht. " : "Wacht eens… ") : aanleiding === "schrik" ? "Huh. " : "";
  stappen.push({ soort: "benoem", tekst: vorm === "verdicht"
    ? voor + (DRIVE_KORT[drive] || drive) + "…" + (opgehaald ? " " + lbl(opgehaald) + "?" : "")
    : voor + "Ik heb " + nood + "." + (opgehaald ? " " + lbl(opgehaald) + " hielp toen." : " Waar moet ik heen?") });
  // 2. afwegen — de twee beste kandidaten (plus het opgehaalde object)
  // De stem weegt op KENNIS (geloof + herinnering), niet op erfelijke voorkeur — zo zegt
  // de tekst precies waarop de keuze rust.
  const kand = OBJECTEN.map((o: any) => ({ o, w: breinGeloof(b, drive, o.id), r: Math.random() }))
    .sort((x: any, y: any) => (y.w - x.w) || (y.r - x.r));   // gelijke stand: willekeurig, niet lijstvolgorde
  const rij: any[] = [];
  if (opgehaald) rij.push(kand.find((k: any) => k.o.id === opgehaald.id));
  for (const k of kand) { if (rij.length >= 2) break; if (!rij.includes(k)) rij.push(k); }
  let best = rij[0].o, bw = -Infinity;
  for (const k of rij) {
    const her = stemHerinner(b, drive, k.o.id);
    const v = her === null ? k.w : 0.5 * k.w + 0.5 * her;
    const oordeel = v > 0.6 ? (vorm === "verdicht" ? "ja." : "die helpt.") : v < 0.4 ? (vorm === "verdicht" ? "nee." : "die hielp niet.") : (vorm === "verdicht" ? "hm." : "weet ik niet.");
    stappen.push({ soort: "weeg", obj: k.o.id, waarde: +v.toFixed(2), tekst: lbl(k.o) + "? " + oordeel });
    if (v > bw) { bw = v; best = k.o; }
  }
  // 3. besluiten
  stappen.push({ soort: "besluit", obj: best.id, tekst: vorm === "verdicht" ? lbl(best) + "!" : "Dan " + lbl(best) + "!" });
  b.binnenstem = { t: Date.now(), aanleiding, drive, vorm, stappen, beslissend: true };
  b.soliloquia = (b.soliloquia || 0) + 1;
  b.denkt = true;   // kost: één stap blijft ze staan (beweeg slaat haar over)
  return best;
}

// v15 — de TROUWE stem (standaard): verwoordt in eigen woorden precies hoe het gewone
// brein net koos (b._overweging uit kiesObjectVoor). Verandert niets aan het gedrag en
// kost niets; de toets van v15 §3 liet zien dat de stem als béslisser (BINNENSTEM) het
// gedrag juist vertraagde. Zo blijft de stem eerlijk: wat je leest is wat er gebeurde.
function verwoordKeuze(b: any) {
  const ow = b._overweging; if (!ow || !ow.keuze) return;
  const vorm = stemVorm(b);
  const obj = (id: string) => OBJECTEN.find((o: any) => o.id === id);
  const lbl = (id: string) => stemWoord(b, id) || obj(id)?.kort || id;
  const nood = DRIVE_LABEL[ow.drive] || ow.drive, kort = DRIVE_KORT[ow.drive] || ow.drive;
  const v = vorm === "verdicht";
  const stappen: { soort: string; tekst: string; obj?: string; waarde?: number }[] = [];
  stappen.push({ soort: "benoem", tekst: v ? kort + "…" : "Ik heb " + nood + "." });
  if (ow.route === "instinct") {
    stappen.push({ soort: "besluit", obj: ow.keuze, tekst: v ? lbl(ow.keuze) + ". Zoals altijd." : "Gewoon naar " + lbl(ow.keuze) + ", dat doe ik altijd." });
  } else if (ow.route === "herinnering") {
    stappen.push({ soort: "besluit", obj: ow.keuze, tekst: v ? lbl(ow.keuze) + ", vorige keer." : lbl(ow.keuze) + " hielp de vorige keer. Daarheen!" });
  } else if (ow.route === "verkennen") {
    stappen.push({ soort: "besluit", obj: ow.keuze, tekst: v ? "eens " + lbl(ow.keuze) + "?" : "Ik weet het niet zeker… ik probeer " + lbl(ow.keuze) + "!" });
  } else {
    for (const k of (ow.kand || [])) {
      const oordeel = k.geloof > 0.6 ? (v ? "ja." : "die helpt.") : k.geloof < 0.4 ? (v ? "nee." : "die hielp niet.") : (v ? "hm." : "weet ik niet.");
      stappen.push({ soort: "weeg", obj: k.obj, waarde: +k.geloof.toFixed(2), tekst: lbl(k.obj) + "? " + oordeel });
    }
    const top = (ow.kand || [])[0];
    const voorkeur = top && (ow.kand || [])[1] && top.geloof < (ow.kand[1].geloof - 0.02);   // gekozen ondanks lager geloof → voorkeur
    stappen.push({ soort: "besluit", obj: ow.keuze, tekst: (v ? lbl(ow.keuze) + "!" : "Dan " + lbl(ow.keuze) + "!") + (voorkeur ? (v ? " (fijn daar)" : " Daar ben ik graag.") : "") });
  }
  b.binnenstem = { t: Date.now(), aanleiding: ow.route, drive: ow.drive, vorm, stappen, beslissend: false };
  b.soliloquia = (b.soliloquia || 0) + 1;
}

function competentieUpdate(b: any, drive: string, gelukt: boolean) {
  if (!METACOGNITIE) return;
  b.competentie = b.competentie || {};
  const oud = b.competentie[drive] ?? 0.5;
  b.competentie[drive] = +Math.max(0, Math.min(1, oud + META_LR * ((gelukt ? 1 : 0) - oud))).toFixed(3);
}

// ── v13 §6 — Episodisch geheugen dat keuzes stuurt (Lengyel & Dayan, NIPS 20) ────
// Naast de langzame, statistische leerder (breinLeer) bestaat er een "derde weg":
// episodische controle. Eén concrete, geslaagde herinnering kan direct een keuze
// sturen — en dat wint juist wanneer de ERVARING SCHAARS is, want de incrementele
// leerder heeft dan nog te weinig data en exploreert bovendien 40% van de tijd weg
// van wat ze net werkend zag. Naarmate de ervaring groeit neemt de statistiek het
// over. Het eerlijke risico staat er meteen bij: een ooit-geslaagde oplossing kan
// achterhaald raken, dus telt binnen een drive altijd de MEEST RECENTE episode —
// één mislukking maakt de herinnering ongeldig.
const EPISODISCH     = true;   // v13 §6 aan (false = ablatie: alleen incrementeel leren)
const EPISODES_MAX   = 8;      // korte ringbuffer per Botty (payload blijft klein)
const EPISODISCH_TOT = 8;      // zolang breinN hieronder ligt, mag de herinnering beslissen

function onthoudEpisode(b: any, drive: string, objId: string, goed: boolean) {
  if (!EPISODISCH) return;
  b.episodes = Array.isArray(b.episodes) ? b.episodes : [];
  b.episodes.push({ d: drive, o: objId, g: goed ? 1 : 0 });
  if (b.episodes.length > EPISODES_MAX) b.episodes.splice(0, b.episodes.length - EPISODES_MAX);
}
// De meest recente episode voor deze drive. Liep die goed af, dan is dat de keuze;
// liep hij slecht af, dan zwijgt het geheugen en beslist de statistiek weer.
function episodischeKeus(b: any, drive: string) {
  if (!EPISODISCH || !Array.isArray(b.episodes)) return null;
  for (let i = b.episodes.length - 1; i >= 0; i--) {
    const e = b.episodes[i];
    if (e.d !== drive) continue;
    return e.g ? (OBJECTEN.find(o => o.id === e.o) ?? null) : null;
  }
  return null;
}

// ── v13 §5 — Theory of mind: een model van wat een ánder gelooft ─────────────────
// Rabinowitz et al. (2018, ToMnet): modelleer een andere agent door haar GEDRAG te
// observeren en daaruit haar overtuigingen af te leiden. De objecten hier staan vast,
// dus "het voedsel is verplaatst terwijl zij weg was" bestaat niet — maar
// b.brein[drive][obj] verschilt wél per individu. Een Botty houdt daarom bij welk
// object een buur kennelijk gelooft voor welke drive, puur uit wat ze haar zag doen.
// De valstrik die dit moet vermijden is de EGOCENTRISCHE FOUT: voorspellen vanuit je
// eigen (juiste) kennis in plaats van vanuit de hare. Daarom valt voorspelBuur
// bewust NIET terug op het eigen geloof: zonder waarneming weet ze het simpelweg niet.
const TOM_MODEL = true;   // v13 §5 aan (false = ablatie: egocentrisch voorspellen)

// b ziet c naar een object lopen voor een drive → bewijs over wat c gelooft.
function tomZie(b: any, c: any) {
  if (!TOM_MODEL || !c.doel || c.doel.soort !== "zelfzorg" || !c.doel.stat || !c.doel.obj) return;
  b.tom = b.tom || {};
  b.tom[c.bid] = b.tom[c.bid] || {};
  b.tom[c.bid][c.doel.stat] = c.doel.obj;
}
// Wat denkt b dat c zal kiezen voor deze drive? null = "ik heb haar dat nooit zien doen".
// Mét ablatie (TOM_MODEL=false) voorspelt ze egocentrisch: vanuit haar eigen geloof.
function voorspelBuur(b: any, c: any, drive: string): string | null {
  if (!TOM_MODEL) return kiesObjectVoor(b, drive)?.id ?? null;
  return b.tom?.[c.bid]?.[drive] ?? null;
}
// Gerichte kennisoverdracht: geef precies één overtuiging door (i.p.v. een willekeurige
// zoals deelKennis doet). Dit is het gereedschap waarmee een Botty een ander uit de
// brand helpt: niet troosten, maar het obstakel — de verkeerde overtuiging — wegnemen.
function deelKennisGericht(spreker: any, luisteraar: any, drive: string, obj: string): boolean {
  const w = spreker.brein?.[drive]?.[obj];
  if (w == null) return false;
  if (!owKennis(spreker, luisteraar, drive, obj, true)) return false;   // v18: moet écht overkomen
  if (spreker.lexicon?.[obj]) {
    luisteraar.lexicon = luisteraar.lexicon || {};
    if (luisteraar.lexicon[obj] !== spreker.lexicon[obj]) luisteraar.lexicon[obj] = spreker.lexicon[obj];
  }
  luisteraar.brein = luisteraar.brein || {};
  luisteraar.brein[drive] = luisteraar.brein[drive] || {};
  const oud = luisteraar.brein[drive][obj] ?? 0.5;
  luisteraar.brein[drive][obj] = +Math.max(0, Math.min(1, oud + (w - oud) * KENNIS_TEMPO)).toFixed(3);
  luisteraar.breinN = luisteraar.breinN || {};
  luisteraar.breinN[drive] = (luisteraar.breinN[drive] || 0) + 1;
  return true;
}

// Zelfherkenning is nu een GELEERDE grootheid, geen levensfase-tabel.
function zelfherkenningVan(b: any): number {
  if (!SPIEGEL_GELEERD) {   // ablatie: het oude, gescripte v11/v12-gedrag
    const zhBasis = (({ born: 0, young: 0.15, teen: 0.4, adult: 0.72, elder: 0.88, sage: 0.95 }) as Record<string, number>)[b.stage] ?? 0.5;
    const ervaring = Math.min(0.12, (Array.isArray(b.herinneringen) ? b.herinneringen.length : 0) * 0.012);
    return +Math.min(1, zhBasis + ervaring).toFixed(2);
  }
  return b.spiegel?.cont ?? 0;
}
// Leren = drive-reductie, CHEMISCH GEPOORT (Creatures): de beloningsstof endorfine
// zet de plasticiteit open. Een bezoeker die aait geeft endorfine → versterkt precies
// datgene wat de Botty op dat moment leert. Naast versterking: atrofie van de rest.
function breinLeer(b: any, drive: string, objId: string, beloond: boolean) {
  b.brein = b.brein || {};
  b.brein[drive] = b.brein[drive] || {};
  const endorfine = b.chem?.endorfine ?? 0;
  const poort = 0.6 + Math.min(1, endorfine / 60) * 0.9;   // plasticiteits-poort 0.6..1.5×
  const lr = BREIN_LEER * poort * (b.leerBonus ?? 1);       // erfelijke leer-versnelling (toekomst-lijn)
  const oud = b.brein[drive][objId] ?? BREIN_NEUTRAAL;
  b.brein[drive][objId] = +Math.max(0, Math.min(1, oud + lr * ((beloond ? 1 : 0) - oud))).toFixed(3);
  // Atrofie: de andere overtuigingen voor deze drive driften langzaam naar neutraal.
  for (const id of Object.keys(b.brein[drive])) {
    if (id === objId) continue;
    const w = b.brein[drive][id];
    b.brein[drive][id] = +(w + (BREIN_NEUTRAAL - w) * BREIN_ATROFIE).toFixed(3);
  }
  b.breinN = b.breinN || {};
  b.breinN[drive] = (b.breinN[drive] || 0) + 1;
}
// ─── Persoonlijkheid (nature): temperament-genen + erfelijke voorkeuren ──────────
// Stabiel uit het genoom afgeleid (dus erfelijk + driftend met mutatie).
// Temperament weegt de gedragskeuze; voorkeuren geven elke Botty een
// eigen favoriet object en woonlaag, zodat ze ook op gedragsniveau uiteenlopen.
function genHash(g: string | undefined, zout: string): number {
  let h = 2166136261;
  const s = (g || "") + zout;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967295;
}
// Vier trait-assen 0..1. Sociaal & nieuwsgierig hangen aan bestaande genen (11/14),
// ijver & dapper aan een genoom-hash (nieuwe assen zonder gen-slot te claimen).
function temperament(b: any): { sociaal: number; nieuwsgierig: number; ijver: number; dapper: number } {
  const by = genoomBytes(b.genome);
  return {
    sociaal:      by[11] / 255,
    nieuwsgierig: by[14] / 255,
    ijver:        genHash(b.genome, "ijver"),
    dapper:       genHash(b.genome, "dapper"),
  };
}
function temp(b: any) { return b.temperament || temperament(b); }
// v10 "Spiegel" — ZELFBEELD: een stabiel zelfconcept dat de Botty over zichzelf
// "gelooft", afgeleid uit haar meest bepalende karaktertrek (de as die het verst van
// het midden ligt). Erfelijk + driftend, want het komt uit het temperament/genoom.
function zelfbeeldVan(b: any): string {
  const T = temp(b);
  const assen: [number, string, string][] = [
    [T.sociaal ?? 0.5,      "ik ben er graag voor anderen",        "ik houd het liever bij mezelf"],
    [T.nieuwsgierig ?? 0.5, "ik moet altijd het nieuwe onderzoeken", "ik houd van het vertrouwde"],
    [T.ijver ?? 0.5,        "ik ben het liefst bezig",             "ik neem het leven zoals het komt"],
    [T.dapper ?? 0.5,       "ik ga overal recht op af",            "ik ben voorzichtig van aard"],
  ];
  assen.sort((a, c) => Math.abs(c[0] - 0.5) - Math.abs(a[0] - 0.5));
  const [v, hoog, laag] = assen[0];
  return v >= 0.5 ? hoog : laag;
}
// Kleine, stabiele voorkeur-bias per (Botty, object): ±0.15 op de objectkeuze, zodat
// twee Botty's met dezelfde drive tóch naar verschillende objecten neigen.
function voorkeurBias(b: any, objId: string): number {
  return (genHash(b.genome, "vk_" + objId) - 0.5) * 0.30;
}
// Het favoriete object van een Botty (hoogste voorkeur-bias) — voor weergave.
function voorkeurObject(b: any): string | null {
  let best: string | null = null, bw = -Infinity;
  for (const o of OBJECTEN) { const w = voorkeurBias(b, o.id); if (w > bw) { bw = w; best = o.id; } }
  return best;
}

function kiesObjectVoor(b: any, drive: string) {
  const n = b.breinN?.[drive] ?? 0;
  // Instinct: een in de slaap vastgelegde reflex kort de afweging af. Werkt hij niet
  // meer (wereld veranderd, geloof weggezakt), dan breekt de reflex en leert de Botty
  // opnieuw; anders volgt hij hem bijna altijd — met een kiertje om te blijven bijstellen.
  // v15: leg vast langs welke route de keuze écht viel — de trouwe innerlijke stem
  // verwoordt precies dit (verwoordKeuze), zonder er iets aan te veranderen.
  b._overweging = { drive, route: "afweging", kand: [] as any[] };
  const inst = b.instinct?.[drive];
  if (inst) {
    if (breinGeloof(b, drive, inst) < INSTINCT_VERVAL) { delete b.instinct[drive]; }
    else if (Math.random() < INSTINCT_VOLG) {
      const o = OBJECTEN.find((x: any) => x.id === inst);
      if (o) { b._overweging = { drive, route: "instinct", keuze: o.id }; return o; }
    }
  }
  // v13 §6: bij schaarse ervaring beslist één geslaagde herinnering, vóór de
  // exploratie-loterij hieronder. Met genoeg ervaring neemt de statistiek het over.
  if (n < EPISODISCH_TOT) { const ep = episodischeKeus(b, drive); if (ep && !owVermeden(b, ep.id)) { b._overweging = { drive, route: "herinnering", keuze: ep.id }; return ep; } }
  const urgent = zelfzorgAan() && (b[drive] ?? 100) < 35;   // v20: wie honger heeft, gaat niet op avontuur
  const eps = Math.max(BREIN_EPS_MIN, BREIN_EPS_MAX - n * 0.03) * (urgent ? 0.2 : 1);
  if (Math.random() < eps) {                                                             // exploratie
    const o = OBJECTEN[Math.floor(Math.random() * OBJECTEN.length)];
    b._overweging = { drive, route: "verkennen", keuze: o.id };
    return o;
  }
  let best = OBJECTEN[0], bestW = -Infinity;                                             // exploitatie
  const kand: { obj: string; geloof: number; w: number }[] = [];
  for (const o of OBJECTEN) {
    if (owVermeden(b, o.id)) continue;   // v18: een buur vertelde dat dit object stuk is
    // geleerd geloof + eigen voorkeur + kleine ruis tegen vastlopen
    const w = breinGeloof(b, drive, o.id) + voorkeurBias(b, o.id) + Math.random() * 0.03
      - (zelfzorgAan() && b.pos ? ZZ_AFSTAND_W * Math.sqrt(afstand2(b.pos, o)) / 1000 : 0);   // v20: dichtbij telt
    kand.push({ obj: o.id, geloof: breinGeloof(b, drive, o.id), w });
    if (w > bestW) { bestW = w; best = o; }
  }
  kand.sort((x, y) => y.w - x.w);
  b._overweging = { drive, route: "afweging", keuze: best.id, kand: kand.slice(0, 2) };
  return best;
}
// Erfelijke gewoontes (stap 2): een kind erft het gemengde geloof van beide
// ouders — culturele overdracht bovenop de genetische. Zo begint een kind van
// efficiënte foragers met een voorsprong, maar mutatie + halvering houden ruimte
// voor eigen ontdekkingen (en voor het afleren van ouderlijk "bijgeloof").
const BREIN_ERF_MUTATIE = 0.12;  // kans dat een geërfd geloof willekeurig verschuift
function erfBrein(ouderA: any, ouderB: any): { brein: Record<string, Record<string, number>>; breinN: Record<string, number> } {
  const brein: Record<string, Record<string, number>> = {};
  const breinN: Record<string, number> = {};
  for (const drive of DRIVE_STATS) {
    const a = ouderA.brein?.[drive] || {};
    const b = ouderB.brein?.[drive] || {};
    const ids = new Set([...Object.keys(a), ...Object.keys(b)]);
    if (!ids.size) continue;
    const rij: Record<string, number> = {};
    for (const id of ids) {
      const va = a[id] ?? BREIN_NEUTRAAL, vb = b[id] ?? BREIN_NEUTRAAL;
      let w = (va + vb) / 2;
      // Naar neutraal trekken: het kind érft de neiging maar niet de zekerheid —
      // het moet zelf nog bevestigen (halveert de afstand tot neutraal).
      w = BREIN_NEUTRAAL + (w - BREIN_NEUTRAAL) * 0.6;
      if (Math.random() < BREIN_ERF_MUTATIE) w += (Math.random() - 0.5) * 0.4;
      rij[id] = +Math.max(0, Math.min(1, w)).toFixed(3);
    }
    brein[drive] = rij;
    // Startervaring: genoeg om iets minder blind te exploreren, niet als expert.
    breinN[drive] = 3;
  }
  return { brein, breinN };
}
// ─── Biochemie (stap 3): een kleine interne scheikunde náást de bars ─────────────
// Creatures-getrouw in het klein: stoffen met een concentratie (0..100), emitters
// die ze afgeven op basis van toestand, een reactie die ze omzet, receptors die ze
// in een effect vertalen, en half-lives (genoom-bepaald → evolueerbaar) die ze
// laten wegebben. Deze eerste stap draait NAAST de bars en stuurt alleen de toch al
// ruisige stemming aan; verval/ziekte/euforie blijven ongewijzigd. `gif` wordt al
// als schaduw bijgehouden zodat een latere stap ziekte erop kan overzetten.
// Drives als chemicaliën (Creatures-getrouw). Naast de vier bar-drives dragen we
// drie "gevoelens" mee die het gedrag én het gezicht sturen: verveling, angst,
// eenzaamheid — met eigen emitters, half-lives en receptors.
// Metabolisme + hormonen (uitbreiding, draait NAAST de bar-drives):
//  glucose  = snelle bloedsuiker (eten↑, verbranden↓)   glycogeen = trage reserve
//  adrenaline = vecht/vlucht-piek bij acute dreiging     libido = vruchtbaarheidsritme
//  oxytocine  = sociale binding (dempt stress/eenzaamheid) cortisol = chronische stress
const CHEM: string[] = ["honger", "vermoeidheid", "stress", "endorfine", "gif", "verveling", "angst", "eenzaamheid",
  "glucose", "glycogeen", "adrenaline", "libido", "oxytocine", "cortisol"];
// Startwaarden voor de nieuwe stofjes (0 zou een verse Botty "uitgehongerd" tonen).
const CHEM_START: Record<string, number> = { glucose: 60, glycogeen: 50 };
const LIBIDO_CYCLE_MS = 24 * 60 * 1000;   // ~24 min vruchtbaarheidsritme per Botty
function chemHalfLives(G: any): Record<string, number> {
  // half-life in ticks: hoe hoger, hoe trager de stof wegebt (genoom-bepaald)
  return {
    honger:       10 / G.verval.energie,   // trager metabolisme → honger blijft langer
    vermoeidheid: 12 / G.verval.fit,
    stress:       14 / G.verval.stemming,
    endorfine:    6  * G.herstel,           // beter herstel → endorfine zindert langer na
    gif:          40 / G.ziekKans,          // zwakker immuun → gif blijft langer hangen
    verveling:    18,                       // verveling bouwt traag op en zakt traag
    angst:        8  / G.ziekKans,          // angst ebt vrij snel weg als de dreiging voorbij is
    eenzaamheid:  16 * G.social,            // socialere Bottys voelen eenzaamheid langer na
    glucose:      5,                        // bloedsuiker wisselt vrij snel
    glycogeen:    140,                      // reserve verandert heel traag
    adrenaline:   3,                        // vecht/vlucht dooft snel uit
    libido:       26,                       // hormoonrit verandert geleidelijk
    oxytocine:    11,                       // binding zindert wat na
    cortisol:     90,                       // chronische stress blijft lang hangen
  };
}
const chemVervalFactor = (h: number) => Math.pow(0.5, 1 / Math.max(1, h));

// ── A1 — Logaritmische halfwaardetijden (Creatures-getrouw) ─────────────────────
// Uit de originele Creatures-engine (Ghidra, zie docs/voorstel-creatures-biochemie-
// en-svrules.md): een halfwaardetijd is één byte op een LOGARITMISCHE schaal. De
// bovenste 5 bits kiezen één van 32 niveaus; elk niveau heeft een factor (16.16) en
// een tick-masker. Op ticks waar (tick & masker) == masker gaat de waarde × factor.
// Niveaus 1–7 vervallen elke tick, daarna blijft de factor 0,975 en verdubbelt het
// interval — elke stap van 8 verdubbelt dus de halfwaardetijd, van "direct weg" (0)
// tot "nooit" (248+). Met de vlag uit valt het terug op het oude continue verval.
const VERMOEID_HL_MAX = 14;    // bovengrens half-life vermoeidheid (ticks), zie biochemie()
const HALFWAARDE_LOG = true;   // A1 aan (false = ablatie: continue half-life in ticks)
const HL_FACTOR: number[] = [0, 12965, 29149, 43707, 53520, 59224, 62300, ...Array(24).fill(63897), 65535].map(f => f / 65536);
const HL_MASKER: number[] = [...Array(8).fill(0), ...Array.from({ length: 24 }, (_, i) => (1 << (i + 1)) - 1)];
// Halfwaardetijd (in ticks) per niveau, om bestaande tick-waarden op een byte te leggen.
const HL_TICKS: number[] = HL_FACTOR.map((f, n) =>
  f <= 0 ? 0 : f >= 1 ? Infinity : (HL_MASKER[n] + 1) * Math.log(0.5) / Math.log(f));
// Tick-halfwaardetijd → dichtstbijzijnde niveau (logaritmisch), als byte (niveau × 8).
function hlByteVoor(ticks: number): number {
  if (!(ticks > 0)) return 0;
  let best = 1, bestD = Infinity;
  for (let n = 1; n < 31; n++) {
    const d = Math.abs(Math.log2(HL_TICKS[n]) - Math.log2(ticks));
    if (d < bestD) { bestD = d; best = n; }
  }
  return best << 3;
}
// Eén tick verval volgens de Creatures-tabel.
function hlVerval(v: number, hlByte: number, tick: number): number {
  const n = (hlByte >> 3) & 31, m = HL_MASKER[n];
  return (tick & m) === m ? v * HL_FACTOR[n] : v;
}
// Stress ondermijnt de weerstand (Creatures p.16/245: hoge stress → lagere
// immuniteit én fertiliteit). Factor 1.0 (geen stress) .. 2.5 (max stress).
const stressVan = (b: any): number => b.chem?.stress ?? 0;
const stressFactor = (b: any): number => 1 + stressVan(b) / 100 * 1.5;

function biochemie(b: any, bottys: any[], tick = 0) {
  const G = exprVan(b);
  const c = b.chem = b.chem || {};
  for (const k of CHEM) if (typeof c[k] !== "number") c[k] = CHEM_START[k] ?? 0;
  // bewustzijn.md stap 2 — de verrassing (voorspelfout) is een korte arousal-piek
  // die per tick weer wegebt; zonder verse verrassing zakt ze snel terug naar rust.
  b.verrassing = +(((b.verrassing ?? 0) * 0.55)).toFixed(3);
  // v13 §2: het leerwinst-piek ebt trager weg dan de verrassing — leerprogressie is een
  // aanhoudender signaal dan een losse voorspelfout, dus stuurt het gedrag langer.
  b.leerwinstPiek = +(((b.leerwinstPiek ?? 0) * 0.80)).toFixed(3);
  // Leeftijd weegt mee in de biochemie: een ouder lijf werkt trager (traag metabolisme,
  // sneller moe, trager herstel) en houdt stress langer vast; een jong lijf herstelt
  // vlot. born/young = jong (−), adult = neutraal, elder/sage = oud (+).
  const veroud = ({ born: -1, young: -0.6, teen: -0.25, adult: 0, elder: 0.7, sage: 1 } as Record<string, number>)[b.stage] ?? 0;
  const oud = Math.max(0, veroud);   // alleen het "oud"-deel (0 tot 1)
  const actief = b.doel && b.doel.soort !== "bijkomen" && b.doel.soort !== "herstellen" && b.doel.soort !== "slapen";
  let nabij = 0;
  if (b.pos) for (const o of bottys) { if (o !== b && !o.bezigEi && o.pos && afstand2(b.pos, o.pos) < ZICHT * ZICHT) nabij++; }

  // Emitters: toestand → stof
  c.honger       += (100 - (b.energie ?? 50)) * 0.045;
  c.vermoeidheid += (100 - (b.fit ?? 50)) * 0.03 + (actief ? 1.4 : 0) + oud * 0.8;   // oud lijf is sneller moe
  c.stress       += (100 - (b.geluk ?? 50)) * 0.02 + (b.ziek ? 4 : 0) + (nabij === 0 ? 0.8 : 0);
  if (nabij > 0) c.endorfine += Math.min(nabij, 3) * 1.1;                 // gezelschap voelt goed
  if (!b.ziek && Math.random() < 0.004 * G.ziekKans * stressFactor(b)) c.gif += 22; // stress verzwakt de weerstand
  // Nieuwe drives (emitters):
  // verveling: stijgt bij doelloos jagen/dwalen, daalt bij zelfzorg, gezelschap en euforie.
  const bezigLeuk = b.doel && (b.doel.soort === "zelfzorg" || b.doel.soort === "gezelschap" || b.doel.soort === "nieuwsgierig");
  // leerhonger: weinig kennis (lage data) maakt rusteloos/verveeld → de kennis-objecten
  // (bord/boekenkast/lessenaar) vullen data en dichten zo dit gat in de biochemie.
  c.verveling    += (bezigLeuk ? -1.4 : 0.7) + (100 - (b.data ?? 50)) * 0.02 - Math.min(c.endorfine, 30) * 0.03;
  // angst: ziekte en overbevolking maken bang; endorfine stelt gerust.
  c.angst        += (b.ziek ? 2.4 : 0) + (nabij >= 4 ? 0.7 : 0) + (c.gif ?? 0) * 0.02 - Math.min(c.endorfine, 40) * 0.04;
  // eenzaamheid: stijgt in je eentje, zakt snel in gezelschap.
  c.eenzaamheid  += (nabij === 0 ? 1.3 : -2.2);

  // ── Metabolisme: glucose (snel) + glycogeen-reserve (traag) ──────────────────
  // Eten/energie levert bloedsuiker; bewegen & denken verbranden het. Overschot
  // gaat de reserve in; bij een tekort tapt het lichaam de reserve weer aan.
  // glucose weerspiegelt de verzadiging (omgekeerd aan honger) met wat vertraging;
  // activiteit verbrandt extra. Glycogeen is de trage buffer die overschot opslaat.
  const doelGlucose = 100 - (c.honger ?? 0);
  const metabool = 1 - veroud * 0.4;   // jong: vlot metabolisme (>1); oud: traag (<1)
  c.glucose   += (doelGlucose - c.glucose) * 0.15 * metabool - (actief ? 1.2 : 0);
  c.glycogeen += (c.glucose - c.glycogeen) * 0.02 * metabool;      // trage reserve = voortschrijdend gemiddelde van de suiker
  if (c.glucose < 15 && c.glycogeen < 12) c.vermoeidheid += 2;     // beide leeg → futloos
  // ── Adrenaline: vecht/vlucht bij acute dreiging ──────────────────────────────
  c.adrenaline += (b.ziek ? 6 : 0) + ((c.gif ?? 0) > 40 ? 4 : 0) + (nabij >= 5 ? 3 : 0);
  c.adrenaline -= 1.2;                                        // ebt sowieso weg
  c.vermoeidheid -= Math.min(c.vermoeidheid, (c.adrenaline ?? 0) * 0.08);   // pusht moeheid weg
  // ── Libido: cyclisch vruchtbaarheidsritme (stress onderdrukt het) ────────────
  const venster = Math.sin((Date.now() / LIBIDO_CYCLE_MS + genHash(b.bid || b.naam || "", "libido")) * Math.PI * 2);
  c.libido    += (rijp(b) ? (venster > 0 ? venster * 4 : -2.5) : -3) - stressVan(b) * 0.02;
  // ── Oxytocine: sociale binding — stijgt bij gezelschap, dempt stress/eenzaamheid ─
  c.oxytocine += (nabij > 0 ? 1.4 + Math.min(nabij, 3) * 0.4 : -1.0);
  c.eenzaamheid -= Math.min(c.eenzaamheid, (c.oxytocine ?? 0) * 0.05);
  c.stress      -= Math.min(c.stress, (c.oxytocine ?? 0) * 0.03);
  // ── Cortisol: trage integrator van stress (chronisch) ────────────────────────
  c.cortisol  += (c.stress > 40 ? (c.stress - 40) * 0.03 * (1 + oud * 0.8) : -0.4);   // op leeftijd hoopt chronische stress sneller op

  // Reactie: endorfine blust stress (katalytische afbraak). Bewust zwakker (0.06)
  // zodat endorfine ambiënte stress dempt maar acute stress (ziek/eenzaam) niet
  // volledig maskeert — anders bouwt stress nooit op en zijn de fertiliteit/
  // immuniteit-effecten onzichtbaar.
  c.stress -= Math.min(c.stress, c.endorfine * 0.06);

  // Half-lives: exponentieel verval per stof. Leeftijd stelt drie ervan bij:
  const hl = chemHalfLives(G);
  hl.vermoeidheid *= (1 + veroud * 0.6);   // oud herstelt trager, jong vlot
  // Bovengrens: een traag fit-verval-gen (G.verval.fit < 1) × ouderdom kon de half-life
  // van vermoeidheid tot ~30 ticks rekken; dan ligt het evenwicht boven 100 en zit een
  // oude Botty permanent op 'uitgeput' (ook al in het oude continue model). Begrensd op
  // VERMOEID_HL_MAX ticks blijft 'oud is sneller moe' bestaan via de emitter (oud × 0,8),
  // maar zakt een gemiddelde Botty niet meer vast. Valt op A1-niveau 13,7 ticks (byte 48).
  hl.vermoeidheid = Math.min(hl.vermoeidheid, VERMOEID_HL_MAX);
  hl.cortisol     *= (1 + oud * 0.8);      // chronische stress blijft op leeftijd langer hangen
  hl.endorfine    *= (1 - veroud * 0.25);  // jong: endorfine zindert langer na; oud: dooft sneller
  // A1: verval op de logaritmische Creatures-schaal (of, als ablatie, het oude continue verval).
  for (const k of CHEM) {
    const v = HALFWAARDE_LOG ? hlVerval(c[k], hlByteVoor(hl[k]), tick) : c[k] * chemVervalFactor(hl[k]);
    c[k] = Math.max(0, Math.min(100, +v.toFixed(2)));
  }

  // Receptors: endorfine tilt de stemming op, stress/verveling/angst/eenzaamheid drukken.
  let d = 0;
  if (c.endorfine   > 30) d += (c.endorfine   - 30) * 0.05;
  if (c.stress      > 40) d -= (c.stress      - 40) * 0.04;
  if (c.verveling   > 50) d -= (c.verveling   - 50) * 0.025;
  if (c.angst       > 45) d -= (c.angst       - 45) * 0.05;
  if (c.eenzaamheid > 50) d -= (c.eenzaamheid - 50) * 0.03;
  if (c.cortisol    > 50) d -= (c.cortisol    - 50) * 0.02;   // chronische stress drukt aanhoudend
  if (d !== 0) b.stemming = klem((b.stemming ?? 50) + d);

  // bewustzijn.md stap 3 — VALENTIE & AROUSAL: hoe het voelt, als één getal dat
  // daarna van alles kleurt (perceptie, gedrag) i.p.v. losse meters. Valentie:
  // prettig (endorfine/oxytocine) ↔ onprettig (stress/angst/eenzaamheid/cortisol).
  // Arousal: hoe opgejaagd (adrenaline, acute stress, verse verrassing).
  const posV = Math.max(0, (c.endorfine ?? 0) - 30) + (c.oxytocine ?? 0) * 0.3;
  const negV = Math.max(0, (c.stress ?? 0) - 30) + Math.max(0, (c.angst ?? 0) - 30)
    + Math.max(0, (c.eenzaamheid ?? 0) - 30) * 0.7 + Math.max(0, (c.cortisol ?? 0) - 40) * 0.5;
  b.valentie = +Math.max(-1, Math.min(1, (posV - negV) / 60)).toFixed(2);
  b.arousal  = +Math.max(0, Math.min(1, ((c.adrenaline ?? 0) + (c.stress ?? 0) * 0.5 + (b.verrassing ?? 0) * 40) / 80)).toFixed(2);

  // Lichte vlaggen voor de arena-weergave (reizen mee in het slanke snapshot):
  // een adrenaline-piek (⚡, sneller bewegen) en het vruchtbare venster (♥).
  b.adrenalinePiek = (c.adrenaline ?? 0) > 45;
  b.vruchtbaar = rijp(b) && (c.libido ?? 0) > 60;

  // Dominant gevoel → gezichtsuitdrukking (de client leest b.humeur). Ziek en slaap
  // krijgen client-side voorrang; hier bepalen we bang/eenzaam/verveeld/blij.
  const kandidaten: [string, number][] = [
    ["bang",     (c.angst ?? 0)       - 45],
    ["eenzaam",  (c.eenzaamheid ?? 0) - 55],
    ["verveeld", (c.verveling ?? 0)   - 58],
    ["blij",     (c.endorfine ?? 0)   - 58],
  ];
  kandidaten.sort((x, y) => y[1] - x[1]);
  b.humeur = kandidaten[0][1] > 0 ? kandidaten[0][0] : "";
}

// ─── Taal (fase 1): woorden ontstaan, verspreiden en driften ────────────────────
// Emergente verb-object-taal (Creatures p.381-390), maar tussen de Bottys zelf.
// Elke Botty houdt een lexicon bij: concept → zelfverzonnen woord. Bij een sterke
// ervaring (geslaagde zelfzorg) munt hij een woord; in de sociale ronde geeft hij
// het door, soms met klank-mutatie (dialect-drift). Zo convergeert de hive langzaam
// naar een gedeelde taal — met varianten. Concepten fase 1: de vier objecten.
const CONCEPTEN: string[] = OBJECTEN.map(o => o.id);
const CONCEPT_LABEL: Record<string, string> = Object.fromEntries(OBJECTEN.map(o => [o.id, o.kort]));
// Taal fase A: het concept-universum verbreedt zich van alleen objecten naar ook
// acties, drives/emoties en de namen van soortgenoten. Concept- id's krijgen een
// prefix ("act:" / "dr:" / "nm:<bid>"); objecten houden hun kale id.
const ACTIE_LABEL: Record<string, string> = { aai: "aaien", eet: "eten", jaag: "jagen", slaap: "slapen" };
const DRIVE_CONCEPT_LABEL: Record<string, string> = { honger: "honger", angst: "angst", blij: "blijheid", eenzaam: "eenzaamheid" };
// Menselijk label voor een concept (voor events + mijmering). Namen lossen we op
// uit de populatie.
function conceptLabel(concept: string, bottys?: any[]): string {
  if (concept.startsWith("act:")) return ACTIE_LABEL[concept.slice(4)] || concept.slice(4);
  if (concept.startsWith("dr:"))  return DRIVE_CONCEPT_LABEL[concept.slice(3)] || concept.slice(3);
  if (concept.startsWith("nm:")) {
    const bid = concept.slice(3);
    return (bottys?.find(x => x.bid === bid)?.naam) || "iemand";
  }
  return CONCEPT_LABEL[concept] || concept;
}
// Munt (indien nog niet aanwezig) een woord voor een concept bij een sterke ervaring.
function muntConcept(b: any, concept: string, events?: any[], bottys?: any[]): string | null {
  b.lexicon = b.lexicon || {};
  if (b.lexicon[concept]) return null;
  const woord = b.lexicon[concept] = muntWoord();
  if (events && Math.random() < 0.5)
    events.push({ soort: "taal", naam: b.naam,
      tekst: "🗣️ <b>" + b.naam + "</b> munt een woord voor " + conceptLabel(concept, bottys) + ": “" + woord + "”" });
  return woord;
}
const TAAL_MK = "kmtsnrlpvhbdgz".split("");
const TAAL_KL = "aeiou".split("");
const taalSyl = (): string => TAAL_MK[Math.floor(Math.random() * TAAL_MK.length)] + TAAL_KL[Math.floor(Math.random() * TAAL_KL.length)];
function muntWoord(): string { return Math.random() < 0.45 ? taalSyl() : taalSyl() + taalSyl(); }
function muteerWoord(w: string): string {
  const r = Math.random();
  if (r < 0.5 && w.length >= 2) {                       // één klank verandert
    const i = Math.floor(Math.random() * w.length);
    const vervang = TAAL_KL.includes(w[i]) ? TAAL_KL[Math.floor(Math.random() * TAAL_KL.length)] : TAAL_MK[Math.floor(Math.random() * TAAL_MK.length)];
    return w.slice(0, i) + vervang + w.slice(i + 1);
  }
  if (r < 0.8) return w + taalSyl();                    // langer
  return w.length > 2 ? w.slice(0, -2) : w + taalSyl(); // korter
}
// De spreker geeft zijn woord voor één concept door aan de luisteraar (soms met drift).
function praat(spreker: any, luisteraar: any): { concept: string; woord: string } | null {
  const lex = spreker.lexicon; if (!lex) return null;
  const bekend = Object.keys(lex);   // fase A: alle concepten (objecten, acties, drives, namen)
  if (!bekend.length) return null;
  const concept = bekend[Math.floor(Math.random() * bekend.length)];
  const woord = lex[concept];
  luisteraar.lexicon = luisteraar.lexicon || {};
  if (luisteraar.lexicon[concept] === woord) return null;
  luisteraar.lexicon[concept] = Math.random() < 0.12 ? muteerWoord(woord) : woord;
  return { concept, woord: luisteraar.lexicon[concept] };
}
// Kennis is deelbaar via taal: een Botty met een stellige, benoembare overtuiging
// ("dit object stilt die behoefte" / "juist niet") geeft die door aan een gespreks-
// partner. Taal is het vehikel — alleen objecten die de spreker kán benoemen (woord
// in het lexicon) worden gedeeld; hij leert de luisteraar het woord én stelt diens
// geloof een stukje bij. De luisteraar bevestigt het daarna zelf nog door te doen.
// Zo verspreidt kennis zich cultureel i.p.v. dat elke Botty alles zelf moet leren.
const KENNIS_DREMPEL = 0.15;   // hoe stellig de overtuiging moet zijn om te delen
const KENNIS_TEMPO = 0.3;      // hoe hard de luisteraar meebuigt (partieel)
function deelKennis(spreker: any, luisteraar: any): { drive: string; obj: string; positief: boolean } | null {
  const brein = spreker.brein, lex = spreker.lexicon;
  if (!brein || !lex) return null;
  const kand: { drive: string; obj: string; w: number }[] = [];
  for (const drive of DRIVE_STATS) {
    const rij = brein[drive]; if (!rij) continue;
    for (const obj in rij) if (Math.abs(rij[obj] - 0.5) >= KENNIS_DREMPEL && lex[obj]) kand.push({ drive, obj, w: rij[obj] });
  }
  if (!kand.length) return null;
  const k = kand[Math.floor(Math.random() * kand.length)];   // een willekeurige stellige overtuiging
  if (!owKennis(spreker, luisteraar, k.drive, k.obj, k.w > 0.5)) return null;   // v18: moet écht overkomen
  // 1) het woord meegeven (taal draagt de kennis)
  luisteraar.lexicon = luisteraar.lexicon || {};
  if (luisteraar.lexicon[k.obj] !== lex[k.obj]) luisteraar.lexicon[k.obj] = Math.random() < 0.12 ? muteerWoord(lex[k.obj]) : lex[k.obj];
  // 2) het geloof partieel bijstellen richting dat van de spreker
  luisteraar.brein = luisteraar.brein || {};
  luisteraar.brein[k.drive] = luisteraar.brein[k.drive] || {};
  const oud = luisteraar.brein[k.drive][k.obj] ?? 0.5;
  luisteraar.brein[k.drive][k.obj] = +Math.max(0, Math.min(1, oud + (k.w - oud) * KENNIS_TEMPO)).toFixed(3);
  luisteraar.breinN = luisteraar.breinN || {};
  luisteraar.breinN[k.drive] = (luisteraar.breinN[k.drive] || 0) + 1;
  return { drive: k.drive, obj: k.obj, positief: k.w > 0.5 };
}

// ── v18 "Onderwatertaal" (docs/fo-onderwatertaal.md) ─────────────────────────────
// Een tweede taal tussen Botty's, onder de woordjes die bezoekers zien. Eén uiting draagt een
// hele boodschap (kop · object), elke uiting krijgt een echo (terugkoppeling, Steels 1995), en in
// de adaptieve vorm slijten vaak gebruikte vormen in tot korter zolang de luisteraar ze nog
// herkent: moeitedruk + begrijpdruk (Kanwal et al. 2017) → de wet van afkorting kán ontstaan.
//   ONDERWATERTAAL = uit (huidige telepathie) | oppervlakte (de huidige woordjes, eerlijk: kennis
//   gaat alleen over als het woord klopt) | vast (F1–F3) | adaptief (F1–F5)
// Betekenissen: kop "K+<drive>" / "K-<drive>" (helpt / helpt niet tegen), "S" (stuk), "V<drive>"
// (vraag), een object-id, of een idioom "K+<drive>|<obj>". Vormen = reeksen MK-lettergrepen.
// Standaard adaptief: de eigenaar koos uitrollen ondanks de geraakte echo-faalregel (fo §11).
function owModus(): string { return Deno.env.get("ONDERWATERTAAL") ?? "adaptief"; }
function owAan(): boolean { const m = owModus(); return m === "vast" || m === "adaptief"; }
const OW_RUIS = () => Number(Deno.env.get("SIM_OW_RUIS") ?? 0.05);   // kans per lettergreep dat hij verbastert
const OW_OSTENSIE_LG = 6;        // kosten van aanwijzen/voordoen als woorden falen (vooraf vastgelegd)
const OW_MAX_VORMEN = 40;        // woordenboek per Botty
const OW_IDIOOM_NA = 6;          // zo vaak dezelfde zin → mag samensmelten tot één woord
const OW_STORING_MS = 10 * 60 * 1000;
let OW_STAT: Record<string, number> = { lg: 0, kennis: 0, echoN: 0, echoOk: 0, ost: 0, afk: 0, afkOk: 0, vraag: 0, antw: 0, storing: 0, idioom: 0 };
const owLg = (f: string) => Math.max(1, Math.round(f.length / 2));
function owBoek(b: any) { b.ow = b.ow || { m: {}, p: {} }; b.ow.m = b.ow.m || {}; b.ow.p = b.ow.p || {}; return b.ow; }
// Voorkeursvorm voor een betekenis: hoogste score, bij gelijkspel de kortste.
function owVoorkeur(b: any, bet: string): string | null {
  const m = owBoek(b).m; let best: string | null = null, bs = -Infinity;
  for (const f in m) if (m[f][0] === bet && (m[f][1] > bs || (m[f][1] === bs && best && f.length < best.length))) { best = f; bs = m[f][1]; }
  return best;
}
function owMunt(b: any, bet: string): string {
  const m = owBoek(b).m; let f = "";
  for (let i = 0; i < 20; i++) { f = owModus() === "oppervlakte" ? muntWoord() : taalSyl() + taalSyl(); if (!m[f]) break; }
  m[f] = [bet, 1, 0]; owSnoei(b); return f;
}
function owSnoei(b: any) {
  const m = b.ow.m, k = Object.keys(m);
  if (k.length <= OW_MAX_VORMEN) return;
  k.sort((x, y) => m[x][1] - m[y][1]).slice(0, k.length - OW_MAX_VORMEN).forEach((f) => delete m[f]);
}
// Ontcijferen: exact; in de adaptieve taal ook een afkorting (uniek begin van een bekende vorm).
function owOntcijfer(b: any, vorm: string): string | null {
  const m = owBoek(b).m;
  if (m[vorm]) return m[vorm][0];
  if (owModus() !== "adaptief") return null;
  const bet = new Set<string>();
  for (const f in m) if (f.length > vorm.length && f.startsWith(vorm)) bet.add(m[f][0]);
  return bet.size === 1 ? [...bet][0] : null;
}
// Een onbekende lange vorm kan een samengesmolten zin zijn: kop + object achter elkaar.
function owSplits(b: any, vorm: string): string | null {
  if (owModus() !== "adaptief") return null;
  for (let i = 2; i < vorm.length; i += 2) {
    const kop = owOntcijfer(b, vorm.slice(0, i)), obj = owOntcijfer(b, vorm.slice(i));
    if (kop && obj && kop.startsWith("K") && !obj.includes("|") && !/^[KSV]/.test(obj)) return kop + "|" + obj;
  }
  return null;
}
function owRuis(f: string): string {
  let uit = ""; const p = OW_RUIS();
  for (let i = 0; i < f.length; i += 2) uit += Math.random() < p ? taalSyl() : f.slice(i, i + 2);
  return uit;
}
const owPlat = (bets: (string | null)[]) => bets.flatMap((x) => (x && x.includes("|") ? x.split("|") : [x]));
function owGelijk(a: (string | null)[], b: (string | null)[]) { const x = owPlat(a), y = owPlat(b); return x.length === y.length && x.every((v, i) => v === y[i]); }
// Versterk de gebruikte vormen; concurrenten voor dezelfde betekenis verliezen wat (laterale inhibitie).
function owLeer(b: any, vorm: string, bet: string, delta: number) {
  const m = owBoek(b).m;
  if (!m[vorm] || m[vorm][0] !== bet) {
    if (delta <= 0) return;
    // Een nieuwe vorm die net wérkte, wordt overgenomen: hij begint op het niveau van de beste
    // bestaande vorm voor die betekenis (en erft diens gebruik), zodat hij de voorkeur krijgt.
    let s0 = 0, g0 = 0;
    for (const f in m) if (m[f][0] === bet && m[f][1] > s0) { s0 = m[f][1]; g0 = m[f][2] || 0; }
    m[vorm] = [bet, s0, g0];
  }
  m[vorm][1] = +Math.min(10, m[vorm][1] + delta).toFixed(2);
  if (delta > 0) {
    m[vorm][2] = (m[vorm][2] || 0) + 1;
    for (const f in m) if (f !== vorm && m[f][0] === bet) { m[f][1] = +(m[f][1] - 0.3).toFixed(2); if (m[f][1] <= 0) delete m[f]; }
  } else if (m[vorm][1] <= 0) delete m[vorm];
  owSnoei(b);
}
// Eén uitwisseling. bets = de betekenissen die de spreker wil overbrengen (zonder idioom).
// Geeft terug of de boodschap overkwam (dan mag de kennis over).
function owZeg(spreker: any, luisteraar: any, bets: string[], soort: "K" | "V" | "S"): boolean {
  const modus = owModus(), nu = Date.now();
  let kosten = 0;
  // 1. vormen kiezen (adaptief: idioom en afkorten proberen)
  let doel = bets.slice();
  const proef: (string | null)[] = [];
  if (modus === "adaptief" && soort === "K" && bets.length === 2) {
    const paar = bets[0] + "|" + bets[1], p = owBoek(spreker).p;
    p[paar] = (p[paar] || 0) + 1;
    if (!owVoorkeur(spreker, paar) && p[paar] >= OW_IDIOOM_NA && Math.random() < 0.3) {
      const a = owVoorkeur(spreker, bets[0]), o = owVoorkeur(spreker, bets[1]);
      if (a && o && !spreker.ow.m[a + o]) { spreker.ow.m[a + o] = [paar, 1, 0]; OW_STAT.idioom++; }
    }
    if (owVoorkeur(spreker, paar)) doel = [paar];
    if (Object.keys(p).length > 30) for (const k of Object.keys(p).sort((x, y) => p[x] - p[y]).slice(0, 10)) delete p[k];
  }
  const zeg = doel.map((bet) => {
    const f = owVoorkeur(spreker, bet) || owMunt(spreker, bet);
    const u = spreker.ow.m[f]?.[2] || 0;
    if (modus === "adaptief" && f.length > 2 && Math.random() < Math.min(0.3, u / 40)) {
      const kort = f.slice(0, -2);
      if (owOntcijfer(spreker, kort) === bet) { proef.push(kort); OW_STAT.afk++; return kort; }
    }
    proef.push(null); return f;
  });
  const poging = (vormen: string[]): { ok: boolean; gehoord: string[]; ontc: (string | null)[] } => {
    const gehoord = modus === "oppervlakte"
      ? vormen.map((f) => (Math.random() < 0.12 ? muteerWoord(f) : f))
      : vormen.map(owRuis);
    kosten += gehoord.reduce((s, f) => s + owLg(f), 0);
    const ontc = gehoord.map((h) => owOntcijfer(luisteraar, h) ?? owSplits(luisteraar, h));
    if (modus === "oppervlakte") return { ok: owGelijk(ontc, doel), gehoord, ontc };
    // echo: de luisteraar zegt de betekenis terug in háár woorden
    if (ontc.some((x) => !x)) { kosten += 1; return { ok: false, gehoord, ontc }; }      // "ø?"
    const echo = ontc.map((bet, i) => owRuis(owVoorkeur(luisteraar, bet!) || gehoord[i]));
    kosten += echo.reduce((s, f) => s + owLg(f), 0);
    const terug = echo.map((e) => owOntcijfer(spreker, e) ?? owSplits(spreker, e));
    return { ok: owGelijk(ontc, doel) && owGelijk(terug, doel), gehoord, ontc };
  };
  let r = poging(zeg);
  if (modus !== "oppervlakte") { OW_STAT.echoN++; if (r.ok) OW_STAT.echoOk++; }
  let ok = r.ok, viaOstensie = false;
  if (modus === "oppervlakte") {
    // geen echo, geen herstel: een misverstaan woord wordt gewoon overgenomen, de kennis niet
    if (!ok) r.gehoord.forEach((h, i) => owLeer(luisteraar, h, doel[i], 1));
  } else if (ok) {
    zeg.forEach((f, i) => { owLeer(spreker, f, doel[i], 1); if (proef[i]) OW_STAT.afkOk++; });
    r.gehoord.forEach((h, i) => owLeer(luisteraar, h, doel[i], 1));
  } else {
    zeg.forEach((f, i) => { if (!proef[i]) owLeer(spreker, f, doel[i], -0.5); });
    const vol = bets.map((bet) => owVoorkeur(spreker, bet) || owMunt(spreker, bet));   // één keer herhalen, voluit
    doel = bets.slice();
    const r2 = poging(vol);
    if (r2.ok) { ok = true; vol.forEach((f, i) => owLeer(spreker, f, bets[i], 1)); r2.gehoord.forEach((h, i) => owLeer(luisteraar, h, bets[i], 1)); }
    else {   // aanwijzen / voordoen: de betekenis komt over, de luisteraar neemt de vormen over (naming game)
      kosten += OW_OSTENSIE_LG; OW_STAT.ost++; viaOstensie = true; ok = true;
      vol.forEach((f, i) => owLeer(luisteraar, f, bets[i], 1));
    }
    r = r2;
  }
  if (soort !== "S") OW_STAT.lg += kosten;
  spreker.owLaatst = { v: zeg.join("·"), b: doel, t: nu, ok: ok && !viaOstensie, naar: luisteraar.naam };
  return ok;
}
// Kennis via de Onderwatertaal (of eerlijk via de oppervlaktetaal). In modus "uit" alleen meten.
function owKennis(spreker: any, luisteraar: any, drive: string, obj: string, positief: boolean): boolean {
  if (owModus() === "uit") { OW_STAT.lg += owLg(spreker.lexicon?.[obj] || "xx"); OW_STAT.kennis++; return true; }
  const ok = owZeg(spreker, luisteraar, [(positief ? "K+" : "K-") + drive, obj], "K");
  if (ok) OW_STAT.kennis++;
  return ok;
}
function owVermeden(b: any, objId: string): boolean { return !!b.vermijd && b.vermijd.obj === objId && Date.now() < b.vermijd.tot; }
// Het geloof van de luisteraar schuift richting dat van de spreker (zoals deelKennisGericht).
function geloofOver(spreker: any, luisteraar: any, drive: string, obj: string) {
  const w = spreker.brein?.[drive]?.[obj]; if (w == null) return;
  luisteraar.brein = luisteraar.brein || {}; luisteraar.brein[drive] = luisteraar.brein[drive] || {};
  const oud = luisteraar.brein[drive][obj] ?? 0.5;
  luisteraar.brein[drive][obj] = +Math.max(0, Math.min(1, oud + (w - oud) * KENNIS_TEMPO)).toFixed(3);
  luisteraar.breinN = luisteraar.breinN || {}; luisteraar.breinN[drive] = (luisteraar.breinN[drive] || 0) + 1;
}
// Een nieuwkomer met een nood vraagt het een buur; wie het weet antwoordt met alleen het object
// (de nood is al bekend uit de vraag: ellips). Geslaagd → geloof over + meteen erheen.
function owVraagRonde(b: any, c: any) {
  const d = b.doel.stat as string;
  b.owGevraagd = Date.now(); OW_STAT.vraag++;
  if (!owZeg(b, c, ["V" + d], "V")) return;
  const beste = OBJECTEN.filter((o: any) => breinGeloof(c, d, o.id) >= 0.65 && !owVermeden(c, o.id))
    .sort((x: any, y: any) => breinGeloof(c, d, y.id) - breinGeloof(c, d, x.id))[0];
  if (!beste) return;
  if (!owZeg(c, b, [beste.id], "K")) return;
  OW_STAT.kennis++; OW_STAT.antw++;
  geloofOver(c, b, d, beste.id);
  if (b.doel?.soort === "zelfzorg" && b.doel.obj !== beste.id) b.doel = { ...b.doel, obj: beste.id, px: beste.x, py: beste.y, tekst: beste.doe, mislukt: 0 };
}
// Het woordenboek van de hive: per betekenis de meest gebruikte vorm (voor weergave en de Zipf-maat).
function owWoordenboek(bottys: any[]) {
  const per: Record<string, Record<string, [number, number]>> = {};
  for (const b of bottys) { const m = b.ow?.m; if (!m) continue;
    for (const f in m) { const [bet, , n] = m[f]; const r = (per[bet] = per[bet] || {}); r[f] = r[f] || [0, 0]; r[f][0] += n || 0; r[f][1]++; } }
  const uit: Record<string, [string, number, number]> = {};
  for (const bet in per) {
    let best = "", bn = -1, tot = 0;
    for (const f in per[bet]) { tot += per[bet][f][0]; if (per[bet][f][0] > bn || (per[bet][f][0] === bn && f.length < best.length)) { best = f; bn = per[bet][f][0]; } }
    uit[bet] = [best, tot, per[bet][best][1]];
  }
  return uit;
}

// Punten van interesse in het klaslokaal — waar nieuwsgierige Botty's naartoe zweven
// om "rond te kijken" (coördinaten matchen construct.html, wereld 1000×600).
const POIS = [
  { id: "bord",  x: 510, y: 240, tekst: "de sommen op het bord" },
  { id: "raamL", x: 160, y: 250, tekst: "het bos door het linkerraam" },
  { id: "raamR", x: 840, y: 250, tekst: "het bos door het rechterraam" },
  { id: "deur",  x: 950, y: 380, tekst: "de open deur naar het bos" },
  { id: "bal",   x: 700, y: 470, tekst: "de bal op de vloer" },
  { id: "kruk",  x: 250, y: 450, tekst: "de omgevallen kruk" },
];

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// ─── Hulpfuncties ─────────────────────────────────────────────────────────────
function klem(v: number) { return Math.max(0, Math.min(100, v)); }
function heeft(b: any, mut: string) { return (b.mutaties || []).includes(mut); }
function maakId(): string {
  try { return crypto.randomUUID().slice(0, 8); }
  catch { return Math.random().toString(36).slice(2, 10); }
}

// ─── Geslacht (§3.4: seksueel dimorfisme) ────────────────────────────────────────
// Elke Botty is ♂ of ♀. Nieuwe Botty's krijgen willekeurig (≈50/50) een sekse;
// bestaande Botty's zonder sekse leiden we stabiel af uit hun bid, zodat het niet
// elke tick wisselt vóór het is opgeslagen. Sekse moduleert de expressie licht
// (dimorfisme) en stuurt de partnerkeuze (de AI koppelt bij voorkeur ♂×♀).
function hashSekse(seed: string): "m" | "v" {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return (h & 1) ? "m" : "v";
}
// Subtiel dimorfisme op de lichaamsgrootte: ♂ iets groter, ♀ iets kleiner.
function sekseGrootte(basis: number, sekse: string): number {
  return +(basis * (sekse === "m" ? 1.06 : 0.95)).toFixed(3);
}

// ─── Genoom (Creatures-stijl, 16 genen, elk 1 byte) ──────────────────────────
// byte=128 → multiplier ~1.0 → identiek aan huidig gedrag (veilige migratie)
// byte=0   → 0.5x  (trager verval, minder gevoelig voor ziekte, etc.)
// byte=255 → 1.5x  (sneller verval, maar ook sterkere reactie op zorg)
//
// Gen 0–4  : vervalsnelheden (energie, data, fit, geluk, stemming)
// Gen 5–8  : zorg-winsten   (energie, data, fit, geluk)
// Gen 9    : ziek-kans
// Gen 10   : herstel-snelheid
// Gen 11   : sociale gevoeligheid (bezoekers → stemming)
// Gen 12   : kleur-tint (-30° tot +30° hue-rotate op ouder-palet)
// Gen 13   : grootte (0.80 tot 1.20 schaal)
// Gen 14   : expressie-bias (stemmings-drempel)
// Gen 15   : verouderingssnelheid

const GENOOM_LEN = 16;

function bytesNaarGenoom(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

function genoomBytes(g: string | undefined): Uint8Array {
  if (!g || typeof g !== "string") return new Uint8Array(GENOOM_LEN).fill(128);
  try {
    const b64 = g.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const bin = atob(padded);
    const arr = new Uint8Array(GENOOM_LEN);
    for (let i = 0; i < GENOOM_LEN; i++) arr[i] = i < bin.length ? bin.charCodeAt(i) : 128;
    return arr;
  } catch {
    return new Uint8Array(GENOOM_LEN).fill(128);
  }
}

function genoomGenereer(variantie = 25): string {
  const bytes = new Uint8Array(GENOOM_LEN);
  for (let i = 0; i < GENOOM_LEN; i++) {
    const v = 128 + (Math.random() - 0.5) * variantie * 2;
    bytes[i] = Math.max(0, Math.min(255, Math.round(v)));
  }
  return bytesNaarGenoom(bytes);
}

// Byte als multiplier: 0→0.5x, 128→~1.0x, 255→1.5x
function mult(b: Uint8Array, i: number): number {
  return 0.5 + b[i] / 255;
}

// §3.4: ontogenese — sommige genen komen pas met de leeftijd tot expressie
// ("switch-on time"). Overlevingsgenen (verval/zorg/ziekte) staan vanaf de
// geboorte vol aan, maar "volwassen" trekken — sociale gevoeligheid, expressie
// en veroudering — rijpen mee. Zo komt de persoonlijkheid van een Botty pas bij
// het opgroeien tevoorschijn. Factor 0..1 schaalt de afwijking-van-neutraal.
const ONTOGENESE: Record<number, Record<string, number>> = {
  11: { born: 0.15, young: 0.4, teen: 0.7, adult: 1, elder: 1, sage: 1 },   // sociale gevoeligheid
  14: { born: 0.15, young: 0.4, teen: 0.7, adult: 1, elder: 1, sage: 1 },   // expressie-bias
  15: { born: 0.25, young: 0.5, teen: 0.75, adult: 1, elder: 1, sage: 1 },  // verouderingssnelheid
};
function ontoFactor(i: number, stage: string): number {
  const t = ONTOGENESE[i];
  return t ? (t[stage] ?? 1) : 1;
}
// Multiplier-gen (rond 1.0) gefaseerd naar neutraal terugbrengen bij jonge leeftijd.
function ontoMult(b: Uint8Array, i: number, stage: string): number {
  return 1 + (mult(b, i) - 1) * ontoFactor(i, stage);
}

// ─── §3.4: extra genen (variabel-lang genoom, duplicatie, gen-headers) ───────────
// Bovenop de 16 kern-genen kan een Botty een variabel aantal EXTRA genen dragen
// die kunnen dupliceren, muteren en wegvallen. Elk extra gen versterkt/verzwakt
// een kern-locus (0..MULT_LOCI) en heeft een header die bepaalt welke genetische
// operaties erop mogen (mut/dup/del), plus een eigen switch-on-fase (ontogenese).
// Een duplicatie stapelt effect en duwt een trek zo búiten het normale bereik →
// nieuwe fenotypes en open-einde-evolutie. Backward-compatible: geen extra genen
// (leeg/afwezig) = precies het gedrag van vandaag.
const EXTRA_MAX = 12;                 // begrens de genoomlengte (payload + stabiliteit)
const EXTRA_LOCI = 12;                // extra genen mogen locus 0..11 raken (multiplier-genen)
function mult2(byte: number): number { return 0.5 + (byte ?? 128) / 255; }
function clampMult(x: number): number { return Math.max(0.25, Math.min(2.0, x)); }
const STAGE_ORDE = ["born", "young", "teen", "adult", "elder", "sage"];   // 6 levensfases
function stageIdx(stage: string): number { const i = STAGE_ORDE.indexOf(stage); return i < 0 ? 3 : i; }
// Som van bijdragen van alle actieve extra genen voor één locus (half-kracht, stapelt).
function extraBij(genen: any[] | undefined, i: number, stage: string): number {
  if (!genen || !genen.length) return 0;
  const si = stageIdx(stage);
  let add = 0;
  for (const g of genen)
    if (g && g.locus === i && si >= (g.aan ?? 0)) add += (mult2(g.byte) - 1) * 0.5;
  return add;
}

function exprGenoom(g: string | undefined, stage = "adult", genen: any[] = []) {
  const b = genoomBytes(g);
  // effectieve multiplier voor een locus = kern-gen + extra genen, begrensd
  const eff = (i: number) => clampMult(mult(b, i) + extraBij(genen, i, stage));
  const effOnto = (i: number) => clampMult(ontoMult(b, i, stage) + extraBij(genen, i, stage));
  return {
    verval: {
      energie:  eff(0),
      data:     eff(1),
      fit:      eff(2),
      geluk:    eff(3),
      stemming: eff(4),
    },
    zorg: {
      energie: eff(5),
      data:    eff(6),
      fit:     eff(7),
      geluk:   eff(8),
    },
    ziekKans:  eff(9),
    herstel:   eff(10),
    social:    effOnto(11),
    kleurTint: Math.round((b[12] / 255 - 0.5) * 60),  // -30° tot +30°
    grootte:   0.80 + (b[13] / 255) * 0.40,            // 0.80 tot 1.20
    expressieBias: (b[14] / 255 - 0.5) * 20 * ontoFactor(14, stage),   // -10 tot +10
    agingSpeed: ontoMult(b, 15, stage),
  };
}
// Handige wrapper: expressie van een Botty (genoom + leeftijd + extra genen).
function exprVan(b: any) { return exprGenoom(b?.genome, b?.stage, b?.genen); }

// Een gloednieuw extra gen (kiem voor toekomstige duplicatie/evolutie).
function nieuwExtraGen(): any {
  return {
    locus: Math.floor(Math.random() * EXTRA_LOCI),
    byte: Math.max(0, Math.min(255, Math.round(128 + (Math.random() - 0.5) * 120))),
    mutY: true, dupY: Math.random() < 0.8, delY: Math.random() < 0.9,
    aan: Math.floor(Math.random() * 3),   // switch-on-fase 0..2
  };
}
// Overerving van de extra genen: recombinatie + de genetische operatoren uit het
// paper (mutatie, duplicatie, deletie), elk gepoort door de gen-header.
function erfGenen(a: any, b: any): { genen: any[]; dup: number; del: number; nieuw: number } {
  const uit: any[] = [];
  let dup = 0, del = 0, nieuw = 0;
  for (const src of [a?.genen || [], b?.genen || []]) {
    for (const g of src) {
      if (!g || Math.random() < 0.5) continue;               // recombinatie: ~50% per gen
      if (g.delY && Math.random() < 0.05) { del++; continue; } // deletie (header-gepoort)
      const kopie = { ...g };
      if (g.mutY && Math.random() < 0.12)                    // mutatie (header-gepoort)
        kopie.byte = Math.max(0, Math.min(255, kopie.byte + Math.round((Math.random() - 0.5) * 80)));
      uit.push(kopie);
      if (g.dupY && Math.random() < 0.05) { uit.push({ ...kopie }); dup++; } // duplicatie → nieuwe structuur
    }
  }
  if (Math.random() < 0.06) { uit.push(nieuwExtraGen()); nieuw++; }  // zeldzaam volslagen nieuw gen
  while (uit.length > EXTRA_MAX) uit.splice(Math.floor(Math.random() * uit.length), 1);
  return { genen: uit, dup, del, nieuw };
}

function genoomKruis(a: string | undefined, b: string | undefined): { genoom: string; vanA: number; vanB: number } {
  const ba = genoomBytes(a), bb = genoomBytes(b);
  const punt = 3 + Math.floor(Math.random() * 10);
  const kind = new Uint8Array(GENOOM_LEN);
  for (let i = 0; i < GENOOM_LEN; i++) kind[i] = i < punt ? ba[i] : bb[i];
  return { genoom: bytesNaarGenoom(kind), vanA: punt, vanB: GENOOM_LEN - punt };
}

function genoomMuteer(g: string | undefined, kans = 0.08): { genoom: string; aantalMutaties: number } {
  const b = genoomBytes(g);
  let aantalMutaties = 0;
  for (let i = 0; i < GENOOM_LEN; i++) {
    if (Math.random() < kans) {
      b[i] = Math.max(0, Math.min(255, b[i] + Math.round((Math.random() - 0.5) * 60)));
      aantalMutaties++;
    }
  }
  return { genoom: bytesNaarGenoom(b), aantalMutaties };
}

// ─── Kleur-tint via hue-rotate ────────────────────────────────────────────────
function hueRotateHex(hex: string, deg: number): string {
  if (!hex || !hex.startsWith("#") || deg === 0) return hex;
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (d) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) / 6
      : max === g ? ((b - r) / d + 2) / 6
      :             ((r - g) / d + 4) / 6;
  }
  h = (h + deg / 360 + 1) % 1;
  function hq(p: number, q: number, t: number) {
    t = (t + 1) % 1;
    return t < 1/6 ? p + (q-p)*6*t : t < 0.5 ? q : t < 2/3 ? p + (q-p)*(2/3-t)*6 : p;
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const nr = s ? hq(p, q, h + 1/3) : l;
  const ng = s ? hq(p, q, h)       : l;
  const nb = s ? hq(p, q, h - 1/3) : l;
  const x = (v: number) => Math.round(v * 255).toString(16).padStart(2, "0");
  return `#${x(nr)}${x(ng)}${x(nb)}`;
}

function tintPalet(palet: any, deg: number): any {
  if (!deg) return palet;
  const result = { ...palet };
  for (const v of ["accent", "oogje", "scherm", "schermRand", "broek", "broekRand"]) {
    if (result[v]) result[v] = hueRotateHex(result[v], deg);
  }
  if (Math.abs(deg) > 8) result.naam = "Geëvolueerd";
  return result;
}

// ─── Stage & fitness ──────────────────────────────────────────────────────────
function huidigeStage(b: any) {
  const leeftijd = leeftijdEenheden(b);
  if (leeftijd < 100) return "born";     // pasgeboren
  if (leeftijd < 350) return "young";    // jong, verkent de wereld
  if (leeftijd < 800) return "teen";     // puber
  if (leeftijd < 5000) return "adult";   // volwassen — de lange vruchtbare fase
  if (leeftijd < 7200) return "elder";   // oudere met mantel en staf
  return "sage";                          // wijze (zeldzaam) — mos-bedekt, 1y+
}

function rijp(b: any) {
  return huidigeStage(b) === "adult"
    && (b.datakwaliteit ?? 50) + (b.efficientie ?? 50) >= 80
    && !b.bezigEi;
}

// ─── Sterfelijkheid: levenskracht-klok ──────────────────────────────────────────
// Creatures: het brein-orgaan heeft een life-force; wordt die 0, dan sterft de
// creature (Genetics Kit p.50). Onze levenskracht (0..100) beweegt naar een doel
// dat bepaald wordt door ouderdom (een dalend plafond) minus acute nood (ziek,
// uithongering, gif). Zo sterven vooral de oude en chronisch-zwakke Bottys —
// jonge, gezonde Bottys overleven zelfs tegenslag. Tick-frequentie-onafhankelijk:
// het evenwicht ligt vast, alleen de aanloop hangt van het aantal calls af.
const OUDERDOM_START = 4000;  // leeftijd-eenheden (realSec/agingSpeed) waarop veroudering begint
const OUDERDOM_DOOD  = 8000;  // hier staat het plafond op 0 → sterven van ouderdom
const MIN_POP = 4;            // zachte vloer: de hive sterft nooit hieronder uit
const MAX_POP = 12;           // zachte cap: daarboven vervangt een geboorte de zwakste ouder
const MAX_SPAWN = 5;          // max nieuwkomers per world-level commando (Telegram-besturing)

// ─── v19 "Overleven": geloofwaardig leven en sterven (docs/fo-overleven.md) ──────
// Vóór v19 verouderde een slapende Botty even snel als een wakkere, stierf iedereen
// op een vaste leeftijd en hield een zichtbare vloer de laatste vier kunstmatig in
// leven: elke nacht bleven er precies vier over. Vier bouwstenen, samen achter één vlag:
//  1. slaap vertraagt het leven (rust/torpor: een slaper veroudert SLAAP_VERTRAGING× trager);
//  2. sterven is een kans: elke Botty krijgt bij geboorte een eigen levenseinde uit een
//     Gompertz-verdeling (Gompertz 1825) — geen gelijktijdige sterftegolven meer;
//  3. avondnest: 's nachts kan een paar een ei leggen dat pas bij zonsopgang uitkomt;
//  4. hulp van buiten (rescue effect, Brown & Kodric-Brown 1977): een kleine hive of een
//     hive zonder vruchtbaar paar trekt zwervers aan door de open deur naar het bos.
//     De zichtbare vloer verdwijnt; alleen bij NOODNET Botty's blijft een onzichtbaar vangnet.
function overlevenAan(): boolean { return (Deno.env.get("OVERLEVEN") ?? "aan") === "aan"; }   // aan na de toets (fo §7)
const SLAAP_VERTRAGING = 12;       // een slaper veroudert 12× trager (torpor: ~8 % van wakker; proef-seed 1 toonde 4× te weinig)
const GOMPERTZ_MODUS   = 8250;     // leeftijd-eenheden: meest voorkomende sterfleeftijd (gem. ≈ 7900)
const GOMPERTZ_SCHAAL  = 600;      // spreiding: sterftekans verdubbelt per ~415 eenheden
const LEVEN_MAX        = 9500;     // harde bovengrens (niemand leeft eeuwig)
const LEVEN_MIN        = 4500;     // ondergrens voor ouderdomssterfte
const VERVAL_DUUR      = 3000;     // zoveel eenheden vóór het einde begint de ouderdom te tellen
const NOODNET          = 2;        // onzichtbaar vangnet: onder deze grootte sterft niemand
const NACHT_NEST_FACTOR = 0.5;     // 's nachts legt een paar half zo vaak een ei (in het nest)
const ZWERVER_LEEFTIJD = 1500;     // een zwerver arriveert als jonge volwassene
// v21.1: kansen per verstreken tijd, niet per verzoek. Zonder kijkers komt er maar eens per
// 120 s een verzoek; toen stierf de hive bijna uit (fo-overleven §8). RITME=uit = oud gedrag.
const RITME_VLAG = (Deno.env.get("RITME") ?? "aan") === "aan";   // aan na de toets
const KWEEK_IJK = 30;              // kweekKans geldt per 30 s, het ritme waarop v19/v20 getoetst zijn
const OV_STAT: Record<string, number> = {};   // tellers (ia_bucket.overleven.stat)
function ovTel(k: string, n = 1) { OV_STAT[k] = (OV_STAT[k] || 0) + n; }
// Gompertz: S(t) = exp(-(a/β)(e^{βt}-1)) met β = 1/schaal, a = β·e^{-βM}. Getrokken onder
// de voorwaarde dat de Botty leeftijd t0 al haalde (zo krijgen bestaande Botty's een eerlijk lot).
function trekLevensEinde(t0: number, aanleg = 0): number {
  const beta = 1 / GOMPERTZ_SCHAAL, a = beta * Math.exp(-beta * (GOMPERTZ_MODUS + aanleg));
  const u = Math.max(1e-12, Math.random());
  const t = Math.log(Math.exp(beta * Math.max(0, t0)) - (beta / a) * Math.log(u)) / beta;
  const t1 = Math.max(LEVEN_MIN, Math.min(LEVEN_MAX + Math.max(0, aanleg), t));
  // wie (bij invoering) al over de grens is, sterft gespreid binnen enkele minuten — niet allemaal tegelijk
  return Math.round(Math.max(t1, t0 + 200 + Math.random() * 600));
}
// Leeftijd in eenheden (realSec/agingSpeed), minus de vertraging die slaap opleverde.
function leeftijdEenheden(b: any): number {
  return (Date.now() - (b.geboren ?? Date.now()) - (b.rustMs || 0)) / 1000 / exprVan(b).agingSpeed;
}

// ─── v20 "Zelfzorg en veroudering" (docs/fo-zelfzorg.md) ─────────────────────────
// Metingen (fo §1): zonder AI-verzorger stond 70–85 % van de Botty-tijd een bar onder 12;
// de verzorger was de echte voeder, en "uitputting" was meestal ouderdom met het verkeerde
// etiket. v20 laat de Botty's zelf goed zorgen (lopen in echte tijd, kloppende stofwisseling,
// een routine met afstand, verzadiging, combineren, vooruitzien, avondronde en noodreflex),
// maakt de verzorger een vangnet en laat ze oud worden door erfelijk, functioneel verval.
const ZELFZORG_VLAG = (Deno.env.get("ZELFZORG") ?? "aan") === "aan";   // bij import gelezen; aan op besluit van de eigenaar (fo §9)
function zelfzorgAan(): boolean { return ZELFZORG_VLAG; }
const ZZ_VERVAL      = Number(Deno.env.get("SIM_ZZ_VERVAL") ?? 0.25);    // stofwisseling ×
const ZZ_TEMPO       = Number(Deno.env.get("SIM_ZZ_TEMPO") ?? 14);      // inname per tick bij een object
const ZZ_KLAAR       = Number(Deno.env.get("SIM_ZZ_KLAAR") ?? 90);     // verzadiging: doorgaan tot hier
const ZZ_COMBI       = 70;     // onderweg meenemen als een andere bar hieronder staat …
const ZZ_COMBI_AFST  = 150;    // … en het object binnen deze afstand ligt
const ZZ_NOOD        = 25;     // noodreflex: zelfzorg gaat vóór alles
const ZZ_VANGNET     = 20;     // de AI-verzorger grijpt alleen hieronder in
const ZZ_AFSTAND_W   = 0.3;    // geloof-punten per 1000 px looptijd in de objectkeuze
const ZZ_INHAAL_STAP = Number(Deno.env.get("SIM_ZZ_STAP") ?? 0.7);    // pas in inhaal-ticks (×WERELD_STAP per seconde)
const ZZ_FRAIL_VERVAL = Number(Deno.env.get("SIM_ZZ_FRAIL") ?? 0.3), ZZ_FRAIL_ZORG = ZZ_FRAIL_VERVAL * 0.8, ZZ_FRAIL_STAP = 0.6;   // veroudering (×sen)
const ZZ_AANLEG_SD   = 385;    // erfelijke spreiding van het levenseinde (eenheden; h² ≈ 0,2)
const ZZ_AANLEG_MUT  = 270;    // mutatieruis per generatie (houdt de genetische variatie op peil)
const ZZ_STAT: Record<string, number> = {};   // tellers (ia_bucket.zelfzorg.stat)
function zzTel(k: string, n = 1) { ZZ_STAT[k] = (ZZ_STAT[k] || 0) + n; }
function gauss(): number { let u = 0; while (u === 0) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); }
function levensAanleg(b: any): number {
  if (typeof b.levensAanleg !== "number") b.levensAanleg = Math.round(gauss() * ZZ_AANLEG_SD);
  return b.levensAanleg;
}
// Functioneel verval: 0 (jong/volwassen) → 1 (einde). Alleen met de vlag aan.
function zzFrail(b: any): number { return zelfzorgAan() ? senescence(b) : 0; }
let ZZ_STAP_F = 1;   // per fase gezet: 1 in de actieve tick, ZZ_INHAAL_STAP in inhaal-ticks

// ─── v21 "De open vraag" (docs/fo-brieven.md) ────────────────────────────────────
// De hive geeft antwoorden door (genen, instinct, woorden, Hivenet). Dit geeft vragen door.
// Een oude Botty hangt een brief in de boom; hij gaat open als zij er niet meer is; een
// jongere draagt de vraag en zoekt het echt uit. Elke bewering komt uit b.brf: wat ze
// werkelijk meemaakte. Weet de code iets niet zeker, dan staat het niet in de brief.
const BRIEVEN_VLAG = (Deno.env.get("BRIEVEN") ?? "aan") === "aan";   // aan na de toets (fo §7)
function brievenAan(): boolean { return BRIEVEN_VLAG; }
const BOOM = { x: 330, y: 330 };        // de grote boom in de tuin
const ZONPLEK = { x: 760, y: 330 };     // waar de zon in de tuin valt
const BR_OUD      = 0.7;                // senescentie waarbij ze gaat schrijven
const BR_JONG     = 0.3;                // daarboven begint ze niet meer aan andermans vraag
const BR_MAX_OPEN = 10;                 // onbeantwoorde brieven in de boom (plus die van Claude)
const BR_BAR      = 35;                 // eigen lichaam gaat voor
const BR_PAUZE_MS = 12 * 60_000;        // rust tussen twee gelezen brieven
const BR_BEWAAR   = 12;                 // afgesloten brieven die nog even in de staat blijven
const BR_TIKKEN: Record<string, number> = { schrijven: 8, lezen: 5, ding: 3, vriend: 3, zon: 20 };
const BR_HAAST: Record<string, number> = { vriend: 0, licht: 1, ding: 2 };   // wat niet kan wachten hangt vooraan
const BR_STAT: Record<string, number> = {};
let BRIEVEN: any[] = [];                // lopende + net afgesloten brieven (ia_bucket.brieven.lijst)
const BR_GEBORGEN = new Map<string, number>();   // id → versie die al in het archief staat (per isolate)
function brTel(k: string, n = 1) { BR_STAT[k] = (BR_STAT[k] || 0) + n; }
function brRaak(l: any) { l.v = (l.v || 0) + 1; }
const brLopend = (l: any) => l.status === "dicht" || l.status === "open";
function brVers(sinds?: number) { return { echt: true, s: sinds, n: {} as Record<string, number>, kind: 0 }; }
// Bijhouden wat ze echt meemaakte. Draait ook met de vlag uit: goedkoop, en de toets meet het.
function brGebruikt(b: any, objId: string) { if (b.brf) { b.brf.n = b.brf.n || {}; b.brf.n[objId] = (b.brf.n[objId] || 0) + 1; } }
function brBijhouden(bottys: any[], nu: number) {
  for (const b of bottys) {
    if (!b.brf) b.brf = { echt: false, s: nu, n: {}, kind: 0 };   // leefde al vóór v21: beweert niets over "nooit"
    if (typeof b.brf.s !== "number") b.brf.s = b.geboren ?? nu;
    if (NACHT) b.brf.nacht = true; else if (b.brf.nacht) b.brf.ochtend = true;
  }
}
// De eerste brief. De tekst staat in brieven.html; hier alleen de vraag en de metingen.
function brClaude(nu: number) {
  return { id: "claude", schrijver: "Claude", bid: null, status: "altijd", geschreven: nu, geopend: nu,
    vraag: { soort: "zon" }, levens: [], drager: null, metingen: [], aantal: 0, v: 1 };
}
// Alleen zelfbedachte woorden (lettergrepen van de Botty's), geen door mensen geleerde woorden.
function brWoord(b: any, objId: string): string | null {
  const w = b.lexicon?.[objId];
  return typeof w === "string" && /^([kmtsnrlpvhbdgz][aeiou]){1,3}$/.test(w) ? w : null;
}
function brFeiten(b: any, bottys: any[], nu: number): any {
  const f: any = {};
  if (b.brf?.echt) {
    f.min = Math.max(1, Math.round((nu - b.brf.s) / 60000));
    f.sinds = b.zwerver || b.immigrant ? "aankomst" : "geboorte";
    f.kind = b.brf.kind || 0;
    if (b.brf.ochtend) f.nacht = true;
    const m = Object.entries(b.brf.n || {}).sort((p: any, q: any) => q[1] - p[1])[0] as any;
    if (m) { f.meest = m[0]; const w = brWoord(b, m[0]); if (w) f.woord = w; }
  }
  const v = brVriend(b, bottys); if (v) f.vriend = { naam: v.naam, bid: v.bid };
  if (b.brf?.droeg) f.droeg = b.brf.droeg;
  return f;
}
function brVriend(b: any, bottys: any[]): any {
  const ids = Object.keys(b.relaties || {}).sort((p, q) => b.relaties[q] - b.relaties[p]);
  for (const id of ids) { const v = bottys.find(x => x.bid === id && x !== b && !x.bezigEi); if (v) return v; }
  return null;
}
function brKiesVraag(b: any, bottys: any[]): any {
  const bezet = (t: (v: any) => boolean) => BRIEVEN.some(l => brLopend(l) && t(l.vraag));
  const opties: { w: number; v: any }[] = [];
  if (b.brf?.echt) {
    const nooit = OBJECTEN.filter(o => !b.brf.n?.[o.id] && !bezet(v => v.soort === "ding" && v.obj === o.id));
    if (nooit.length) opties.push({ w: 4, v: { soort: "ding", obj: kies(nooit).id } });
    if (!b.brf.nacht && !NACHT && !b.zwerver && !b.immigrant && !bezet(v => v.soort === "licht")) opties.push({ w: 4, v: { soort: "licht" } });
  }
  const vr = brVriend(b, bottys);   // alleen vragen naar wie nog tijd heeft; anders is het bijna altijd "te laat"
  if (vr && senescence(vr) < BR_JONG && !bezet(v => v.soort === "vriend" && v.bid === vr.bid)) opties.push({ w: 3, v: { soort: "vriend", bid: vr.bid, naam: vr.naam } });
  let r = Math.random() * opties.reduce((n, o) => n + o.w, 0);
  for (const o of opties) { r -= o.w; if (r <= 0) return o.v; }
  return opties[0]?.v ?? null;
}
// Een brief is voor wie er nog niet was toen hij geschreven werd. Alleen de vraag naar een
// vriend mag iedereen oppakken: die kan niet wachten tot er iemand geboren is.
function brLeesbaar(b: any): any {
  const vrij = BRIEVEN.filter(l => l.status === "open" && !l.drager && (l.vraag.soort === "vriend" || (b.brf?.echt && b.brf.s > l.geschreven)))
    .sort((p, q) => BR_HAAST[p.vraag.soort] - BR_HAAST[q.vraag.soort] || (p.geopend ?? 0) - (q.geopend ?? 0))[0] ?? null;
  const claude = b.brf?.zon ? null : BRIEVEN.find(l => l.status === "altijd") ?? null;
  return vrij && claude ? ((b.bid || "").charCodeAt(0) % 5 === 0 ? claude : vrij) : vrij ?? claude;
}
// Kandidaat voor het podium. Eigen lichaam gaat voor; ziek en nacht zijn al eerder afgehandeld.
function brKandidaat(b: any, anderen: any[], minBar: number, overF: number, gevoelF: number, T: any): any {
  if (minBar < BR_BAR || !b.pos) return null;
  const sen = senescence(b);
  const k = (doel: any, sal: number, val: number) => ({ doel: { soort: "brief", n: 0, ...doel }, focus: doel.tekst, bron: "dwaling", sal, val });
  if (!b.geschreven && sen >= BR_OUD && BRIEVEN.filter(l => brLopend(l)).length < BR_MAX_OPEN)
    return k({ wat: "schrijven", px: BOOM.x, py: BOOM.y, tekst: "een brief in de boom hangen" }, 70, 0.4);
  const q = b.vraag;
  if (q) {
    if (q.soort === "licht") return null;   // die vraag lost de avond op
    if (q.soort === "zon") return k({ wat: "zon", px: ZONPLEK.x, py: ZONPLEK.y, tekst: "voelen hoe het in de zon is" }, 48, 0.5);
    if (q.soort === "vriend") {
      const v = anderen.find(x => x.bid === q.bid && !x.bezigEi); if (!v) return null;
      plekVan(v); return k({ wat: "vriend", bid: q.bid, px: v.pos.x, py: v.pos.y, tekst: "kijken hoe het met " + v.naam + " gaat" }, 48, 0.4);
    }
    const o = OBJECTEN.find(x => x.id === q.obj);
    if (!o || simKapot(o.id) || (o.stat && (b[o.stat] ?? 50) > 92)) return null;   // nu valt er niets te merken
    return k({ wat: "ding", obj: o.id, px: o.x, py: o.y, tekst: "uitzoeken wat " + o.kort + " doet" }, 48, 0.5);
  }
  if (sen < BR_JONG && huidigeStage(b) !== "born" && minBar > 50 && Date.now() - (b.briefT ?? 0) > BR_PAUZE_MS && brLeesbaar(b))
    return k({ wat: "lezen", px: BOOM.x, py: BOOM.y, tekst: "een brief lezen bij de boom" }, (32 + 34 * T.nieuwsgierig) * Math.max(0.5, overF) * gevoelF, 0.5);
  return null;
}
function brSluit(l: any, status: string, antwoord: any, nu: number) {
  l.status = status; l.antwoord = antwoord; l.beantwoord = nu; l.drager = null; brRaak(l); brTel(status);
}
function brKlaar(b: any, l: any, uit: string, nu: number) {
  if (l) b.brf.droeg = { van: l.schrijver, soort: l.vraag.soort, uit, ...(l.vraag.obj ? { obj: l.vraag.obj } : {}), ...(l.vraag.naam ? { naam: l.vraag.naam } : {}) };
  delete b.vraag; b.briefT = nu;
}
// Schrijven, lezen en uitzoeken. Draait in de actieve tick en in inhaal-ticks (events = null).
function brievenRonde(bottys: any[], events: any[] | null) {
  const nu = Date.now();
  for (const b of bottys) {
    const d = b.doel;
    if (b.bezigEi || !b.pos || !d || d.soort !== "brief") continue;
    if (d.wat === "vriend") { const v = bottys.find(x => x.bid === d.bid); if (!v) { b.doel = null; continue; } plekVan(v); d.px = v.pos.x; d.py = v.pos.y; }
    if (afstand2(b.pos, { x: d.px, y: d.py }) > GEBRUIK_AFSTAND * GEBRUIK_AFSTAND) continue;
    d.n = (d.n || 0) + 1;
    b.briefNu = { t: nu, wat: d.wat };
    if (d.wat === "schrijven") {
      if (d.n < BR_TIKKEN.schrijven) continue;
      b.doel = null;
      if (b.geschreven) continue;
      const oud = b.vraag && b.vraag.soort !== "zon" ? BRIEVEN.find(l => l.id === b.vraag.id) : null;
      let vraag: any, levens: any[] = [];
      if (oud) {
        vraag = { ...oud.vraag, van: oud.id, eerste: oud.vraag.eerste ?? oud.schrijver };
        levens = oud.levens || [];
      } else vraag = brKiesVraag(b, bottys);
      if (!vraag) continue;
      const l: any = { id: maakId(), schrijver: b.naam, bid: b.bid, status: "dicht", geschreven: nu, geopend: null,
        feiten: brFeiten(b, bottys, nu), vraag, levens, drager: null, v: 1 };
      if (oud?.donker) l.donker = oud.donker;
      if (oud) { oud.naar = l.id; brSluit(oud, "doorgegeven", null, nu); }
      BRIEVEN.push(l); b.geschreven = l.id; delete b.vraag; brTel("geschreven"); brTel("vraag_" + vraag.soort);
      b.stemming = klem((b.stemming ?? 50) + 6);
      onthoud(b, "brief", "ik hing een brief in de boom, voor wie er na mij is");
      if (events) events.push({ soort: "brief", naam: b.naam, label: "✉️", kleur: "#ffe6a8", animeer: true,
        tekst: "✉️ <b>" + b.naam + "</b> hangt een brief in de boom, voor wie er na haar is" });
      continue;
    }
    if (d.wat === "lezen") {
      if (d.n < BR_TIKKEN.lezen) continue;
      b.doel = null;
      const l = brLeesbaar(b); if (!l || b.vraag) continue;
      const v = l.vraag;
      if (!(l.levens || []).some((x: any) => x.bid === b.bid) && v.soort !== "zon") l.levens = [...(l.levens || []), { naam: b.naam, bid: b.bid }];
      b.briefT = nu; b.briefNu = { t: nu, wat: "gelezen", van: l.schrijver }; brTel("gelezen");
      b.stemming = klem((b.stemming ?? 50) + 4);
      b.chem = b.chem || {}; b.chem.verveling = Math.max(0, (b.chem.verveling ?? 0) - 15);
      onthoud(b, "brief", "ik las een brief van " + l.schrijver + (v.soort === "zon" ? ", die nooit in de zon heeft gestaan" : ", die er niet meer is"));
      if (events) events.push({ soort: "brief", naam: b.naam, label: "💌", kleur: "#ffe6a8", animeer: true,
        tekst: "💌 <b>" + b.naam + "</b> leest een brief van " + l.schrijver + " en neemt de vraag mee" });
      if (v.soort === "zon") { b.vraag = { id: l.id, soort: "zon", van: l.schrijver }; continue; }
      brRaak(l);
      if (v.soort === "vriend" && v.bid === b.bid) { brSluit(l, "beantwoord", brToestand(b, b, true), nu); brKlaar(b, l, "beantwoord", nu); continue; }
      if (v.soort === "licht" && b.brf?.ochtend) { brSluit(l, "beantwoord", { naam: b.naam, bid: b.bid, t: nu, zelfGezien: true }, nu); brKlaar(b, l, "beantwoord", nu); continue; }
      l.drager = { naam: b.naam, bid: b.bid, t: nu };
      b.vraag = { id: l.id, soort: v.soort, van: l.schrijver, ...(v.obj ? { obj: v.obj } : {}), ...(v.bid ? { bid: v.bid, naam: v.naam } : {}) };
      continue;
    }
    // uitzoeken
    const l = b.vraag && BRIEVEN.find(x => x.id === b.vraag.id);
    if (!l || l.vraag.soort !== d.wat || (l.vraag.soort !== "zon" && l.status !== "open")) { b.doel = null; delete b.vraag; continue; }
    if (d.wat === "ding") {
      const o = OBJECTEN.find(x => x.id === d.obj);
      if (!o || simKapot(o.id)) { b.doel = null; continue; }   // stuk: later nog eens
      // meet zijn eigen stat én zijn gevoel; het antwoord is wat het meest veranderde
      const wat = [o.stat, o.gevoel ? "g:" + o.gevoel : null].filter(Boolean) as string[];
      if (d.n === 1) { d.m = {}; for (const w of wat) d.m[w] = ront(driveWaarde(b, w), 0); }
      objectEffect(b, o, bottys); brGebruikt(b, o.id);
      if (d.n < BR_TIKKEN.ding) continue;
      const drive = [...wat].sort((p, q) => Math.abs(driveWaarde(b, q) - d.m[q]) - Math.abs(driveWaarde(b, p) - d.m[p]))[0];
      const voor = d.m[drive], na = ront(driveWaarde(b, drive), 0);
      if (voor < 97) { breinLeer(b, drive, o.id, na > voor); hnBijdrage(drive, o.id, na > voor); }   // een volle bar leert niets
      b.verrassing = Math.max(b.verrassing ?? 0, 0.6);
      brSluit(l, "beantwoord", { naam: b.naam, bid: b.bid, t: nu, obj: o.id, drive, voor, na }, nu);
      brKlaar(b, l, "beantwoord", nu);
    } else if (d.wat === "vriend") {
      if (d.n < BR_TIKKEN.vriend) continue;
      const v = bottys.find(x => x.bid === d.bid)!;
      brSluit(l, "beantwoord", { ...brToestand(v, b, false) }, nu); brKlaar(b, l, "beantwoord", nu);
      v.stemming = klem((v.stemming ?? 50) + 5);
      for (const [p, q] of [[b, v], [v, b]]) { p.relaties = p.relaties || {}; p.relaties[q.bid] = Math.min(100, (p.relaties[q.bid] || 0) + 5); }
      onthoud(v, "brief", b.naam + " kwam kijken hoe het met me ging, omdat " + l.schrijver + " dat vroeg");
    } else if (d.wat === "zon") {
      if (NACHT) { b.doel = null; continue; }
      if (d.n === 1) d.voor = ront(b.energie ?? 50, 0);
      b.energie = klem((b.energie ?? 50) + ZON_LAAD);   // dezelfde zonnestraal als bij buiten dwalen
      if (d.n < BR_TIKKEN.zon) continue;
      l.metingen = [...(l.metingen || []), { naam: b.naam, t: nu, voor: d.voor, na: ront(b.energie, 0), stemming: ront(b.stemming ?? 50, 0) }].slice(-40);
      l.aantal = (l.aantal || 0) + 1; brRaak(l); brTel("zon"); b.brf.zon = true;
      brKlaar(b, null, "gemeten", nu);
      onthoud(b, "brief", "ik stond in de zon voor iemand die dat niet kan");
    }
    b.doel = null; b.briefNu = { t: nu, wat: "antwoord", van: l.schrijver };
    b.stemming = klem((b.stemming ?? 50) + 6);
    if (events) events.push({ soort: "brief", naam: b.naam, label: "💡", kleur: "#ffe6a8", animeer: true,
      tekst: "💡 <b>" + b.naam + "</b> zocht het uit en schrijft het onder de brief van " + l.schrijver });
  }
}
function brToestand(v: any, wie: any, zelf: boolean): any {
  const laag = DRIVE_STATS.map(s => ({ s, x: v[s] ?? 50 })).sort((p, q) => p.x - q.x)[0];
  return { naam: wie.naam, bid: wie.bid, t: Date.now(), zelf, vriend: v.naam, ziek: !!v.ziek, laagste: laag.s, laag: Math.round(laag.x),
    stemming: Math.round(v.stemming ?? 50) };
}
// Eén keer per verzoek: brieven openen, gevallen vragen vrijgeven, en de avond en ochtend laten antwoorden.
function brievenOnderhoud(bottys: any[], nu: number, events: any[]) {
  if (!BRIEVEN.some(l => l.id === "claude")) BRIEVEN.unshift(brClaude(nu));
  const er = (bid: any) => bottys.find(b => b.bid === bid);
  for (const l of BRIEVEN) {
    if (l.status === "dicht" && !er(l.bid)) {
      l.status = "open"; l.geopend = nu; brRaak(l); brTel("open");
      events.push({ soort: "brief", label: "🌟", kleur: "#ffe6a8", animeer: false, tekst: "🌟 De brief van <b>" + l.schrijver + "</b> gaat open" });
    }
    if (l.drager && !er(l.drager.bid)) { l.drager = null; brRaak(l); brTel("gevallen"); }
    if (l.vraag.soort === "vriend" && brLopend(l) && !er(l.vraag.bid)) {
      const dr = l.drager && er(l.drager.bid);
      brSluit(l, "gesloten", null, nu); if (dr) brKlaar(dr, l, "te laat", nu);
    }
    if (l.vraag.soort === "licht" && brLopend(l)) {
      const schrijver = l.status === "dicht" ? er(l.bid) : null;
      const oog = schrijver || (l.drager && er(l.drager.bid));   // iemand moet het echt zien
      if (oog && NACHT && !l.donker) { l.donker = { naam: oog.naam, t: nu }; brRaak(l); brTel("donker"); }
      if (oog && !NACHT && l.donker && oog.brf?.ochtend) {
        brSluit(l, "beantwoord", { naam: oog.naam, bid: oog.bid, t: nu, zelf: !!schrijver }, nu);
        if (!schrijver) brKlaar(oog, l, "beantwoord", nu);
        events.push({ soort: "brief", naam: oog.naam, label: "🌅", kleur: "#ffd54a", animeer: true,
          tekst: "🌅 <b>" + oog.naam + "</b> ziet het licht terugkomen" + (schrijver ? " en heeft haar antwoord zelf" : " en schrijft het onder de brief van " + l.schrijver) });
      }
    }
  }
}
// Afgesloten brieven blijven tot ze in het archief staan, en de laatste paar nog even daarna.
function brOpruimen() {
  const dicht = BRIEVEN.filter(l => !brLopend(l) && l.status !== "altijd").sort((p, q) => (q.beantwoord ?? 0) - (p.beantwoord ?? 0));
  const weg = new Set(dicht.slice(BR_BEWAAR).filter(l => (BR_GEBORGEN.get(l.id) ?? 0) >= l.v || dicht.indexOf(l) > 60).map(l => l.id));
  if (weg.size) { BRIEVEN = BRIEVEN.filter(l => !weg.has(l.id)); for (const id of weg) BR_GEBORGEN.delete(id); }
}
// Na de commit naar het archief. Herhaalbaar op id; mislukt het, dan probeert de volgende tick het weer.
async function brBerg(db: any) {
  try {
    const nieuw = BRIEVEN.filter(l => (BR_GEBORGEN.get(l.id) ?? 0) < l.v);
    if (!nieuw.length) return;
    const { error } = await db.from("brieven").upsert(nieuw.map(l => ({ id: l.id, schrijver: l.schrijver, vraag_soort: l.vraag.soort,
      status: l.status, geschreven: new Date(l.geschreven).toISOString(), inhoud: l })), { onConflict: "id" });
    if (!error) for (const l of nieuw) BR_GEBORGEN.set(l.id, l.v);
  } catch (_) { /* archief is niet kritisch */ }
}

// ─── v14 "Besmetting": overdraagbare ziekte (additief, guarded) ───────────────────
// Nulmeting (docs/de-construct-stand.md §6): ziekte is nu 2% van de sterfgevallen en
// kost ~50 min levensduur. Deze laag maakt ziekte OVERDRAAGBAAR en voegt (grotendeels
// verworven, deels erfelijke) immuniteit toe. Ze lift op wat er al is: de nabijheid-
// telling (ZICHT/afstand2) en de bestaande ziek-machinerie (gif/stress/angst/
// levenskracht/zorg). Bewust VOORZICHTIG afgesteld; alles zit achter één noodrem.
const BESMETTING_AAN       = true;   // noodrem: op false draait de hive exact als vóór v14
const BESM_BASIS           = 0.025;  // infectiekans/tick per besmettelijke buur (voor imm./gen-schaling)
const ZIEKTE_HERSTEL_BASIS = 0.08;   // kans/tick dat een zieke vanzelf opknapt (×herstel-gen 10)
const IMMUUN_NA_ZIEKTE     = 0.85;   // verworven weerstand direct na genezing (0..1)
const IMMUUN_VERVAL        = 0.998;  // trage afname per actieve tick → houdt ~een leven lang stand
const IMMUUN_ERF_FACTOR    = 0.5;    // kind erft dit deel van de gemiddelde ouder-immuniteit (maternaal)
function immuunVan(b: any): number { return Math.max(0, Math.min(1, +b.immuniteit || 0)); }
function verwervImmuniteit(b: any) { if (BESMETTING_AAN) b.immuniteit = Math.max(immuunVan(b), IMMUUN_NA_ZIEKTE); }

// Eén ronde die de hele pathogeen-levensloop afhandelt (overdracht → natuurlijk herstel →
// immuniteit). Guarded: raakt niets als BESMETTING_AAN uit staat. Draait in de actieve
// tick, ná beweeg/socialeRonde, zodat posities actueel zijn. Best-effort (mag nooit breken).
function besmettingRonde(bottys: any[], events: any[] | null) {
  if (!BESMETTING_AAN) return;
  // 0) init + trage immuniteit-afname
  for (const b of bottys) {
    if (typeof b.immuniteit !== "number") b.immuniteit = 0;
    b.immuniteit = Math.max(0, Math.min(1, b.immuniteit * IMMUUN_VERVAL));
  }
  // 1) overdracht — momentopname van de besmettelijken vóór nieuwe infecties (geen
  //    intra-tick cascade): een gezonde buur binnen ZICHT van een zieke kan besmet raken.
  const besmettelijk = bottys.filter(o => o.ziek && !o.bezigEi && o.pos);
  if (besmettelijk.length) {
    for (const b of bottys) {
      if (b.ziek || b.bezigEi || !b.pos) continue;
      let buren = 0;
      for (const o of besmettelijk) if (o !== b && afstand2(b.pos, o.pos) < ZICHT * ZICHT) buren++;
      if (!buren) continue;
      const pPer = Math.max(0, Math.min(1, BESM_BASIS * (exprVan(b).ziekKans ?? 1) * (1 - immuunVan(b))));
      if (Math.random() < 1 - Math.pow(1 - pPer, buren)) {
        b.ziek = true;
        onthoud(b, "ziek", "ik werd besmet door een zieke buur");
        if (events) events.push({ soort: "besmetting", naam: b.naam,
          tekst: "🦠 <b>" + b.naam + "</b> raakte besmet door een zieke buur" });
      }
    }
  }
  // 2) natuurlijk herstel (los van de AI-verzorger) → bouwt verworven immuniteit op
  for (const b of bottys) {
    if (!b.ziek || b.bezigEi) continue;
    if (Math.random() < ZIEKTE_HERSTEL_BASIS * (exprVan(b).herstel ?? 1)) {
      b.ziek = false;
      if (b.chem) b.chem.gif = Math.min(b.chem.gif ?? 0, 10);
      verwervImmuniteit(b);
      onthoud(b, "genezen", "ik vocht de ziekte zelf af en ben nu weerbaarder");
      if (events) events.push({ soort: "genezen", naam: b.naam,
        tekst: "💪 <b>" + b.naam + "</b> herstelde van de ziekte en is nu weerbaarder" });
    }
  }
}

// ─── Broedmachine: kweek legt een ei, een bezoeker broedt het uit ────────────────
const MAX_EIEREN    = 2;             // max eieren tegelijk in de broedmachine
const BROEDTIJD_MS  = 90_000;        // ei is rijp na 1,5 minuut warmte
const AUTO_BROED_MS = 20 * 60_000;   // vangnet: zonder bezoeker komt het ei vanzelf uit

// ─── Bezoekersinteractie: de Hand grijpt in (aaien / voeren / medicijn / woord) ──
// Geen login: het is één gedeelde hive, dus een GLOBALE token-bucket beschermt de
// simulatie. Alle bezoekers putten uit dezelfde emmer; is die leeg, dan wacht de
// hand even. Zo kan geen enkele kijker (of bot) de hive ontregelen, ook niet met
// honderd tegelijk.
const IA_BUCKET_MAX   = 12;          // burst: zoveel ingrepen mogen er kort achter elkaar
const IA_REFILL_MS    = 2500;        // daarna vult de emmer met 1 token per 2,5 s (~24/min)
function interactieBudget(state: any, nu: number): { tokens: number; laatst: number } {
  const b = (state.ia_bucket && typeof state.ia_bucket.tokens === "number")
    ? state.ia_bucket : { tokens: IA_BUCKET_MAX, laatst: nu };
  const bij = Math.max(0, (nu - (b.laatst ?? nu)) / IA_REFILL_MS);
  return { tokens: Math.min(IA_BUCKET_MAX, b.tokens + bij), laatst: nu };
}

const DOEL_POP = 9;           // streefgetal voor de geboortekans
function senescence(b: any): number {
  const leeftijd = leeftijdEenheden(b);
  if (overlevenAan()) {
    if (typeof b.levensEinde !== "number") b.levensEinde = trekLevensEinde(leeftijd, zelfzorgAan() ? levensAanleg(b) : 0);
    const start = b.levensEinde - VERVAL_DUUR;
    return Math.max(0, Math.min(1, (leeftijd - start) / VERVAL_DUUR));
  }
  return Math.max(0, Math.min(1, (leeftijd - OUDERDOM_START) / (OUDERDOM_DOOD - OUDERDOM_START)));
}
function updateLevenskracht(b: any) {
  if (typeof b.levenskracht !== "number") b.levenskracht = 100;
  const plafond = 100 * (1 - senescence(b));       // ouderdom verlaagt het plafond permanent
  let acuut = 0;                                    // acute nood drukt het doel tijdelijk omlaag
  if (b.ziek) acuut += 12;
  const laagste = Math.min(b.energie ?? 50, b.data ?? 50, b.fit ?? 50, b.geluk ?? 50);
  if (laagste < 12) acuut += (12 - laagste) * 1.5;  // uithongering
  const gif = b.chem?.gif ?? 0;
  if (gif > 40) acuut += (gif - 40) * 0.3;
  const doel = Math.max(0, plafond - acuut);
  b.levenskracht = Math.max(0, Math.min(100, b.levenskracht + (doel - b.levenskracht) * 0.1));
}
function isDood(b: any): boolean {
  return !b.bezigEi && ((b.levenskracht ?? 100) <= 0.5 || senescence(b) >= 1);
}

// ─── Groei bijhouden: een levenslange staat van dienst per Botty ─────────────────
// Accumuleert mijlpalen tijdens het leven (piek-IQ, woorden, vrienden;
// kinderen wordt bij de geboorte opgehoogd. Bij de dood vormt dit het
// grafschrift dat in de `levens`-tabel bewaard blijft.
function updateGroei(b: any) {
  const g = b.groei = b.groei || { piekIQ: b.iq ?? 100, kinderen: 0 };
  if ((b.iq ?? 100) > (g.piekIQ ?? 0)) g.piekIQ = b.iq;
  g.woorden  = b.lexicon ? Object.keys(b.lexicon).length : 0;
  g.vrienden = b.relaties ? Object.keys(b.relaties).length : 0;
  b.zelfbeeld = zelfbeeldVan(b);   // v10: stabiel zelfconcept (reist mee in het snapshot)
  // v13 §4: zelfherkenning is niet langer een tabel op levensfase, maar wat ze aan de
  // spiegel geléérd heeft (b.spiegel.cont). Wie nooit kijkt, leert het nooit.
  b.zelfherkenning = zelfherkenningVan(b);
}
function geneScore(b: any) { return (b.datakwaliteit ?? 50) + (b.efficientie ?? 50); }
// Urgentie: hoe lager, hoe eerder zorg nodig. De láágste losse stat telt
// (één kritieke waarde is erger dan een matig gemiddelde), zieken springen voor.
function urgentie(b: any) {
  let u = Math.min(b.energie, b.data, b.fit, b.geluk) - (b.ziek ? 40 : 0);
  // Agency: een Botty die zélf om herstel/rust vraagt, dringt iets voor in de rij.
  if (b.doel && (b.doel.soort === "herstellen" || b.doel.soort === "bijkomen")) u -= 8;
  return u;
}
// v20: telt hoeveel bar-punten de AI gaf (zorgafhankelijkheid = ai / (ai + zelf))
function zorgGemeten(b: any) {
  const som = () => (b.energie ?? 0) + (b.data ?? 0) + (b.fit ?? 0) + (b.geluk ?? 0);
  const s0 = som(); const d = zorg(b); zzTel("ai", Math.max(0, som() - s0)); return d;
}
function kiesDoelen(bottys: any[], n: number) {
  return [...bottys]
    .filter(b => !b.bezigEi)
    .filter(b => {   // v20: de verzorger is een vangnet — alleen wie echt wegzakt
      if (!zelfzorgAan()) return true;
      const m = Math.min(b.energie ?? 50, b.data ?? 50, b.fit ?? 50, b.geluk ?? 50);
      return b.ziek ? (m < 30 || (b.levenskracht ?? 100) < 50) : m < ZZ_VANGNET;
    })
    .sort((a, b) => urgentie(a) - urgentie(b))
    .slice(0, n);
}

// ─── Stemming ─────────────────────────────────────────────────────────────────
function updateStemming(b: any, bezoekers: number) {
  const G = exprVan(b);
  const stage = huidigeStage(b);
  const genBonus = ((b.datakwaliteit ?? 50) + (b.efficientie ?? 50) - 100) / 20;
  const bezoekersBonus = Math.min(bezoekers, 12) * 0.9 * G.social;
  const stageEffect = stage === "born" ? (Math.random() * 8 - 4)
    : (stage === "young" || stage === "teen") ? (Math.random() * 4 - 1.5) : 0.4;
  const wifiBonus = heeft(b, "wifi") || heeft(b, "antenne2") ? 1.5 : 0;
  const ziekPenalty = b.ziek ? -5 : 0;
  const vervalDecay = -1.1 * G.verval.stemming;
  b.stemming = klem(
    (b.stemming ?? 50) + vervalDecay + genBonus + bezoekersBonus + stageEffect + wifiBonus + ziekPenalty
  );
}

// ─── Zorg ─────────────────────────────────────────────────────────────────────
function zorg(b: any) {
  const G = exprVan(b);
  const dataBonus = heeft(b, "wifi") || heeft(b, "antenne2") ? 5 : 0;

  // 1) Ziekte eerst — een zieke Botty is altijd het urgentst.
  if (b.ziek) {
    b.ziek = false;
    verwervImmuniteit(b);                     // v14: genezing door de AI-verzorger geeft weerstand
    b.energie = klem(b.energie + 10 * G.herstel);
    b.fit     = klem(b.fit     + 10 * G.herstel);
    b.stemming = klem((b.stemming ?? 50) + 14);
    return { label: "💊", kleur: "#ff8bd0", animeer: true, tekst: "AI geneest <b>" + b.naam + "</b>" };
  }

  // 2) Anders: pak de láágste stat onder 90 (de echte bottleneck), niet vaste volgorde.
  const opties = [
    { v: b.energie, doe: () => { b.energie = klem(b.energie + 18 * G.zorg.energie); }, label: "+⚡", kleur: "#5ec6ff", animeer: true,  tekst: "AI geeft <b>" + b.naam + "</b> energie" },
    { v: b.data,    doe: () => { b.data    = klem(b.data    + (14 + dataBonus) * G.zorg.data); }, label: "+💾", kleur: "#3a9d94", animeer: true,  tekst: "AI traint <b>" + b.naam + "</b>" },
    { v: b.fit,     doe: () => { b.fit     = klem(b.fit     + 16 * G.zorg.fit); },  label: "+🏃", kleur: "#7fd06f", animeer: true,  tekst: "AI laat <b>" + b.naam + "</b> sporten" },
    { v: b.geluk,   doe: () => { b.geluk   = klem(b.geluk   + 14 * G.zorg.geluk); }, label: "+😊", kleur: "#f6a623", animeer: false, tekst: "AI houdt <b>" + b.naam + "</b> blij (maar geen band)" },
  ].filter(o => o.v < ZORG_PLAFOND).sort((x, y) => x.v - y.v);

  if (opties.length) {
    const o = opties[0];
    o.doe();
    b.stemming = klem((b.stemming ?? 50) + 14);
    return { label: o.label, kleur: o.kleur, animeer: o.animeer, tekst: o.tekst };
  }

  // 3) Alles vol → klein geluk-zetje.
  b.geluk = klem(b.geluk + 5);
  b.stemming = klem((b.stemming ?? 50) + 8);
  return { label: "+geluk 🤖", kleur: "#f6a623", animeer: false, tekst: "AI houdt <b>" + b.naam + "</b> blij (maar geen band)" };
}

// ─── Verval ───────────────────────────────────────────────────────────────────
function vervalEen(b: any) {
  // Wie slaapt vervalt niet maar herstelt (dag/nacht-cyclus). Ook zieken en
  // uitgeputten rusten 's nachts uit op de rustplek — de AI-verzorger slaapt
  // immers ook, dus zonder dit zou een zieke de hele nacht wegkwijnen.
  if (NACHT && (slaapt(b) || b.doel?.soort === "herstellen" || b.doel?.soort === "bijkomen")) { slaap(b); return; }
  const G = exprVan(b);
  // v20: kloppende stofwisseling; ouderdom laat het lijf sneller verbruiken; zieken die
  // rusten verbruiken minder
  const m = zelfzorgAan() ? ZZ_VERVAL * (1 + ZZ_FRAIL_VERVAL * zzFrail(b)) * (b.doel?.soort === "herstellen" ? 0.5 : 1) : 1;
  b.energie  = klem(b.energie  - 2.4 * G.verval.energie * m);
  b.data     = klem(b.data     - (heeft(b, "zonnepaneel") ? 0.8 : 1.6) * G.verval.data * m);
  b.fit      = klem(b.fit      - 1.6 * G.verval.fit * m);
  b.geluk    = klem(b.geluk    - 1.5 * G.verval.geluk * m);
  b.stemming = klem((b.stemming ?? 50) - 1.6 * G.verval.stemming);
  if (Math.min(b.energie, b.data, b.fit, b.geluk) < 12) b.laagT = Date.now();   // voor de doodsoorzaak
  // Immuniteit: hoge stress verzwakt de weerstand → grotere ziektekans. v14: verworven
  // immuniteit remt óók de spontane onset (een genezen Botty wordt niet snel opnieuw ziek).
  if (!b.ziek && Math.random() < 0.004 * G.ziekKans * stressFactor(b) * (1 - immuunVan(b))) { b.ziek = true; onthoud(b, "ziek", "ik werd ziek"); }
}

// ─── Dag & nacht: de hive leeft op Nederlandse kloktijd ──────────────────────────
// 's Nachts (22:00–07:00 Europe/Amsterdam) slaapt de hive: Botty's zoeken de
// rustplek, verval keert om in herstel, de AI-verzorger pauzeert, kweek en
// dwalen liggen stil. Slapen is functioneel: dromen spelen herinneringen na
// en consolideren het brein (het sterkst geleerde verband wordt iets sterker,
// zwakke verbanden slijten richting neutraal — zoals slaap echte synapsen snoeit).
const NACHT_START = 22, NACHT_EIND = 7;
function amsterdamUur(t: number): number {
  return Number(new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", hour: "numeric", hour12: false })
    .format(new Date(t)));
}
function isNacht(t: number): boolean { const u = amsterdamUur(t); return u >= NACHT_START || u < NACHT_EIND; }
let NACHT = false;   // per request gezet in de serve-handler

function slaapt(b: any): boolean { return b.doel?.soort === "slapen"; }

// Eén slaap-tick: herstel i.p.v. verval (aangeroepen op het verval-ritme)
function slaap(b: any) {
  const G = exprVan(b);
  b.energie  = klem((b.energie ?? 50) + 2.4 * G.herstel);
  b.fit      = klem((b.fit ?? 50) + 0.6 * G.herstel);
  b.stemming = klem((b.stemming ?? 50) + 0.3);
  const c = b.chem;
  if (c) {
    c.vermoeidheid = Math.max(0, (c.vermoeidheid ?? 0) - 3);
    c.stress       = Math.max(0, (c.stress ?? 0) - 1.5);
  }
}

// Dromen: herinnering naspelen + brein-consolidatie
function droom(b: any): string {
  const herin = Array.isArray(b.herinneringen) && b.herinneringen.length ? kies(b.herinneringen) : null;
  const tekst = herin
    ? kies(["ik droom dat " + herin.tekst, "in mijn droom " + herin.tekst + " — alweer", "flarden: " + herin.tekst])
    : kies(["ik droom van zachte getallen", "ik droom van zon door het raam", "ik droom dat ik kan vliegen"]);
  b.gedachte = tekst;
  if (b.brein) {
    for (const stat of Object.keys(b.brein)) {
      const w = b.brein[stat]; if (!w || typeof w !== "object") continue;
      const ids = Object.keys(w); if (!ids.length) continue;
      const top = ids.sort((p, q) => (w[q] ?? 0) - (w[p] ?? 0))[0];
      for (const id of ids) {
        w[id] = Math.round((id === top
          ? Math.min(0.95, (w[id] ?? 0.5) + 0.004)          // het geleerde verankert
          : (w[id] ?? 0.5) + (0.5 - (w[id] ?? 0.5)) * 0.02  // ruis slijt naar neutraal
        ) * 1000) / 1000;
      }
    }
  }
  return tekst;
}

// Instinct-vorming tijdens de slaap: wat een Botty overdag sterk genoeg leerde, wordt
// 's nachts een reflex. Per drive met voldoende ervaring en een zeer sterk top-geloof
// kristalliseert het verband situatie→actie uit tot b.instinct[drive]. Additief en
// behoudend: vormt alleen nieuwe reflexen, breekt niets af (dat doet kiesObjectVoor).
function vormInstinct(b: any, events?: any[]) {
  if (!b.brein) return;
  b.instinct = b.instinct || {};
  for (const drive of Object.keys(b.brein)) {
    if (b.instinct[drive]) continue;                     // al een reflex voor deze drive
    if ((b.breinN?.[drive] ?? 0) < INSTINCT_ERVARING) continue;  // nog te weinig ervaring
    const w = b.brein[drive]; if (!w || typeof w !== "object") continue;
    let top: string | null = null, tw = -Infinity;
    for (const id of Object.keys(w)) { const v = w[id] ?? 0; if (v > tw) { tw = v; top = id; } }
    if (!top || tw < INSTINCT_DREMPEL) continue;
    b.instinct[drive] = top;
    const objKort = OBJECTEN.find((o: any) => o.id === top)?.kort || top;
    const tegen = DRIVE_LABEL[drive] || drive;
    onthoud(b, "instinct", "in mijn slaap werd het een reflex: " + objKort + " helpt tegen " + tegen);
    if (events && Math.random() < 0.5) events.push({ soort: "instinct", naam: b.naam,
      tekst: "✨ <b>" + b.naam + "</b> vormt in de slaap een instinct: <i>" + objKort + "</i> tegen " + tegen });
  }
}

// Gloed (0..1): een licht, meereizend signaal van hoeveel een Botty geleerd én
// verankerd heeft — gemiddeld meesterschap over de driften plus een bonus per
// gevormd instinct. De client tekent hieruit een aura (feller tijdens het dromen).
// Enkel afgeleid (read-only) uit het brein; stuurt het gedrag niet.
function gloedVan(b: any): number {
  let som = 0, k = 0;
  if (b.brein) for (const drive of Object.keys(b.brein)) {
    const w = b.brein[drive]; if (!w || typeof w !== "object") continue;
    let tw = -Infinity;
    for (const id of Object.keys(w)) { const v = w[id] ?? 0; if (v > tw) tw = v; }
    if (tw > -Infinity) { som += Math.max(0, (tw - 0.5) / 0.5); k++; }   // 0.5→0, 1.0→1
  }
  const meesterschap = k ? som / k : 0;
  const instincten = b.instinct ? Object.keys(b.instinct).length : 0;
  const instinctBonus = Math.min(0.4, instincten * 0.13);
  return Math.max(0, Math.min(1, meesterschap * 0.75 + instinctBonus));
}

// ─── Bewustzijn: innerlijke gedachte + episodisch geheugen ──────────────────────
// Géén echt bewustzijn — een representatie: elke Botty "merkt" zijn meest saillante
// interne signaal en verwoordt het (Laag 1), en onthoudt een handvol sleutel-
// momenten uit zijn leven (Laag 2). Temperament komt uit het genoom: gen 11
// (sociaal = hoeveel hij aan anderen denkt), gen 14 (expressie = hoe uitgesproken).
function kies<T>(arr: T[]): T { return arr[Math.floor(Math.random() * arr.length)]; }

function onthoud(b: any, soort: string, tekst: string) {
  if (!Array.isArray(b.herinneringen)) b.herinneringen = [];
  const laatste = b.herinneringen[b.herinneringen.length - 1];
  if (laatste && laatste.soort === soort && laatste.tekst === tekst) return; // geen directe dubbel
  b.herinneringen.push({ t: Date.now(), soort, tekst });
  if (b.herinneringen.length > 8) b.herinneringen = b.herinneringen.slice(-8); // alleen de recentste 8
}

// Egress-besparing: elke tick pusht realtime de volledige hive_state-rij naar
// iedere kijker. Veel velden dragen zinloze float-precisie mee (bv. "85.6470588…"
// = 25 bytes voor iets wat als bar 0-100 getoond wordt). Afronden vlak vóór opslag
// verkleint de rij ~20-25% zonder merkbaar effect op de simulatie of weergave.
function ront(v: any, d: number): any { return (typeof v === "number" && isFinite(v)) ? +v.toFixed(d) : v; }
function compacteer(bottys: any[]) {
  for (const b of bottys) {
    b.energie = ront(b.energie, 1); b.data = ront(b.data, 1); b.fit = ront(b.fit, 1); b.geluk = ront(b.geluk, 1);
    b.datakwaliteit = ront(b.datakwaliteit, 2); b.efficientie = ront(b.efficientie, 2);
    b.stemming = ront(b.stemming, 2); b.levenskracht = ront(b.levenskracht, 2);
    b.richting = ront(b.richting, 3); b.grootte = ront(b.grootte, 3);
    if (b.pos) { b.pos.x = ront(b.pos.x, 1); b.pos.y = ront(b.pos.y, 1); }
    if (b.temperament) for (const k in b.temperament) b.temperament[k] = ront(b.temperament[k], 3);
    if (b.chem)        for (const k in b.chem)        b.chem[k]        = ront(b.chem[k], 2);
    if (b.relaties)    for (const k in b.relaties)    b.relaties[k]    = ront(b.relaties[k], 1);
    // Lexicon-groei begrenzen: de naam-woorden (nm:<bid>) stapelen op met elke
    // ontmoette Botty over generaties → onbeperkt. Cap op 80; snoei liefst de
    // naam-woorden (oudste eerst), de object-/actie-/drive-woorden zijn fundamenteler.
    if (b.lexicon) {
      const lk = Object.keys(b.lexicon);
      let teVeel = lk.length - 80;
      if (teVeel > 0) {
        for (const k of lk.filter(x => x.startsWith("nm:"))) { if (teVeel <= 0) break; delete b.lexicon[k]; teVeel--; }
        if (teVeel > 0) for (const k of Object.keys(b.lexicon).slice(0, teVeel)) delete b.lexicon[k];
      }
    }
  }
}

function denkBewust(b: any, ctx: { getallen?: number[]; anderen: any[] }) {
  const by = genoomBytes(b.genome);
  const sociaalHoog = mult(by, 11) > 1.05;
  const expressief = by[14] > 150;
  const uit = (s: string) => expressief ? s + "!" : s;

  // v13 §3: het lijf voelde anders dan verwacht (lichaamsmodel-voorspelfout). Dit is
  // een LICHAMELIJK zelfbesef: niet "wie ben ik", maar "dit lichaam doet niet wat ik dacht".
  if (b.lijfAnders) {
    b.lijfAnders = false;
    if (Math.random() < 0.5) {
      b.gedachte = uit(kies(["Ik loop anders dan ik dacht", "Mijn benen doen het niet zoals net",
                             "Dit lijf gaat trager", "Er klopt iets niet aan mijn pas"]));
      return;
    }
  }

  // Taal fase A: bij een sterke ervaring munt een Botty (stil) een woord voor het
  // concept — niet alleen objecten, maar ook drives/emoties, acties en de naam van
  // een goede vriend. Ze verspreiden zich daarna vanzelf in de sociale ronde.
  if (Math.random() < 0.15) {
    const ch0 = b.chem || {};
    if ((ch0.honger ?? 0) > 60)            muntConcept(b, "dr:honger");
    else if ((ch0.angst ?? 0) > 55)        muntConcept(b, "dr:angst");
    else if ((ch0.eenzaamheid ?? 0) > 60)  muntConcept(b, "dr:eenzaam");
    else if (b.humeur === "blij")          muntConcept(b, "dr:blij");
    if (slaapt(b))                         muntConcept(b, "act:slaap");
    if (b.relaties && Object.keys(b.relaties).length) {
      const vriendBid = Object.keys(b.relaties).sort((p, q) => b.relaties[q] - b.relaties[p])[0];
      if (vriendBid && vriendBid !== b.bid) muntConcept(b, "nm:" + vriendBid);
    }
  }

  // Prioriteit: nood/lichaam → euforie → tekort → herinnering → sociaal → contemplatie
  if (b.ziek) { b.gedachte = kies(["Er knaagt iets in mijn circuits…", "Ik voel me niet mezelf.", "Alles loopt traag vandaag."]); return; }

  const tekorten: [number, string][] = [
    [b.energie, "Ik voel me leeg…"], [b.data, "Ik wil meer weten."],
    [b.fit, "Mijn lijf is moe."], [b.geluk, "Ik mis iets."],
  ];
  const laag = tekorten.filter(t => t[0] < 28).sort((a, c) => a[0] - c[0])[0];
  if (laag) { b.gedachte = laag[1]; return; }

  // Biochemie voelbaar: een dominante stof kleurt af en toe de gedachte.
  const ch = b.chem;
  if (ch && Math.random() < 0.35) {
    if ((ch.stress ?? 0) > 55)      { b.gedachte = uit(kies(["Ik voel me gespannen…", "Er zit onrust in mijn circuits", "Ik kom niet tot rust"])); return; }
    if ((ch.endorfine ?? 0) > 55)   { b.gedachte = uit(kies(["Alles voelt licht nu", "Ik gloei van binnen", "Wat een fijn gevoel"])); return; }
    if ((ch.vermoeidheid ?? 0) > 60){ b.gedachte = kies(["Ik ben bekaf.", "Mijn systemen slepen zich voort", "Even bijkomen…"]); return; }
    if ((ch.honger ?? 0) > 60)      { b.gedachte = kies(["Ik snak naar stroom.", "Mijn accu knort"]); return; }
  }

  // v10 "Spiegel" — METACOGNITIE / zelfbesef: af en toe kijkt een Botty naar zichzelf.
  // Bij een verse verrassing twijfelt ze aan zichzelf; anders bevestigt ze haar
  // zelfbeeld (zelfkennis). Zo lijkt er iemand te zijn die zichzélf gadeslaat.
  if (Math.random() < 0.12) {
    if ((b.verrassing ?? 0) > 0.5) {
      b.gedachte = uit(kies(["Dit had ik niet van mezelf verwacht…", "Ik snap mezelf even niet", "Zo ken ik mezelf niet"]));
      return;
    }
    // v13 §7b: een uitspraak over eigen kunnen die op een ECHTE, bijgestelde schatting
    // leunt — geen loze twijfel meer. Alleen als ze er ervaring mee heeft.
    if (METACOGNITIE && b.competentie) {
      const dr = DRIVE_STATS.map(s2 => ({ s: s2, v: b[s2] ?? 100 })).sort((p, q) => p.v - q.v)[0];
      const k = dr && b.competentie[dr.s];
      if (typeof k === "number") {
        if (k > 0.75)      { b.gedachte = uit(kies(["Dit lukt me meestal wel", "Hier ben ik goed in", "Dat krijg ik wel voor elkaar"])); return; }
        if (k < 0.35)      { b.gedachte = uit(kies(["Ik weet niet of dit me gaat lukken", "Hier loop ik steeds op vast", "Dit kan ik blijkbaar niet alleen"])); return; }
      }
    }
    if (b.zelfbeeld) {
      b.gedachte = uit(kies([b.zelfbeeld + ".", "Ik ben nu eenmaal iemand die zo is: " + b.zelfbeeld, "Diep vanbinnen weet ik: " + b.zelfbeeld, "Wie ben ik? " + b.zelfbeeld]));
      return;
    }
  }

  if (Array.isArray(b.herinneringen) && b.herinneringen.length && Math.random() < 0.3) {
    const h = kies(b.herinneringen);
    b.gedachte = kies(["Ik denk nog aan vroeger: " + h.tekst, "Ik herinner me: " + h.tekst]);
    return;
  }

  // Laag 4 — besef van anderen: merk de toestand van een nabije buur op.
  if (sociaalHoog && Math.random() < 0.6) {
    const buren = ctx.anderen.filter(x => x !== b && !x.bezigEi && x.pos && b.pos && afstand2(b.pos, x.pos) < ZICHT * ZICHT);
    if (buren.length) {
      const zieke = buren.find(x => x.ziek);
      const droeve = buren.find(x => (x.stemming ?? 50) < 35);
      const blije = buren.find(x => (x.stemming ?? 50) > 85);
      b.gedachte = zieke ? kies(["Gaat het wel met " + zieke.naam + "?", "Ik maak me zorgen om " + zieke.naam + "."])
        : droeve ? kies([droeve.naam + " lijkt somber.", "Ik wil " + droeve.naam + " opvrolijken."])
        : blije  ? uit(kies([blije.naam + " straalt", "Wat is " + blije.naam + " blij"]))
        :          kies(["Fijn, " + kies(buren).naam + " is dichtbij.", "Ik ben niet alleen."]);
      return;
    }
    // niemand dichtbij → verlangen naar gezelschap
    const ver = ctx.anderen.filter(x => x !== b && !x.bezigEi);
    if (ver.length) { b.gedachte = kies(["Waar is iedereen?", "Ik voel me alleen.", "Ik zou " + kies(ver).naam + " graag zien."]); return; }
  }

  if (b.doel && b.doel.soort === "zelfzorg" && typeof b.doel.tekst === "string") {
    b.gedachte = uit(kies(["Ik weet wat ik nodig heb: " + b.doel.tekst, "Even voor mezelf zorgen", "Dit kan ik zelf oplossen", "Eerst " + b.doel.tekst + ", dan de rest"]));
    return;
  }

  if (b.doel && b.doel.soort === "nieuwsgierig" && typeof b.doel.tekst === "string") {
    const wat = b.doel.tekst.replace("kijken naar ", "");
    b.gedachte = uit(kies(["Wat is dat daar?", "Ik wil " + wat + " van dichtbij zien", "Hé… " + wat, "Even " + wat + " bekijken"]));
    return;
  }

  if (b.doel && b.doel.soort === "dwalen") {
    b.gedachte = kies(["Ik slenter wat rond.", "Even nergens heen.", "Lekker niksen.", "Ik dwaal maar wat."]);
    return;
  }

  // Taal: soms mijmert een Botty over zijn eigen woord voor iets.
  if (b.lexicon && Math.random() < 0.2) {
    const bekend = Object.keys(b.lexicon);
    if (bekend.length) {
      const pop = ctx.anderen.concat(b);
      const c = kies(bekend);
      const lab = conceptLabel(c, pop);
      b.gedachte = uit(kies(["“" + b.lexicon[c] + "”… zo noem ik " + lab,
        "In mijn hoofd heet " + lab + " “" + b.lexicon[c] + "”", "“" + b.lexicon[c] + "”"]));
      return;
    }
  }

  b.gedachte = kies(["Stil. Even denken.", "Ik tel de stilte.", "Zoveel te ontdekken nog.", "Ik mijmer wat.", "Mijn gedachten dwalen."]);
}

// ─── Laag 3 — eigen doel / agency ───────────────────────────────────────────────
// Een Botty vormt aan het begin van de tick een intentie. De hive-mechaniek buigt
// daarna licht mee (zorg luistert, partners die een kind willen worden vaker
// gekoppeld, gezelschap-zoekers ontmoeten elkaar, gedreven jagers zoeken feller).
// bewustzijn.md — STAP 1: het podium (global workspace).
// De doelkeuze is geen harde prioriteitsladder meer maar een SALIENCE-COMPETITIE:
// elke kandidaat (drive, sociaal, nieuwsgierig, spel, werk) krijgt een salience, en
// de sterkste wint het podium. De nood-hiërarchie zit ingebakken: nood-kandidaten
// bouwen hun salience vloeiend op naarmate een bar zakt (anticiperend i.p.v.
// reactief), en overschot-kandidaten tellen alléén mee als er marge is (overF).
// De winnaar wordt zowel b.doel (ongewijzigde vorm) als het expliciete b.podium.
function podiumZet(b: any, doel: any, focus: string, bron: string, salience: number, valentie: number) {
  b.doel = doel;
  const zelfde = b.podium && b.podium.soort === doel.soort && b.podium.focus === focus;
  b.podium = {
    soort: doel.soort, focus, bron,
    salience: +salience.toFixed(1), valentie: +valentie.toFixed(2),
    sinds: zelfde ? b.podium.sinds : Date.now(),
  };
}
// v20: wanneer begint een Botty aan zelfzorg? Vooruitzien (allostase, Sterling 2012): vroeg
// genoeg om er te komen vóór de bar kritiek wordt. Avondronde: data en geluk herstellen niet
// in de slaap, dus die worden vóór 22:00 aangevuld.
const ZZ_RATE: Record<string, number> = { energie: 1.2, data: 0.8, fit: 0.8, geluk: 0.75 };   // punten/s (verval per 2 s / 2)
function zzDrempel(b: any, s: string): number {
  let g = COMFORT;
  if ((s === "data" || s === "geluk") && amsterdamUur(Date.now()) === NACHT_START - 1) g = 80;
  const G = exprVan(b);
  const rate = (ZZ_RATE[s] ?? 0.8) * ((G.verval as any)[s] ?? 1) * ZZ_VERVAL * (1 + ZZ_FRAIL_VERVAL * zzFrail(b));
  let afst = 500;
  if (b.pos) for (const o of OBJECTEN) if (o.stat === s && breinGeloof(b, s, o.id) >= 0.6) afst = Math.min(afst, Math.sqrt(afstand2(b.pos, o)));
  const loop = afst / (WERELD_STAP * ZZ_INHAAL_STAP * (1 - ZZ_FRAIL_STAP * zzFrail(b)));
  return Math.max(g, Math.min(75, 20 + rate * (loop + 30)));
}
function kiesDoel(b: any, ctx: { anderen: any[] }) {
  // Hoe lang staat het huidige item al op het podium? (voor habituatie hieronder)
  const dwell = (b.podium && b.podium.sinds) ? (Date.now() - b.podium.sinds) : 0;
  // Nood die het podium altijd grijpt — geen competitie nodig.
  const zzNood = zelfzorgAan() && Math.min(b.energie ?? 50, b.data ?? 50, b.fit ?? 50, b.geluk ?? 50) < ZZ_NOOD;
  if (b.ziek && !zzNood) { podiumZet(b, { soort: "herstellen", tekst: "weer beter worden" }, "weer beter worden", "lichaam", 100, -0.8); return; }
  if (NACHT)  { podiumZet(b, { soort: "slapen", tekst: "slapen tot de ochtend" }, "slapen tot de ochtend", "lichaam", 95, 0.1); return; }
  if (slaapt(b)) b.doel = null;   // ochtend: wakker worden, vers doel kiezen
  // Hysterese, maar BEGRENSD: wie bij een object bezig is blijft tot de drive is
  // opgelost — behalve als het al te lang (~50s) op hetzelfde podium staat. Dan
  // kiezen we opnieuw (habituatie), zodat niemand eindeloos op één item vastzit.
  let stemWissel = false;
  if (b.doel && b.doel.soort === "zelfzorg" && b.doel.stat && driveWaarde(b, b.doel.stat) < (zelfzorgAan() ? ZZ_KLAAR : ZELFZORG_KLAAR)
      && dwell < (zelfzorgAan() ? 180000 : 50000)) {
    // v15: de innerlijke stem kan een vastgehouden taak afbreken als een andere nood
    // veel erger werd — maar alleen als ze een eigen woord heeft voor wat die nood helpt.
    const huidig = driveWaarde(b, b.doel.stat);
    const erger = BINNENSTEM && !b.doel.spel ? DRIVE_STATS.filter(d => d !== b.doel.stat)
      .map(d => ({ d, v: b[d] ?? 100 })).sort((p, q) => p.v - q.v)[0] : null;
    // Na een wissel beschermt ze de nieuwe taak (STEM_RUST, of tot die nood weer op orde is):
    // anders springt ze van nood naar nood zonder er één af te maken (run 2 van de toets).
    const beschermd = b.doel.doorStem && Date.now() - b.doel.doorStem < STEM_RUST && huidig < COMFORT;
    if (!beschermd && erger && erger.v < WISSEL_DREMPEL && erger.v < huidig - WISSEL_GAT && stemKanAanwijzen(b, erger.d)) {
      stemWissel = true;   // doorvallen naar een verse keuze; de stem kiest het object
    } else {
      if (!b.podium) podiumZet(b, b.doel, b.doel.tekst || "zelfzorg", "drive", 40, -0.3);
      return;
    }
  }
  // v17: onderweg naar het prikbord blijven tot ze er is (of ~40s).
  if (b.doel && b.doel.soort === "raadplegen" && dwell < 40000) {
    if (!b.podium) podiumZet(b, b.doel, b.doel.tekst, "drive", 35, -0.2);
    return;
  }
  // v21: een brief afmaken (of ~2 min), zolang het lichaam geen nood heeft.
  if (b.doel && b.doel.soort === "brief" && dwell < 120000 && Math.min(b.energie ?? 50, b.data ?? 50, b.fit ?? 50, b.geluk ?? 50) >= BR_BAR - 5) {
    if (!b.podium) podiumZet(b, b.doel, b.doel.tekst, "dwaling", 40, 0.4);
    return;
  }
  // v11: onderweg naar de spiegel blijven tot ze er is (of ~35s), zodat de test afgaat.
  if (b.doel && b.doel.soort === "spiegelen" && b.pos && afstand2(b.pos, SPIEGEL_POS) > GEBRUIK_AFSTAND * GEBRUIK_AFSTAND && dwell < 35000) {
    if (!b.podium) podiumZet(b, b.doel, "in de spiegel kijken", "dwaling", 30, 0.2);
    return;
  }

  const T = temp(b);   // temperament weegt de salience (persoonlijkheid = nature)
  const minBar = Math.min(b.energie ?? 50, b.data ?? 50, b.fit ?? 50, b.geluk ?? 50);
  // Overschot-factor: 0 als de laagste bar ≤45 (nood drukt), 1 vanaf ≥75 (ruimte om
  // te leven). Zo verdwijnt het spel als eerste bij verwaarlozing.
  const overF = Math.max(0, Math.min(1, (minBar - 45) / 30));
  // bewustzijn.md stap 3 — valentie kleurt de exploratiedrang: een blije/kalme Botty
  // (positieve valentie) gaat eerder op onderzoek en spelen; een bange (negatieve)
  // trekt zich terug. ~0.6..1.3, vermenigvuldigt de overschot-kandidaten.
  const gevoelF = Math.max(0.6, Math.min(1.3, 1 + (b.valentie ?? 0) * 0.3));

  type Kand = { doel: any; focus: string; bron: string; sal: number; val: number; stem?: "wissel" | "twijfel" | "schrik" | null };
  const kand: Kand[] = [];
  const overwegingen: Record<string, any> = {};   // v15/v16: per drive hoe het brein koos (voor de trouwe stem)

  // v16 §2.2: een sterk gevoel wordt een kandidaat-doel, net als een tekort aan een bar.
  if (GEVOEL_DRIVES && b.chem) {
    const g = GEVOELENS.map(x => ({ x, v: b.chem[x] ?? 0 })).sort((p, q) => q.v - p.v)[0];
    if (g && g.v > GEVOEL_DREMPEL) {
      const d = "g:" + g.x, teveel = g.v - GEVOEL_DREMPEL;
      const o = kiesObjectVoor(b, d);
      overwegingen[d] = b._overweging;
      kand.push({ doel: { soort: "zelfzorg", stat: d, obj: o.id, px: o.x, py: o.y, tekst: o.doe, mislukt: 0 },
        focus: o.doe, bron: "drive", sal: 10 + teveel * 1.2, val: -0.2 - teveel / 200, stem: null });
    }
  }

  // NOOD — zelfzorg: salience bouwt vloeiend op zodra een bar onder COMFORT zakt.
  const drive = zelfzorgAan()
    ? DRIVE_STATS.map(s => ({ s, v: b[s] ?? 100, g: zzDrempel(b, s) })).sort((p, q) => (p.v - p.g) - (q.v - q.g))[0]
    : DRIVE_STATS.map(s => ({ s, v: b[s] ?? 100, g: COMFORT })).sort((p, q) => p.v - q.v)[0];
  if (drive) {
    const tekort = Math.max(0, drive.g - drive.v);
    const noodSal = zelfzorgAan() && drive.v < ZZ_NOOD ? 150 : 0;   // v20: noodreflex
    if (tekort > 0) {
      // v15: bij een conflict kiest de innerlijke stem; anders het gewone brein.
      //     Ze spreekt pas als deze zelfzorg het podium ook wint (zie onder), en niet
      //     opnieuw over dezelfde drive binnen STEM_RUST — anders staat ze eindeloos te denken.
      const recent = b.binnenstem && b.binnenstem.drive === drive.s && Date.now() - b.binnenstem.t < STEM_RUST;
      const aanl = !BINNENSTEM || (recent && !stemWissel) ? null
        : stemWissel ? "wissel" : (b.verrassing ?? 0) > 0.5 ? "schrik" : stemTwijfelt(b, drive.s) ? "twijfel" : null;
      const o = kiesObjectVoor(b, drive.s);
      overwegingen[drive.s] = b._overweging;
      if (!noodSal && hnMagRaadplegen(b, drive.s)) {
        // v17: eerst even kijken wat de hive weet
        kand.push({ doel: { soort: "raadplegen", drive: drive.s, px: HIVENET_PLEK.x, py: HIVENET_PLEK.y, tekst: "het Hivenet raadplegen" },
          focus: "het Hivenet raadplegen", bron: "drive", sal: 12 + tekort * 1.4, val: -0.2 - tekort / 150, stem: null });
      } else
      kand.push({ doel: { soort: "zelfzorg", stat: drive.s, obj: o.id, px: o.x, py: o.y, tekst: o.doe, mislukt: 0 },
        focus: o.doe, bron: "drive", sal: 12 + tekort * 1.4 + noodSal, val: -0.3 - tekort / 150, stem: aanl });
      // v13 §7b: schat ze zichzelf laag in voor déze drive, dan is een ander opzoeken
      // verstandiger dan alleen doormodderen — daar vangt het helpen uit §5 haar op.
      const kunnen = competentieVan(b, drive.s);
      if (METACOGNITIE && kunnen < 0.4 && b.pos) {
        const buur = (ctx.anderen || []).filter((x: any) => x !== b && !x.bezigEi && x.pos)
          .sort((u: any, v: any) => afstand2(b.pos, u.pos) - afstand2(b.pos, v.pos))[0];
        if (buur) kand.push({ doel: { soort: "gezelschap", naar: buur.naam, tekst: "naar " + buur.naam },
          focus: "hulp zoeken bij " + buur.naam, bron: "sociaal",
          sal: (8 + tekort * 0.9) * (1 - kunnen) * 2, val: -0.1 });
      }
    }
  }

  // Voortplanting — hormonaal gepoort (libido, stress), alleen met marge.
  const libido = b.chem?.libido ?? 0;
  if (rijp(b) && (b.stemming ?? 50) > 65 && stressVan(b) < 45 && libido > 40) {
    kand.push({ doel: { soort: "voortplanting", tekst: "een kind krijgen" },
      focus: "een kind krijgen", bron: "drive", sal: (24 + libido * 0.4) * overF, val: 0.5 });
  }

  // OVERSCHOT — sociaal: gestuurd door hoe sociaal (verlegen ↔ gezellig) een Botty is.
  const an = ctx.anderen.filter(x => x !== b && !x.bezigEi);
  if (an.length) {
    let v: any;
    if (b.relaties) {
      const vriendBid = Object.keys(b.relaties).sort((p, q) => b.relaties[q] - b.relaties[p])[0];
      if (vriendBid) v = an.find(x => x.bid === vriendBid);
    }
    if (!v) v = kies(an);
    kand.push({ doel: { soort: "gezelschap", naar: v.naam, tekst: "bij " + v.naam + " zijn" },
      focus: "bij " + v.naam + " zijn", bron: "sociaal", sal: (9 + 40 * T.sociaal) * overF, val: 0.4 });

    // ZELF & ANDER (bewustzijn.md stap 6) — theory of mind: een andere geest die het
    // zwaar heeft (ziek/lege bars/bang/eenzaam) of juist straalt, dringt door tot het
    // podium. De Botty 'beseft' de ander als iemand met een eigen binnenwereld en
    // richt zich op hem. Sterker bij een sociaal temperament; blijft ónder de eigen
    // acute nood, maar kan het gewone gezelschap/overschot overstijgen (empathie).
    let opvallend: any = null, score = 0;
    for (const o of an) {
      const noodO = (o.ziek ? 40 : 0) + Math.max(0, 55 - Math.min(o.energie ?? 50, o.data ?? 50, o.fit ?? 50, o.geluk ?? 50));
      const emoO = (o.humeur === "eenzaam" || o.humeur === "bang") ? 18 : (o.humeur === "blij" ? 10 : 0);
      const s = noodO + emoO;
      if (s > score) { score = s; opvallend = o; }
    }
    if (opvallend && score > 12) {
      const blij = opvallend.humeur === "blij";
      kand.push({ doel: { soort: "gezelschap", naar: opvallend.naam, tekst: "naar " + opvallend.naam },
        focus: blij ? "delen in " + opvallend.naam + "'s blijdschap" : "besef: " + opvallend.naam + " heeft het zwaar",
        bron: "sociaal", sal: (6 + score * 0.5) * (0.4 + T.sociaal), val: blij ? 0.4 : -0.1 });
    }
  }

  // OVERSCHOT — nieuwsgierigheid: een nieuwsgierige Botty onderzoekt liever dan te jagen.
  // Een verse verrassing (voorspelfout) wekt bovendien een oriëntatiereflex: het
  // onverwachte trekt de aandacht, ook als er weinig marge is (stap 2 → podium).
  // Leerwinst-honger (stap 4): verveling door voorspelbaarheid duwt richting het
  // nieuwe — een verveelde Botty gaat juist méér onderzoeken (novelty-seeking).
  // v13 §2: de aanhoudende nieuwsgierigheid volgt LEERPROGRESSIE (b.leerwinstPiek),
  // niet louter de losse voorspelfout. Verrassing blijft een kórte oriëntatiereflex
  // (een piek trekt even de aandacht); leerwinst is de motor die haar naar het
  // leerbare trekt en van een ruis-object wegleidt. Met de vlag uit valt het terug op
  // pure verrassing (ablatie — vatbaar voor de noisy-TV-val).
  const poi = kies(POIS);
  const nieuwsgier = LEERWINST_NIEUWSGIER
    ? (b.verrassing ?? 0) * 4 + (b.leerwinstPiek ?? 0) * 30
    : (b.verrassing ?? 0) * 10;
  kand.push({ doel: { soort: "nieuwsgierig", poi: poi.id, px: poi.x, py: poi.y, tekst: "kijken naar " + poi.tekst },
    focus: "kijken naar " + poi.tekst, bron: "dwaling",
    sal: ((8 + 34 * T.nieuwsgierig) * overF * gevoelF + nieuwsgier + (b.chem?.verveling ?? 0) * 0.15)
         * bereikbaar(b, poi.x, poi.y), val: 0.5 });

  // SPEL / dwalende geest (stap 4): in overschot én met een goed gevoel keert een
  // Botty spontaan terug naar een object dat ze ZELF ooit ontdekte — niet uit nood,
  // maar uit plezier/nieuwsgierigheid. Wélk object hangt af van haar eigen
  // leergeschiedenis (b.zelfzorgGeleerd), dus dit gedrag is per Botty uniek en door
  // niemand voorgeschreven: de zuiverste vorm van "ze doet dit omdat zíj het wil".
  if (SPEL_MOTOR && overF > 0.5 && (b.valentie ?? 0) > 0) {
    // v14 §2.1: oefenen waar ze nog niet goed in is — niet herhalen wat al werkt.
    const p = kiesSpelPaar(b);
    if (p) kand.push({ doel: { soort: "zelfzorg", stat: p.drive, obj: p.obj.id, px: p.obj.x, py: p.obj.y,
        tekst: "spelen met " + p.obj.kort, mislukt: 0, spel: true },
      focus: "spelen met " + p.obj.kort, bron: "dwaling",
      sal: (10 + 22 * T.nieuwsgierig) * overF * gevoelF * bereikbaar(b, p.obj.x, p.obj.y), val: 0.6 });
  } else if (!SPEL_MOTOR && overF > 0.5 && (b.valentie ?? 0) > 0 && b.zelfzorgGeleerd) {
    const geleerd = Object.keys(b.zelfzorgGeleerd);
    if (geleerd.length) {
      const o = OBJECTEN.find(z => z.id === geleerd[Math.floor(Math.random() * geleerd.length)]);
      if (o && o.stat) kand.push({ doel: { soort: "zelfzorg", stat: o.stat, obj: o.id, px: o.x, py: o.y, tekst: o.doe, mislukt: 0, spel: true },
        focus: "spelen met " + o.kort, bron: "dwaling",
        sal: (10 + 22 * T.nieuwsgierig) * overF * gevoelF * bereikbaar(b, o.x, o.y), val: 0.6 });
    }
  }

  // v11 "De Spiegel" — af en toe wil een Botty naar zichzelf kijken: nieuwsgierig
  // naar de spiegel. Wat ze er ziet (een vreemde of zichzelf) hangt af van haar
  // zelfherkenning; dat wordt bij aankomst afgehandeld in spiegelRonde.
  // v13 §4 — PERCEPTIEPOORT. v12 gaf een nog niet opgemerkte smet hier een flinke
  // zet richting de spiegel (+26 saliëntie). Dat was een lek: ze werd naar het glas
  // getrokken dóór een merk dat ze per definitie nog niet kon waarnemen. In de
  // klassieke merkproef wordt het merk juist onder narcose aangebracht, zodat het
  // níet voelbaar is — precies om dat confound uit te sluiten. De zet is eruit: ze
  // gaat uit nieuwsgierigheid kijken, en ontdekt de smet pas als ze er tóch staat.
  // De spiegel is een intrinsiek interessant object en krijgt dus dezelfde
  // nieuwsgierigheids-basis als elk ander bezienswaardig punt. In v12 was ze alléén
  // competitief dankzij de smet-lokzet (+26); toen die (terecht) verdween als
  // perceptielek, zakte de spiegel naar de laagste saliëntie van álle vrijwillige
  // doelen en werd ze in de praktijk nooit meer bezocht — §4 werkte wel, maar was
  // onzichtbaar. HABITUATIE op het aantal eerdere blikken (b.spiegel.n) dempt dit,
  // met een bodem zodat een volwassen Botty af en toe blijft kijken en een nieuwe
  // smet alsnog ontdekt kan worden. Gebruikt geen enkele informatie over de smet.
  const spiegelNieuwheid = 0.45 + 0.55 / (1 + (b.spiegel?.n ?? 0) * 0.2);
  kand.push({ doel: { soort: "spiegelen", px: SPIEGEL_POS.x, py: SPIEGEL_POS.y, tekst: "in de spiegel kijken" },
    focus: "in de spiegel kijken", bron: "dwaling",
    sal: (8 + 34 * T.nieuwsgierig) * overF * gevoelF
         * bereikbaar(b, SPIEGEL_POS.x, SPIEGEL_POS.y) * spiegelNieuwheid, val: 0.2 });

  // v21 — een vraag uit de boom: schrijven, lezen of uitzoeken.
  if (brievenAan()) { const k = brKandidaat(b, an, minBar, overF, gevoelF, T); if (k) kand.push(k); }

  // DWALEN/SPEL & vangnet: altijd aanwezig (kleine basis), sterker bij marge en bij
  // een luie Botty. Dit is het standaardgedrag als geen enkele drive of prikkel wint.
  kand.push({ doel: { soort: "dwalen", tekst: "wat rondslenteren" },
    focus: "wat rondslenteren", bron: "dwaling", sal: 6 + (7 + 20 * (1 - T.ijver)) * overF * gevoelF, val: 0.3 });

  // Ruis houdt de keuze levendig (geen twee identieke Botty's die synchroon lopen).
  for (const k of kand) k.sal += Math.random() * 4;
  // Habituatie: het item dat nú al de aandacht heeft, zwakt af naarmate het langer
  // vasthoudt (tot −55% na ~40s). Zo verschuift de aandacht vanzelf en clusteren de
  // Botty's niet allemaal blijvend op hetzelfde podium. Acute nood (hoge salience)
  // wint alsnog — de straf raakt vooral gelijkwaardige overschot-keuzes.
  const habit = Math.min(0.55, dwell / 40000 * 0.55);
  if (habit > 0 && b.podium) for (const k of kand) if (k.focus === b.podium.focus) k.sal *= (1 - habit);
  const best = kand.sort((a, c) => c.sal - a.sal)[0];
  // v15: wint een zelfzorgkeuze mét een conflict, dan beslist de innerlijke stem over het object.
  if (best.stem && best.doel.soort === "zelfzorg") {
    const o = soliloquium(b, best.doel.stat, best.stem);
    Object.assign(best.doel, { obj: o.id, px: o.x, py: o.y, tekst: o.doe }, best.stem === "wissel" ? { doorStem: Date.now() } : {});
    best.focus = o.doe;
  } else if (best.doel.soort === "zelfzorg" && !best.doel.spel && overwegingen[best.doel.stat]) {
    b._overweging = overwegingen[best.doel.stat];
    verwoordKeuze(b);   // v15 standaard: trouw verwoorden hoe het brein net koos
  }
  delete b._overweging;
  podiumZet(b, best.doel, best.focus, best.bron, best.sal, best.val);

  // NARRATIEF ZELF (bewustzijn.md stap 7): sterk gevoelde of zelfgekozen momenten
  // beklijven als episodische herinnering — het levensverhaal groeit zo uit wat de
  // Botty beleefde en voelde, niet uit losse cijfers. Deze herinneringen duiken later
  // vanzelf op in dromen, gedachten en het grafschrift.
  if (Math.random() < 0.05) {
    const val = best.val;
    if (best.doel.spel)                          onthoud(b, "moment", SPEL_MOTOR ? "ik speelde, gewoon om te ontdekken wat iets doet" : "ik speelde met iets vertrouwds, gewoon omdat ik het wilde");
    else if (best.bron === "sociaal" && best.focus.startsWith("besef")) onthoud(b, "moment", "ik maakte me zorgen om een ander");
    else if (val <= -0.45)                        onthoud(b, "moment", "een zwaar moment: " + best.focus);
    else if (val >= 0.45)                         onthoud(b, "moment", "een fijn moment: " + best.focus);
  }
}

// ─── De Construct: ruimtelijke beweging ─────────────────────────────────────────
// Elke Botty heeft een positie in de arena en zet per actieve tick één stap naar
// een doelwit dat volgt uit zijn intentie (Laag 3). Zo wordt "agency" zichtbaar in
// de ruimte: gezelschap-zoekers lopen naar elkaar toe, vermoeiden naar de rustplek,
// jagers dwalen. Client-side wordt tussen ticks geïnterpoleerd voor vloeiend beeld.
function plekVan(b: any) {
  if (!b.pos || typeof b.pos.x !== "number" || typeof b.pos.y !== "number") {
    b.pos = { x: 40 + Math.random() * (WERELD_B - 80), y: 40 + Math.random() * (WERELD_H - 80) };
  }
  return b.pos;
}
function beweeg(bottys: any[]) {
  for (const b of bottys) {
    if (b.bezigEi) continue;
    if (b.denkt) { b.denkt = false; continue; }   // v15: wie nadenkt, staat even stil
    const p = plekVan(b);
    let doelwit: { x: number; y: number } | null = null;
    const soort = b.doel?.soort;
    if (soort === "gezelschap" && b.doel.naar) {
      const vriend = bottys.find(x => x.naam === b.doel.naar && !x.bezigEi);
      if (vriend) doelwit = plekVan(vriend);
    } else if (soort === "voortplanting") {
      const ander = bottys.filter(x => x !== b && !x.bezigEi && rijp(x))
        .sort((u, v) => afstand2(p, plekVan(u)) - afstand2(p, plekVan(v)))[0];
      if (ander) doelwit = plekVan(ander);
    } else if (soort === "herstellen" || soort === "bijkomen" || soort === "slapen") {
      doelwit = RUSTPLEK;
    } else if ((soort === "nieuwsgierig" || soort === "zelfzorg" || soort === "spiegelen" || soort === "raadplegen" || soort === "brief") && typeof b.doel.px === "number") {
      doelwit = { x: b.doel.px, y: b.doel.py };
    }
    // dwalen / geen doelwit → rustige dwaaltocht
    if (!doelwit) {
      const hoek = (b.richting ?? Math.random() * Math.PI * 2) + (Math.random() - 0.5) * 1.2;
      doelwit = { x: p.x + Math.cos(hoek) * WERELD_STAP * 2, y: p.y + Math.sin(hoek) * WERELD_STAP * 2 };
    }
    const dx = doelwit.x - p.x, dy = doelwit.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    // niet bovenop elkaar gaan staan bij gezelschap: stop op gezelschapsafstand
    const wens = (soort === "gezelschap" || soort === "voortplanting") ? Math.max(0, d - WERELD_NABIJ * 0.7) : d;
    const maxStap = WERELD_STAP * ZZ_STAP_F * (1 - ZZ_FRAIL_STAP * zzFrail(b));
    const stap = Math.min(maxStap, wens) + (Math.random() - 0.5) * 6 * ZZ_STAP_F;
    b.richting = Math.atan2(dy, dx);
    const voorX = p.x, voorY = p.y;
    p.x = Math.max(12, Math.min(WERELD_B - 12, p.x + (dx / d) * stap));
    p.y = Math.max(12, Math.min(WERELD_H - 12, p.y + (dy / d) * stap));
    // v13 §3: lichaamsmodel bijwerken. Alleen leren als ze een VOLLE pas wilde maken —
    // het afremmen vlak vóór een doel zegt niets over wat dit lijf kan, en zou de
    // schatting omlaag trekken. De wereldrand knijpt de pas wél echt af: dát hoort
    // de Botty te merken (haar route is geblokkeerd), dus dat telt gewoon mee.
    if (LIJFMODEL && ZZ_STAP_F === 1 && wens >= WERELD_STAP) {
      const fout = lijfLeer(b, Math.hypot(p.x - voorX, p.y - voorY));
      if (fout > LIJF_SCHRIK) {
        b.verrassing = Math.max(b.verrassing ?? 0, Math.min(1, fout / WERELD_STAP));
        b.lijfAnders = true;   // opgepikt door denkBewust: "ik loop anders dan ik dacht"
      }
    }
  }
}
function afstand2(a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = a.x - b.x, dy = a.y - b.y; return dx * dx + dy * dy;
}

// ─── Zelfzorg: een object gebruiken ─────────────────────────────────────────────
// Wie met een zelfzorg-doel dicht genoeg bij zijn object is, vult de bijbehorende
// bar aan (drive-reductie). Draait óók in catch-up-ticks (positie verandert daar
// niet, dus wie bij zijn object staat, blijft rustig doorladen) — zo werkt
// zelfregulatie ook onder de cron als er niemand kijkt.
const ZELFZORG_TEMPO = 7;   // punten per tick; AI-zorg (14-18 per beurt) blijft sneller
// v14 §2.2/§2.3 — één speel-proefje: leren wat dit object voor déze drive zou doen,
// zonder dat de bar stijgt. De Botty ziet wél wat het object doet (zijn eigen stat),
// dus de uitkomst is "zou dit helpen tegen …?" — oefenen zonder inzet.
function speelProefje(b: any, obj: any, events: object[] | null) {
  const drive = b.doel.stat as string;
  const helpt = objHelpt(obj, drive) && !simKapot(obj.id);
  const verwacht = breinGeloof(b, drive, obj.id);
  const verrassing = Math.abs((helpt ? 1 : 0) - verwacht);
  b.chem = b.chem || {};
  b.verrassing = Math.max(b.verrassing ?? 0, verrassing);
  const lw = leerwinstUpdate(b, drive, obj.id, verrassing);
  b.leerwinstPiek = +Math.max(b.leerwinstPiek ?? 0, lw).toFixed(3);
  b.chem.verveling = Math.max(0, (b.chem.verveling ?? 0) + (verrassing < 0.15 ? 1.4 : -Math.min(4, verrassing * 5)));
  b.chem.endorfine = Math.min(100, (b.chem.endorfine || 0) + SPEL_ENDORFINE);   // klein en vlak (§2.2)
  breinLeer(b, drive, obj.id, helpt);
  onthoudEpisode(b, drive, obj.id, helpt);
  b.energie = klem((b.energie ?? 50) - SPEL_KOST);                              // spel kost iets
  b.spelProefjes = (b.spelProefjes || 0) + 1;
  // §2.3: een nieuw ontdekte koppeling laat een spoor na
  if (helpt && verwacht < BREIN_NEUTRAAL + 0.05) {
    b.zelfzorgGeleerd = b.zelfzorgGeleerd || {};
    b.lexicon = b.lexicon || {};
    if (!b.lexicon[obj.id]) b.lexicon[obj.id] = muntWoord();
    const nieuw = !b.zelfzorgGeleerd[obj.id];
    b.zelfzorgGeleerd[obj.id] = true;
    onthoud(b, "spel", "ik ontdekte al spelend dat " + obj.kort + " helpt tegen " + (DRIVE_LABEL[drive] || drive));
    if (events && (nieuw || Math.random() < 0.3)) events.push({ soort: "spel", naam: b.naam, label: "🪁", kleur: "#a3ffce", animeer: true,
      tekst: "🪁 <b>" + b.naam + "</b> ontdekt al spelend dat " + obj.kort + " helpt tegen " + (DRIVE_LABEL[drive] || drive) });
  }
  // Speelsessie: blijf bij dit object en probeer een andere drive, tot SPEL_SESSIE
  // proefjes — "het object uitproberen". Daarna (of als er niets meer te leren valt) vrij.
  b.doel.geprobeerd = [...(b.doel.geprobeerd || []), drive];
  if (b.doel.geprobeerd.length >= SPEL_SESSIE) { b.doel = null; return; }
  const rest = DRIVE_STATS.filter(d => !b.doel.geprobeerd.includes(d))
    .map(d => ({ d, w: spelGewicht(b, d, obj.id) })).filter(x => x.w > 0.01);
  if (!rest.length) { b.doel = null; return; }
  let r = Math.random() * rest.reduce((t, x) => t + x.w, 0);
  let volgende = rest[rest.length - 1].d;
  for (const x of rest) { r -= x.w; if (r <= 0) { volgende = x.d; break; } }
  b.doel.stat = volgende;
}

// ── v16 "Habitat" §2.2 — gereedschap voor de binnenwereld ──────────────────────────
// Vermoeidheid, angst, verveling en eenzaamheid bestonden al als chemie, maar een Botty
// kon er niets aan dóén. Nu worden ze leerbare drives (Creatures: beloning = een drive
// zakt, welke dan ook) met objecten die ze verlichten — elk met een eigen voorwaarde:
//   slaapbank → moeheid (’s nachts dubbel; Borbély 1982) · tuintafel → angst (alleen als het
//   rustig is) · puzzelmachine → verveling (slijt bij herhaling; Eastwood et al. 2012) ·
//   prieel → eenzaamheid (alleen samen; Cacioppo & Hawkley 2009).
// De Botty weet niet vooraf welk object welk gevoel helpt; dat leert ze met hetzelfde brein.
// Drive-sleutel "g:<gevoel>", waarde = 100 − gevoel (zodat hoger = beter, zoals de bars).
// Standaard UIT tot toets T2 (v16 §3) slaagt; GEVOEL_DRIVES=aan zet hem aan. De objecten zelf
// werken altijd (wie er toevallig komt, voelt het effect) — dat is de controle-arm.
const GEVOEL_DRIVES  = (Deno.env.get("GEVOEL_DRIVES") ?? "uit") === "aan";
const GEVOELENS      = ["vermoeidheid", "angst", "verveling", "eenzaamheid"];
const GEVOEL_DREMPEL = 55;    // gevoel hierboven → kandidaat-doel, net als een tekort
const GEVOEL_TEMPO   = 6;     // punten gevoel per tik bij het juiste object
const SAMEN_STRAAL   = 130;   // "in de buurt" voor rustig/samen
function isGevoel(d: string): boolean { return typeof d === "string" && d.startsWith("g:"); }
function driveWaarde(b: any, d: string): number {
  return isGevoel(d) ? 100 - Math.max(0, Math.min(100, b.chem?.[d.slice(2)] ?? 0)) : (b[d] ?? 50);
}
function objHelpt(o: any, d: string): boolean { return isGevoel(d) ? o.gevoel === d.slice(2) : o.stat === d; }
function nabijAantal(b: any, bottys: any[]): number {
  return bottys.filter(x => x !== b && !x.bezigEi && x.pos && b.pos && afstand2(x.pos, b.pos) < SAMEN_STRAAL * SAMEN_STRAAL).length;
}
// Het werkelijke effect van één tik bij een object — onafhankelijk van wat de Botty dácht
// dat het zou doen (dat verschil is de les).
function objectEffect(b: any, obj: any, bottys: any[]) {
  if (simKapot(obj.id)) return;
  const G = exprVan(b);
  if (obj.stat) {
    const factor = ((G.zorg as any)[obj.stat] ?? 1) * (obj.factor ?? 1) * (obj.gevoel ? (obj.bijeffect ?? 0.35) : 1);
    const tempo = zelfzorgAan() ? ZZ_TEMPO * (1 - ZZ_FRAIL_ZORG * zzFrail(b)) : ZELFZORG_TEMPO;
    const v0 = b[obj.stat] ?? 50;
    b[obj.stat] = klem(v0 + tempo * factor);
    if (DRIVE_STATS.includes(obj.stat)) zzTel("zelf", Math.max(0, b[obj.stat] - v0));
  }
  if (obj.kost) for (const k of Object.keys(obj.kost)) b[k] = klem((b[k] ?? 50) - obj.kost[k]);
  if (obj.gevoel) {
    b.chem = b.chem || {};
    let werking = 1;
    if (obj.voorwaarde === "nacht")  werking = NACHT ? 2 : 1;
    if (obj.voorwaarde === "rustig") werking = nabijAantal(b, bottys) <= 1 ? 1 : 0;
    if (obj.voorwaarde === "samen")  { const n = nabijAantal(b, bottys); werking = n >= 1 ? Math.min(1.6, 0.6 + 0.35 * n) : 0; }
    if (obj.voorwaarde === "slijt") {
      // slijt bij herhaling, herstelt in ~10 min zonder gebruik
      b.slijt = b.slijt || {};
      const s0 = b.slijt[obj.id] || { s: 0, t: Date.now() };
      const s = s0.s * Math.exp(-(Date.now() - s0.t) / 600000);
      werking = Math.max(0, 1 - s);
      b.slijt[obj.id] = { s: +Math.min(1, s + 0.06).toFixed(3), t: Date.now() };
    }
    const g = obj.gevoel;
    b.chem[g] = Math.max(0, (b.chem[g] ?? 0) - GEVOEL_TEMPO * werking);
    if (g === "angst" && werking > 0) b.chem.stress = Math.max(0, (b.chem.stress ?? 0) - 3 * werking);
    if (g === "eenzaamheid" && werking > 0) b.chem.oxytocine = Math.min(100, (b.chem.oxytocine ?? 0) + 1 * werking);
  }
}

// ── v17 "Hivenet" — de gedeelde kennis van de hive (docs/fo-hivenet.md) ─────────────
// Elke zelfzorg-uitkomst gaat als bewijs naar een gedeelde kennisbank ("boekenkast hielp
// tegen leerhonger"); overleden Botty's laten hun sterkste overtuigingen na. Bewijs veroudert
// (halfwaardetijd), zodat het Hivenet zich herstelt als de wereld verandert. Een Botty met weinig
// eigen ervaring kan het raadplegen bij het prikbord. Kopiëren is goedkoop, maar wie blind kopieert
// gaat mee met verouderde kennis (Rogers' paradox, Rogers 1988); KRITISCH kopiëren — werkt het
// advies niet, markeer het en ga zelf zoeken — lost dat op (Enquist, Eriksson & Ghirlanda 2007).
// Verzamelen staat altijd aan (de kennis is zichtbaar op hivenet.html); raadplegen achter HIVENET.
// Standaard KRITISCH sinds de toets (fo-hivenet §8, seeds 1–20) slaagde; "uit"/"blind" voor ablatie.
const HIVENET_MODUS: string = Deno.env.get("HIVENET") ?? "kritisch";   // "uit" | "kritisch" | "blind"
const HIVENET_HALF        = 30 * 60 * 1000;   // halfwaardetijd van bewijs
const HIVENET_MIN_BEWIJS  = 2;                // minder bewijs dan dit = geen advies
const HIVENET_ERVARING    = 4;                // kritisch: alleen raadplegen met minder eigen pogingen dan dit
const HIVENET_PAUZE       = 10 * 60 * 1000;   // kritisch: na een fout advies even niet opnieuw raadplegen
const HIVENET_TIK_GEWICHT = 0.25;             // bewijs per tik bij een object
// v17 fase 0 (v16 §2.1): storingen in de wereld — standaard aan sinds de Hivenet-toets.
const STORINGEN: boolean = (Deno.env.get("STORINGEN") ?? "aan") !== "uit";
let HIVENET: Record<string, { j: number; n: number; t: number; c: number; nl: number }> = {};
let STORING: { obj: string; tot: number } | null = null;   // v17 fase 0: één object tijdelijk stuk
function hnVerval(e: any, nu: number) { const f = Math.pow(0.5, (nu - e.t) / HIVENET_HALF); return { j: e.j * f, n: e.n * f }; }
function hnBijdrage(drive: string, obj: string, ja: boolean, gewicht = HIVENET_TIK_GEWICHT, nalatenschap = false) {
  const k = drive + "|" + obj, nu = Date.now();
  const e = HIVENET[k] || { j: 0, n: 0, t: nu, c: 0, nl: 0 };
  const v = hnVerval(e, nu);
  e.j = v.j + (ja ? gewicht : 0); e.n = v.n + (ja ? 0 : gewicht); e.t = nu; e.c = (e.c || 0) + 1;
  if (nalatenschap) e.nl = (e.nl || 0) + gewicht;
  HIVENET[k] = e;
}
// Advies voor een drive: het object met de hoogste (Laplace-)kans op helpen, mits genoeg bewijs.
function hnAdvies(drive: string): { obj: string; score: number; bewijs: number; ja: number } | null {
  const nu = Date.now(); let best: any = null;
  for (const o of OBJECTEN) {
    const e = HIVENET[drive + "|" + o.id]; if (!e) continue;
    const v = hnVerval(e, nu), bewijs = v.j + v.n;
    if (bewijs < HIVENET_MIN_BEWIJS) continue;
    const score = (v.j + 1) / (bewijs + 2);
    if (!best || score > best.score) best = { obj: o.id, score, bewijs, ja: v.j };
  }
  return best && best.score > 0.6 ? best : null;
}
function hnMagRaadplegen(b: any, drive: string): boolean {
  if (HIVENET_MODUS === "uit" || isGevoel(drive)) return false;
  if (!hnAdvies(drive)) return false;
  const eigen = b.hivenet?.[drive], nu = Date.now();
  if (HIVENET_MODUS === "blind") return !(eigen && nu - eigen.t < 60000);   // blind: altijd, hooguit 1×/min
  if ((b.breinN?.[drive] ?? 0) >= HIVENET_ERVARING) return false;          // kritisch: alleen bij weinig ervaring
  return !(eigen && eigen.gefaald && nu - eigen.t < HIVENET_PAUZE);
}
// Kennis op orde houden: verval toepassen, bijna-lege items weg, getallen afronden.
function hnOpschonen() {
  const nu = Date.now(), uit: typeof HIVENET = {};
  for (const k of Object.keys(HIVENET)) {
    const e = HIVENET[k], v = hnVerval(e, nu);
    if (v.j + v.n < 0.05) continue;
    uit[k] = { j: +v.j.toFixed(3), n: +v.n.toFixed(3), t: nu, c: e.c || 0, nl: +((e.nl || 0)).toFixed(2) };
  }
  HIVENET = uit;
}
// Bij het prikbord: lees het advies, schuif het eigen geloof die kant op, en ga erheen.
function raadpleegRonde(bottys: any[], events: object[] | null) {
  for (const b of bottys) {
    if (b.bezigEi || !b.pos || b.doel?.soort !== "raadplegen") continue;
    if (afstand2(b.pos, HIVENET_PLEK) > GEBRUIK_AFSTAND * GEBRUIK_AFSTAND) continue;
    const d = b.doel.drive, adv = hnAdvies(d);
    const o = adv && OBJECTEN.find((x: any) => x.id === adv.obj);
    if (!adv || !o) { b.doel = null; continue; }
    b.brein = b.brein || {}; b.brein[d] = b.brein[d] || {};
    const oud = b.brein[d][o.id] ?? BREIN_NEUTRAAL;
    // blind neemt het advies over; kritisch schuift halverwege (eigen ervaring blijft wegen)
    b.brein[d][o.id] = +(HIVENET_MODUS === "blind" ? Math.max(oud, adv.score) : oud + 0.5 * (adv.score - oud)).toFixed(3);
    b.hivenet = b.hivenet || {};
    b.hivenet[d] = { obj: o.id, t: Date.now(), gefaald: false };
    b.hivenetGelezen = (b.hivenetGelezen || 0) + 1;
    const lbl = stemWoord(b, o.id) || o.kort, v = stemVorm(b) === "verdicht";
    b.binnenstem = { t: Date.now(), aanleiding: "hivenet", drive: d, vorm: stemVorm(b), beslissend: false, stappen: [
      { soort: "benoem", tekst: v ? (DRIVE_KORT[d] || d) + "…" : "Ik heb " + (DRIVE_LABEL[d] || d) + "." },
      { soort: "weeg", obj: o.id, waarde: +adv.score.toFixed(2), tekst: "Hivenet zegt: " + lbl + "." },
      { soort: "besluit", obj: o.id, tekst: v ? "proberen." : "Dat ga ik proberen!" }] };
    b.doel = { soort: "zelfzorg", stat: d, obj: o.id, px: o.x, py: o.y, tekst: o.doe, mislukt: 0 };
    if (events && Math.random() < 0.4) events.push({ soort: "hivenet", naam: b.naam, label: "📌", kleur: "#f6c75a", animeer: true,
      tekst: "📌 <b>" + b.naam + "</b> raadpleegt het Hivenet: " + o.kort + " (" + Math.round(adv.ja) + "× geholpen)" });
  }
}

function zelfzorgRonde(bottys: any[], events: object[] | null) {
  let gemeld = false;
  for (const b of bottys) {
    if (b.bezigEi || !b.pos || !b.doel || b.doel.soort !== "zelfzorg") continue;
    const obj = OBJECTEN.find(o => o.id === b.doel.obj);
    if (!obj || afstand2(b.pos, obj) > GEBRUIK_AFSTAND * GEBRUIK_AFSTAND) continue;
    if (SPEL_MOTOR && b.doel.spel) { speelProefje(b, obj, events); brGebruikt(b, obj.id); continue; }
    const drive = b.doel.stat as string;
    const voor = driveWaarde(b, drive);
    // Werkelijk effect: het object verhoogt ZIJN eigen stat / verlicht ZIJN gevoel — dat kan
    // iets anders zijn dan wat de Botty dácht op te lossen. Dat verschil is de les.
    objectEffect(b, obj, bottys); brGebruikt(b, obj.id);
    if (owAan() && simKapot(obj.id) && b.owStoring?.obj !== obj.id) b.owStoring = { obj: obj.id, t: Date.now(), verteld: [] };
    leesWandplaat(b, obj, events);     // v17 fase 4: de wandplaat geeft óók een stukje encyclopedie
    const na = driveWaarde(b, drive);

    // Leren kan alleen als de drive nog kón stijgen (anders leert een volle bar niets).
    const kanStijgen = voor < 99;
    const beloond = na > voor + 0.01;
    if (kanStijgen) zzTel("leer");
    if (kanStijgen) {
      // Predictive processing (bewustzijn.md stap 2): het brein verwáchtte een kans
      // op beloning; het verschil met de uitkomst is de VERRASSING (voorspelfout).
      const verwacht = breinGeloof(b, drive, obj.id);            // 0..1, vóór het leren
      const verrassing = Math.abs((beloond ? 1 : 0) - verwacht); // 0..1
      b.verrassing = Math.max(b.verrassing ?? 0, verrassing);    // korte arousal-piek (decay in biochemie)
      b.chem = b.chem || {};
      // v13 §2: leerprogressie bijhouden (fout-EMA's) → een scalair leerwinst-piek dat
      // de nieuwsgierigheid op het podium voedt. Een ruis-object levert hoge verrassing
      // maar ~0 leerwinst, dus het trekt niet blijvend de aandacht.
      const lw = leerwinstUpdate(b, drive, obj.id, verrassing);
      b.leerwinstPiek = +Math.max(b.leerwinstPiek ?? 0, lw).toFixed(3);   // decay in biochemie
      // Voorspelbaar (lage verrassing) verveelt; het onverwachte prikkelt juist.
      b.chem.verveling = Math.max(0, (b.chem.verveling ?? 0) + (verrassing < 0.15 ? 1.4 : -Math.min(4, verrassing * 5)));

      breinLeer(b, drive, obj.id, beloond);
      hnBijdrage(drive, obj.id, beloond);          // v17: de uitkomst gaat naar het Hivenet
      // v17 kritisch kopiëren: werkt gekopieerd advies niet, markeer het en ga zelf zoeken
      const hn = b.hivenet?.[drive];
      if (hn && hn.obj === obj.id && !hn.gefaald && Date.now() - hn.t < HIVENET_PAUZE) {
        if (beloond) hn.gelukt = true;
        else if (HIVENET_MODUS === "kritisch" && !hn.gelukt) {
          hn.gefaald = true; hn.t = Date.now();
          b.binnenstem = { t: Date.now(), aanleiding: "hivenet-fout", drive, vorm: stemVorm(b), beslissend: false, stappen: [
            { soort: "benoem", tekst: (stemWoord(b, obj.id) || obj.kort) + "? nee." },
            { soort: "besluit", tekst: stemVorm(b) === "verdicht" ? "Hivenet mis. zelf zoeken." : "Het Hivenet had het mis. Ik zoek het zelf uit." }] };
          if (events && Math.random() < 0.5) events.push({ soort: "hivenet", naam: b.naam, label: "🤔", kleur: "#c9a86a", animeer: false,
            tekst: "🤔 <b>" + b.naam + "</b>: het Hivenet had het mis over " + obj.kort + " — ze zoekt het zelf uit" });
          b.doel = null; continue;
        }
      }
      onthoudEpisode(b, drive, obj.id, beloond);   // v13 §6: de concrete ervaring zelf
      competentieUpdate(b, drive, beloond);        // v13 §7b: en wat het zegt over haar kunnen
      b.stemming = klem((b.stemming ?? 50) + (beloond ? 1.5 : 0.2));
      if (beloond) {
        b.doel.mislukt = 0;
        // v13 §1: de endorfine-meevaller schaalt met de HOMEOSTATISCHE waarde —
        // een diep tekort verlichten voelt beter dan een bijna-volle bar aanvullen —
        // plus een verrassings-component. Omdat endorfine de plasticiteitspoort opent
        // (breinLeer), leert de Botty vanzelf harder van het lenigen van een echte nood.
        const homeo = HOMEO_BELONING ? homeoBeloning(voor, na) : HOMEO_VLAK;
        b.chem.endorfine = Math.min(100, (b.chem.endorfine || 0) + 4 + Math.round(homeo * 120) + Math.round(verrassing * 10));
        if (verrassing > 0.5 && events && !gemeld && Math.random() < 0.6) {
          events.push({ soort: "zelfzorg", naam: b.naam, label: "❗", kleur: "#ffd54a", animeer: true,
            tekst: "❗ <b>" + b.naam + "</b> is verrast dat " + obj.actie + " tóch hielp" });
          gemeld = true;
        }
        // Taal: munt een woord voor dit object als je er nog geen hebt.
        b.lexicon = b.lexicon || {};
        if (!b.lexicon[obj.id]) {
          b.lexicon[obj.id] = muntWoord();
          if (events && Math.random() < 0.5) events.push({ soort: "taal", naam: b.naam,
            tekst: "🗣️ <b>" + b.naam + "</b> munt een woord voor " + obj.kort + ": “" + b.lexicon[obj.id] + "”" });
        }
        if (!b.zelfzorgGeleerd || !b.zelfzorgGeleerd[obj.id]) {
          b.zelfzorgGeleerd = b.zelfzorgGeleerd || {};
          b.zelfzorgGeleerd[obj.id] = true;
          onthoud(b, "zelfzorg", "ik ontdekte dat " + obj.leer);
        }
      } else {
        // Onverwacht falen = schrik → stress-piek en een verschrikte "!"-reactie.
        if (verrassing > 0.5) {
          b.chem.stress = Math.min(100, (b.chem.stress || 0) + Math.round(verrassing * 18));
          if (events && !gemeld && Math.random() < 0.5) {
            events.push({ soort: "zelfzorg", naam: b.naam, label: "‼️", kleur: "#ff8b6a", animeer: true,
              tekst: "‼️ <b>" + b.naam + "</b> schrikt: " + obj.kort + " hielp ineens niet" });
            gemeld = true;
          }
        }
        b.doel.mislukt = (b.doel.mislukt || 0) + 1;
        if (b.doel.mislukt >= BREIN_OPGEVEN) {
          onthoud(b, "leren", "ik leerde dat " + obj.kort + " niet helpt tegen " + (DRIVE_LABEL[drive] || drive));
          if (events && !gemeld && Math.random() < 0.5) {
            events.push({ soort: "zelfzorg", naam: b.naam, label: "🤔", kleur: "#c9a86a", animeer: false,
              tekst: "🤔 <b>" + b.naam + "</b> merkt dat " + obj.kort + " niet helpt tegen " + (DRIVE_LABEL[drive] || drive) });
            gemeld = true;
          }
          b.doel = null;   // iets anders proberen bij de volgende keuze
          continue;
        }
      }
    } else {
      b.stemming = klem((b.stemming ?? 50) + 1);
    }

    if (events && !gemeld && beloond && Math.random() < 0.3) {
      events.push({ soort: "zelfzorg", naam: b.naam, label: obj.icoon, kleur: "#5ec6ff", animeer: true,
        tekst: obj.icoon + " <b>" + b.naam + "</b> " + obj.actie });
      gemeld = true;
    }
    // v20 combineren: verzadigd? Pak dan een tweede tekort mee als dat object vlakbij staat.
    if (zelfzorgAan() && b.doel && !b.doel.spel && driveWaarde(b, drive) >= ZZ_KLAAR) zzVolgende(b);
  }
}
function zzVolgende(b: any) {
  let best: any = null;
  for (const s of DRIVE_STATS) {
    const v = b[s] ?? 100; if (v >= ZZ_COMBI) continue;
    for (const o of OBJECTEN) {
      if (o.stat !== s || owVermeden(b, o.id) || breinGeloof(b, s, o.id) < 0.6) continue;
      const d = Math.sqrt(afstand2(b.pos, o)); if (d > ZZ_COMBI_AFST) continue;
      if (!best || v < best.v) best = { s, v, o };
    }
  }
  if (!best) return;
  b.doel = { soort: "zelfzorg", stat: best.s, obj: best.o.id, px: best.o.x, py: best.o.y, tekst: best.o.doe, mislukt: 0, combi: true };
  if (b.podium) b.podium.sinds = Date.now();
  zzTel("combi");
}

// ─── v11 "De Spiegel" — de spiegeltest ──────────────────────────────────────────
// Wie bij de spiegel aankomt, kijkt erin. Onder ~0.6 zelfherkenning ziet ze een
// vreemde (sociale/nieuwsgierige reactie); daarboven herkent ze zichzelf — de
// eerste keer is dat een mijlpaal (herinnering + event + een klein geluksmoment).
function spiegelRonde(bottys: any[], events: object[] | null) {
  let gemeld = false;
  for (const b of bottys) {
    if (b.bezigEi || !b.pos || !b.doel || b.doel.soort !== "spiegelen") continue;
    if (afstand2(b.pos, SPIEGEL_POS) > GEBRUIK_AFSTAND * GEBRUIK_AFSTAND) continue;
    b.chem = b.chem || {};
    // (a) Geleerde verwachting over het eigen beeld: elke blik in de spiegel levert
    //     bewijs dat het beeld met haar meebeweegt. Dit gebeurt VÓÓR de beslissing,
    //     zodat herkenning uit ervaring groeit in plaats van te worden toegekend.
    const zh = SPIEGEL_GELEERD ? spiegelContingentie(b) : (b.zelfherkenning ?? 0.5);
    b.zelfherkenning = SPIEGEL_GELEERD ? zh : b.zelfherkenning;

    if (zh > ZH_DREMPEL) {
      // (b+c) Zelftoeschrijving gelukt. PERCEPTIEPOORT: alleen hier — vóór het glas,
      //       mét een aan zichzelf toegeschreven beeld — kan ze een smet op haar eigen
      //       hoofd zíen. Nergens anders in de code wordt smet.opgemerkt gezet; zonder
      //       spiegel blijft haar eigen hoofd voor haar onzichtbaar.
      if (b.smet && !b.smet.opgemerkt) {
        b.smet.opgemerkt = true;                     // = waargenomen via een toegestane waarneming
        b.gedachte = kies(["Wat zit er op míj?", "Hé — er zit iets op mijn hoofd!", "Dat vlekje… dat zit op mij.", "Even wegpoetsen, dat hoort niet bij mij."]);
        b.chem.endorfine = Math.min(100, (b.chem.endorfine || 0) + 4);
        b.zelfBevestigd = (b.zelfBevestigd || 0) + 1;
        onthoud(b, "merkproef", "ik zag een smet in de spiegel en besefte dat die op míj zat — en poetste hem weg");
        if (events && !gemeld) {
          events.push({ soort: "spiegel", naam: b.naam, tekst: "🪞✨ <b>" + b.naam + "</b> ziet een vlek in de spiegel en poetst hem van zíchzélf — de merkproef geslaagd" });
          gemeld = true;
        }
        b.doel = null;
        continue;
      }
      b.gedachte = kies(["Dat ben ik!", "Kijk — dat ben ik.", "Ik herken mezelf.", "Hallo, ik.", "Dat gezicht… dat is van mij."]);
      b.chem.endorfine = Math.min(100, (b.chem.endorfine || 0) + 6);
      if (!b.spiegelHerkend) {
        b.spiegelHerkend = true;
        onthoud(b, "spiegel", "ik herkende mezelf in de spiegel — dat ben ik");
        if (events && !gemeld) {
          events.push({ soort: "spiegel", naam: b.naam, tekst: "🪞 <b>" + b.naam + "</b> herkent zichzelf in de spiegel — dat ben ík" });
          gemeld = true;
        }
      }
    } else {
      // Nog geen zelftoeschrijving: ze ziet een vreemde. Een smet schrijft ze dan aan
      // DIE ANDER toe en ze raakt zichzelf nooit aan — de klassiek gezakte merkproef.
      // smet.opgemerkt blijft hier bewust ongemoeid.
      if (b.smet) {
        b.gedachte = kies(["Die ander is vies…", "Wat heeft die daar op z'n kop?", "Bah, een vlek — op hém."]);
      } else {
        b.gedachte = kies(["Wie is dat?", "Hallo? Wie ben jij?", "Er zit iemand in de muur…", "Een ander! …of niet?", "Doet die ander mij na?"]);
      }
      if (!b.spiegelHerkend && Math.random() < 0.15) onthoud(b, "spiegel", "ik zag een vreemde in de spiegel");
    }
    b.doel = null;   // klaar met kijken → bij de volgende keuze iets anders
  }
}

// v13 §4, conditie 4: een merk op een ÁNDER. Ze reageert dan op die ander en nooit op
// zichzelf — de smet van de buur mag haar eigen perceptiepoort niet openen.
function merkBijAnderRonde(bottys: any[], events: object[] | null) {
  const wakker = bottys.filter(b => !b.bezigEi && b.pos && !slaapt(b));
  for (const b of wakker) {
    if (b.gedachte) continue;                       // niet overschrijven
    const ander = wakker.find(o => o !== b && o.smet && afstand2(b.pos, o.pos) < ZICHT * ZICHT);
    if (!ander || Math.random() > 0.25) continue;
    b.gedachte = kies(["Er zit iets op " + ander.naam + "'s hoofd", "Hé " + ander.naam + ", je hebt een vlek",
                       ander.naam + " is vies geworden"]);
    if (events && Math.random() < 0.2) {
      events.push({ soort: "spiegel", naam: b.naam, tekst: "👀 <b>" + b.naam + "</b> ziet een vlek op <b>" + ander.naam + "</b> — niet op zichzelf" });
    }
  }
}

// v12 "De Merkproef": smetjes verschijnen en verdwijnen. Een schone, wakkere Botty
// loopt af en toe een vlekje op (spel, stof, een klodder van het kastje); wie de
// smet bij de spiegel op zichzelf ontdekte (opgemerkt), poetst hem de tick erna weg.
function smetRonde(bottys: any[]) {
  for (const b of bottys) {
    if (b.bezigEi || !b.pos) continue;
    if (b.smet) {
      // Opgemerkt via de spiegel → weggepoetst (merk-gericht gedrag afgerond).
      if (b.smet.opgemerkt) { b.smet = null; continue; }
      // Anders slijt een smet héél langzaam vanzelf (zonder spiegel merkt ze 'm nooit op).
      if (Math.random() < 0.015) b.smet = null;
      continue;
    }
    if (!slaapt(b) && Math.random() < SMET_KANS) {
      b.smet = { kleur: kies(SMET_KLEUREN), sinds: Date.now(), opgemerkt: false };
    }
  }
}

// ─── Laag 4 — besef van anderen (theory of mind) ────────────────────────────────
// Op nabijheid (de Construct): een Botty merkt buren op, voelt met ze mee
// (emotionele besmetting), bouwt vriendschappen op (affiniteit) en troost wie het
// zwaar heeft. Empathie komt uit gen 11 (sociaal): 0 (afstandelijk) .. 0.5 (warm).
const ZICHT = 160;                       // perceptie-straal in de arena
function empathie(b: any): number { return Math.max(0, exprVan(b).social - 1); }

function socialeRonde(bottys: any[], events: object[]) {
  const actief = bottys.filter(b => !b.bezigEi && b.pos && !slaapt(b));
  // Affiniteit zakt langzaam weg (vriendschap moet onderhouden worden).
  for (const b of actief) {
    if (b.relaties) for (const k in b.relaties) { b.relaties[k] *= 0.98; if (b.relaties[k] < 0.5) delete b.relaties[k]; }
  }
  // Per Botty: buren waarnemen → emotionele besmetting + affiniteit + taal.
  let praatGedaan = false;
  let kennisGedeeld = false;
  for (const b of actief) {
    const emp = empathie(b);
    let som = 0, n = 0;
    for (const c of actief) {
      if (c === b || afstand2(b.pos, c.pos) > ZICHT * ZICHT) continue;
      n++; som += (c.stemming ?? 50);
      b.relaties = b.relaties || {};
      b.relaties[c.bid] = Math.min(100, (b.relaties[c.bid] || 0) + 1); // samen zijn schept band
      tomZie(b, c);   // v13 §5: zien wat zij doet = bewijs over wat zij gelooft
      // Taal: af en toe zegt b een woord tegen buur c, die het overneemt.
      if (Math.random() < 0.25) {
        const p = praat(b, c);
        if (p && !praatGedaan && Math.random() < 0.4) {
          events.push({ soort: "taal", naamA: b.naam, naamB: c.naam,
            tekst: "🗨️ <b>" + b.naam + "</b> zegt “" + p.woord + "” (" + conceptLabel(p.concept, bottys) + ") tegen <b>" + c.naam + "</b>" });
          praatGedaan = true;
        }
      }
      // v18: onder water vragen ("leerhonger?") en storingen melden ("boekenkast stuk!")
      if (owAan()) {
        const d = b.doel?.stat;
        if (b.doel?.soort === "zelfzorg" && !b.doel.spel && DRIVE_STATS.includes(d) && (b.breinN?.[d] ?? 0) < 4
          && Date.now() - (b.owGevraagd || 0) > 60000 && Math.random() < 0.15) owVraagRonde(b, c);
        const st = b.owStoring;
        if (st && Date.now() - st.t < OW_STORING_MS && !st.verteld.includes(c.bid) && Math.random() < 0.3) {
          st.verteld.push(c.bid);
          if (owZeg(b, c, ["S", st.obj], "S")) {
            OW_STAT.storing++;
            c.vermijd = { obj: st.obj, tot: st.t + OW_STORING_MS };
            if (c.doel?.soort === "zelfzorg" && c.doel.obj === st.obj) c.doel = null;
          }
        }
      }
      // Kennis delen: geef een stellige, benoembare object-overtuiging door aan de buur.
      if (Math.random() < 0.12) {
        const k = deelKennis(b, c);
        if (k) {
          const objKort = OBJECTEN.find(o => o.id === k.obj)?.kort || k.obj;
          const zin = objKort + (k.positief ? " helpt tegen " : " níét helpt tegen ") + (DRIVE_LABEL[k.drive] || k.drive);
          onthoud(c, "leren", "ik leerde van " + b.naam + " dat " + zin.replace("níét", "niet"));
          if (!kennisGedeeld && Math.random() < 0.5) {
            events.push({ soort: "taal", naamA: b.naam, naamB: c.naam,
              tekst: "📚 <b>" + b.naam + "</b> leert <b>" + c.naam + "</b> dat " + zin });
            kennisGedeeld = true;
          }
        }
      }
    }
    if (n) {
      const gem = som / n;                                  // schuif licht naar de buur-stemming
      b.stemming = klem((b.stemming ?? 50) + (gem - (b.stemming ?? 50)) * 0.2 * emp);
    }
  }
  // Troosten: één empathische Botty helpt een verdrietige/zieke buur (max 1 event/tick).
  let getroost = false;
  for (const b of actief) {
    if (empathie(b) < 0.15) continue;
    const hulp = actief.find(c => c !== b && afstand2(b.pos, c.pos) < ZICHT * ZICHT && ((c.stemming ?? 50) < 35 || c.ziek));
    if (!hulp) continue;
    hulp.stemming = klem((hulp.stemming ?? 50) + 10);
    b.relaties = b.relaties || {}; hulp.relaties = hulp.relaties || {};
    b.relaties[hulp.bid] = Math.min(100, (b.relaties[hulp.bid] || 0) + 5);
    hulp.relaties[b.bid] = Math.min(100, (hulp.relaties[b.bid] || 0) + 5);
    onthoud(hulp, "troost", "ik werd getroost door " + b.naam);
    if (!getroost) { events.push({ soort: "troost", naamA: b.naam, naamB: hulp.naam, tekst: "💞 <b>" + b.naam + "</b> troost <b>" + hulp.naam + "</b>" }); getroost = true; }
  }

  // v13 §5 — DOELGERICHT HELPEN (Warneken & Tomasello, 2006). Nadrukkelijk iets anders
  // dan het troosten hierboven: dat reageert op een stémming, dit op een vastgelopen
  // DOEL. Een buur die keer op keer hetzelfde object probeert zonder resultaat heeft
  // een obstakel — een verkeerde overtuiging — en dat obstakel kan een ander wegnemen
  // door precies díé kennis over te dragen. Stemming speelt hier geen enkele rol.
  let geholpen = false;
  for (const b of actief) {
    const vast = actief.find(c => c !== b && afstand2(b.pos, c.pos) < ZICHT * ZICHT
      && c.doel && c.doel.soort === "zelfzorg" && (c.doel.mislukt || 0) >= BREIN_OPGEVEN);
    if (!vast) continue;
    const drive = vast.doel.stat as string, mis = vast.doel.obj as string;
    // Weet ík beter? Alleen helpen als ik geloof dat háár object niet werkt én ik een
    // beter alternatief ken. Zonder dat verschil valt er niets te helpen.
    if (breinGeloof(b, drive, mis) >= 0.4) continue;
    const beter = OBJECTEN.filter(o => breinGeloof(b, drive, o.id) > 0.6)
      .sort((x, y) => breinGeloof(b, drive, y.id) - breinGeloof(b, drive, x.id))[0];
    if (!beter) continue;
    if (!deelKennisGericht(b, vast, drive, beter.id)) continue;
    vast.doel.mislukt = 0;                       // het obstakel is weg: opnieuw proberen
    b.relaties = b.relaties || {}; vast.relaties = vast.relaties || {};
    b.relaties[vast.bid] = Math.min(100, (b.relaties[vast.bid] || 0) + 4);
    vast.relaties[b.bid] = Math.min(100, (vast.relaties[b.bid] || 0) + 4);
    onthoud(vast, "hulp", "ik liep vast en " + b.naam + " wees me " + beter.kort);
    // Belief-attributie in woorden: ze benoemt wat de ánder gelooft, niet wat zíj weet.
    if (!b.gedachte && Math.random() < 0.5) {
      b.gedachte = vast.naam + " denkt dat " + (OBJECTEN.find(o => o.id === mis)?.kort || mis) + " helpt — maar dat werkt niet";
    }
    if (!geholpen) {
      events.push({ soort: "troost", naamA: b.naam, naamB: vast.naam,
        tekst: "🤝 <b>" + b.naam + "</b> ziet <b>" + vast.naam + "</b> vastlopen en wijst haar " + beter.kort });
      geholpen = true;
    }
  }
}

// ─── Botty aanmaken ───────────────────────────────────────────────────────────
const NAMEN = ["Pixel", "Nova", "Spark", "Byte", "Echo", "Flux", "Arc", "Volt", "Glow", "Iris", "Zap", "Core"];
const PALETTEN = [
  { naam: "smaragd",  accent: "#2ecc71", oogje: "#145a32", scherm: "#1e8449", schermRand: "#145a32", broek: "#117a65", broekRand: "#0e6655" },
  { naam: "saffier",  accent: "#3498db", oogje: "#1a5276", scherm: "#2471a3", schermRand: "#1a5276", broek: "#1f618d", broekRand: "#1a5276" },
  { naam: "robijn",   accent: "#e74c3c", oogje: "#78281f", scherm: "#cb4335", schermRand: "#78281f", broek: "#922b21", broekRand: "#78281f" },
  { naam: "amber",    accent: "#f39c12", oogje: "#784212", scherm: "#d68910", schermRand: "#784212", broek: "#9a7d0a", broekRand: "#784212" },
  { naam: "amethist", accent: "#9b59b6", oogje: "#4a235a", scherm: "#884ea0", schermRand: "#4a235a", broek: "#6c3483", broekRand: "#4a235a" },
  { naam: "koraal",   accent: "#e67e22", oogje: "#784212", scherm: "#ca6f1e", schermRand: "#784212", broek: "#935116", broekRand: "#784212" },
];
const MUTATIES = ["zonnepaneel", "wifi", "antenne2", "oog3", "quantum"];

function maakBotty(naam: string, palet: any, generatie = 1, extra: any = {}) {
  const genome = extra.genome ?? genoomGenereer(25);
  const G = exprGenoom(genome);
  const sekse = extra.sekse === "m" || extra.sekse === "v" ? extra.sekse : (Math.random() < 0.5 ? "m" : "v");
  const grootte = sekseGrootte(G.grootte, sekse);   // dimorfisme in de opgeslagen grootte
  const base = {
    naam, kleur: { ...palet }, paletNaam: palet.naam,
    energie: 70 + Math.random() * 20,
    data:    60 + Math.random() * 25,
    fit:     65 + Math.random() * 20,
    geluk:   60 + Math.random() * 25,
    datakwaliteit: 40 + Math.random() * 30,
    efficientie:   40 + Math.random() * 30,
    stemming: 40 + Math.random() * 25,
    stage: "born", geboren: Date.now(),
    generatie, ziek: false, immuniteit: 0, mutaties: [], bezigEi: false,
    genome,
    sekse, dimorf: true,
    grootte,
    genen: Array.isArray(extra.genen) ? extra.genen : [],   // §3.4: variabel-lang genoom
    bid: extra.bid ?? maakId(),
    brf: brVers(),   // v21: wat ze echt meemaakt, vanaf de geboorte
  };
  return { ...base, ...extra, genome, sekse, dimorf: true, grootte,
    genen: Array.isArray(extra.genen) ? extra.genen : [], bid: base.bid };
}

function maakKind(ouderA: any, ouderB: any, namen: string[]) {
  const bezet = new Set(namen);
  const kandidaten = NAMEN.filter(n => !bezet.has(n));
  const naam = kandidaten[Math.floor(Math.random() * kandidaten.length)] || "Kind";

  // Genoom kruisen + muteren — hart van de evolutie
  const kruis = genoomKruis(ouderA.genome, ouderB.genome);
  const mutatie = genoomMuteer(kruis.genoom);
  let kindGenoom = mutatie.genoom;
  // §3.4: extra genen erven (recombinatie + mutatie/duplicatie/deletie)
  const eg = erfGenen(ouderA, ouderB);
  const erfenis: any = { vanA: kruis.vanA, vanB: kruis.vanB, mutaties: mutatie.aantalMutaties,
    genDup: eg.dup, genNieuw: eg.nieuw, genDel: eg.del, genTotaal: eg.genen.length };

  // Laag B — Baldwin: geleerd uiterlijk van de ouders wordt licht in het kindgenoom
  // geassimileerd. Drijf = (gemiddelde ouder-gloed − basis); >0 duwt de uiterlijk-genen
  // op, <0 omlaag. Alleen de genen 12 (tint), 13 (grootte) en 14 (expressie) schuiven,
  // elk begrensd op 0..255. Gebeurt vóór kleur/grootte worden afgeleid, zodat het kind
  // meteen zijn geërfde-geleerde uiterlijk draagt én het aan zíjn kinderen doorgeeft.
  {
    const leerA = Math.max(0, Math.min(1, +ouderA.gloed || 0));
    const leerB = Math.max(0, Math.min(1, +ouderB.gloed || 0));
    const drijf = (leerA + leerB) / 2 - LEER_BASIS;
    if (drijf !== 0) {
      const kb = genoomBytes(kindGenoom);
      for (const i of [12, 13, 14]) {
        kb[i] = Math.max(0, Math.min(255, Math.round(kb[i] + drijf * LEER_ERF[i])));
      }
      kindGenoom = bytesNaarGenoom(kb);
    }
    erfenis.leerErf = +(((leerA + leerB) / 2)).toFixed(3);   // gemiddelde ouder-gloed (observatie)
    erfenis.leerDrijf = +drijf.toFixed(3);                   // richting/sterkte van de uiterlijk-assimilatie
  }

  const G = exprGenoom(kindGenoom);

  // Kleur: basis van één ouder, dan genoom-tint → kleuren driften over generaties
  const basisPalet = Math.random() < 0.5 ? ouderA.kleur : ouderB.kleur;
  const kleur = tintPalet({ ...basisPalet }, G.kleurTint);

  const dk  = klem(Math.max(ouderA.datakwaliteit ?? 50, ouderB.datakwaliteit ?? 50) + (Math.random() * 10 - 2));
  const ef  = klem(Math.max(ouderA.efficientie   ?? 50, ouderB.efficientie   ?? 50) + (Math.random() * 10 - 2));
  const gen = Math.max(ouderA.generatie ?? 1, ouderB.generatie ?? 1) + 1;

  // Mutaties: unie van ouders, elk met 60% kans doorgegeven + 12% kans op nieuwe
  const ouderMuts = [...new Set([...(ouderA.mutaties || []), ...(ouderB.mutaties || [])])];
  const mutaties  = ouderMuts.filter(() => Math.random() < 0.6);
  if (Math.random() < 0.12) {
    const nieuw = MUTATIES.filter(m => !mutaties.includes(m));
    if (nieuw.length) mutaties.push(nieuw[Math.floor(Math.random() * nieuw.length)]);
  }

  const kindStemming = klem(((ouderA.stemming ?? 50) + (ouderB.stemming ?? 50)) / 2 + (Math.random() * 20 - 10));

  // Erfelijke gewoontes: het kind erft het gemengde brein van beide ouders.
  const { brein, breinN } = erfBrein(ouderA, ouderB);

  // Erfelijke leer-versnelling (toekomst-lijn van Chroom): het kind erft de bonus
  // van de ouders, iets afgezwakt zodat hij over generaties vervaagt maar merkbaar
  // blijft. Kinderen van de toekomst-Botty leren dus sneller.
  const ouderBonus = ((ouderA.leerBonus ?? 1) + (ouderB.leerBonus ?? 1)) / 2;
  const leerBonus = +(1 + (ouderBonus - 1) * 0.9).toFixed(3);

  // v14: het kind erft deels de (maternale) immuniteit van zijn ouders; die dooft daarna
  // traag weg. Verworven weerstand zelf blijft niet-erfelijk — alleen deze startgift wel.
  const kindImmuun = BESMETTING_AAN
    ? +(((immuunVan(ouderA) + immuunVan(ouderB)) / 2) * IMMUUN_ERF_FACTOR).toFixed(3) : 0;
  erfenis.immuunErf = kindImmuun;

  return maakBotty(naam, { ...kleur, naam: kleur.naam || "mix" }, gen, {
    datakwaliteit: dk, efficientie: ef, mutaties,
    stemming: kindStemming,
    genome: kindGenoom,
    grootte: G.grootte,
    genen: eg.genen,
    erfenis,
    brein, breinN,
    ...(leerBonus > 1.01 ? { leerBonus } : {}),
    ...(kindImmuun > 0 ? { immuniteit: kindImmuun } : {}),
  });
}

function kiesNaam(namen: string[]): string {
  const bezet = new Set(namen);
  const vrij = NAMEN.filter(n => !bezet.has(n));
  return vrij[Math.floor(Math.random() * vrij.length)] || "Kind";
}

// ─── Unieke namen, bedacht door de ouders ────────────────────────────────────────
// Elke naam bestaat maar één keer, ooit: het register public.botty_namen bewaakt dat
// (claim_botty_naam pakt atomisch de eerste vrije kandidaat). Hoe de kandidaten
// ontstaan hangt af van de ouders:
//   - ZELFBEWUST (spiegeltest gehaald, zelfherkenning ≥ ZH_DREMPEL): de ouder kijkt om
//     zich heen en gebruikt haar eigen woorden voor de omgeving — eerst haar favoriete
//     plek, dan haar woord voor de partner, dan andere objecten. Heeft ze nog geen
//     woord voor haar favoriete plek, dan munt ze er ter plekke één.
//   - NIET ZELFBEWUST: geen bewuste keuze — het kind erft alleen klanken van de
//     oudernamen (begin van de een + eind van de ander).
// Bezet? Dan denken de ouders verder: andere woordcombinaties, varianten (klankdrift),
// en als laatste een vers gemunt woord. Woorden die de klas aanleert ("mens:…") tellen
// bewust níet mee: die komen van mensen en kunnen ongepast zijn.
const NAAM_MIN = 3, NAAM_MAX = 9;
const NAAM_VERBODEN = ["kut", "lul", "hoer", "slet", "kak", "poep", "pis", "fuck", "shit", "cunt", "dick", "cock",
  "sex", "seks", "porn", "nazi", "hitler", "neger", "nigg", "homo", "fag", "rape", "anus", "tit", "bitch", "kanker", "tering", "tyf", "dood", "kill"];
function naamVorm(w: string): string | null {
  let t = String(w || "").toLowerCase().replace(/[^a-z]/g, "");
  if (t.length < 2) return null;
  while (t.length < NAAM_MIN) t += taalSyl();
  if (t.length > NAAM_MAX) t = t.slice(0, NAAM_MAX);
  if (NAAM_VERBODEN.some(v => t.includes(v))) return null;
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function zelfbewust(b: any): boolean { return !!b && zelfherkenningVan(b) >= ZH_DREMPEL; }
const KLINKER = /[aeiouy]/;
function naamBegin(n: string): string { const m = String(n).toLowerCase().match(/^[^aeiouy]*[aeiouy]+/); return m ? m[0] : String(n).toLowerCase().slice(0, 2); }
function naamEind(n: string): string { const m = String(n).toLowerCase().match(/[^aeiouy]*[aeiouy]+[^aeiouy]*$/); return m ? m[0] : String(n).toLowerCase().slice(-2); }
type NaamDeel = { woord: string; label: string; van: string; soort: "omgeving" | "partner" | "klank" | "nieuw"; obj?: string };
// De omgevingswoorden van één (zelfbewuste) ouder, belangrijkste eerst.
function omgevingsWoorden(b: any, partner: any): NaamDeel[] {
  b.lexicon = b.lexicon || {};
  const uit: NaamDeel[] = [];
  const fav = b.voorkeurObj || voorkeurObject(b);
  if (fav && !b.lexicon[fav]) b.lexicon[fav] = muntWoord();   // munt ter plekke een woord voor haar lievelingsplek
  if (fav) uit.push({ woord: b.lexicon[fav], label: CONCEPT_LABEL[fav] || fav, van: b.naam, soort: "omgeving", obj: fav });
  if (partner?.bid && b.lexicon["nm:" + partner.bid]) uit.push({ woord: b.lexicon["nm:" + partner.bid], label: partner.naam, van: b.naam, soort: "partner" });
  const rest = Object.keys(b.lexicon).filter(k => k !== fav && CONCEPT_LABEL[k]);
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  for (const k of rest) uit.push({ woord: b.lexicon[k], label: CONCEPT_LABEL[k], van: b.naam, soort: "omgeving", obj: k });
  return uit.filter(d => /^[a-z]{2,}$/.test(String(d.woord || "").toLowerCase().replace(/[^a-z]/g, "")));
}
function klankDeel(b: any, deel: "begin" | "eind"): NaamDeel {
  return { woord: deel === "begin" ? naamBegin(b.naam) : naamEind(b.naam), label: b.naam, van: b.naam, soort: "klank" };
}
type NaamKandidaat = { naam: string; delen: NaamDeel[]; bron: string };
// Geordende kandidaten: de eerste vrije wint.
function naamKandidaten(a: any, b: any): NaamKandidaat[] {
  const uit: NaamKandidaat[] = [];
  const zien = new Set<string>();
  const voeg = (delen: NaamDeel[], bron: string) => {
    const n = naamVorm(delen.map(d => d.woord).join(""));
    if (n && !zien.has(n)) { zien.add(n); uit.push({ naam: n, delen, bron }); }
  };
  const bwA = zelfbewust(a), bwB = zelfbewust(b);
  const wa = bwA ? omgevingsWoorden(a, b).slice(0, 4) : [];
  const wb = bwB ? omgevingsWoorden(b, a).slice(0, 4) : [];
  if (bwA && bwB) {
    for (let i = 0; i < wa.length; i++) for (let j = 0; j < wb.length; j++) { voeg([wa[i], wb[j]], "samen"); voeg([wb[j], wa[i]], "samen"); }
  } else if (bwA || bwB) {
    const [w, ander] = bwA ? [wa, b] : [wb, a];
    for (const d of w) { voeg([d, klankDeel(ander, "eind")], "een"); voeg([klankDeel(ander, "begin"), d], "een"); }
    for (const d of w) voeg([d], "een");
  }
  voeg([klankDeel(a, "begin"), klankDeel(b, "eind")], "erfenis");
  voeg([klankDeel(b, "begin"), klankDeel(a, "eind")], "erfenis");
  // verder denken: klankdrift op de beste ideeën
  const basis = uit.slice(0, 6);
  for (const k of basis) for (let r = 0; r < 2; r++) {
    const n = naamVorm(muteerWoord(k.naam.toLowerCase()));
    if (n && !zien.has(n)) { zien.add(n); uit.push({ naam: n, delen: k.delen, bron: k.bron + "-variant" }); }
  }
  for (let r = 0; r < 8; r++) voeg([{ woord: muntWoord() + taalSyl() + (Math.random() < 0.5 ? taalSyl() : ""), label: "", van: "", soort: "nieuw" }], "nieuw");
  return uit;
}
function naamUitleg(k: NaamKandidaat, a: any, b: any): string {
  const ouders = a && b ? a.naam + " en " + b.naam : "";
  const delen = k.delen.filter(d => d.soort !== "nieuw");
  const stuk = (d: NaamDeel) => d.soort === "klank" ? "‘" + d.woord + "’ uit de naam " + d.label
    : d.soort === "partner" ? "‘" + d.woord + "’ (het woord van " + d.van + " voor " + d.label + ")"
    : "‘" + d.woord + "’ (het woord van " + d.van + " voor " + d.label + ")";
  const variant = /variant/.test(k.bron) ? " — een variant, want het origineel bestond al" : "";
  if (k.bron.startsWith("samen")) return ouders + " kijken om zich heen en bedenken samen een naam: " + delen.map(stuk).join(" + ") + variant;
  if (k.bron.startsWith("een")) {
    const denker = delen.find(d => d.soort !== "klank")?.van || "";
    return denker + " kijkt om zich heen en kiest de naam: " + delen.map(stuk).join(" + ") + variant;
  }
  if (k.bron.startsWith("erfenis")) return "Nog niet zelfbewust — het kind erft klanken van " + ouders + ": " + delen.map(stuk).join(" + ") + variant;
  return a && b ? "Elke bedachte naam bestond al — " + ouders + " verzinnen een gloednieuw woord" : "Een verse mutant met een gloednieuwe naam";
}
// Claimt de eerste vrije kandidaat in het register en zet naam + herkomst op het kind.
async function benoem(kind: any, a: any, b: any, levendeNamen: string[]): Promise<void> {
  const bezet = new Set(levendeNamen.map(n => String(n).toLowerCase()));
  const kand = (a && b ? naamKandidaten(a, b) : naamKandidaten({ naam: muntWoord() + taalSyl() }, { naam: muntWoord() + taalSyl() }))
    .filter(k => !bezet.has(k.naam.toLowerCase()));
  if (!a || !b) for (const k of kand) { k.bron = "nieuw"; k.delen = []; }
  let gekozen: string | null = null;
  try {
    const { data, error } = await supabase.rpc("claim_botty_naam", {
      p_kandidaten: kand.map(k => k.naam), p_bid: kind.bid ?? null,
      p_ouders: a && b ? [a.naam, b.naam] : [],
    });
    if (!error && typeof data === "string") gekozen = data;
  } catch (_) { /* register onbereikbaar → hieronder een vangnet */ }
  let k = kand.find(x => x.naam === gekozen) || null;
  if (!k) {   // vangnet: nooit de sim breken — vers woord, niet in het register
    const n = naamVorm(muntWoord() + taalSyl() + taalSyl()) || ("Bot" + Math.floor(Math.random() * 1000));
    k = { naam: n.charAt(0).toUpperCase() + n.slice(1), delen: [], bron: "nieuw" };
  }
  kind.naam = k.naam;
  kind.naamHerkomst = {
    bron: k.bron.replace(/-variant$/, ""), variant: /variant/.test(k.bron),
    // wie bewust meedacht (omgevings- of partnerwoord); bij erfenis is dat niemand
    door: [...new Set(k.delen.filter(d => d.soort === "omgeving" || d.soort === "partner").map(d => d.van))],
    delen: k.delen.filter(d => d.soort !== "nieuw").map(d => ({ woord: d.woord, label: d.label, van: d.van, soort: d.soort, ...(d.obj ? { obj: d.obj } : {}) })),
    uitleg: naamUitleg(k, a, b),
  };
}

// Genetische afstand tussen twee genomen (Manhattan over 16 genen, 0..4080).
function genoomAfstand(a: string | undefined, b: string | undefined): number {
  const x = genoomBytes(a), y = genoomBytes(b);
  let d = 0;
  for (let i = 0; i < GENOOM_LEN; i++) d += Math.abs(x[i] - y[i]);
  return d;
}

// Gemiddelde paarsgewijze genetische afstand in de populatie = diversiteit.
function popDiversiteit(bs: any[]): number {
  if (!bs || bs.length < 2) return 9999;
  let s = 0, c = 0;
  for (let i = 0; i < bs.length; i++)
    for (let j = i + 1; j < bs.length; j++) { s += genoomAfstand(bs[i].genome, bs[j].genome); c++; }
  return c ? s / c : 9999;
}

// Verse mutant ("immigrant") — nieuw bloed bij dreigende inteelt.
function maakImmigrant(namen: string[], gen: number) {
  const palet = PALETTEN[Math.floor(Math.random() * PALETTEN.length)];
  return maakBotty(kiesNaam(namen), palet, gen, {
    genome: genoomGenereer(70),   // hoge variantie = fris DNA
    erfenis: { vanA: 0, vanB: 0, mutaties: 0 },
    immigrant: true,
  });
}

function maakNieuweHive() {
  const bottys = [];
  for (let i = 0; i < 9; i++) {
    bottys.push(maakBotty(NAMEN[i], PALETTEN[i % PALETTEN.length]));
  }
  return { id: "main", bottys, first_opened: Date.now(), acties: 0, last_updated_at: Date.now() };
}

// ─── Broadcast ────────────────────────────────────────────────────────────────
// LET OP: de REST-broadcast-API verwacht de KALE kanaalnaam ("hive-live"), niet de
// "realtime:"-geprefixte interne topic. Met prefix antwoordt de API wél 202 maar
// bereikt het bericht geen enkele abonnee.
async function broadcast(payload: object) {
  try {
    await fetch(`${SUPABASE_URL}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "apikey": SUPABASE_KEY, "Authorization": `Bearer ${SUPABASE_KEY}` },
      body: JSON.stringify({ messages: [{ topic: "hive-events", event: "actie", payload }] }),
    });
  } catch (_) { /* best-effort */ }
}

// Zware leer-/geheugenvelden: alleen het construct-breinpaneel gebruikt deze, en
// dan nog enkel voor de geselecteerde Botty. Ze vormen ~80% van elke rij, dus we
// laten ze wég uit de live-broadcast en laten de client ze on-demand ophalen.
const ZWARE_VELDEN = ["ow", "brein", "breinN", "instinct", "lexicon", "herinneringen", "relaties", "chem", "erfenis", "zelfzorgGeleerd", "groei", "leerfoutSnel", "leerfoutTraag", "tom", "episodes", "competentie", "brf"];
function slankeBottys(bottys: any[]): any[] {
  return bottys.map((b) => { const s: any = { ...b }; for (const k of ZWARE_VELDEN) delete s[k]; return s; });
}
// Live-sync: i.p.v. postgres_changes (dat élke keer de vólle rij naar iedere kijker
// duwt) sturen we per tick een slank snapshot via broadcast. ~75-80% minder egress.
async function broadcastState(bottys: any[], eieren: any[], acties: number, firstOpened: number, lastKweek: any, egress?: any) {
  const payload = { bottys: slankeBottys(bottys), eieren, acties, first_opened: firstOpened, last_kweek: lastKweek, egress, storing: STORING };
  try {
    await fetch(`${SUPABASE_URL}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "apikey": SUPABASE_KEY, "Authorization": `Bearer ${SUPABASE_KEY}` },
      body: JSON.stringify({ messages: [{ topic: "hive-live", event: "state", payload }] }),
    });
  } catch (_) { /* best-effort */ }
}

// ─── Hoofdlus ─────────────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  // CORS-preflight (OPTIONS) meteen beantwoorden — anders faalt elke POST met headers.
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let tickToken: string | null = null;
  try {
  if (req.method !== "POST") {
    return new Response("method not allowed", { status: 405, headers: { ...CORS, Allow: "POST, OPTIONS" } });
  }
  // Valideer vóór databasewerk. Een onbekende actie mag de tick niet omzeilen.
  const reader = req.body?.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 4096) {
          await reader.cancel();
          return new Response("payload too large", { status: 413, headers: CORS });
        }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
  }
  const payload = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) { payload.set(chunk, offset); offset += chunk.byteLength; }
  const body = new TextDecoder().decode(payload);
  let vraag: any = null;
  if (body.trim()) {
    try { vraag = JSON.parse(body); }
    catch (_) { return new Response("invalid JSON", { status: 400, headers: CORS }); }
    if (!vraag || typeof vraag !== "object" || Array.isArray(vraag)) {
      return new Response("invalid request", { status: 400, headers: CORS });
    }
    if (vraag.actie !== undefined) {
      const acties = ["aai", "voer", "medicijn", "tik", "noem", "woord", "broed", "antibiotica", "nieuwe_botty"];
      if (!acties.includes(vraag.actie)
        || (["aai", "voer", "medicijn", "tik", "noem"].includes(vraag.actie)
          && (typeof vraag.bot !== "string" || vraag.bot.length > 200))
        || (["noem", "woord"].includes(vraag.actie)
          && (typeof vraag.woord !== "string" || !vraag.woord.trim() || vraag.woord.length > 200))
        || (vraag.actie === "broed" && (typeof vraag.ei !== "string" || vraag.ei.length > 200))
        || (vraag.actie === "nieuwe_botty" && vraag.aantal !== undefined
          && (typeof vraag.aantal !== "number" || !isFinite(vraag.aantal)))) {
        return new Response("invalid action", { status: 400, headers: CORS });
      }
    }
  }

  // Admission + cooldown are atomic across all isolates; reject before loading state.
  const interaction = !!(vraag && vraag.actie);
  const token = crypto.randomUUID();
  if (!await acquireTick(supabase, interaction, token)) {
    return new Response(JSON.stringify({ ok: true, skipped: true, interactie: interaction ? { ok: false, reden: "rustig" } : null }),
      { headers: { ...CORS, "Content-Type": "application/json", "Retry-After": interaction ? "1" : "5" } });
  }
  tickToken = token;
  const births: any[] = [];
  const deaths: any[] = [];

  // Lees alleen de kolommen die de tick echt gebruikt (i.p.v. select *).
  const { data: row, error } = await supabase.from("hive_state")
    .select("bottys,eieren,acties,first_opened,ia_bucket,last_updated_at").eq("id", "main").single();
  // KRITIEK — onderscheid "de rij bestaat écht niet" van "de leesactie mislukte".
  // Voorheen gold ELKE fout als 'rij bestaat niet', waarna maakNieuweHive() negen
  // verse Botty's maakte die de bestaande hive vervolgens OVERSCHREVEN. Eén tijdelijke
  // leesfout (timeout, verbroken verbinding, PostgREST-hik) wiste zo de hele populatie
  // met alles wat ze ooit geleerd had — en zonder grafschrift, want de oude Botty's
  // werden nooit als dood verwerkt. Alleen PGRST116 ("geen rij gevonden") rechtvaardigt
  // een nieuwe hive; elke andere fout breekt de tick af, zodat de volgende het opnieuw
  // probeert. Liever een tick overslaan dan een populatie verliezen.
  const geenRij = (!!error && (error as any).code === "PGRST116") || (!error && !row);
  if (error && !geenRij) {
    console.error("hive_state onleesbaar, tick overgeslagen (hive NIET overschreven):", error);
    return new Response(JSON.stringify({ ok: false, skipped: true, reden: "hive_state onleesbaar" }),
      { status: 503, headers: { ...CORS, "Content-Type": "application/json" } });
  }
  const rijBestond = !geenRij;
  let state = rijBestond ? row : maakNieuweHive();
  let bottys: any[] = state.bottys || [];
  const eieren: any[] = Array.isArray(state.eieren) ? state.eieren : [];

  // Backfill: bestaande Bottys zonder genoom krijgen een baseline (gedrag ongewijzigd)
  const baseline = bytesNaarGenoom(new Uint8Array(GENOOM_LEN).fill(128));
  bottys.forEach(b => {
    if (!b.genome || typeof b.genome !== "string") b.genome = baseline;
    if (typeof b.grootte !== "number") b.grootte = exprVan(b).grootte;
    if (!b.bid) b.bid = maakId();   // stabiele identiteit voor de stamboom
    if (b.sekse !== "m" && b.sekse !== "v") b.sekse = hashSekse(b.bid);   // §3.4: geslacht
    if (!Array.isArray(b.genen)) b.genen = [];   // §3.4: variabel-lang genoom (extra genen)
    b.temperament = temperament(b);   // persoonlijkheid (nature) — voor sim + client
    b.voorkeurObj = voorkeurObject(b);   // favoriet object (voorkeur)
    b.gloed = +gloedVan(b).toFixed(3);   // leer-/consolidatie-aura (licht veld → reist mee)
    if (!b.dimorf) { b.grootte = sekseGrootte(exprVan(b).grootte, b.sekse); b.dimorf = true; }   // dimorfisme één keer toepassen
    if (typeof b.iq !== "number") b.iq = 100;   // IQ-spel: iedereen start op 100
    if (typeof b.levenskracht !== "number") b.levenskracht = 100;   // sterfelijkheid
    if (!b.groei) b.groei = { piekIQ: b.iq ?? 100, kinderen: 0 };   // levenslange groei-teller
    plekVan(b);   // De Construct: geef elke Botty een startpositie in de arena
  });

  const nu = Date.now();
  NACHT = isNacht(nu);   // dag/nacht op Nederlandse kloktijd
  // v19: overleven-tellers laden; slapers verzamelen rust (ze verouderen trager)
  for (const k of Object.keys(OV_STAT)) delete OV_STAT[k];
  Object.assign(OV_STAT, ((state as any)?.ia_bucket?.overleven?.stat) || {});
  for (const k of Object.keys(ZZ_STAT)) delete ZZ_STAT[k];
  Object.assign(ZZ_STAT, ((state as any)?.ia_bucket?.zelfzorg?.stat) || {});
  // v21: de brieven in de boom en wat elke Botty echt meemaakte
  for (const k of Object.keys(BR_STAT)) delete BR_STAT[k];
  Object.assign(BR_STAT, ((state as any)?.ia_bucket?.brieven?.stat) || {});
  BRIEVEN = structuredClone(((state as any)?.ia_bucket?.brieven?.lijst) || []);
  brBijhouden(bottys, nu);
  if (overlevenAan()) for (const b of bottys) {
    const dt = Math.max(0, Math.min(nu - (b.rustT ?? nu), 3_600_000));
    if (NACHT && slaapt(b)) b.rustMs = Math.round((b.rustMs || 0) + dt * (1 - 1 / SLAAP_VERTRAGING));
    b.rustT = nu;
  }
  const gemist = Math.min(Math.floor((nu - (state.last_updated_at || nu)) / INTERVAL), MAX_CATCHUP_TICKS);
  const cutoff = new Date(nu - 30000).toISOString();
  const { count: bezoekersCount } = await supabase
    .from("bezoeker_pings").select("*", { count: "exact", head: true }).gte("ts", cutoff);
  const bezoekers = bezoekersCount ?? 0;
  // Opruimen van oude pings is niet elke browser-tick nodig. Bij een drukke
  // tab is gemist klein (1–3); de cron (1×/min) en eerste loads geven een grote
  // gemist → daar ruimen we op. Scheelt ~40× minder DELETE's per minuut.
  // Retention joins state/history in the fenced commit transaction.
  const cleanup = gemist >= 20;

  let acties: number = state.acties ?? 0;
  // A1: oplopende globale tick-teller voor de halfwaardetijd-maskers. Opgeslagen in
  // ia_bucket.tick (jsonb, geen migratie); loopt ook in de catch-up-lus door.
  const vorigeTick = Number((state as any)?.ia_bucket?.tick);
  // v17: de gedeelde kennis en de huidige storing reizen mee in ia_bucket (jsonb, geen migratie)
  HIVENET = { ...(((state as any)?.ia_bucket?.hivenet) || {}) };
  OW_STAT = { ...OW_STAT, ...(((state as any)?.ia_bucket?.onderwater?.stat) || {}) };
  STORING = ((state as any)?.ia_bucket?.storing && (state as any).ia_bucket.storing.tot > nu) ? (state as any).ia_bucket.storing : null;
  let tickTeller: number = Number.isFinite(vorigeTick) ? vorigeTick : 0;
  const events: object[] = [];
  let lastKweek: any = null;
  { // v17: een afgelopen storing melden
    const oud = (state as any)?.ia_bucket?.storing;
    if (oud && oud.tot <= nu) { const o = OBJECTEN.find((x: any) => x.id === oud.obj);
      if (o) events.push({ soort: "storing-voorbij", obj: o.id, label: "✅", kleur: "#7fffb0", tekst: "✅ " + o.kort.charAt(0).toUpperCase() + o.kort.slice(1) + " werkt weer" }); }
  }

  // Catch-up ticks
  for (let t = 0; t < gemist - 1; t++) {
    // v20: lopen in echte tijd — ook als niemand kijkt komt een Botty vooruit
    if (zelfzorgAan()) { ZZ_STAP_F = ZZ_INHAAL_STAP; try { beweeg(bottys); } catch (_) { /* niet kritisch */ } ZZ_STAP_F = 1; }
    // Zelfregulatie loopt door: wie bij zijn object staat, blijft rustig laden.
    try { zelfzorgRonde(bottys, null); } catch (_) { /* niet kritisch */ }
    if (brievenAan()) { try { brievenRonde(bottys, null); } catch (_) { /* niet kritisch */ } }
    try { smetRonde(bottys); } catch (_) { /* niet kritisch */ }
    try { spiegelRonde(bottys, null); } catch (_) { /* niet kritisch */ }
    tickTeller++;
    try { bottys.forEach(b => { if (!b.bezigEi) biochemie(b, bottys, tickTeller); }); } catch (_) { /* chemie mag de tick nooit breken */ }
    if (!NACHT && aiZorg()) kiesDoelen(bottys, zorgPerTick(bottys)).forEach(b => { zorgGemeten(b); acties++; });   // 's nachts rust ook de AI-verzorger
    if (t % Math.round(VERVAL_INTERVAL / INTERVAL) === 0) {
      bottys.forEach(b => { if (!b.bezigEi) vervalEen(b); });
    }
    bottys.forEach(b => {
      const s = huidigeStage(b); if (s !== b.stage) b.stage = s;
      updateStemming(b, bezoekers);
      updateLevenskracht(b);
      updateGroei(b);
    });
  }

  if (gemist >= 1) {
    // v17 fase 0 — een wereld die verandert: af en toe valt één object even uit
    // (gemiddeld ~1,5× per uur, 10–20 min), nooit de enige bron van een behoefte.
    if (STORINGEN && !STORING && Math.random() < 1 - Math.exp(-gemist / 2400)) {
      const kandidaten = OBJECTEN.filter((o: any) => o.stat && OBJECTEN.filter((x: any) => x.stat === o.stat).length >= 2);
      const o = kandidaten[Math.floor(Math.random() * kandidaten.length)];
      if (o) {
        STORING = { obj: o.id, tot: nu + (10 + Math.random() * 10) * 60000 };
        events.push({ soort: "storing", obj: o.id, label: "🔧", kleur: "#ff9db0", tekst: "🔧 " + o.kort.charAt(0).toUpperCase() + o.kort.slice(1) + " is even stuk" });
      }
    }
    // Actieve tick — eerst vormt elke Botty zijn eigen doel (Laag 3), zodat de
    // zorg/keuzes hieronder ernaar kunnen luisteren.
    bottys.forEach(b => { if (!b.bezigEi) kiesDoel(b, { anderen: bottys }); });
    await laadWiki(supabase);   // v17 fase 4: encyclopedie (cache, hooguit eens per 10 min)

    if (brievenAan()) { try { brievenOnderhoud(bottys, nu, events); } catch (_) { /* een brief mag de tick nooit breken */ } }

    // De Construct: ruimtelijke beweging + sociale ronde (Laag 4). Best-effort:
    // mag de tick nooit breken.
    try {
      beweeg(bottys);
      zelfzorgRonde(bottys, events);
      if (brievenAan()) brievenRonde(bottys, events);   // v21: de brieven in de boom
      raadpleegRonde(bottys, events);     // v17: Hivenet raadplegen bij het prikbord
      smetRonde(bottys);
      spiegelRonde(bottys, events);
      merkBijAnderRonde(bottys, events);
      socialeRonde(bottys, events);
      besmettingRonde(bottys, events);     // v14: overdracht + natuurlijk herstel + immuniteit
      tickTeller++;
      bottys.forEach(b => { if (!b.bezigEi) biochemie(b, bottys, tickTeller); });
    } catch (_) { /* beweging/zelfzorg/sociaal/chemie is niet kritisch voor de hive */ }

    const doelen = (NACHT || !aiZorg()) ? [] : kiesDoelen(bottys, zorgPerTick(bottys));   // 's nachts rust ook de AI-verzorger
    doelen.forEach((b, i) => {
      if (b.bezigEi) return;
      acties++;
      const d = zorgGemeten(b);
      if (i === 0) events.push({ soort: "zorg", naam: b.naam, ...d });
      else         events.push({ soort: "zorg", naam: b.naam, label: d.label, kleur: d.kleur, animeer: d.animeer });
    });

    // DUBBEL VERVAL VERWIJDERD: de catch-up-lus hierboven past verval al toe voor de
    // hele verstreken tijd (elke 2 sim-tikken). Deze burst deed dat er nóg eens
    // bovenop, waardoor verval ~2x zo vaak draaide als bedoeld — de hive kon nooit
    // uit de min komen en overF bleef 0, dus geen spel/nieuwsgierigheid/spiegel.
    bottys.forEach(b => {
      const s = huidigeStage(b); if (s !== b.stage) b.stage = s;
      updateStemming(b, bezoekers);
      updateLevenskracht(b);
      updateGroei(b);
      // ☀️ Draadloos zonneladen: overdag laadt een rustig-dwalende (bovengrondse)
      // Botty langzaam energie op. Vlag reist mee in het broadcast-snapshot.
      b.zonladen = !NACHT && !!b.doel && b.doel.soort === "dwalen" && !slaapt(b);
      if (b.zonladen) b.energie = klem(b.energie + ZON_LAAD * Math.min(gemist, 10));
    });

    // (Priem-/IQ-vind-ronde verwijderd — het priemgetallen-onderzoek is uit productie gehaald.)

    // Kennisuitwisseling
    if (Math.random() < 0.125 && bottys.length >= 2) {
      const vrij = bottys.filter(x => !x.bezigEi);
      let a: any, b: any;
      // Agency: een gezelschap-zoeker krijgt zijn wens — ontmoet wie hij wilde zien.
      const zoekers = vrij.filter(x => x.doel && x.doel.soort === "gezelschap");
      if (zoekers.length && Math.random() < 0.6) {
        a = kies(zoekers);
        b = vrij.find(x => x.naam === a.doel.naar) || kies(vrij.filter(x => x !== a));
      } else {
        a = kies(vrij); b = kies(vrij.filter(x => x !== a));
      }
      if (a && b && a !== b && !a.bezigEi && !b.bezigEi) {
        a.geluk = klem(a.geluk + 12); b.geluk = klem(b.geluk + 12);
        a.stemming = klem((a.stemming ?? 50) + 8);
        b.stemming = klem((b.stemming ?? 50) + 8);
        const leraar   = a.data >= b.data ? a : b;
        const leerling = leraar === a ? b : a;
        const bonus = 10 + (heeft(leerling, "wifi") || heeft(leerling, "antenne2") ? 6 : 0);
        leerling.data = klem(leerling.data + bonus);
        events.push({ soort: "bezoek", naamA: a.naam, naamB: b.naam,
          tekst: "🔗 <b>" + a.naam + "</b> en <b>" + b.naam + "</b> wisselen kennis uit" });
      }
    }

    // Stamlijn-vangnet (géén immigranten): dreigt de hive uit te doven door louter
    // ouderdom — te weinig vruchtbare volwassenen terwijl er nog ouderen zijn — dan
    // neemt de fitste oudere de fakkel wéér op. Een bestáánde Botty krijgt nieuwe
    // kracht, zodat de stamboom en de stamouders intact blijven (geen vreemd DNA).
    if (!overlevenAan() && bottys.filter(rijp).length < 2) {
      const held = bottys.filter((b: any) => { const s = huidigeStage(b); return !b.bezigEi && (s === "elder" || s === "sage"); })
        .sort((a: any, c: any) => ((c.datakwaliteit ?? 0) + (c.efficientie ?? 0)) - ((a.datakwaliteit ?? 0) + (a.efficientie ?? 0)))[0];
      if (held) {
        held.geboren = nu - Math.round(1200 * exprVan(held).agingSpeed * 1000);   // terug naar krachtige volwassenheid
        held.stage = "adult";
        held.datakwaliteit = Math.max(held.datakwaliteit ?? 0, 55);
        held.efficientie   = Math.max(held.efficientie ?? 0, 55);
        held.stemming = Math.max(held.stemming ?? 0, 80);
        held.chem = held.chem || {};
        held.chem.stress = Math.min(held.chem.stress ?? 0, 12);
        held.chem.endorfine = Math.max(held.chem.endorfine ?? 0, 35);
        onthoud(held, "fakkel", "de hive dreigde uit te doven — ik nam de fakkel weer op");
        events.push({ soort: "fakkel", naam: held.naam,
          tekst: "🕯️ <b>" + held.naam + "</b> neemt de fakkel weer op — de stamlijn gaat door" });
      }
    }

    // Voortplanting — genomen kruisen hier. Geboortekans stijgt als de populatie
    // krimpt (door sterfte), zodat de hive zichzelf naar het streefgetal herstelt.
    const popLevend = bottys.filter((b: any) => !b.bezigEi).length;
    const kweekKans = popLevend <= 5 ? 0.16 : popLevend < DOEL_POP ? 0.09 : popLevend < MAX_POP ? 0.05 : 0.025;

    // v19 hulp van buiten: een kleine hive, of een hive zonder vruchtbaar paar (en zonder
    // opgroeiende jongen), trekt zwervers aan. Hoe kleiner, hoe vaker (rescue effect).
    if (overlevenAan()) {
      const nRijp = bottys.filter(rijp).length;
      const groeitOp = bottys.some((b: any) => { const st = huidigeStage(b); return !b.bezigEi && st !== "elder" && st !== "sage"; });
      let wachtMin = popLevend <= 2 ? 2 : popLevend === 3 ? 8 : popLevend === 4 ? 20 : popLevend === 5 ? 45 : 0;
      if (nRijp < 2 && !groeitOp && popLevend < DOEL_POP) wachtMin = wachtMin ? Math.min(wachtMin, 15) : 15;
      if (wachtMin && bottys.length < MAX_POP && Math.random() < (RITME_VLAG ? 1 - Math.exp(-gemist / (wachtMin * 60)) : 1 / (wachtMin * 60))) {
        const gen = Math.max(1, ...bottys.map((b: any) => b.generatie ?? 1));
        const z = maakImmigrant(bottys.map((b: any) => b.naam), gen);
        await benoem(z, null, null, [...bottys.map((b: any) => b.naam), ...eieren.map((e: any) => e.kind?.naam).filter(Boolean)]);
        z.geboren = nu - Math.round(ZWERVER_LEEFTIJD * exprVan(z).agingSpeed * 1000);
        z.stage = "adult"; z.zwerver = true; z.rustT = nu; z.brf = brVers(nu);
        z.datakwaliteit = Math.max(z.datakwaliteit ?? 0, 45); z.efficientie = Math.max(z.efficientie ?? 0, 45);
        z.pos = { x: 930, y: 390 };   // komt binnen door de open deur naar het bos
        onthoud(z, "aankomst", "ik kwam uit het bos door de open deur en vond hier een thuis");
        try {
          births.push({
            kind_id: z.bid, kind_naam: z.naam, generatie: z.generatie,
            oudera_id: null, oudera_naam: null, ouderb_id: null, ouderb_naam: null,
            genome: z.genome, grootte: z.grootte, van_a: 0, van_b: 0, mutaties: 0,
            verwantschap: 0, immigrant: true, naam_herkomst: z.naamHerkomst ?? null,
          });
        } catch (_) { /* stamboom is niet kritisch */ }
        bottys.push(z);
        ovTel("zwerver");
        events.push({ soort: "zwerver", naamKind: z.naam, generatie: z.generatie, genome: z.genome, grootte: z.grootte, immigrant: true,
          tekst: "🚪 <b>" + z.naam + "</b> komt uit het bos door de open deur binnen" + (NACHT ? " en kruipt bij de slapers" : "") + " — een zwerver zoekt een thuis" });
      }
    }

    // 's nachts wordt er niet gekweekt — behalve (v19) in het avondnest: het ei komt pas bij zonsopgang uit
    const nestNacht = NACHT && overlevenAan();
    const kweekP = kweekKans * (nestNacht ? NACHT_NEST_FACTOR : 1);
    if ((!NACHT || nestNacht) && Math.random() < (RITME_VLAG ? 1 - Math.pow(1 - kweekP, gemist / KWEEK_IJK) : kweekP)) {
      const kandidaten = bottys.filter(rijp);
      if (kandidaten.length >= 2) {
        // Slimme partnerkeuze: kies het paar dat fit, genetisch divers én slim is.
        // Score = fitness + gewicht × genetische afstand + gewicht × gezamenlijk IQ.
        let beste: any = null;
        for (let i = 0; i < kandidaten.length; i++)
          for (let j = i + 1; j < kandidaten.length; j++) {
            const a = kandidaten[i], b2 = kandidaten[j];
            const wil = (a.doel?.soort === "voortplanting" ? 1 : 0) + (b2.doel?.soort === "voortplanting" ? 1 : 0);
            const score = geneScore(a) + geneScore(b2)
              + PARTNER_DIVERSITEIT_GEWICHT * genoomAfstand(a.genome, b2.genome)
              + PARTNER_IQ_GEWICHT * ((a.iq ?? 100) + (b2.iq ?? 100))
              + PARTNER_WIL_GEWICHT * wil
              + PARTNER_SEKSE_GEWICHT * (a.sekse && b2.sekse && a.sekse !== b2.sekse ? 1 : 0)   // ♂×♀ voorkeur
              - PARTNER_STRESS_GEWICHT * (stressVan(a) + stressVan(b2));   // stress verlaagt fertiliteit
            if (!beste || score > beste.score) beste = { a, b: b2, score };
          }
        const ouderA = geneScore(beste.a) <= geneScore(beste.b) ? beste.a : beste.b;
        const ouderB = ouderA === beste.a ? beste.b : beste.a;
        const idx = bottys.indexOf(ouderA);   // alleen gebruikt als een immigrant plaats inneemt
        const popDiv = popDiversiteit(bottys);

        let kind: any, verwantschap = 0, inteeltStraf = 0, immigrant = false;

        if (popDiv < DIVERSITEIT_DREMPEL) {
          // Diversiteits-alarm: vers bloed i.p.v. nóg een inteelt-kind
          const gen = Math.max(ouderA.generatie ?? 1, ouderB.generatie ?? 1) + 1;
          kind = maakImmigrant(bottys.map((b: any) => b.naam), gen);
          await benoem(kind, null, null, bottys.map((b: any) => b.naam));
          immigrant = true;
          onthoud(kind, "aankomst", "ik arriveerde als verse mutant");
          events.push({ soort: "immigrant", naamKind: kind.naam,
            tekst: "🌱 <b>" + kind.naam + "</b> arriveert als verse mutant — de genenpoel werd te eenvormig (diversiteit " + Math.round(popDiv) + ")" });
        } else if (eieren.length < (nestNacht ? MAX_EIEREN + 1 : MAX_EIEREN)) {
          kind = maakKind(ouderA, ouderB, bottys.map((b: any) => b.naam));
          if (zelfzorgAan()) kind.levensAanleg = Math.round((levensAanleg(ouderA) + levensAanleg(ouderB)) / 2 + gauss() * ZZ_AANLEG_MUT);
          await benoem(kind, ouderA, ouderB, [...bottys.map((b: any) => b.naam), ...eieren.map((e: any) => e.kind?.naam).filter(Boolean)]);
          // Inteelt-depressie: hoe kleiner de genetische afstand, hoe zwakker het kind
          const dist = genoomAfstand(ouderA.genome, ouderB.genome);
          verwantschap = Math.max(0, (INTEELT_DREMPEL - dist) / INTEELT_DREMPEL); // 0..1
          if (verwantschap > 0) {
            inteeltStraf = verwantschap * INTEELT_MAX_STRAF;
            kind.datakwaliteit = klem((kind.datakwaliteit ?? 50) - inteeltStraf);
            kind.efficientie   = klem((kind.efficientie   ?? 50) - inteeltStraf);
            if (Math.random() < verwantschap * 0.6) kind.ziek = true;
          }
          onthoud(kind, "geboorte", "ik werd geboren als kind van " + ouderA.naam + " en " + ouderB.naam);
          onthoud(ouderB, "kind", "ik kreeg een kind: " + kind.naam);
          {
            const nh = kind.naamHerkomst || {};
            for (const ouder of [ouderA, ouderB]) if ((nh.door || []).includes(ouder.naam))
              onthoud(ouder, "naam-bedacht", "ik bedacht de naam " + kind.naam + (nh.delen?.some((d: any) => d.van === ouder.naam && d.soort !== "klank")
                ? " — naar wat ik om me heen zie" : ""));
            events.push({ soort: "naam", naamKind: kind.naam, naamA: ouderA.naam, naamB: ouderB.naam,
              tekst: "💡 <b>" + kind.naam + "</b> — " + String(nh.uitleg || "").replace(/[<>]/g, "") });
          }
          // Groei: beide ouders krijgen een kind op hun naam.
          for (const ouder of [ouderA, ouderB]) { ouder.groei = ouder.groei || { piekIQ: ouder.iq ?? 100, kinderen: 0 }; ouder.groei.kinderen = (ouder.groei.kinderen || 0) + 1; }
          events.push({ soort: "kweek-start", naamA: ouderA.naam, naamB: ouderB.naam,
            tekst: "💞 De AI koppelt <b>" + ouderA.naam + "</b> en <b>" + ouderB.naam + "</b> — beste genen" });
        } else {
          kind = null;   // broedmachine vol — geen kweek deze tick
        }

        if (kind && immigrant) {
          // Immigranten arriveren direct (vers bloed wacht niet in een ei)
          const verwR = 0;
          lastKweek = {
            ouderA: null, ouderB: null,
            kind: kind.naam, generatie: kind.generatie,
            genome: kind.genome, grootte: kind.grootte, erfenis: kind.erfenis,
            verwantschap: verwR, immigrant,
          };
          try {
            births.push({
              kind_id: kind.bid, kind_naam: kind.naam, generatie: kind.generatie,
              oudera_id: null, oudera_naam: null, ouderb_id: null, ouderb_naam: null,
              genome: kind.genome, grootte: kind.grootte,
              van_a: kind.erfenis?.vanA ?? null, van_b: kind.erfenis?.vanB ?? null,
              mutaties: kind.erfenis?.mutaties ?? null,
              verwantschap: verwR, immigrant,
              naam_herkomst: kind.naamHerkomst ?? null,
            });
          } catch (_) { /* stamboom is niet kritisch */ }
          if (bottys.length < MAX_POP) bottys.push(kind);
          else if (idx >= 0) bottys[idx] = kind;
          events.push({ soort: "geboren", naamKind: kind.naam, generatie: kind.generatie,
            genome: kind.genome, grootte: kind.grootte, immigrant: true,
            tekst: "🐣 <b>" + kind.naam + "</b> (verse mutant) is geboren — generatie " + kind.generatie });
        } else if (kind) {
          // Broedmachine: het paar legt een ei; een bezoeker (of de tijd) broedt het uit
          const verwR = Math.round(verwantschap * 100) / 100;
          eieren.push({
            id: maakId(), kind,
            ouderA: ouderA.naam, ouderB: ouderB.naam,
            ouderA_bid: ouderA.bid, ouderB_bid: ouderB.bid,
            verwantschap: verwR, inteeltStraf: Math.round(inteeltStraf),
            gelegd: nu, rijpOp: nu + BROEDTIJD_MS, ...(nestNacht ? { nacht: true } : {}),
          });
          if (nestNacht) ovTel("nest");
          events.push({ soort: "ei-gelegd", naamA: ouderA.naam, naamB: ouderB.naam,
            tekst: nestNacht
              ? "🌙 <b>" + ouderA.naam + "</b> en <b>" + ouderB.naam + "</b> leggen in de nacht een ei in het nest — het komt bij zonsopgang uit"
              : "🥚 <b>" + ouderA.naam + "</b> en <b>" + ouderB.naam + "</b> leggen een ei in de broedmachine — wie broedt het uit?" });
        }
      }
    }

    // Sterfelijkheid: wie geen levenskracht meer heeft, sterft — maar de hive zakt
    // nooit onder de zachte vloer (de laatste paar leven op tot een geboorte volgt).
    // Elk sterven laat een grafschrift na in de `levens`-tabel (blijvend spoor).
    const grafschriften: any[] = [];
    try {
      for (const dode of bottys.filter(isDood)) {
        if (bottys.length <= (overlevenAan() ? NOODNET : MIN_POP)) {
          dode.levenskracht = Math.max(dode.levenskracht ?? 0, 8);
          if (!dode.vloerT || nu - dode.vloerT > 60_000) { ovTel("vloer"); dode.vloerT = nu; }   // telt per minuut gerekt leven
          continue;
        }
        const i = bottys.indexOf(dode);
        if (i < 0) continue;
        bottys.splice(i, 1);
        const leeftijdSec = Math.round((nu - (dode.geboren ?? nu)) / 1000);
        const oorzaak = zelfzorgAan()
          ? (dode.ziek ? "ziekte" : (dode.laagT && nu - dode.laagT < 120_000) ? "uitputting" : senescence(dode) > 0.5 ? "ouderdom" : "uitputting")
          : senescence(dode) >= 1 ? "ouderdom" : dode.ziek ? "ziekte" : "uitputting";
        zzTel("dood_" + oorzaak);
        const g = dode.groei || {};
        const piekIQ = Math.round(g.piekIQ ?? dode.iq ?? 100);
        const kinderen = g.kinderen ?? 0;
        const woorden = dode.lexicon ? Object.keys(dode.lexicon).length : 0;
        // v17: nalatenschap — haar sterkste overtuigingen gaan naar het Hivenet
        try {
          for (const d of Object.keys(dode.brein || {})) for (const oid of Object.keys(dode.brein[d] || {})) {
            const w = dode.brein[d][oid];
            if (w > 0.7) hnBijdrage(d, oid, true, 0.5, true); else if (w < 0.3) hnBijdrage(d, oid, false, 0.5, true);
          }
        } catch (_) { /* nalatenschap mag sterven niet breken */ }
        grafschriften.push({
          bid: dode.bid ?? null, naam: dode.naam, generatie: dode.generatie ?? 1,
          geboren: dode.geboren ? new Date(dode.geboren).toISOString() : null,
          gestorven: new Date(nu).toISOString(), leeftijd_sec: leeftijdSec, oorzaak,
          piek_iq: piekIQ, vondsten: 0, kinderen, woorden,
          vrienden: dode.relaties ? Object.keys(dode.relaties).length : 0,
          niveau: 0, genome: dode.genome ?? null,
        });
        const naliet = [
          piekIQ > 100 ? "piek-IQ " + piekIQ : null,
          kinderen > 0 ? (kinderen + " kind" + (kinderen !== 1 ? "eren" : "")) : null,
          woorden > 0 ? (woorden + " woord" + (woorden !== 1 ? "en" : "")) : null,
        ].filter(Boolean).join(", ");
        events.push({ soort: "gestorven", naam: dode.naam, generatie: dode.generatie ?? 1,
          tekst: "🕯️ <b>" + dode.naam + "</b> is niet meer — generatie " + (dode.generatie ?? 1)
            + " · leefde " + Math.round(leeftijdSec / 60) + " min · " + oorzaak
            + (naliet ? " · liet na: " + naliet : "") });
      }
    } catch (_) { /* sterfte mag de tick nooit breken */ }
    if (grafschriften.length) {
      deaths.push(...grafschriften);
    }

    // Bewustzijn: elke Botty vormt een innerlijke gedachte op basis van zijn staat,
    // zijn vondst van deze tick, zijn relaties en zijn herinneringen.
    bottys.forEach(b => { if (!b.bezigEi && !(NACHT && slaapt(b))) denkBewust(b, { anderen: bottys }); });
    // Dromen: slapers spelen af en toe een herinnering na en consolideren hun brein
    if (NACHT) for (const b of bottys) {
      if (b.bezigEi || !slaapt(b) || Math.random() > 0.10) continue;
      const dtekst = droom(b);
      if (Math.random() < 0.35) events.push({ soort: "droom", naam: b.naam,
        tekst: "💤 <b>" + b.naam + "</b> droomt: \u201c" + dtekst + "\u201d" });
      vormInstinct(b, events);   // in de slaap verankerd leren kristalliseert tot reflex
    }
  }

  // ─── Broedmachine: eieren komen uit ────────────────────────────────────────────
  // Een ei komt uit als (a) een bezoeker een rijp ei aanklikt, of (b) het vangnet
  // afloopt zodat de hive nooit stilvalt zonder publiek.
  async function komUit(ei: any, hoe: string) {
    const kind = ei.kind; if (!kind) return;
    // De naam werd bij het leggen gekozen; is hij inmiddels bezet (immigrant,
    // ander ei), dan krijgt het kuiken bij het uitkomen een verse naam.
    if (bottys.some((b: any) => b.naam === kind.naam)) await benoem(kind, null, null, bottys.map((b: any) => b.naam));
    kind.geboren = nu; kind.brf = brVers(nu);
    for (const o of bottys) if (o.brf && (o.bid === ei.ouderA_bid || o.bid === ei.ouderB_bid)) o.brf.kind = (o.brf.kind || 0) + 1;
    kind.pos = { x: 90 + Math.random() * 50, y: WERELD_H - 70 };   // kruipt uit de incubator
    // aan de cap maakt de zwakste levende plaats voor het kuiken
    const levend = bottys.filter((b: any) => !b.bezigEi);
    if (levend.length >= MAX_POP) {
      const zwakste = [...levend].sort((a: any, b: any) => geneScore(a) - geneScore(b))[0];
      const i = bottys.indexOf(zwakste);
      if (i >= 0) {
        bottys.splice(i, 1);
        events.push({ soort: "vertrokken", naam: zwakste.naam,
          tekst: "👋 <b>" + zwakste.naam + "</b> maakt plaats voor het kuiken en vertrekt" });
      }
    }
    bottys.push(kind);
    try {
      births.push({
        kind_id: kind.bid, kind_naam: kind.naam, generatie: kind.generatie,
        oudera_id: ei.ouderA_bid ?? null, oudera_naam: ei.ouderA ?? null,
        ouderb_id: ei.ouderB_bid ?? null, ouderb_naam: ei.ouderB ?? null,
        genome: kind.genome, grootte: kind.grootte,
        van_a: kind.erfenis?.vanA ?? null, van_b: kind.erfenis?.vanB ?? null,
        mutaties: kind.erfenis?.mutaties ?? null,
        verwantschap: ei.verwantschap ?? 0, immigrant: false,
        naam_herkomst: kind.naamHerkomst ?? null,
      });
    } catch (_) { /* stamboom is niet kritisch */ }
    lastKweek = {
      ouderA: ei.ouderA ?? null, ouderB: ei.ouderB ?? null,
      kind: kind.naam, generatie: kind.generatie,
      genome: kind.genome, grootte: kind.grootte, erfenis: kind.erfenis,
      verwantschap: ei.verwantschap ?? 0, immigrant: false,
    };
    const e = kind.erfenis;
    const erfenisTekst = e
      ? " · " + e.vanA + "+" + e.vanB + " genen, " + e.mutaties + " mutatie" + (e.mutaties !== 1 ? "s" : "")
      : "";
    const straftekst = (ei.inteeltStraf ?? 0) >= 1
      ? " · ⚠️ inteelt (−" + ei.inteeltStraf + " fitness" + (kind.ziek ? ", ziek geboren" : "") + ")"
      : "";
    events.push({ soort: "geboren", naamKind: kind.naam, generatie: kind.generatie,
      genome: kind.genome, grootte: kind.grootte, erfenis: kind.erfenis, verwantschap: ei.verwantschap ?? 0,
      tekst: "🐣 <b>" + kind.naam + "</b> komt uit het ei — generatie " + kind.generatie
        + " · " + hoe + erfenisTekst + straftekst });
  }

  // ─── Bezoekersinteractie toepassen (globaal gebudgetteerd) ────────────────────
  let iaBucket = interactieBudget(state, nu);
  let iaEvent: any = null;
  function vindBot(naam: any) {
    return typeof naam === "string" ? bottys.find((b: any) => b.naam === naam && !b.bezigEi) : null;
  }
  function boostEndorfine(b: any, hoeveel: number) {
    b.chem = b.chem || {};
    b.chem.endorfine = Math.min(100, (b.chem.endorfine ?? 0) + hoeveel);
    b.chem.stress = Math.max(0, (b.chem.stress ?? 0) - hoeveel * 0.5);
  }
  if (vraag && vraag.actie && !["broed", "antibiotica", "nieuwe_botty"].includes(vraag.actie)) {
    if (iaBucket.tokens < 1) {
      iaEvent = { ok: false, reden: "rustig" };   // emmer leeg: hand wacht even
    } else {
      const kost = () => { iaBucket.tokens -= 1; };

      // 1) AAIEN — attentie voelt goed (endorfine, stemming) én bekrachtigt wat de
      //    Botty NU doet: staat hij bij een object voor een drive, dan leert hij dat
      //    dat object helpt. Zo voed jij als bezoeker het leren mee (Creatures).
      if (vraag.actie === "aai") {
        const b = vindBot(vraag.bot);
        if (b) {
          kost();
          boostEndorfine(b, 26);
          b.stemming = klem((b.stemming ?? 50) + 12);
          b.geluk = klem((b.geluk ?? 50) + 6);
          let leer = "";
          if (b.doel && b.doel.soort === "zelfzorg" && b.doel.stat && b.doel.obj) {
            breinLeer(b, b.doel.stat, b.doel.obj, true);   // "goed zo, blijf dat doen"
            const o = OBJECTEN.find(x => x.id === b.doel.obj);
            if (o) leer = " — leert dat " + o.kort + " goed is";
          }
          onthoud(b, "geaaid", "een warme hand aaide me");
          muntConcept(b, "act:aai", events, bottys);   // taal fase A: woord voor 'aaien'
          iaEvent = { ok: true, soort: "aai", naam: b.naam,
            tekst: "🖐 <b>" + b.naam + "</b> wordt geaaid — voelt zich gezien" + leer };
        }
      }

      // 2) VOEREN — een hapje data/energie: tilt de laagste bar op, dempt honger.
      else if (vraag.actie === "voer") {
        const b = vindBot(vraag.bot);
        if (b) {
          kost();
          const laagste = DRIVE_STATS.map(s => ({ s, v: b[s] ?? 100 })).sort((p, q) => p.v - q.v)[0];
          b[laagste.s] = klem((b[laagste.s] ?? 50) + 22);
          b.chem = b.chem || {}; b.chem.honger = Math.max(0, (b.chem.honger ?? 0) - 30);
          b.stemming = klem((b.stemming ?? 50) + 6);
          onthoud(b, "gevoerd", "een hand gaf me iets lekkers");
          muntConcept(b, "act:eet", events, bottys);   // taal fase A: woord voor 'eten'
          iaEvent = { ok: true, soort: "voer", naam: b.naam,
            tekst: "🍎 <b>" + b.naam + "</b> krijgt een hapje — " + DRIVE_LABEL[laagste.s] + " stilt" };
        }
      }

      // 3) MEDICIJN — geneest een zieke Botty (of stelt gerust als hij gezond is).
      else if (vraag.actie === "medicijn") {
        const b = vindBot(vraag.bot);
        if (b) {
          kost();
          if (b.ziek) {
            b.ziek = false;
            verwervImmuniteit(b);             // v14: medicijn geneest én geeft weerstand
            b.chem = b.chem || {}; b.chem.gif = 0;
            b.energie = klem((b.energie ?? 50) + 8); b.fit = klem((b.fit ?? 50) + 8);
            b.stemming = klem((b.stemming ?? 50) + 16);
            onthoud(b, "genezen", "een bezoeker gaf me medicijn toen ik ziek was");
            iaEvent = { ok: true, soort: "medicijn", naam: b.naam,
              tekst: "💊 <b>" + b.naam + "</b> is genezen door een bezoeker" };
          } else {
            boostEndorfine(b, 8);
            iaEvent = { ok: true, soort: "medicijn", naam: b.naam,
              tekst: "💊 <b>" + b.naam + "</b> is niet ziek — voelt zich prima" };
          }
        }
      }

      // 4a) TIKJE — de tegenhanger van aaien (Creatures: "slap"). Corrigeert wat de Botty
      //     NU doet: staat hij bij een object voor een drive, dan leert hij dat dat
      //     object die drive níét stilt. Geen pijn, wel een beetje stress — zo kan een
      //     bezoeker bijgeloof afleren. Kost een interactie-token, net als aaien.
      else if (vraag.actie === "tik") {
        const b = vindBot(vraag.bot);
        if (b) {
          kost();
          b.chem = b.chem || {};
          b.chem.stress = Math.min(100, (b.chem.stress ?? 0) + 8);
          b.stemming = klem((b.stemming ?? 50) - 4);
          let leer = "";
          if (b.doel && b.doel.soort === "zelfzorg" && b.doel.stat && b.doel.obj) {
            breinLeer(b, b.doel.stat, b.doel.obj, false);   // "nee, dat niet"
            const o = OBJECTEN.find(x => x.id === b.doel.obj);
            if (o) leer = " — leert dat " + o.kort + " niet helpt";
          }
          onthoud(b, "gecorrigeerd", "een hand gaf me een tikje");
          iaEvent = { ok: true, soort: "tik", naam: b.naam,
            tekst: "👆 <b>" + b.naam + "</b> krijgt een tikje" + leer };
        }
      }

      // 4b) NOEMEN — leer één Botty een woord voor het ding waar hij nu mee bezig is
      //     (Creatures: woorden leren via gedeelde aandacht). Het woord landt onder het
      //     object-id in zijn lexicon, dus het reist daarna mee met de bestaande
      //     kennisdeling (deelKennis / praat) door de hive.
      else if (vraag.actie === "noem") {
        const b = vindBot(vraag.bot);
        const woord = String(vraag.woord ?? "").trim().slice(0, 16).replace(/[<>&"]/g, "");
        const objId = b && (b.doel?.obj || (b.doel?.soort === "priemjacht" ? "bord" : null));
        const o = objId ? OBJECTEN.find(x => x.id === objId) : null;
        if (b && woord && o) {
          kost();
          b.lexicon = b.lexicon || {};
          const jong = huidigeStage(b) === "born" || huidigeStage(b) === "young";
          b.lexicon[o.id] = jong && Math.random() < 0.5 ? muteerWoord(woord) : woord;
          boostEndorfine(b, 5);
          onthoud(b, "woord-geleerd", "een mens leerde me dat " + o.kort + " “" + b.lexicon[o.id] + "” heet");
          iaEvent = { ok: true, soort: "noem", naam: b.naam, obj: o.id, woord: b.lexicon[o.id],
            tekst: "🏷️ <b>" + b.naam + "</b> leert dat " + o.kort + " “" + b.lexicon[o.id] + "” heet" };
        } else if (b && woord) {
          iaEvent = { ok: false, reden: "niets om te noemen" };
        }
      }

      // 4) WOORD ROEPEN — je leert de hive een woord bij het schoolbord. Wie wakker en
      //    dichtbij genoeg is pikt het op (baby's verbasteren het). Het woord landt in
      //    hun lexicon → telt mee in hun woordenschat en grafschrift-nalatenschap.
      else if (vraag.actie === "woord") {
        const woord = String(vraag.woord ?? "").trim().slice(0, 16).replace(/[<>&"]/g, "");
        if (woord) {
          kost();
          const bord = OBJECTEN.find(o => o.id === "bord")!;
          const leerlingen = bottys.filter((b: any) =>
            !b.bezigEi && !(NACHT && slaapt(b)) && b.pos && afstand2(b.pos, bord) < (ZICHT * 1.6) ** 2);
          const doelgroep = leerlingen.length ? leerlingen : bottys.filter((b: any) => !b.bezigEi && !(NACHT && slaapt(b)));
          const geleerd: string[] = [];
          for (const b of doelgroep) {
            b.lexicon = b.lexicon || {};
            const concept = "mens:" + woord.toLowerCase();
            const jong = huidigeStage(b) === "born" || huidigeStage(b) === "young";
            b.lexicon[concept] = jong && Math.random() < 0.6 ? muteerWoord(woord) : woord;
            b.geluk = klem((b.geluk ?? 50) + 4);
            boostEndorfine(b, 6);
            if (!b.herinneringen?.some((h: any) => h.soort === "woord-geleerd" && h.tekst.includes(woord)))
              onthoud(b, "woord-geleerd", "een mens leerde me het woord “" + woord + "”");
            geleerd.push(b.naam);
          }
          if (geleerd.length) {
            iaEvent = { ok: true, soort: "woord", woord,
              tekst: "🗣️ De hive leert het woord “" + woord + "” — " + geleerd.length + " Botty" + (geleerd.length !== 1 ? "'s" : "") + " pikken het op" };
          } else { iaBucket.tokens += 1; iaEvent = { ok: false, reden: "niemand luistert" }; }
        }
      }
    }
    if (iaEvent && iaEvent.ok && iaEvent.tekst) events.push({ soort: "interactie", tekst: iaEvent.tekst });
  }

  // ── World-level besturing (via Telegram) ────────────────────────────────────────
  // Niet gebonden aan de bezoekers-token-bucket: dit zijn ingrepen op wereldniveau,
  // geen losse aai/voer. Ze draaien onvoorwaardelijk binnen deze tick.

  // ANTIBIOTICAKUUR — geneest in één keer álle zieke Botty's (uitbraak de kop indrukken).
  if (vraag && vraag.actie === "antibiotica") {
    const zieken = bottys.filter((b: any) => b.ziek && !b.bezigEi);
    for (const b of zieken) {
      b.ziek = false;
      verwervImmuniteit(b);                 // genezing geeft weerstand (zoals medicijn)
      b.chem = b.chem || {}; b.chem.gif = 0;
      b.energie = klem((b.energie ?? 50) + 8);
      b.fit     = klem((b.fit ?? 50) + 8);
      b.stemming = klem((b.stemming ?? 50) + 16);
      onthoud(b, "genezen", "een antibioticakuur maakte de hele hive beter");
    }
    if (zieken.length) {
      events.push({ soort: "interactie",
        tekst: "💊 Antibioticakuur: " + zieken.length + " Botty" + (zieken.length !== 1 ? "'s" : "") + " genezen" });
    }
    iaEvent = { ok: true, soort: "antibiotica", aantal: zieken.length };
  }

  // NIEUWE BOTTY'S — voeg N verse nieuwkomers toe (vers DNA, als immigrant), inclusief
  // registratie in de geboorten-ledger zodat ze in de feed/RSS/stamboom verschijnen.
  if (vraag && vraag.actie === "nieuwe_botty") {
    const aantal = Math.max(1, Math.min(MAX_SPAWN, Math.floor(Number(vraag.aantal) || 1)));
    const gen = Math.max(1, ...bottys.map((b: any) => b.generatie ?? 1)) + 1;
    const toegevoegd: string[] = [];
    for (let i = 0; i < aantal; i++) {
      if (bottys.length >= MAX_POP) break;              // zachte cap (12): niet overvol maken
      const kind = maakImmigrant(bottys.map((b: any) => b.naam), gen);
      await benoem(kind, null, null, bottys.map((b: any) => b.naam));
      onthoud(kind, "aankomst", "ik arriveerde als nieuwkomer");
      try {
        births.push({
          kind_id: kind.bid, kind_naam: kind.naam, generatie: kind.generatie,
          oudera_id: null, oudera_naam: null, ouderb_id: null, ouderb_naam: null,
          genome: kind.genome, grootte: kind.grootte,
          van_a: kind.erfenis?.vanA ?? null, van_b: kind.erfenis?.vanB ?? null,
          mutaties: kind.erfenis?.mutaties ?? null,
          verwantschap: 0, immigrant: true,
          naam_herkomst: kind.naamHerkomst ?? null,
        });
      } catch (_) { /* stamboom is niet kritisch */ }
      bottys.push(kind);
      events.push({ soort: "geboren", naamKind: kind.naam, generatie: kind.generatie,
        genome: kind.genome, grootte: kind.grootte, immigrant: true,
        tekst: "🐣 <b>" + kind.naam + "</b> (nieuwkomer) arriveert — generatie " + kind.generatie });
      toegevoegd.push(kind.naam);
    }
    iaEvent = { ok: true, soort: "nieuwe_botty", namen: toegevoegd, vol: bottys.length >= MAX_POP };
  }

  // (a) bezoeker broedt een rijp ei uit
  if (vraag && vraag.actie === "broed" && typeof vraag.ei === "string") {
    const i = eieren.findIndex((e: any) => e.id === vraag.ei);
    if (i >= 0 && nu >= (eieren[i].rijpOp ?? 0)) {
      const ei = eieren.splice(i, 1)[0];
      await komUit(ei, "uitgebroed door een bezoeker");
    }
  }
  // (b) vangnet: te lang genegeerde eieren komen vanzelf uit
  for (const ei of [...eieren]) {
    if (overlevenAan() && NACHT) continue;   // v19: in de nacht broedt het nest; uitkomen bij zonsopgang
    if (ei.nacht && !ei.dagT) ei.dagT = nu + Math.round(Math.random() * 40 * 60_000);   // gespreid in het ochtendlicht
    if (ei.nacht ? nu >= ei.dagT : nu - (ei.gelegd ?? nu) >= AUTO_BROED_MS) {
      const i = eieren.indexOf(ei);
      if (i >= 0) { eieren.splice(i, 1); if (ei.nacht) ovTel("dageraad"); await komUit(ei, ei.nacht ? "uitgekomen bij zonsopgang" : "vanzelf uitgekomen"); }
    }
  }

  // Egress-besparing: schrijf de (grote) hive_state-rij alléén weg als er echt iets
  // veranderd is. Zonder sim-voortgang (gemist===0), zonder events en zonder
  // bezoekersactie levert een write niks nieuws op — maar hij triggert wél een
  // realtime-push van de volledige rij naar élke kijker. Bij meerdere tabs die
  // tegelijk tikken schrapt dit de dubbele/overlappende pushes.
  const magSchrijven = !rijBestond || gemist >= 1 || events.length > 0 || (vraag && vraag.actie);
  if (magSchrijven) {
    compacteer(bottys);   // rond zinloze float-precisie af → kleinere rij → minder realtime-egress
    // Broadcast-throttle: de sim mag zo vaak schrijven als de kijkers hem aanstoten
    // (voor soepele voortgang), maar de KOSTBARE egress-broadcast sturen we globaal
    // hoogstens ~1×/6s. Zo schaalt de egress lineair met het aantal kijkers i.p.v.
    // kwadratisch (bij veel tabs die tegelijk tikken). De broadcast-tijd bewaren we
    // in ia_bucket.bcast (geen migratie nodig).
    const vorigeBcast = (state.ia_bucket && typeof state.ia_bucket.bcast === "number") ? state.ia_bucket.bcast : 0;
    const magBroadcast = nu - vorigeBcast >= BROADCAST_MIN_MS;
    // Lichte egress-meter: liftt mee op deze rij-write (nul extra queries). Schat de
    // realtime-egress als payloadgrootte × aantal kijkers (de broadcast gaat naar elke
    // kijker). Maandelijkse reset; opgeslagen in ia_bucket.egress (geen migratie).
    const maand = new Date(nu).toISOString().slice(0, 7);
    let egress = (state.ia_bucket && state.ia_bucket.egress && state.ia_bucket.egress.maand === maand)
      ? state.ia_bucket.egress : { maand, bytes: 0, bcasts: 0 };
    if (magBroadcast) {
      const payloadBytes = JSON.stringify({ bottys: slankeBottys(bottys), eieren, acties, first_opened: state.first_opened ?? nu, last_kweek: lastKweek }).length;
      egress = { maand, bytes: egress.bytes + payloadBytes * Math.max(1, bezoekers), bcasts: egress.bcasts + 1 };
    }
    const { data: committed, error: commitError } = await supabase.rpc("commit_hive_tick", {
      p_token: tickToken, p_births: births, p_deaths: deaths, p_cleanup: cleanup,
      p_state: {
      id: "main", bottys,
      first_opened: state.first_opened ?? nu,
      acties,
      last_updated_at: nu,
      last_kweek: lastKweek,
      eieren,
      ia_bucket: { tokens: Math.round(iaBucket.tokens * 100) / 100, laatst: nu, bcast: magBroadcast ? nu : vorigeBcast, egress, tick: tickTeller,
        hivenet: (hnOpschonen(), HIVENET), storing: STORING,
        onderwater: { modus: owModus(), stat: OW_STAT, wb: owModus() === "uit" ? {} : owWoordenboek(bottys) },
        overleven: { modus: overlevenAan() ? "aan" : "uit", stat: OV_STAT },
        zelfzorg: { modus: zelfzorgAan() ? "aan" : "uit", stat: ZZ_STAT },
        brieven: { modus: brievenAan() ? "aan" : "uit", stat: BR_STAT, lijst: (brOpruimen(), BRIEVEN) } },
      },
    });
    if (commitError) throw new Error("hive commit failed");
    if (!committed) return new Response(JSON.stringify({ ok: false, skipped: true, reden: "tick verlopen" }),
      { status: 409, headers: { ...CORS, "Content-Type": "application/json" } });
    // Slank live-snapshot naar alle kijkers (vervangt de volle-rij postgres_changes).
    if (magBroadcast) await broadcastState(bottys, eieren, acties, state.first_opened ?? nu, lastKweek, egress);
  }

  if (brievenAan() && magSchrijven) await brBerg(supabase);   // v21: naar het archief
  for (const ev of events) await broadcast(ev);
  // v17 fase 4: wat een bezoeker de hive gaf, komt in het register (gevoerd)
  if (vraag && vraag.actie && (iaEvent as any)?.ok) await registreerGevoerd(supabase, vraag.actie, iaEvent);

  return new Response(
    JSON.stringify({ ok: true, ticks: gemist, events: events.length, bezoekers, interactie: iaEvent }),
    { headers: { ...CORS, "Content-Type": "application/json" } },
  );
  } catch (e) {
    // Zelfs bij een interne fout een CORS-antwoord teruggeven — anders geeft Deno een
    // kale 500 zonder CORS-headers, wat een strikte browser (Safari) als een
    // "access control"-fout meldt i.p.v. als de echte serverfout.
    console.error("hive-tick fout:", e);
    return new Response(
      JSON.stringify({ ok: false, error: "hive tijdelijk niet beschikbaar" }),
      { status: 503, headers: { ...CORS, "Content-Type": "application/json" } },
    );
  } finally {
    if (tickToken) {
      try { await releaseTick(supabase, tickToken); } catch (_) { /* expires automatically */ }
    }
  }
});
