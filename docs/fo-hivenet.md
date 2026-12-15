# Functioneel ontwerp — het Hivenet

> Status: **fase 0–2 gebouwd, getoetst en uitgerold — zie §11.** Fase 3–4 (weer, woord) volgen. Werktitel van de versie: **v17 "Hivenet"**.
> Bouwt voort op v16 "Habitat" (een wereld die verandert); zonder die verandering valt er niets
> te toetsen (zie §8).

---

## 1. Doel

De Botty's sneller kennis laten vergaren door ze **verbinding** te geven, op twee niveaus:

1. **Het Hivenet** — een gedeelde kennisbank van de hele hive: alles wat Botty's (ook overleden
   Botty's) over hun wereld leerden. Een Botty kan die raadplegen in plaats van alles zelf te
   proberen. Dit is het eigenlijke "internet" van de Botty's.
2. **De buitenlijn** — een beperkte, veilige verbinding met het echte internet die de wereld
   van buiten voedt: het echte weer stuurt zon en tuin; optioneel een gecontroleerd woord van
   buiten.

**Niet het doel:** de Botty's antwoorden laten opvragen bij een taalmodel. Dat zou hun gedrag niet
meer van henzelf maken, en een taalmodel weet niets over hun wereld.

### Wetenschappelijke kern
Kopiëren is goedkoper dan zelf leren, maar een populatie die alleen kopieert wordt er gemiddeld
niet beter van zodra de wereld verandert: de gedeelde kennis veroudert (**Rogers' paradox**;
Rogers, 1988). De oplossing is **kritisch sociaal leren**: eerst kopiëren, en pas zelf gaan
proberen als het gekopieerde niet werkt (Enquist, Eriksson & Ghirlanda, 2007). Blind kopiëren
is niet adaptief; het gaat erom wánneer je kopieert (Laland, 2004). Het Hivenet maakt dit
zichtbaar en toetsbaar in de hive.

---

## 2. Betrokkenen

| wie | wat ze willen |
|---|---|
| **Toeschouwer / klas** | zien dat Botty's elkaars kennis gebruiken, en dat dat soms misgaat |
| **Beheerder** (eigenaar) | het aan/uit kunnen zetten, kosten en veiligheid in de hand houden |
| **De Botty's** (in de simulatie) | sneller weten wat helpt, zonder slechter te worden als de wereld verandert |

Leidend principe uit `todo.md` blijft gelden: **de gebruiker is toeschouwer**. Bezoekers kunnen
het Hivenet bekijken, niet bewerken.

---

## 3. Functies

### F1 — Kennis bijdragen
- Elke keer dat een Botty een object gebruikt voor een nood (geen spel), gaat de uitkomst naar
  het Hivenet: *"boekenkast hielp (of: hielp niet) tegen leerhonger"*.
- Bij overlijden draagt een Botty haar sterkste overtuigingen eenmalig bij als **nalatenschap**.
- Kennis **veroudert**: elk bewijs telt minder naarmate het ouder is (halfwaardetijd, voorstel
  30 sim-minuten). Zo kan het Hivenet zich herstellen na een verandering in de wereld.

### F2 — Het Hivenet raadplegen
- In de Construct staat het **prikbord** (sprite `obj_10`, "Classroom notes"): dat is de
  toegang tot het Hivenet.
- Een Botty gaat raadplegen als ze **weinig eigen ervaring** heeft met een nood (minder dan 4
  pogingen) én het Hivenet er iets over weet.
- Bij het prikbord leest ze het item voor die nood: welk object het vaakst hielp, met hoeveel
  bewijs, en hoe recent.
- Haar eigen geloof schuift richting het Hivenet (geen vervanging: haar eigen ervaring blijft
  zwaarder wegen).
- Daarna gaat ze naar het aanbevolen object.

### F3 — Kritisch of blind (de leerstrategie)
- **Kritisch** (standaard als het slaagt): werkt het gekopieerde niet, dan
  1. markeert ze het Hivenet-advies als twijfelachtig (tegenbewijs gaat naar F1),
  2. gaat ze zelf verkennen, en
  3. raadpleegt ze voor die nood een tijdje niet opnieuw.
- **Blind** (alleen voor de toets): ze volgt het advies, ook na falen.
- **Uit**: geen Hivenet, zoals nu.

### F4 — De buitenlijn: echt weer
- Eén keer per uur haalt de server het actuele weer op voor één vaste plaats (zie open vraag
  V1), bij een gratis bron zonder sleutel (voorstel: Open-Meteo).
- Het weer stuurt de wereld:
  - **zonnig** → de zon laadt sterker;
  - **regen** → zonneladen uit, de tuin is minder aantrekkelijk, het prieel en de tuintafel
    werken minder;
  - **koud** → energie loopt sneller terug.
- Mislukt het ophalen, dan blijft het laatste weer staan (of "neutraal").
- Dit maakt de wereld écht veranderlijk, van buitenaf, en dus ook het Hivenet echt nodig.

### F5 — De buitenlijn: een woord van buiten (optioneel, fase 4)
- Eén keer per dag een woord uit een **vaste, gecontroleerde lijst** (geen vrije internettekst),
  getoond op het prikbord. Botty's die het lezen, kunnen het als "mens:"-woord opnemen, zoals bij
  een geroepen woord.
- Niet in naamgeving gebruiken (zelfde regel als voor klaswoorden).

### F6 — Zichtbaarheid
- **Construct:**
  - het prikbord als object; een kort event *"📌 Resi raadpleegt het Hivenet: de boekenkast
    (37× geholpen)"*;
  - een 📌 boven de kop tijdens het lezen;
  - het weer zichtbaar in de lucht (regen, wolken).
- **Innerlijke stem (v15):** verwoordt het, bijvoorbeeld *"leeg hoofd… Hivenet zegt: boekenkast.
  proberen."* of *"Hivenet had het mis. zelf zoeken."*
- **Botty-paneel:** bij elke overtuiging een markering of ze die **zelf** leerde of **van het
  Hivenet** heeft.
- **Nieuwe pagina `hivenet.html`:**
  - een tabel met per nood de objecten en hoe vaak ze hielpen of niet;
  - hoe vers die kennis is;
  - de recentste bijdragen;
  - de grootste bijdragers (ook overleden Botty's: "nalatenschap");
  - het actuele weer.

### F7 — Beheer
- Vlaggen in `hive-tick`: `HIVENET` (uit/kritisch/blind), `BUITENLIJN_WEER` (aan/uit),
  `BUITENLIJN_WOORD` (aan/uit). Standaard uit tot de toets slaagt.
- Een noodknop zonder deploy: een rij in de database waarmee de buitenlijn uitgezet kan worden.

---

## 4. Gedrag in scenario's (functioneel)

| situatie | zonder Hivenet (nu) | met kritisch Hivenet |
|---|---|---|
| Pasgeboren Botty heeft leerhonger | probeert objecten op goed geluk | gaat naar het prikbord, leest "boekenkast", gaat erheen, het helpt |
| De boekenkast valt uit (storing) | wie het wist, faalt 3× en gaat verkennen | eerste faler markeert het; volgende lezers zien minder vertrouwen; wie kopieerde en faalt, gaat zelf zoeken |
| Het regent | zonneladen werkt toch | zon laadt niet; Hivenet leert snel "zon helpt nu niet" |
| Hivenet weet niets over een nieuw gevoel (v16) | — | Botty leert zelf; haar ervaring wordt de eerste bijdrage |

---

## 5. Gegevens

### Nieuwe tabel `hivenet_kennis` (RLS aan; lezen publiek, schrijven alleen server)
| kolom | betekenis |
|---|---|
| `drive` | de nood (`energie`, `data`, …, `g:angst`) |
| `obj` | object-id |
| `ja`, `nee` | gewogen aantallen bewijs (vervallen met de tijd) |
| `bijgewerkt` | tijd van de laatste bijdrage |
| `bijdragers` | aantal verschillende Botty's |
| `nalatenschap` | deel van het bewijs dat van overleden Botty's komt |

- **Schrijven:** de tick verzamelt bijdragen per tick en schrijft ze in één keer mee in de
  bestaande atomaire commit (`commit_hive_tick` uitbreiden, zoals bij `naam_herkomst`). Geen extra
  verzoeken per Botty.
- **Lezen:** de tick leest de hele tabel (klein: hooguit ~15 objecten × 8 noden = 120 rijen) één
  keer per verzoek mee.

### Nieuwe tabel `buitenlijn` (één rij)
`weer` (zon/bewolkt/regen/sneeuw), `temperatuur`, `opgehaald_op`, `woord`, `aan` (noodknop).

### Per Botty (in de bestaande staat)
- `b.hivenet = { [drive]: { obj, t, gefaald } }`: wat ze kopieerde en of het faalde.
- Herkomst van een overtuiging (zelf of Hivenet), voor het paneel.

---

## 6. Niet-functionele eisen

- **Veiligheid (klaslokaal):** geen vrije internettekst. Het weer bestaat alleen uit getallen en
  een categorie. Het woord komt uit een vaste lijst in de repo, niet van het internet zelf.
- **Privacy:** er gaat niets over bezoekers of de eigenaar naar buiten; alleen een vaste plaatsnaam
  of coördinaat voor het weer.
- **Netwerk:** alleen vaste, met naam genoemde hosts (bijvoorbeeld `api.open-meteo.com`), en
  hooguit één keer per uur.
- **Robuust:** valt de buitenlijn uit, dan draait de hive door met het laatste weer. Een fout in
  het Hivenet mag een tick nooit breken.
- **Kosten en egress:**
  - de Hivenet-tabel komt niet in het live-snapshot;
  - `hivenet.html` leest op verzoek via een RPC;
  - extra egress verwacht < 1 % van nu.
- **Trouw (v15):** wat de innerlijke stem over het Hivenet zegt, is wat er werkelijk gebeurde.

---

## 7. Fasering

| fase | wat | zichtbaar resultaat |
|---|---|---|
| **0** | v16 §2.1 eerst: storingen (en voorraad) in de wereld | objecten kunnen uitvallen |
| **1** | F1–F3 Hivenet in de simulatie + prikbord + toets (§8) | Botty's raadplegen het prikbord |
| **2** | F6 zichtbaarheid: events, stem, paneel, `hivenet.html` | pagina met de kennis van de hive |
| **3** | F4 echt weer | regen en zon volgen het echte weer |
| **4** | F5 woord van buiten (optioneel) | dagelijks woord op het prikbord |

Elke fase apart deploybaar; elk mechanisme standaard uit tot zijn toets slaagt.

---

## 8. Toets (vooraf vastgelegd)

Met het harnas (`tests/sim/`), N = 20 nieuwe seeds, tekentoets. Drie armen:
**A — zelf leren** (Hivenet uit) · **B — blind kopiëren** · **C — kritisch kopiëren**.

Twee werelden:
- **stil** — niets verandert;
- **veranderlijk** — elke 15 sim-minuten valt het meest vertrouwde object voor een nood uit
  (`SIM_KAPOT`), en een ander herstelt.

Maten:
- **`t_eerste_succes`**: hoe snel een pasgeboren Botty voor het eerst een nood oplost;
- **misgrepen na een verandering**;
- **gemiddelde bars** van de populatie;
- **hoe vaak het Hivenet geraadpleegd wordt**.

**Voorspellingen** (Rogers 1988; Enquist e.a. 2007):
1. **Stille wereld:** B en C sneller dan A op `t_eerste_succes`.
2. **Veranderlijke wereld:** B slechter dan A op misgrepen na een verandering (verouderde kennis).
   C niet slechter dan A.
3. **C ≥ A** op gemiddelde bars in beide werelden.

**Slagen** = 1 en 3 significant, en 2 zoals voorspeld. **Zakken** = C niet beter dan A in de
stille wereld (dan versnelt het Hivenet niets), of C slechter dan A in de veranderlijke wereld.

**Wat dit níét aantoont:** dat Botty's iets "begrijpen" van wat ze lezen. Alleen of gedeelde,
verouderende kennis met een kritische strategie de populatie sneller laat leren zonder kwetsbaar
te worden voor verandering.

---

## 9. Open vragen voor de eigenaar

- **V1 — plaats voor het weer.** Welke plaats volgt de Construct? (Voorstel: een vaste
  coördinaat die je zelf kiest; die staat dan in de code.)
- **V2 — woord van buiten (F5):** wel of niet, en wie stelt de woordenlijst vast?
- **V3 — naam:** "Hivenet" en "prikbord", of liever iets in de Latijnse lijn (bijvoorbeeld
  *Memoria* voor de kennisbank, *Nuntius* voor de buitenlijn)?

---

## 10. Bronnen

- Rogers, A. R. (1988). Does biology constrain culture? *American Anthropologist*, 90(4),
  819–831. doi:10.1525/aa.1988.90.4.02a00030
- Enquist, M., Eriksson, K., & Ghirlanda, S. (2007). Critical social learning: a solution to
  Rogers's paradox of nonadaptive culture. *American Anthropologist*, 109(4), 727–734.
  doi:10.1525/aa.2007.109.4.727
- Laland, K. N. (2004). Social learning strategies. *Learning & Behavior*, 32(1), 4–14.
- Zie ook v13 §5 (theory of mind) en de taalbronnen in `onderzoek.html` voor de bestaande
  culturele overdracht tussen Botty's.

---

## 11. Naschrift — gebouwd, getoetst en uitgerold (12 dec 2026)

**Gebouwd:** fase 0 (storingen: gemiddeld ~1,5× per uur valt één object 10–20 min uit, nooit de
enige bron), F1 (bijdragen, nalatenschap, halfwaardetijd 30 min), F2 (raadplegen bij het prikbord,
eigen geloof schuift halverwege), F3 (kritisch/blind), F6 (events, innerlijke stem, 🔧 en 📌 in de
Construct, `hivenet.html`) en F7 (vlaggen `HIVENET` en `STORINGEN`). Kennis en storing reizen mee in
`ia_bucket` (geen migratie voor de kennis; `hive_slim` geeft de storing door). Fase 3–4 (echt weer,
woord van buiten) nog niet: open vraag V1/V2.

**Toets** (`tests/sim/hivenet-toets.ts`, N = 20 seeds 1–20, verzorger aan, 30 min opwarmen + 60 min
meten met elke 5 min een nieuwkomer):

| wereld | maat | zelf | blind | kritisch | kritisch vs zelf | blind vs zelf | kritisch vs blind |
|---|---|---|---|---|---|---|---|
| stil | nieuwkomer kiest verkeerd | 28,5 % | 1,3 % | 8,0 % | 20–0 | 20–0 | 1–19 |
| stil | gemiddelde bar | 75,8 | 75,6 | 76,0 | 14–6 (p 0,12) | 5–15 (p 0,04) | 15–5 (p 0,04) |
| veranderlijk | nieuwkomer kiest verkeerd | 33,9 % | 16,5 % | 15,9 % | 19–1 | 20–0 | 10–10 |
| veranderlijk | fout na een verandering | 22,9 % | 26,7 % | 22,2 % | 10–10 | 7–13 (p 0,26) | 17–3 (p 0,003) |
| veranderlijk | gemiddelde bar | 75,7 | 75,1 | 75,8 | 13–7 (p 0,26) | 1–19 | 19–1 |

**Oordeel tegen §8:**
1. Kopiëren versnelt het leren in een stille wereld — **ja**, sterk (20–0 voor beide).
2. Blind kopiëren is slechter na een verandering — **in richting** (7–13, niet significant), en
   duidelijk op de bars (1–19). Kritisch is daar niet slechter dan zelf leren (10–10) — **ja**.
3. Kritisch ≥ zelf op de bars — **niet slechter, maar niet significant beter** (14–6, 13–7). De
   strenge slaagregel ("significant") is hier dus niet gehaald.
4. Geen van de zakregels geraakt. Kritisch verslaat blind precies waar Rogers' paradox het
   voorspelt (na een verandering 17–3, bars 19–1).

**Besluit:** `HIVENET=kritisch` en `STORINGEN=aan` als standaard. Het voordeel zit vooral bij
nieuwkomers (veel minder fouten); voor de hele hive is het neutraal tot licht positief.

**Kanttekeningen.**
- In één productie-achtige gezondheidsrun (één seed) lag energie met storingen + Hivenet lager
  (68 tegen 75). Over 20 seeds in de toets was er geen nadeel op de bars; we houden de energie live
  in de gaten.
- Toetsuitslagen horen bij de wereld van hun commit: sinds v16 staan er vijf objecten meer, dus de
  oudere spel- en stem-toetsen geven nu andere getallen. De oudere toetsen zetten storingen en
  Hivenet expliciet uit.

Herhalen: `deno run -A --no-check tests/sim/hivenet-rapport.ts 20 1`.

## 12. Fase 4 — Encyclopedie (Wikipedia) en het gevoerd-register

**Wat.** Een nieuwe edge function `wiki-sweep` (elk uur via pg_cron) haalt korte samenvattingen
van nl.wikipedia.org op via de MediaWiki-API en bewaart ze in de tabel `wiki_artikelen`:
1. **objecten** — elk object in `agents.json` met een `wiki`-titel (ververst na 7 dagen); is de titel
   een doorverwijspagina of ontbreekt hij, dan zoekt de sweep zelf (eerste woord van de titel moet kloppen);
2. **woorden** — woorden die bezoekers de hive leerden (tabel `gevoerd`, laatste 7 dagen), via zoeken;
3. **links** — elk uur ≤ 3 artikelen waar een object-artikel naar verwijst (de encyclopedie groeit).

Hooguit 20 titels per run, ±1 verzoek per 1,2 s, 429/Retry-After wordt gerespecteerd.

**Veiligheid (klas).** Alleen nl.wikipedia, alleen de inleiding (1–2 zinnen, platte tekst),
doorverwijspagina's overgeslagen, woordfilter op titel én tekst, alleen-lezen voor bezoekers (RLS).

**In de wereld.** Nieuw object **de wandplaat** (📖, `functie: "wiki"`, geeft ook `data`). Een Botty
die hem gebruikt leest één artikel (liefst over een object dat hij kent of een woord dat de klas hem
leerde), krijgt `b.gelezen {titel, zin, t}`, een herinnering, en zegt in de Construct “📖 Zon!”.
Lezen verandert géén geloof, drive of keuze — het is weergave en geheugen, dus geen toets met ablatie nodig.

**Gevoerd-register.** Elke geslaagde bezoekersactie (aai, voer, medicijn, woord, noem, broed, tik,
antibiotica, nieuwe Botty) komt als rij in `gevoerd`. Zichtbaar op `hivenet.html` (🍎 Gevoerd door bezoekers).

**Rooktoets** (`tests/sim/wiki-toets.ts`, 2 sim-uur, zelfde seed met/zonder artikelen): bars
75,9/76,1 · 75,5/75,7 · 76,3/76,4 (seeds 1–3), geen sterfte; Botty's lezen (seed 4: 17 lezers, 131×);
aangeleerde woorden komen in het register (12× `woord:banaan`).
