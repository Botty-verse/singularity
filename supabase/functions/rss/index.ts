// rss — publieke RSS 2.0-feed van de hive: geboortes en overlijdens.
//
// Leest de laatste rijen uit `geboorten` en `levens`, voegt ze samen op tijd (ts) en
// geeft `application/rss+xml` terug. Elk item draagt de geïllustreerde personage-sprite
// (sekse × levensfase) mee als Media-RSS thumbnail én als inline <img> in de beschrijving,
// zodat RSS-lezers een plaatje tonen — zelfde beeldtaal als de Telegram-kaart.
//
// Publiek bereikbaar: gedeployd met --no-verify-jwt, geen auth-header nodig. Gebruikt de
// service-role key puur server-side (bypass RLS) om alleen deze twee event-tabellen te lezen.
//
// URL: https://<project>.supabase.co/functions/v1/rss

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
  // ]]> opbreken zodat het CDATA-blok niet vroegtijdig sluit.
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

type Item = {
  guid: string; titel: string; omschrijving: string; img: string; ts: string | null; tsNum: number;
};

Deno.serve(async (req) => {
  const method = req.method.toUpperCase();
  const corsHeaders: Record<string, string> = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  };
  if (method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });

  try {
    const supa = createClient(SUPABASE_URL, SERVICE_ROLE);
    const [{ data: births }, { data: deaths }] = await Promise.all([
      supa.from("geboorten").select("id,ts,kind_id,kind_naam,generatie,oudera_naam,ouderb_naam")
        .order("id", { ascending: false }).limit(PER_TABEL),
      supa.from("levens").select("id,ts,bid,naam,generatie,oorzaak,leeftijd_sec,kinderen")
        .order("id", { ascending: false }).limit(PER_TABEL),
    ]);

    const items: Item[] = [];

    for (const b of births ?? []) {
      const sekse = sekseVan(b.kind_id || b.kind_naam || String(b.id));
      const ouders = [b.oudera_naam, b.ouderb_naam].filter(Boolean).join(" & ") || "onbekend";
      const img = spriteUrl(sekse, "young");
      items.push({
        guid: `birth-${b.id}`,
        titel: `👶 ${b.kind_naam} geboren — generatie ${b.generatie}`,
        omschrijving: `${b.kind_naam} is geboren in generatie ${b.generatie}, kind van ${ouders}.`,
        img, ts: b.ts, tsNum: b.ts ? Date.parse(b.ts) : b.id,
      });
    }

    for (const d of deaths ?? []) {
      const sekse = sekseVan(d.bid || d.naam || String(d.id));
      const fase = d.oorzaak === "ouderdom" ? "elder" : "adult";
      const oorz = oorzaakTekst(d.oorzaak);
      const nk = Number(d.kinderen) || 0;
      const img = spriteUrl(sekse, fase);
      const emoji = (d.oorzaak === "ziek" || d.oorzaak === "ziekte") ? "🦠" : "🕯️";
      items.push({
        guid: `death-${d.id}`,
        titel: `${emoji} ${d.naam} overleden — ${oorz} (generatie ${d.generatie})`,
        omschrijving: `${d.naam} is overleden door ${oorz}. Leefde ${fmtLeeftijd(d.leeftijd_sec)}, ` +
          `generatie ${d.generatie}, ${nk} ${nk === 1 ? "kind" : "kinderen"} nagelaten.`,
        img, ts: d.ts, tsNum: d.ts ? Date.parse(d.ts) : d.id,
      });
    }

    items.sort((a, b) => b.tsNum - a.tsNum);
    const top = items.slice(0, MAX_ITEMS);

    const itemsXml = top.map((it) => {
      const descHtml = `<p><img src="${xml(it.img)}" alt="" width="96" height="96" ` +
        `style="float:left;margin:0 12px 8px 0"/>${xml(it.omschrijving)}</p>`;
      return "<item>" +
        `<title>${xml(it.titel)}</title>` +
        `<link>${xml(PAGE)}</link>` +
        `<guid isPermaLink="false">${xml(it.guid)}</guid>` +
        `<pubDate>${rfc822(it.ts)}</pubDate>` +
        `<description>${cdata(descHtml)}</description>` +
        `<media:thumbnail url="${xml(it.img)}"/>` +
        `<media:content url="${xml(it.img)}" medium="image" type="image/png"/>` +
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
