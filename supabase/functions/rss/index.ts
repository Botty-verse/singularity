// rss — publieke feed van de hive: geboortes en overlijdens.
//
// Twee uitvoervormen, zelfde bron:
//   • standaard            → RSS 2.0 (application/rss+xml), met sprite-thumbnails.
//   • ?format=json         → compacte JSON-array met gestructureerde velden, zodat
//                            de site de tekst zelf tweetalig kan opbouwen (event-popup).
//
// Leest de laatste rijen uit `geboorten` en `levens`, voegt ze samen op tijd (ts).
// Elk item draagt de geïllustreerde personage-sprite (sekse × levensfase) mee.
//
// Publiek bereikbaar: gedeployd met --no-verify-jwt. Gebruikt de service-role key puur
// server-side (bypass RLS) om alleen deze twee event-tabellen te lezen.
//
// URL: https://<project>.supabase.co/functions/v1/rss   (+ ?format=json)

import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const SITE = "https://hive.ramonmoorlag.nl";
const PAGE = `${SITE}/construct.html`;
const FEED_URL = `${SUPABASE_URL}/functions/v1/rss`;
const MAX_ITEMS = 50;      // hoeveel gebeurtenissen de feed toont
const PER_TABEL = 60;      // hoeveel rijen per tabel ophalen vóór samenvoegen

function xml(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function cdata(s: string): string {
  return "<![CDATA[" + String(s ?? "").replace(/]]>/g, "]]]]><![CDATA[>") + "]]>";
}
function hash(s: string): number {
  let h = 0; s = String(s || "");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}
// Sekse is cosmetisch (de sim kent geen sekse): bij voorkeur uit een stabiele id,
// anders uit de naam — zodat dezelfde Botty altijd dezelfde figuur krijgt.
function sekseVan(key: string): "m" | "v" { return (hash(key) % 2) === 0 ? "m" : "v"; }
function spriteUrl(sekse: string, fase: string): string {
  return `${SITE}/assets/sprites/${sekse}/${fase}/${fase}_idle_0.png`;
}
function fmtLeeftijd(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const u = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return u > 0 ? `${u}u ${m}m` : `${m}m`;
}
function oorzaakTekst(o: string): string {
  const map: Record<string, string> = {
    ouderdom: "ouderdom", ziek: "ziekte", ziekte: "ziekte", honger: "honger", uitputting: "uitputting",
  };
  return map[o] ?? (o || "onbekend");
}
function rfc822(ts: string | null): string {
  const d = ts ? new Date(ts) : new Date();
  return (isNaN(d.getTime()) ? new Date() : d).toUTCString();
}

type Ev = {
  kind: "birth" | "death";
  naamUitleg?: string;
  guid: string;
  naam: string;
  generatie: number | null;
  sekse: "m" | "v";
  fase: string;
  img: string;
  ts: string | null;
  tsNum: number;
  ouders?: string;          // birth
  oorzaak?: string;         // death (genormaliseerd)
  leeftijd?: string;        // death ("2u 56m")
  leeftijd_sec?: number;    // death
  kinderen?: number;        // death
};

Deno.serve(async (req) => {
  const method = req.method.toUpperCase();
  const corsHeaders: Record<string, string> = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  };
  if (method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });

  const params = new URL(req.url).searchParams;
  const wantJson = params.get("format") === "json";
  const limNum = parseInt(params.get("limit") || "", 10);
  const lim = Number.isFinite(limNum) ? Math.max(1, Math.min(MAX_ITEMS, limNum)) : MAX_ITEMS;

  try {
    const supa = createClient(SUPABASE_URL, SERVICE_ROLE);
    const [{ data: births }, { data: deaths }] = await Promise.all([
      supa.from("geboorten").select("id,ts,kind_id,kind_naam,generatie,oudera_naam,ouderb_naam,naam_herkomst")
        .order("id", { ascending: false }).limit(PER_TABEL),
      supa.from("levens").select("id,ts,bid,naam,generatie,oorzaak,leeftijd_sec,kinderen")
        .order("id", { ascending: false }).limit(PER_TABEL),
    ]);

    const evs: Ev[] = [];

    for (const b of births ?? []) {
      const sekse = sekseVan(b.kind_id || b.kind_naam || String(b.id));
      const ouders = [b.oudera_naam, b.ouderb_naam].filter(Boolean).join(" & ") || "onbekend";
      evs.push({
        kind: "birth", guid: `birth-${b.id}`, naam: b.kind_naam, generatie: b.generatie,
        sekse, fase: "young", img: spriteUrl(sekse, "young"),
        ts: b.ts, tsNum: b.ts ? Date.parse(b.ts) : b.id, ouders,
        ...(b.naam_herkomst?.uitleg ? { naamUitleg: String(b.naam_herkomst.uitleg) } : {}),
      });
    }
    for (const d of deaths ?? []) {
      const sekse = sekseVan(d.bid || d.naam || String(d.id));
      const fase = d.oorzaak === "ouderdom" ? "elder" : "adult";
      evs.push({
        kind: "death", guid: `death-${d.id}`, naam: d.naam, generatie: d.generatie,
        sekse, fase, img: spriteUrl(sekse, fase),
        ts: d.ts, tsNum: d.ts ? Date.parse(d.ts) : d.id,
        oorzaak: oorzaakTekst(d.oorzaak), leeftijd: fmtLeeftijd(d.leeftijd_sec),
        leeftijd_sec: Number(d.leeftijd_sec) || 0, kinderen: Number(d.kinderen) || 0,
      });
    }

    evs.sort((a, b) => b.tsNum - a.tsNum);
    const top = evs.slice(0, lim);

    // ── JSON-uitvoer (voor de site: tweetalige teksten bouwt de client zelf) ──
    if (wantJson) {
      const items = top.map((e) => ({
        kind: e.kind, guid: e.guid, naam: e.naam, generatie: e.generatie,
        sekse: e.sekse, fase: e.fase, img: e.img, ts: e.ts,
        ...(e.kind === "birth" ? { ouders: e.ouders, ...(e.naamUitleg ? { naamUitleg: e.naamUitleg } : {}) } : {}),
        ...(e.kind === "death" ? { oorzaak: e.oorzaak, leeftijd: e.leeftijd, leeftijd_sec: e.leeftijd_sec, kinderen: e.kinderen } : {}),
      }));
      return new Response(method === "HEAD" ? null : JSON.stringify({ items }), {
        status: 200,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=60",
        },
      });
    }

    // ── RSS 2.0 (standaard) ──
    const itemsXml = top.map((e) => {
      const titel = e.kind === "birth"
        ? `👶 ${e.naam} geboren — generatie ${e.generatie}`
        : `${e.oorzaak === "ziekte" ? "🦠" : "🕯️"} ${e.naam} overleden — ${e.oorzaak} (generatie ${e.generatie})`;
      const oms = e.kind === "birth"
        ? `${e.naam} is geboren in generatie ${e.generatie}, kind van ${e.ouders}.` +
          (e.naamUitleg ? ` 💡 Naam: ${e.naamUitleg}.` : "")
        : `${e.naam} is overleden door ${e.oorzaak}. Leefde ${e.leeftijd}, generatie ${e.generatie}, ` +
          `${e.kinderen} ${e.kinderen === 1 ? "kind" : "kinderen"} nagelaten.`;
      const descHtml = `<p><img src="${xml(e.img)}" alt="" width="96" height="96" ` +
        `style="float:left;margin:0 12px 8px 0"/>${xml(oms)}</p>`;
      return "<item>" +
        `<title>${xml(titel)}</title>` +
        `<link>${xml(PAGE)}</link>` +
        `<guid isPermaLink="false">${xml(e.guid)}</guid>` +
        `<pubDate>${rfc822(e.ts)}</pubDate>` +
        `<description>${cdata(descHtml)}</description>` +
        `<media:thumbnail url="${xml(e.img)}"/>` +
        `<media:content url="${xml(e.img)}" medium="image" type="image/png"/>` +
        "</item>";
    }).join("");

    const body = '<?xml version="1.0" encoding="UTF-8"?>' +
      '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">' +
      "<channel>" +
      "<title>The Construct — hive leven</title>" +
      `<link>${xml(PAGE)}</link>` +
      "<description>Geboortes en overlijdens uit de Botty-hive.</description>" +
      "<language>nl</language>" +
      `<lastBuildDate>${rfc822(null)}</lastBuildDate>` +
      "<ttl>5</ttl>" +
      `<atom:link href="${xml(FEED_URL)}" rel="self" type="application/rss+xml"/>` +
      itemsXml +
      "</channel></rss>";

    return new Response(method === "HEAD" ? null : body, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/rss+xml; charset=utf-8",
        "Cache-Control": "public, max-age=60",
      },
    });
  } catch (e) {
    console.error("rss failed", (e as Error).message);
    return new Response("feed unavailable", { status: 500, headers: corsHeaders });
  }
});
