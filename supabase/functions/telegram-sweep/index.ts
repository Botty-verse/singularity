// telegram-sweep — posts hive life-events (births, deaths) to a Telegram channel,
// now as a "Construct"-styled observation card (sendPhoto) with the real illustrated
// character sprite, name, generation, event line and the Botty's genome strip.
//
// Decoupled from hive-tick, like notify-sweep: on each run (pg_cron, ~1/min) it reads
// new rows in `geboorten` (births) and `levens` (deaths) since its own watermark
// (notify_state id='telegram') and posts one message per event.
//
// The card mirrors the Construct page (construct.html): dark gold/green kit, Nunito font,
// a framed portrait using the illustrated sprite under assets/sprites/{sekse}/{fase}/,
// chosen by a deterministic sekse (name-hash) × life-stage. It is rendered server-side to
// PNG via resvg-wasm (fonts fetched from GitHub Pages, sprite embedded as a data URI) and
// sent as a photo with the event text as caption. If rendering ever fails, it falls back
// to a plain text message, so a Botty is never silently dropped.
//
// First run SEEDS the watermark to the current max ids and posts nothing (no backlog
// dump). Guarded by the shared x-sweep-key (SWEEP_KEY); verify_jwt off. Inert until
// TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID are set.
//
// Secrets: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, SWEEP_KEY.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { Resvg, initWasm } from "npm:@resvg/resvg-wasm@2.6.2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SWEEP_KEY = Deno.env.get("SWEEP_KEY") ?? "";
const TG_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const TG_CHAT = Deno.env.get("TELEGRAM_CHAT_ID") ?? "";

// Statische assets (sprites + fonts) worden van GitHub Pages gehaald.
const PAGES = "https://hive.ramonmoorlag.nl";

const MAX_PER_RUN = 15; // zachte flood-rem: hooguit zoveel berichten per minuut-run

// Alerts (uitbraak + mijlpalen), edge-triggered tegen een opgeslagen staat in tg_alert_state.
const UITBRAAK_DREMPEL   = 2;  // >= zoveel zieke Botty's tegelijk = uitbraak
const LAAG_POP           = 4;  // <= zoveel levende Botty's = bijna-uitsterven (de vloer zelf)
const HERSTEL_POP        = 7;  // bijna-uitsterven re-armt pas boven dit aantal (hysterese tegen geratel)
const GEN_STAP           = 25; // recordgeneratie-mijlpaal elke zoveel generaties
const MAX_ALERTS_PER_RUN = 6;  // flood-rem voor alerts

function esc(s: unknown): string {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function oorzaakTekst(o: string): string {
  const map: Record<string, string> = {
    ouderdom: "ouderdom", ziek: "ziekte", ziekte: "ziekte", honger: "honger", uitputting: "uitputting",
  };
  return map[o] ?? (o || "onbekend");
}

// ── Construct-deelkaart: opmaak van construct.html + de echte geïllustreerde sprites ──
function hash(s: string): number {
  let h = 0; s = String(s || "");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}
// Sekse is puur cosmetisch (de sim kent geen sekse): deterministisch uit de naam,
// zodat dezelfde Botty altijd dezelfde figuur krijgt.
function sekseVan(key: string): "m" | "v" { return (hash(key) % 2) === 0 ? "m" : "v"; }

function b64urlBytes(s: string): Uint8Array | null {
  try {
    let t = String(s || "").replace(/-/g, "+").replace(/_/g, "/");
    while (t.length % 4) t += "=";
    const bin = atob(t);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch { return null; }
}
// 16 genoom-waarden (0..255): het echte genoom indien leesbaar, anders een naam-hash
// als terugval, zodat de DNA-strook altijd getekend wordt.
function genenUit(genome: string | null | undefined, naam: string): number[] {
  const b = genome ? b64urlBytes(genome) : null;
  if (b && b.length >= 16) return Array.from(b.slice(0, 16));
  let h = hash(naam) >>> 0; const o: number[] = [];
  for (let i = 0; i < 16; i++) { h = (h * 1103515245 + 12345) >>> 0; o.push((h >>> 16) & 0xff); }
  return o;
}
function fmtLeeftijd(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const u = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return u > 0 ? `${u}u ${m}m` : `${m}m`;
}
function uint8ToB64(bytes: Uint8Array): string {
  let bin = ""; const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)) as number[]);
  }
  return btoa(bin);
}

// resvg-wasm één keer per isolate initialiseren.
let wasmReady: Promise<unknown> | null = null;
function ensureWasm(): Promise<unknown> {
  if (!wasmReady) wasmReady = initWasm(fetch("https://unpkg.com/@resvg/resvg-wasm@2.6.2/index_bg.wasm"));
  return wasmReady;
}

// Nunito (statisch geïnstanceerd: regular 400 + extrabold 800) van Pages, gecachet per isolate.
// Alleen bij succes cachen, zodat een mislukte fetch de volgende run opnieuw probeert.
let fontCache: Uint8Array[] | null = null;
async function fontBytes(url: string): Promise<Uint8Array> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`font ${r.status} ${url}`);
  return new Uint8Array(await r.arrayBuffer());
}
async function ensureFonts(): Promise<Uint8Array[]> {
  if (fontCache) return fontCache;
  const f = await Promise.all([
    fontBytes(`${PAGES}/assets/fonts/Nunito-Regular.ttf`),
    fontBytes(`${PAGES}/assets/fonts/Nunito-ExtraBold.ttf`),
  ]);
  fontCache = f;
  return f;
}

// Geïllustreerde sprite van Pages → data-URI (resvg haalt geen externe URL's op), gecachet.
const spriteCache = new Map<string, string>();
async function spriteDataUri(sekse: string, fase: string): Promise<string | null> {
  const url = `${PAGES}/assets/sprites/${sekse}/${fase}/${fase}_idle_0.png`;
  if (spriteCache.has(url)) return spriteCache.get(url)!;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`sprite ${r.status}`);
    const b = new Uint8Array(await r.arrayBuffer());
    const uri = "data:image/png;base64," + uint8ToB64(b);
    spriteCache.set(url, uri);
    return uri;
  } catch (e) { console.error("sprite fetch failed", (e as Error).message); return null; }
}

type Kaart = {
  kind: "b" | "d"; naam: string; sekse: "m" | "v"; fase: string; gen: unknown; genen: number[];
  ouders?: string; oorzaak?: string; leeftijd?: string; kinderen?: string;
};

function cardSVG(d: Kaart, img: string | null): string {
  const W = 460, H = 250;
  const dnaX = 196, dnaY = 176, dnaW = 244, barW = (dnaW - 15 * 3) / 16, maxH = 34;
  const bars = d.genen.map((v, i) => {
    const h = 4 + (v / 255) * maxH, x = dnaX + i * (barW + 3), y = dnaY + maxH - h;
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" fill="url(#dna)"/>`;
  }).join("");
  const r2 = d.kind === "b" ? "kind van " + esc(d.ouders) : "leefde " + esc(d.leeftijd) + " · " + esc(d.kinderen);
  const ev = d.kind === "b" ? "GEBOREN" : ("OVERLEDEN · " + esc(d.oorzaak).toUpperCase());
  const evK = d.kind === "b" ? "#7fffb0" : (d.oorzaak === "ziekte" ? "#ff9db0" : "#ffc98a");
  const portret = img
    ? `<image x="30" y="60" width="136" height="146" href="${img}" preserveAspectRatio="xMidYMid meet"/>`
    : `<text x="98" y="148" text-anchor="middle" font-family="Nunito" font-size="52" font-weight="900" fill="#4a3a28">?</text>`;
  return '<svg width="' + (W * 2) + '" height="' + (H * 2) + '" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">'
  + '<defs><linearGradient id="card" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#241a10"/><stop offset="1" stop-color="#140d07"/></linearGradient>'
  + '<linearGradient id="dna" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#2e8f63"/><stop offset="1" stop-color="#7fffb0"/></linearGradient>'
  + '<radialGradient id="spot" cx="0.5" cy="0.42" r="0.6"><stop offset="0" stop-color="#2b3a46"/><stop offset="1" stop-color="#0c1116"/></radialGradient></defs>'
  + '<rect x="4" y="4" width="' + (W - 8) + '" height="' + (H - 8) + '" rx="16" fill="url(#card)" stroke="#6b4a2b" stroke-width="3"/>'
  + '<circle cx="26" cy="28" r="5" fill="#39ff85"/>'
  + '<text x="40" y="32" font-family="Nunito" font-size="12" font-weight="900" letter-spacing="1.5" fill="#f6c75a">THE CONSTRUCT · OBSERVATIE</text>'
  + '<line x1="20" y1="44" x2="' + (W - 20) + '" y2="44" stroke="#4a3a28" stroke-width="1"/>'
  + '<rect x="22" y="58" width="152" height="152" rx="12" fill="url(#spot)" stroke="#4a3a28" stroke-width="2"/>'
  + portret
  + '<text x="196" y="86" font-family="Nunito" font-size="26" font-weight="900" fill="#ffe6a8">' + esc(d.naam) + '</text>'
  + '<text x="196" y="108" font-family="Nunito" font-size="13" font-weight="400" fill="#cbb189">' + esc(d.fase) + ' · generatie ' + esc(d.gen) + '</text>'
  + '<text x="196" y="138" font-family="Nunito" font-size="14" font-weight="800" letter-spacing="0.5" fill="' + evK + '">' + ev + '</text>'
  + '<text x="196" y="158" font-family="Nunito" font-size="13" font-weight="400" fill="#e6d2a8">' + r2 + '</text>'
  + '<text x="196" y="172" font-family="Nunito" font-size="10" font-weight="800" letter-spacing="1" fill="#a3ffce">GENOOM</text>'
  + bars + '</svg>';
}

async function renderCard(d: Kaart): Promise<Uint8Array | null> {
  try {
    await ensureWasm();
    const fonts = await ensureFonts();
    const img = await spriteDataUri(d.sekse, d.fase);
    const svg = cardSVG(d, img);
    const r = new Resvg(svg, { font: { fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: "Nunito" } });
    return r.render().asPng();
  } catch (e) { console.error("card render failed", (e as Error).message); return null; }
}

// Verzorg-knoppen onder een geboorte-kaart. Iedereen in het kanaal kan tikken;
// de tik wordt door telegram-command afgehandeld (callback_query → hive-tick).
function careKnoppen(naam: string): any {
  return {
    inline_keyboard: [[
      { text: "🍎 Voer", callback_data: `ia:voer:${naam}` },
      { text: "🖐 Aai", callback_data: `ia:aai:${naam}` },
      { text: "💊 Genees", callback_data: `ia:medicijn:${naam}` },
    ]],
  };
}

async function tgSend(text: string, markup?: any): Promise<boolean> {
  try {
    const body: any = { chat_id: TG_CHAT, text, parse_mode: "HTML", disable_web_page_preview: true };
    if (markup) body.reply_markup = markup;
    const r = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!r.ok) { console.error("telegram send failed", r.status, await r.text()); return false; }
    return true;
  } catch (e) { console.error("telegram fetch error", (e as Error).message); return false; }
}

async function tgPhoto(png: Uint8Array, caption: string, markup?: any): Promise<boolean> {
  try {
    const form = new FormData();
    form.append("chat_id", TG_CHAT);
    form.append("caption", caption);
    form.append("parse_mode", "HTML");
    if (markup) form.append("reply_markup", JSON.stringify(markup));
    form.append("photo", new Blob([png], { type: "image/png" }), "botty.png");
    const r = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendPhoto`, { method: "POST", body: form });
    if (!r.ok) { console.error("telegram photo failed", r.status, await r.text()); return false; }
    return true;
  } catch (e) { console.error("telegram photo error", (e as Error).message); return false; }
}

// Uitbraak- & mijlpaal-alerts. Leest hive_state, vergelijkt met de opgeslagen alert-staat
// (tg_alert_state id='main') en stuurt alleen bij een OMSLAG een tekstbericht. Eerste run
// seed't de staat zonder iets te melden (geen retro-alerts). Guarded door de aanroeper.
async function alertsCheck(supa: any): Promise<{ alerts: number; alerts_seeded?: boolean }> {
  const { data: hs } = await supa.from("hive_state").select("bottys").eq("id", "main").maybeSingle();
  const alle: any[] = Array.isArray(hs?.bottys) ? hs.bottys : [];
  const bottys = alle.filter((b: any) => b && !b.bezigEi);
  if (!bottys.length) return { alerts: 0 };

  const ziek = bottys.filter((b: any) => b.ziek);
  const pop = bottys.length;
  const maxGen = bottys.reduce((m: number, b: any) => Math.max(m, b.generatie ?? 0), 0);
  const uitbraakNu = ziek.length >= UITBRAAK_DREMPEL;
  const laagNu = pop <= LAAG_POP;
  const nieuweMijlpaal = Math.floor(maxGen / GEN_STAP) * GEN_STAP;
  const merkNu = bottys.filter((b: any) => (b.zelfBevestigd ?? 0) > 0 && b.bid).map((b: any) => b.bid as string);

  const { data: row } = await supa.from("tg_alert_state").select("state").eq("id", "main").maybeSingle();
  const prev: any = row?.state ?? null;

  // Eerste run: staat vastleggen, niets melden.
  if (!prev) {
    await supa.from("tg_alert_state").upsert({ id: "main", updated_at: new Date().toISOString(),
      state: { uitbraak: uitbraakNu, laag_pop: laagNu, gen_mijlpaal: nieuweMijlpaal, merk_bids: merkNu.slice(-200) } });
    return { alerts: 0, alerts_seeded: true };
  }

  const merkSet = new Set<string>(Array.isArray(prev.merk_bids) ? prev.merk_bids : []);
  const werk: any = { uitbraak: !!prev.uitbraak, laag_pop: !!prev.laag_pop, gen_mijlpaal: prev.gen_mijlpaal ?? 0 };

  type A = { msg: string; commit: () => void };
  const alerts: A[] = [];

  // 🦠 Uitbraak (opkomende flank) / ✅ voorbij (afgaande flank)
  if (uitbraakNu && !prev.uitbraak) {
    alerts.push({ msg: `🦠 <b>Uitbraak in de hive</b> — ${ziek.length} van de ${pop} Botty's zijn ziek: ` +
      ziek.map((b: any) => esc(b.naam)).join(", ") + ".", commit: () => { werk.uitbraak = true; } });
  } else {
    werk.uitbraak = uitbraakNu;
    if (!uitbraakNu && prev.uitbraak && ziek.length === 0) {
      alerts.push({ msg: "✅ <b>Uitbraak voorbij</b> — alle Botty's zijn weer gezond.", commit: () => {} });
    }
  }

  // ⚠️ Bijna-uitsterven (met hysterese: re-armt pas als de populatie echt hersteld is,
  // zodat geratel rond de vloer geen stroom meldingen geeft)
  if (laagNu && !prev.laag_pop) {
    alerts.push({ msg: `⚠️ <b>De hive is bijna uitgestorven</b> — nog maar ${pop} Botty's over.`,
      commit: () => { werk.laag_pop = true; } });
  } else if (pop >= HERSTEL_POP) {
    werk.laag_pop = false;
  } else {
    werk.laag_pop = !!prev.laag_pop;
  }

  // 🧬 Recordgeneratie-mijlpaal
  if (nieuweMijlpaal > (prev.gen_mijlpaal ?? 0) && nieuweMijlpaal >= GEN_STAP) {
    const oudste = bottys.find((b: any) => (b.generatie ?? 0) === maxGen);
    alerts.push({ msg: `🧬 <b>Mijlpaal: generatie ${nieuweMijlpaal}</b> — de hive leeft nu in generatie ${maxGen}` +
      (oudste ? " (" + esc(oudste.naam) + ")" : "") + ".", commit: () => { werk.gen_mijlpaal = nieuweMijlpaal; } });
  }

  // 🪞 Merkproef (zelfherkenning) — per nieuw bid
  for (const b of bottys) {
    if ((b.zelfBevestigd ?? 0) > 0 && b.bid && !merkSet.has(b.bid)) {
      const naam = b.naam, bid = b.bid as string;
      alerts.push({ msg: `🪞✨ <b>${esc(naam)}</b> heeft de merkproef gehaald — ze herkent zichzelf in de spiegel.`,
        commit: () => { merkSet.add(bid); } });
    }
  }

  let sent = 0;
  for (const a of alerts.slice(0, MAX_ALERTS_PER_RUN)) {
    if (!(await tgSend(a.msg))) break; // mislukking → staat schuift niet mee; volgende run opnieuw
    a.commit(); sent++;
  }

  werk.merk_bids = [...merkSet].slice(-200);
  await supa.from("tg_alert_state").upsert({ id: "main", state: werk, updated_at: new Date().toISOString() });
  return { alerts: sent };
}

Deno.serve(async (req) => {
  if (!SWEEP_KEY || req.headers.get("x-sweep-key") !== SWEEP_KEY) {
    return new Response("forbidden", { status: 403 });
  }
  if (!TG_TOKEN || !TG_CHAT) {
    return new Response(JSON.stringify({ skipped: "TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID not set" }),
      { headers: { "Content-Type": "application/json" } });
  }

  const supa = createClient(SUPABASE_URL, SERVICE_ROLE);
  const { data: st } = await supa.from("notify_state").select("*").eq("id", "telegram").maybeSingle();

  const [{ data: maxG }, { data: maxL }] = await Promise.all([
    supa.from("geboorten").select("id").order("id", { ascending: false }).limit(1),
    supa.from("levens").select("id").order("id", { ascending: false }).limit(1),
  ]);
  const curG: number = maxG?.[0]?.id ?? 0;
  const curL: number = maxL?.[0]?.id ?? 0;

  if (!st) {
    await supa.from("notify_state").upsert({ id: "telegram", last_geboorte: curG, last_leven: curL });
    return new Response(JSON.stringify({ seeded: { last_geboorte: curG, last_leven: curL } }),
      { headers: { "Content-Type": "application/json" } });
  }

  const lastG: number = st.last_geboorte ?? 0;
  const lastL: number = st.last_leven ?? 0;

  const [{ data: births }, { data: deaths }] = await Promise.all([
    supa.from("geboorten").select("id,kind_naam,generatie,oudera_naam,ouderb_naam,genome,naam_herkomst")
      .gt("id", lastG).order("id", { ascending: true }).limit(300),
    supa.from("levens").select("id,naam,oorzaak,generatie,kinderen,leeftijd_sec,genome")
      .gt("id", lastL).order("id", { ascending: true }).limit(300),
  ]);

  type Item = { kind: "b" | "d"; id: number; naam: string; text: string; kaart: Kaart; markup?: any };
  const items: Item[] = [];
  for (const b of births ?? []) {
    const ouderNamen = [b.oudera_naam, b.ouderb_naam].filter(Boolean) as string[];
    const oudersRaw = ouderNamen.join(" & ") || "onbekend";
    const oudersCaption = ouderNamen.map(esc).join(" & ") || "onbekend";
    items.push({
      kind: "b", id: b.id, naam: b.kind_naam,
      kaart: { kind: "b", naam: b.kind_naam, sekse: sekseVan(b.kind_naam), fase: "young",
        gen: b.generatie, genen: genenUit(b.genome, b.kind_naam), ouders: oudersRaw },
      text: `👶 <b>${esc(b.kind_naam)}</b> is geboren (generatie ${esc(b.generatie)}) — kind van ${oudersCaption}.` +
        (b.naam_herkomst?.uitleg ? `\n💡 <i>${esc(String(b.naam_herkomst.uitleg).slice(0, 400))}</i>` : ""),
      markup: careKnoppen(b.kind_naam),   // verzorg de pasgeborene met één tik
    });
  }
  for (const d of deaths ?? []) {
    const ziekte = d.oorzaak === "ziek" || d.oorzaak === "ziekte";
    const emoji = ziekte ? "🦠" : "🕯️";
    const oorz = oorzaakTekst(d.oorzaak);
    const fase = d.oorzaak === "ouderdom" ? "elder" : "adult";
    const nk = Number(d.kinderen) || 0;
    const kinderen = `${nk} ${nk === 1 ? "kind" : "kinderen"} nagelaten`;
    items.push({
      kind: "d", id: d.id, naam: d.naam,
      kaart: { kind: "d", naam: d.naam, sekse: sekseVan(d.naam), fase,
        gen: d.generatie, genen: genenUit(d.genome, d.naam), oorzaak: oorz,
        leeftijd: fmtLeeftijd(d.leeftijd_sec), kinderen },
      text: `${emoji} <b>${esc(d.naam)}</b> is overleden — ${oorz}, generatie ${esc(d.generatie)}, ${nk} kinderen nagelaten.`,
    });
  }

  let sentG = lastG, sentL = lastL, photos = 0, texts = 0;
  for (const it of items.slice(0, MAX_PER_RUN)) {
    const png = it.naam ? await renderCard(it.kaart) : null;
    let ok = false;
    if (png) { ok = await tgPhoto(png, it.text, it.markup); if (ok) photos++; }
    if (!ok) { ok = await tgSend(it.text, it.markup); if (ok) texts++; }
    if (!ok) break; // volledige mislukking → watermerk schuift niet voorbij; volgende run opnieuw
    if (it.kind === "b") sentG = Math.max(sentG, it.id);
    else sentL = Math.max(sentL, it.id);
  }

  if (sentG !== lastG || sentL !== lastL) {
    await supa.from("notify_state").update({ last_geboorte: sentG, last_leven: sentL }).eq("id", "telegram");
  }

  const alertInfo = await alertsCheck(supa);

  return new Response(
    JSON.stringify({ births: (births ?? []).length, deaths: (deaths ?? []).length, photos, texts, ...alertInfo }),
    { headers: { "Content-Type": "application/json" } },
  );
});
