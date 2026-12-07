// og — live social-share-kaart (Open Graph image) voor The Construct.
//
// Rendert een 1200×630 PNG met de huidige staat van de hive (generatie, populatie,
// laatste Botty) in de Construct-stijl, zodat een gedeelde link een rijke preview
// toont i.p.v. kale tekst. Publiek (--no-verify-jwt); fonts + sprite van GitHub Pages,
// resvg-wasm voor de render. Service-role leest alleen hive_state + geboorten.
//
// URL: https://<project>.supabase.co/functions/v1/og  → als og:image/twitter:image.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { Resvg, initWasm } from "npm:@resvg/resvg-wasm@2.6.2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PAGES = "https://hive.ramonmoorlag.nl";

function xml(s: unknown): string {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function uint8ToB64(bytes: Uint8Array): string {
  let bin = ""; const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)) as number[]);
  return btoa(bin);
}

let wasmReady: Promise<unknown> | null = null;
function ensureWasm(): Promise<unknown> {
  if (!wasmReady) wasmReady = initWasm(fetch("https://unpkg.com/@resvg/resvg-wasm@2.6.2/index_bg.wasm"));
  return wasmReady;
}
let fontCache: Uint8Array[] | null = null;
async function fontBytes(url: string): Promise<Uint8Array> {
  const r = await fetch(url); if (!r.ok) throw new Error(`font ${r.status}`); return new Uint8Array(await r.arrayBuffer());
}
async function ensureFonts(): Promise<Uint8Array[]> {
  if (fontCache) return fontCache;
  fontCache = await Promise.all([
    fontBytes(`${PAGES}/assets/fonts/Nunito-Regular.ttf`),
    fontBytes(`${PAGES}/assets/fonts/Nunito-ExtraBold.ttf`),
  ]);
  return fontCache;
}
const spriteCache = new Map<string, string>();
async function spriteDataUri(sekse: string, fase: string): Promise<string | null> {
  const url = `${PAGES}/assets/sprites/${sekse}/${fase}/${fase}_idle_0.png`;
  if (spriteCache.has(url)) return spriteCache.get(url)!;
  try {
    const r = await fetch(url); if (!r.ok) throw new Error(`sprite ${r.status}`);
    const uri = "data:image/png;base64," + uint8ToB64(new Uint8Array(await r.arrayBuffer()));
    spriteCache.set(url, uri); return uri;
  } catch { return null; }
}

function tegel(x: number, label: string, waarde: string): string {
  return `<g>`
    + `<rect x="${x}" y="360" width="300" height="150" rx="16" fill="#1c130b" stroke="#4a3a28" stroke-width="2"/>`
    + `<text x="${x + 24}" y="408" font-family="Nunito" font-size="22" font-weight="800" letter-spacing="2" fill="#a3ffce">${xml(label)}</text>`
    + `<text x="${x + 24}" y="470" font-family="Nunito" font-size="52" font-weight="900" fill="#ffe6a8">${xml(waarde)}</text>`
    + `</g>`;
}

function cardSVG(d: { gen: number; pop: number; laatste: string; img: string | null }): string {
  const W = 1200, H = 630;
  const portret = d.img
    ? `<image x="70" y="150" width="300" height="340" href="${d.img}" preserveAspectRatio="xMidYMid meet"/>`
    : "";
  return '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">'
    + '<defs><radialGradient id="bg" cx="0.35" cy="0.4" r="0.9"><stop offset="0" stop-color="#2a1d10"/><stop offset="0.6" stop-color="#1c130b"/><stop offset="1" stop-color="#0b0804"/></radialGradient>'
    + '<radialGradient id="spot" cx="0.5" cy="0.42" r="0.6"><stop offset="0" stop-color="#2b3a46"/><stop offset="1" stop-color="#0c1116"/></radialGradient></defs>'
    + '<rect width="' + W + '" height="' + H + '" fill="url(#bg)"/>'
    + '<rect x="16" y="16" width="' + (W - 32) + '" height="' + (H - 32) + '" rx="22" fill="none" stroke="#6b4a2b" stroke-width="3"/>'
    + '<ellipse cx="220" cy="320" rx="175" ry="175" fill="url(#spot)"/>'
    + portret
    + '<circle cx="430" cy="92" r="9" fill="#39ff85"/>'
    + '<text x="452" y="100" font-family="Nunito" font-size="26" font-weight="900" letter-spacing="4" fill="#f6c75a">THE CONSTRUCT · LIVE</text>'
    + '<text x="430" y="188" font-family="Nunito" font-size="84" font-weight="900" fill="#ffe6a8">Botty-verse</text>'
    + '<text x="432" y="246" font-family="Nunito" font-size="30" font-weight="400" fill="#cbb189">Een levende hive van evoluerende Botty’s</text>'
    + tegel(430, "GENERATIE", String(d.gen))
    + tegel(750, "BOTTY’S LEVEND", String(d.pop))
    + '<text x="70" y="560" font-family="Nunito" font-size="26" font-weight="800" fill="#e6d2a8">hive.ramonmoorlag.nl</text>'
    + '<text x="1130" y="560" text-anchor="end" font-family="Nunito" font-size="24" font-weight="400" fill="#9c8560">laatste: ' + xml(d.laatste) + '</text>'
    + '</svg>';
}

function hash(s: string): number { let h = 0; s = String(s || ""); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }

Deno.serve(async () => {
  try {
    const supa = createClient(SUPABASE_URL, SERVICE_ROLE);
    const [{ data: hs }, { data: laatste }] = await Promise.all([
      supa.from("hive_state").select("bottys").eq("id", "main").maybeSingle(),
      supa.from("geboorten").select("kind_naam,generatie").order("id", { ascending: false }).limit(1),
    ]);
    const alle: any[] = Array.isArray(hs?.bottys) ? hs.bottys : [];
    const bottys = alle.filter((b) => b && !b.bezigEi);
    const pop = bottys.length;
    const gen = laatste?.[0]?.generatie ?? bottys.reduce((m, b) => Math.max(m, b.generatie ?? 0), 0);
    const laatsteNaam = laatste?.[0]?.kind_naam ?? "—";
    const sekse = (hash(laatsteNaam) % 2) === 0 ? "m" : "v";

    await ensureWasm();
    const fonts = await ensureFonts();
    const img = await spriteDataUri(sekse, "adult");
    const svg = cardSVG({ gen, pop, laatste: laatsteNaam, img });
    const png = new Resvg(svg, { font: { fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: "Nunito" } }).render().asPng();

    return new Response(png, {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=600",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch (e) {
    console.error("og failed", (e as Error).message);
    return new Response("og unavailable", { status: 500 });
  }
});
