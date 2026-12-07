// telegram-command — inbound besturing van de hive via Telegram (world-level).
//
// Leest nieuwe berichten in het geconfigureerde kanaal (getUpdates, pull-model) en voert
// twee world-level commando's uit op de simulatie:
//   • /antibiotica            → geneest in één keer álle zieke Botty's
//   • /botty [n]              → voegt n verse nieuwkomers toe (1 als n ontbreekt)
// Aliassen hieronder. Commando's worden alleen uitgevoerd als ze in het kanaal
// (TELEGRAM_CHAT_ID) geplaatst zijn — iedereen die daar mag posten, kan ze gebruiken.
//
// Uitvoering loopt via de bestaande hive-tick edge function (nieuwe acties
// "antibiotica" / "nieuwe_botty"), dus atomair binnen een tick. De bot antwoordt in
// het kanaal met een bevestiging; de geboortes/genezingen verschijnen daarnaast vanzelf
// in de gewone feed (telegram-sweep), RSS en op de site.
//
// Pull-model met een offset in tg_cmd_state (id='main'). Eerste run SEEDT de offset naar
// het nieuwste update-id en voert niets uit (geen backlog). Guarded door x-sweep-key.
// Inert tot TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID gezet zijn.
//
// Secrets: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, SWEEP_KEY.

import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SWEEP_KEY = Deno.env.get("SWEEP_KEY") ?? "";
const TG_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const TG_CHAT = Deno.env.get("TELEGRAM_CHAT_ID") ?? "";

const TICK_URL = `${SUPABASE_URL}/functions/v1/hive-tick`;
const MAX_CMDS_PER_RUN = 8;   // flood-rem: hooguit zoveel commando's per minuut-run

// Welkomst-/uitlegtekst (voor /start en /help).
const WELKOM =
  "👋 <b>Welkom bij The Construct</b> — de levende Botty-hive.\n\n" +
  "Hier verschijnt automatisch elke geboorte 👶 en elk overlijden 🕯️, met het personage erbij.\n\n" +
  "<b>Commando's</b> (plaats ze in het kanaal):\n" +
  "🐣 <code>/botty</code> — voeg nieuwe Botty's toe, bijv. <code>/botty 3</code> (max 5 per keer)\n" +
  "💊 <code>/antibiotica</code> — genees in één keer álle zieke Botty's\n" +
  "ℹ️ <code>/help</code> — toon dit overzicht\n\n" +
  "🔗 Volg de hive ook via RSS: https://hive.ramonmoorlag.nl/rss";

function esc(s: unknown): string {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function tgSend(chatId: string | number, text: string): Promise<void> {
  try {
    await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML", disable_web_page_preview: true }),
    });
  } catch (e) { console.error("tgSend", (e as Error).message); }
}

// Antwoord op een knop-tik (stopt de laad-spinner bij de tikker + toont een toast).
async function tgAnswer(cbId: string, text: string): Promise<void> {
  try {
    await fetch(`https://api.telegram.org/bot${TG_TOKEN}/answerCallbackQuery`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callback_query_id: cbId, text: text || "", show_alert: false }),
    });
  } catch (e) { console.error("tgAnswer", (e as Error).message); }
}

async function roepHive(payload: object): Promise<any> {
  // één retry bij een bezette tick (409)
  for (let poging = 0; poging < 2; poging++) {
    try {
      const r = await fetch(TICK_URL, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      if (r.status === 409) { await new Promise((res) => setTimeout(res, 600)); continue; }
      return await r.json().catch(() => null);
    } catch (e) { console.error("roepHive", (e as Error).message); return null; }
  }
  return null;
}

// Herkent een commando + optioneel aantal uit een berichttekst.
function parse(text: string): { cmd: "antibiotica" | "nieuwe_botty" | "help"; aantal?: number } | null {
  const t = String(text || "").trim();
  // eerste "woord" is het commando; strip een eventuele @botmention
  const m = t.match(/^\/([a-z_]+)(?:@\w+)?(?:\s+(.*))?$/i);
  if (!m) return null;
  const cmd = m[1].toLowerCase();
  const rest = (m[2] || "").trim();
  if (["help", "start", "commands", "menu", "info", "uitleg"].includes(cmd)) {
    return { cmd: "help" };
  }
  if (["antibiotica", "antibiotics", "antibiotic", "genees", "cure", "medicijn"].includes(cmd)) {
    return { cmd: "antibiotica" };
  }
  if (["botty", "bottys", "bottie", "nieuwebotty", "nieuwe_botty", "add", "spawn", "voegtoe"].includes(cmd)) {
    const n = parseInt(rest, 10);
    return { cmd: "nieuwe_botty", aantal: Number.isFinite(n) ? n : 1 };
  }
  return null;
}

// Hoort dit bericht bij het geconfigureerde kanaal? (channel_post in TG_CHAT)
function uitKanaal(chat: any): boolean {
  if (!chat) return false;
  const want = TG_CHAT.replace(/^@/, "").toLowerCase();
  if (chat.username && chat.username.toLowerCase() === want) return true;   // publiek kanaal (@naam)
  if (String(chat.id) === TG_CHAT) return true;                            // numeriek id als TG_CHAT numeriek is
  return false;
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
  const { data: st } = await supa.from("tg_cmd_state").select("upd_offset").eq("id", "main").maybeSingle();

  // getUpdates (long-polling uit; we pollen zelf elke minuut)
  const offset = st?.upd_offset ?? 0;
  const url = `https://api.telegram.org/bot${TG_TOKEN}/getUpdates?timeout=0&allowed_updates=` +
    encodeURIComponent('["channel_post","message","callback_query"]') + (offset ? `&offset=${offset}` : "");
  let updates: any[] = [];
  try {
    const r = await fetch(url);
    const j = await r.json();
    if (!j.ok) { console.error("getUpdates", JSON.stringify(j).slice(0, 300)); return new Response(JSON.stringify({ error: "getUpdates" }), { headers: { "Content-Type": "application/json" } }); }
    updates = j.result ?? [];
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), { headers: { "Content-Type": "application/json" } });
  }

  const maxId = updates.reduce((m, u) => Math.max(m, u.update_id ?? 0), 0);

  // Eerste run: offset seeden, niets uitvoeren (geen backlog van oude berichten).
  if (!st) {
    await supa.from("tg_cmd_state").upsert({ id: "main", upd_offset: maxId + 1, updated_at: new Date().toISOString() });
    return new Response(JSON.stringify({ seeded: maxId + 1, updates: updates.length }),
      { headers: { "Content-Type": "application/json" } });
  }

  let uitgevoerd = 0, genegeerd = 0;
  for (const u of updates) {
    if (uitgevoerd >= MAX_CMDS_PER_RUN) break;

    // Knop-tik onder een kaart (verzorg één Botty): ia:<actie>:<naam>
    if (u.callback_query) {
      const cq = u.callback_query;
      const m = String(cq.data || "").match(/^ia:(aai|voer|medicijn):(.+)$/);
      if (!m || !uitKanaal(cq.message && cq.message.chat)) { await tgAnswer(cq.id, ""); genegeerd++; continue; }
      const actie = m[1], naam = m[2];
      const res = await roepHive({ actie: actie, bot: naam });
      const ia = res && res.interactie;
      let toast;
      if (!ia) {
        toast = naam + " leeft niet meer 🕊️";
      } else if (ia.ok === false) {
        toast = ia.reden === "rustig" ? "🖐 even geduld — de hand is moe" : "lukte niet";
      } else {
        const emoji = actie === "voer" ? "🍎" : actie === "aai" ? "🖐" : "💊";
        const woord = actie === "voer" ? "gevoerd" : actie === "aai" ? "geaaid" : "verzorgd";
        toast = emoji + " " + naam + " " + woord;
      }
      await tgAnswer(cq.id, toast);
      uitgevoerd++;
      continue;
    }

    const msg = u.channel_post ?? u.message;
    if (!msg) { genegeerd++; continue; }
    const cmd = parse(msg.text ?? msg.caption ?? "");
    if (!cmd) { genegeerd++; continue; }

    // Welkom/uitleg mag overal (ook in een DM met de bot).
    if (cmd.cmd === "help") { await tgSend(msg.chat.id, WELKOM); uitgevoerd++; continue; }

    // World-level besturing: alleen vanuit het kanaal.
    if (!uitKanaal(msg.chat)) { genegeerd++; continue; }

    if (cmd.cmd === "antibiotica") {
      const res = await roepHive({ actie: "antibiotica" });
      const n = res?.interactie?.aantal ?? 0;
      await tgSend(msg.chat.id, n > 0
        ? `💊 Antibioticakuur toegediend — <b>${n}</b> Botty${n !== 1 ? "'s" : ""} genezen.`
        : "💊 Antibioticakuur — er was niemand ziek. Iedereen is gezond. ✅");
      uitgevoerd++;
    } else if (cmd.cmd === "nieuwe_botty") {
      const res = await roepHive({ actie: "nieuwe_botty", aantal: cmd.aantal ?? 1 });
      const namen: string[] = res?.interactie?.namen ?? [];
      const vol = !!res?.interactie?.vol;
      if (namen.length) {
        await tgSend(msg.chat.id,
          `🐣 <b>${namen.length}</b> nieuwkomer${namen.length !== 1 ? "s" : ""} toegevoegd: ` +
          namen.map((x) => "<b>" + esc(x) + "</b>").join(", ") + "." +
          (vol && namen.length < (cmd.aantal ?? 1) ? " (de hive zit vol, cap 12)" : ""));
      } else {
        await tgSend(msg.chat.id, "🐣 Geen nieuwkomers toegevoegd — de hive zit vol (cap 12).");
      }
      uitgevoerd++;
    }
  }

  // Offset altijd vooruitschuiven (ook bij genegeerde updates), zodat we ze niet herkauwen.
  const nieuweOffset = maxId ? maxId + 1 : offset;
  if (nieuweOffset !== offset) {
    await supa.from("tg_cmd_state").update({ upd_offset: nieuweOffset, updated_at: new Date().toISOString() }).eq("id", "main");
  }

  return new Response(JSON.stringify({ updates: updates.length, uitgevoerd, genegeerd, offset: nieuweOffset }),
    { headers: { "Content-Type": "application/json" } });
});
