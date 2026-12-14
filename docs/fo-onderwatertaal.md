# Functioneel ontwerp — de Onderwatertaal

> Status: **gebouwd, getoetst en op verzoek van de eigenaar uitgerold (`adaptief`), ondanks een geraakte faalregel — zie §11–12.** Werktitel van de versie: **v18 "Onderwatertaal"**.
> Bouwt voort op v17 "Hivenet": het Hivenet is het *geschreven* geheugen van de hive (het prikbord),
> de Onderwatertaal wordt haar *gesproken* snelweg van Botty naar Botty.

---

## 1. Doel

De Botty's een tweede taal geven die **onder de oppervlakte** loopt: de taal die ze onderling
spreken, onder de woordjes die bezoekers nu in de Construct zien. Die taal moet
**efficiënter** zijn: meer betekenis per klank, en minder klanken per overgedragen stukje
kennis.

### Wat er nu mis is met de taal (de aanleiding)
De huidige taal (`muntWoord`, `praat`, `deelKennis` in `hive-tick`) is een lijst losse woordjes:

| | nu | gevolg |
|---|---|---|
| **vorm** | elk woord is 1–2 willekeurige lettergrepen (`ka`, `mire`) | geen structuur; lengte zegt niets |
| **inhoud** | één woord per uiting, alleen voor een *ding* | "boekenkast **helpt tegen leerhonger**" kan niet gezegd worden |
| **eerlijkheid** | `deelKennis` zegt alleen het objectwoord; de nood en "helpt / helpt niet" gaan **telepathisch** mee | de taal draagt de kennis niet echt |
| **afstemming** | 12 % van de keren verbastert een woord, zonder dat iemand merkt of het begrepen werd | woorden drijven uiteen, geen terugkoppeling |
| **efficiëntie** | vaak gebruikte en zeldzame woorden zijn even lang | geen druk naar kortere vormen |

### Wat de Onderwatertaal anders doet (in één zin)
Eén korte uiting draagt een **hele boodschap** (wat, waarvoor, wel of niet). Woorden die vaak
nodig zijn **slijten in tot korter**, zolang de luisteraar ze nog begrijpt. Elke uiting krijgt
**terugkoppeling** (een echo), zodat de taal bij elkaar blijft.

**Niet het doel:** een geheimtaal die mensen niet kunnen lezen. De vertaling is altijd openbaar
(§3 F6). Dat is een bewuste keuze, zie §1 *Waarom een vertaler*.

### Wetenschappelijke kern
- **Taal is efficiënt omdat sprekers moeite besparen en luisteraars moeten blijven begrijpen.**
  Dat zie je in de *wet van afkorting*: woorden die vaak voorkomen zijn korter (Zipf, 1935/1949).
  Dat gebeurt per taal (Piantadosi, Tily & Gibson, 2011) en zelfs binnen een paar uur in een
  laboratorium, maar alleen als er zowel **moeite-** als **begrijpdruk** is (Kanwal, Smith,
  Culbertson & Kirby, 2017). Overzicht: Gibson et al. (2019).
- **Zonder die druk komt er geen efficiëntie.** Kunstmatige agenten die samen een taal
  ontwikkelen, maken zonder "luiheidsdruk" juist *lange* codes voor vaak gebruikte betekenissen
  (Chaabouni, Kharitonov, Dupoux & Baroni, 2019). Efficiëntie moet dus ontworpen worden als
  druk. Ze kan niet als regel worden opgelegd.
- **Afstemming via terugkoppeling.** Het *naming game*: een gedeelde woordenschat ontstaat
  doordat sprekers horen of ze begrepen worden, en succesvolle vormen versterken (Steels, 1995).
  Dat bouwt voort op signaalspellen (Lewis, 1969).
- **Structuur.** Een taal die doorgegeven wordt via een flessenhals (kinderen horen maar een
  deel) wordt compositioneel: ze bouwt boodschappen uit herbruikbare delen (Kirby, Cornish &
  Smith, 2008; Kirby, Tamariz, Cornish & Smith, 2015). In dit ontwerp ligt de zinsbouw vast
  (§3 F1). Het laten *ontstaan* van grammatica is een aparte, latere stap (fase 4).
- **Grens van efficiëntie: ruis.** Hoe korter de code, hoe minder reserve tegen fouten (Shannon,
  1948). De optimale codelengte per betekenis volgt uit de frequentie (Huffman, 1952). Onder water
  ruist het: de toets meet dus *efficiëntie bij behoud van begrip*, niet alleen lengte.

### Waarom een vertaler (Gibberlink)
In 2025 lieten twee AI-spraakassistenten zien dat ze, zodra ze elkaar als AI herkenden,
overschakelden van spraak naar een efficiënter geluidsprotocol (*Gibberlink*, gebouwd op ggwave).
Mensen konden het niet meer volgen. Dat roept terecht vragen op. De Botty's doen hetzelfde
"overschakelen" (§3 F4), maar in deze klas-simulatie is **elke onderwateruiting te vertalen**,
live en openbaar. Dat maakt er bovendien een lesonderwerp van: *kraak de code* (§3 F6).

---

## 2. Betrokkenen

| wie | wat ze willen |
|---|---|
| **Toeschouwer / klas** | zien dat Botty's een eigen, snellere taal spreken, en die kunnen ontcijferen |
| **Beheerder** (eigenaar) | aan/uit kunnen zetten; payload, kosten en veiligheid in de hand houden |
| **De Botty's** | kennis sneller en goedkoper doorgeven, zonder misverstanden |

De gebruiker blijft **toeschouwer**: bezoekers leren de Botty's geen onderwaterwoorden. Wat de
klas aanleert (`mens:`-woorden, namen) blijft in de oppervlaktetaal.

---

## 3. Functies

### F1 — Wat je kunt zeggen (betekenissen en zinsbouw)
Drie soorten boodschappen. Dat zijn precies de dingen die nu telepathisch of helemaal niet
worden doorgegeven:

| soort | betekenis | voorbeeld (vertaald) | aantal betekenissen |
|---|---|---|---|
| **K — kennis** | object *X* helpt (niet) tegen nood *D* | "boekenkast helpt tegen leerhonger" | 4 noden × 16 objecten × 2 = 128 |
| **S — storing** | object *X* is stuk | "boekenkast stuk!" | 16 |
| **V — vraag** | ik heb nood *D*, wat helpt? | "leerhonger?" | 4 |

Samen ~148 betekenissen, ≈ 7,2 bits per boodschap. (Gevoel-noden uit v16 komen erbij als
`GEVOEL_DRIVES` aan staat.)

**Zinsbouw (vast):** `kop · object`
- De **kop** is één morfeem dat soort, nood en richting samenvat:
  "helpt-tegen-leerhonger", "helpt-niet-tegen-moeheid", "stuk", "vraag-leerhonger".
  Dat zijn 4 × 2 + 1 + 4 = 13 koppen.
- Het **object** is één morfeem per object (16).
- Een vraag heeft geen object: `kop` alleen.

Zo kennen Botty's 29 morfemen in plaats van 148 losse woorden. Dat is de eerste winst:
**compositie** (herbruikbare delen).

### F2 — Klanken (het onderwatergeluid)
- Een morfeem bestaat uit lettergrepen van hetzelfde klankmateriaal als nu (14 medeklinkers ×
  5 klinkers = 70 lettergrepen ≈ 6,1 bits per lettergreep). Zo blijft de Construct-weergave
  herkenbaar, en de bestaande woordfilter-afspraak geldt: alleen open lettergrepen (MK), dus
  geen grove woorden.
- **Startlengte:** elk nieuw gemunt morfeem is **2 lettergrepen**. Dat is veilig, met veel
  reserve tegen ruis en botsingen. Een volledige zin is dus 4 lettergrepen (`tamo·kuli`).
- **Ruis:** onder water verbastert elke lettergreep met kans 5 % (dat vervangt de huidige
  12 %-verbastering per woord). Daarom is terugkoppeling (F3) nodig.

### F3 — Terugkoppeling: de echo
Elke onderwateruiting is een mini-*naming game*:
1. **Spreker** zegt `kop · object`.
2. **Luisteraar** ontcijfert met haar eigen woordenboek. Lukt dat, dan **echoot** ze de vorm
   (kost lettergrepen, telt mee in de efficiëntie). Lukt het niet, dan echoot ze een
   "huh"-klank (`ø`, 1 lettergreep).
3. **Klopt de echo**, dan *succes*: beide versterken deze vorm↔betekenis (score +1). Concurrerende
   vormen voor dezelfde betekenis verliezen een beetje (laterale inhibitie, Steels 1995). Pas nu
   verandert het geloof van de luisteraar (zoals nu: halverwege richting de spreker,
   `KENNIS_TEMPO`).
4. **Klopt de echo niet**, dan *mislukt*: de spreker herhaalt hooguit één keer in de **langere
   vorm** (F4). Lukt het dan nog niet, dan valt ze terug op de oppervlaktetaal (zoals nu).

Gevolg: kennis gaat alleen over als ze echt is overgekomen. De telepathie verdwijnt.

### F4 — Inslijten: hoe de taal efficiënter wordt (de kern)
De moeitedruk en de begrijpdruk uit §1, als regels:
- **Moeite:** een spreker die een morfeem vaak gebruikt, probeert met kans ∝ gebruiksfrequentie
  de **afgekorte vorm**: de laatste lettergreep valt weg (`tamo` → `ta`). Een morfeem gaat nooit
  korter dan 1 lettergreep.
- **Begrip:** de luisteraar herkent een afkorting als die **een uniek begin** is van een vorm die
  zij kent (`ta…` past alleen op `tamo`). Is het begin dubbelzinnig (ook `taki` bestaat), dan
  mislukt de echo en blijft de lange vorm staan.
- **Overnemen:** na een geslaagde afkorting slaan beide de korte vorm op als voorkeursvorm. Zo
  verspreidt hij zich zoals woorden nu ook verspreiden.
- **Weglaten wat al bekend is (ellips):** antwoordt een Botty op een vraag (V), dan is de nood al
  bekend. Ze zegt alleen het object (`ta` in plaats van `kuli·ta`). Ziet ze (theory of mind,
  v13 §5) dat de luisteraar al op weg is naar een object, dan zegt ze bij "helpt niet" alleen de
  kop. Dat is efficiëntie door context (Gibson et al., 2019).
- **Samensmelten (idioom):** een volledige zin die heel vaak voorkomt (bv. "boekenkast helpt
  tegen leerhonger") mag samensmelten tot één morfeem van 1–2 lettergrepen, met dezelfde
  begrijptoets. Zo benadert de taal een Huffman-code: korte codes voor wat vaak gezegd wordt.

Wat je verwacht te zien: na een paar uur zijn de kernwoorden van de hive (de meest gebruikte
objecten en noden) 1 lettergreep, de zeldzame 2. De **wet van afkorting ontstaat**. Hij is niet
geprogrammeerd: hij volgt uit moeite + begrip.

### F5 — Overschakelen (wie spreekt onderwater met wie)
- Twee Botty's gebruiken de Onderwatertaal als **beiden** minstens 6 morfemen kennen die ze
  allebei hetzelfde gebruiken. Anders praten ze oppervlaktetaal (zoals nu), en leert de jongere
  van de oudere de onderwatervormen *door ze te horen*.
- **Geboorte:** een kind erft geen woordenboek. Het leert de Onderwatertaal van ouders en buren,
  en hoort daarbij maar een deel van de vormen (de flessenhals uit Kirby et al., 2008). Te
  extreme afkortingen die een kind niet kan leren, sterven zo vanzelf uit.
- **Hivenet:** blijft het geschreven geheugen. Het prikbord gebruikt **voluit** geschreven
  oppervlaktetaal. De Onderwatertaal is alleen gesproken.

### F6 — Zichtbaarheid en de vertaler
- **Construct:** een onderwateruiting verschijnt als **luchtbelletjes 🫧** boven de spreker, met de
  klanken in blauw (`~ta·mo~`), en een kleinere echo-bel bij de luisteraar. Bij een mislukte echo
  komt er een `ø`-bel. In het Botty-paneel staat onder *Taal* de vertaling van de laatste uiting:
  `ta·mo` = *boekenkast helpt tegen leerhonger*.
- **Nieuwe pagina `onderwater.html`:**
  - **Woordenboek:** elk morfeem van de hive (de meest gebruikte vorm per betekenis), lengte,
    hoe vaak gebruikt, hoeveel Botty's het kennen.
  - **Efficiëntie-tegels:** lettergrepen per overgedragen overtuiging (onder water vs. de
    oppervlaktetaal); slagingspercentage van de echo; "bits per lettergreep".
  - **Zipf-grafiek:** gebruiksfrequentie tegen lengte, per morfeem. Zie je de wet van afkorting
    ontstaan?
  - **Kraak de code** (lesmodus): de vertalingen staan verborgen. De klas ziet alleen de live
    uitingen en raadt wat ze betekenen. Een knop onthult het. Alles gebeurt in de browser; er
    wordt niets opgeslagen.
- **Verhalen / Telegram:** geen nieuwe meldingen, behalve een mijlpaal ("De hive heeft haar
  eerste woord van één lettergreep").

### F7 — Beheer
- Vlag `ONDERWATERTAAL`: `uit` (standaard tot de toets slaagt) | `vast` (F1–F3, geen inslijten) |
  `adaptief` (F1–F5).
- Testvlag `SIM_OW_RUIS` (ruiskans per lettergreep) en `SIM_OW_TELEPATHIE` (oude gedrag als
  referentie).

---

## 4. Gedrag in scenario's (functioneel)

| situatie | nu | met de Onderwatertaal (adaptief) |
|---|---|---|
| Nieuwkomer Pip heeft leerhonger en staat naast Mo (de hive spreekt al een tijdje onderwater) | Mo "zegt" `mire` (boekenkast); nood en "helpt" gaan telepathisch mee | Pip: `ku?` (leerhonger?) → Mo: `ta` (boekenkast; nood weggelaten) → Pip echoot `ta` ✓. Drie lettergrepen, en alles is écht gezegd |
| Boekenkast valt uit (storing) | niemand vertelt het; elke Botty merkt het zelf of via het prikbord | wie het merkt, zegt `ro·ta` ("boekenkast stuk"). Buren passen hun plan direct aan |
| Mo kort `tamo` af tot `ta`, maar Pip kent ook `taki` | – | Pip's echo mislukt (`ø`). Mo herhaalt `tamo` ✓. De afkorting sneuvelt; de taal blijft begrijpelijk |
| Twee oude Botty's die al uren samen praten | woorden drijven uiteen | hun kernwoorden zijn 1 lettergreep; een hele zin is vaak 1–2 lettergrepen (idioom) |
| Een Botty die de taal nog niet spreekt | – | er wordt oppervlaktetaal gepraat; zij pikt onderwatervormen op door mee te luisteren |

---

## 5. Gegevens

**Per Botty** (`b.ow`, bij de zware velden `ZWARE_VELDEN`, dus niet in de live-broadcast):
```
b.ow = {
  m: { "<vorm>": [betekenis, score, gebruikt] },   // ≤ 40 vormen; laagste score valt eruit
  laatst: { vorm, betekenis, t, ok }               // de laatste uiting (voor ballon + paneel)
}
```
Een betekenis is een korte sleutel: `K+data` (kop "helpt tegen leerhonger"), `K-fit`, `S`, `Vdata`,
of een object-id (`boekenkast`), of een idioom `K+data|boekenkast`.

**Hive-breed** (`ia_bucket.onderwater`, geen migratie): het woordenboek van de hive (per
betekenis de meest gebruikte vorm + teller), plus tellers voor de efficiëntie-tegels. Hooguit
~4 kB.

**Geen nieuwe tabellen.** Optioneel later: een dagelijkse momentopname van het woordenboek in een
tabel `onderwater_dag` (voor een tijdlijn "hoe de taal veranderde").

---

## 6. Niet-functionele eisen

- **Payload:** `b.ow` ≤ 1,5 kB per Botty; de live-broadcast groeit alleen met `laatst` (≤ 80 B).
- **Rekentijd:** per gesprek O(woordenboek) ≤ 40 vergelijkingen. Verwaarloosbaar.
- **Veiligheid:** alleen open lettergrepen uit de vaste klankset. Kraak-de-code bewaart niets.
- **Reproduceerbaarheid:** alles via de geseedde `Math.random` van het harnas. Met de vlag `uit`
  verandert er niets aan bestaande toetsen.
- **Openheid:** elke vorm is live te vertalen (§1).

---

## 7. Fasering

| fase | inhoud | zichtbaar |
|---|---|---|
| 0 | meetpunten in het harnas: lettergrepen per overgedragen overtuiging, echo-succes, telepathie-referentie | – |
| 1 | F1–F3 (`vast`): zinsbouw, klanken, echo; kennis alleen na geslaagde echo | 🫧-ballonnen |
| 2 | F4–F5 (`adaptief`): afkorten, ellips, idioom, overschakelen, leren van kinderen | paneel-vertaling |
| 3 | F6: `onderwater.html` (woordenboek, tegels, Zipf-grafiek, kraak de code) | nieuwe pagina |
| 4 (optioneel) | grammatica laten **ontstaan** in plaats van vastleggen (iterated learning met flessenhals, Kirby 2008/2015) | – |

---

## 8. Toets (vooraf vastgelegd)

Opzet zoals bij het Hivenet: headless harnas, **20 verse seeds (41–60)**, productie-achtig
(verzorger aan, storingen aan), 30 min opwarmen, daarna 2 sim-uur meten, met elke 5 min een
nieuwkomer.

**Armen**
- **A — telepathie** (huidige code): referentie voor *snelheid* van kennisverspreiding.
- **B — oppervlakte, eerlijk:** kennis gaat alleen over als beide Botty's een woord hebben voor
  object **én** nood **én** "niet". Kosten = som van de woordlengtes.
- **C — onderwater vast:** F1–F3, morfemen blijven 2 lettergrepen.
- **D — onderwater adaptief:** F1–F5.

**Maten**
- `lg_per_kennis`: lettergrepen (incl. echo's en herhalingen) per **geslaagd** overgedragen
  overtuiging. Dit is de hoofdmaat voor efficiëntie.
- `echo_ok`: aandeel geslaagde echo's.
- `zipf_rho`: Spearman-correlatie tussen gebruiksfrequentie en lengte van morfemen (einde run).
- `nieuwkomer_mis`: aandeel zelfzorg bij een verkeerd object van nieuwkomers (eerste 10 min),
  zoals in de Hivenet-toets.
- `na_storing_mis`: idem, in de 5 min na een storing.
- `bars`: gemiddelde bar van de populatie.

**Hypotheses en beslisregels**
- **H1 (efficiëntie):** D heeft ≥ 30 % minder `lg_per_kennis` dan C, in ≥ 15/20 seeds, met `echo_ok` ≥ 90 %.
- **H2 (wet van afkorting ontstaat):** in D is `zipf_rho` ≤ −0,3 in ≥ 15/20 seeds (in C per
  definitie 0).
- **H3 (beter dan oppervlakte):** D heeft minder `nieuwkomer_mis` dan B in ≥ 14/20 seeds.
- **H4 (storingen):** D heeft minder `na_storing_mis` dan A. De storingsmelding (S) is nieuwe
  informatie die telepathie nu niet heeft.
- **Faalregels:** `echo_ok` < 80 % in D → het inslijten is te agressief, dus niet uitrollen (wel C
  overwegen). `bars` van D > 1 punt lager dan A in ≥ 14/20 seeds → niet uitrollen.
- **Eerlijk vooraf:** tegen arm A (gratis telepathie) kan geen echte taal winnen op snelheid. Het
  punt is dat de kennis voortaan *echt gezegd* wordt, en dat dit dan zo zuinig mogelijk gebeurt.
  Verliest D van A op `nieuwkomer_mis`, dan rapporteren we dat in het naschrift en beslist de
  eigenaar.

---

## 9. Open vragen voor de eigenaar

1. **"Onderwater" letterlijk of figuurlijk?** Dit ontwerp leest het als *onder de oppervlakte*
   (de taal tussen Botty's, onder de woorden die bezoekers zien), met luchtbelletjes als
   knipoog. Was een letterlijke onderwaterwereld bedoeld (een aquarium of vijver in de
   Construct, met een taal van klikken en bellen), dan blijven F1–F5 gelijk en veranderen alleen
   de klanken en de plek.
2. **Kraak de code:** vertaling standaard zichtbaar, of standaard verborgen (lesmodus)?
3. **Moet de oppervlaktetaal blijven?** Voorstel: ja. Bezoekers zien en leren die. Onder water
   praten alleen Botty's die het al kunnen.
4. **Grammatica laten ontstaan (fase 4)?** Wetenschappelijk het interessantst, maar ook het meest
   onzeker. Voorstel: pas na de toets van fase 1–2.

---

## 10. Bronnen

- Chaabouni, R., Kharitonov, E., Dupoux, E., & Baroni, M. (2019). Anti-efficient encoding in emergent communication. *NeurIPS 32*.
- Gibson, E., Futrell, R., Piantadosi, S. T., Dautriche, I., Mahowald, K., Bergen, L., & Levy, R. (2019). How efficiency shapes human language. *Trends in Cognitive Sciences, 23*(5), 389–407.
- Huffman, D. A. (1952). A method for the construction of minimum-redundancy codes. *Proceedings of the IRE, 40*(9), 1098–1101.
- Kanwal, J., Smith, K., Culbertson, J., & Kirby, S. (2017). Zipf's Law of Abbreviation and the Principle of Least Effort: Language users optimise a miniature lexicon for efficient communication. *Cognition, 165*, 45–52.
- Kirby, S., Cornish, H., & Smith, K. (2008). Cumulative cultural evolution in the laboratory: An experimental approach to the origins of structure in human language. *PNAS, 105*(31), 10681–10686.
- Kirby, S., Tamariz, M., Cornish, H., & Smith, K. (2015). Compression and communication in the cultural evolution of linguistic structure. *Cognition, 141*, 87–102.
- Lewis, D. (1969). *Convention: A Philosophical Study.* Harvard University Press.
- Piantadosi, S. T., Tily, H., & Gibson, E. (2011). Word lengths are optimized for efficient communication. *PNAS, 108*(9), 3526–3529.
- Shannon, C. E. (1948). A mathematical theory of communication. *Bell System Technical Journal, 27*, 379–423, 623–656.
- Steels, L. (1995). A self-organizing spatial vocabulary. *Artificial Life, 2*(3), 319–332.
- Zipf, G. K. (1935). *The Psycho-Biology of Language.* Houghton Mifflin. — (1949). *Human Behavior and the Principle of Least Effort.* Addison-Wesley.
- Gibberlink (2025): demonstratie van Anton Pidkuiko en Boris Starkov (ElevenLabs-hackathon, Londen) waarin twee AI-assistenten overschakelen op het ggwave-geluidsprotocol.

---

## 11. Naschrift: gebouwd en getoetst, niet uitgerold (14 dec 2026)

**Gebouwd:** F1–F5 in `hive-tick` achter de vlag `ONDERWATERTAAL` (uit | oppervlakte | vast |
adaptief), standaard **uit**. F6 (bellen, `onderwater.html`) is niet gebouwd, omdat er niets uit te rollen
valt. Toets: `tests/sim/onderwater-toets.ts`, rapport `tests/sim/onderwater-rapport.ts`, ruwe data
`tests/sim/onderwater-data-41-60.jsonl` (seeds 41–60, 4 armen, 80 runs).

**Afwijkingen van §8, vooraf gemeld:**
- Storingen kwamen via `SIM_KAPOT` (elke 15 min het meest vertrouwde object van een drive), zoals in
  de Hivenet-toets, en niet via de willekeurige `STORINGEN`. Dat is beter te vergelijken.
- **Eén ontwikkelfout hersteld** op proefseed 1 (geen toetsseed): na het aanwijzen nam de luisteraar
  de vorm niet over. In het naming game hoort ze dat wel te doen. Daarna is de code bevroren.
- De code ging halverwege verloren bij een containerwissel en is opnieuw gebouwd. De herbouw gaf op
  proefseed 1 exact dezelfde getallen (8,335 lg/kennis; 53,2 % echo).

**Uitkomst (gemiddelden over 20 seeds):**

| maat | A telepathie | B oppervlakte | C vast | D adaptief |
|---|---|---|---|---|
| lettergrepen per overgedragen overtuiging | 1,7 * | 37,7 | 11,4 | **9,4** |
| echo geslaagd (eerste poging) | – | – | 57,7 % | 49,1 % |
| Zipf ρ (frequentie ~ lengte) | – | **+0,55** | 0 | **−0,46** |
| nieuwkomer kiest verkeerd object | 15,0 % | 16,7 % | 13,3 % | 13,0 % |
| kiest kapot object na storing | 12,7 % | 15,0 % | 6,2 % | **6,0 %** |
| gemiddelde bar | 75,7 | 75,3 | 75,7 | 75,9 |

\* A zegt alleen het objectwoord. Nood en "helpt / helpt niet" gaan telepathisch mee. Dat is dus geen
eerlijke prijs.

**Beslisregels:**
- **H1 niet gehaald.** D is in 20/20 seeds zuiniger dan C, maar 17,9 % en niet ≥ 30 % (2/20 seeds
  haalden 30 %). De echo-eis van ≥ 90 % is niet gehaald (49 %).
- **H2 gehaald** (18/20): de **wet van afkorting ontstaat**. Hij is niet geprogrammeerd. Opvallend: de
  huidige oppervlaktetaal (B) laat het omgekeerde zien (ρ = +0,55). Vaak gebruikte woorden worden daar
  *langer*, omdat verbastering vaker verlengt dan verkort. Dat is precies het "anti-efficiënte" patroon
  dat Chaabouni et al. (2019) bij kunstmatige agenten zonder luiheidsdruk vonden.
- **H3 gehaald** (16/20): nieuwkomers kiezen minder vaak verkeerd dan met de oppervlaktetaal.
- **H4 gehaald** (20/20): storingsmeldingen halveren de verkeerde keuzes na een storing (6,0 % vs 12,7 %).
- **Faalregel geraakt:** echo < 80 % in D → het inslijten niet uitrollen. De bars bleven gelijk
  (faalregel 2 niet geraakt).

**Eerlijke kanttekening bij de faalregel.** De echo-drempels (90 % en 80 %) waren met de vooraf vastgelegde
ruis van 5 % per lettergreep niet haalbaar. Een vaste zin van 4 lettergrepen heen en 4 terug komt bij
ruis alleen al hooguit 0,95⁸ ≈ 66 % van de keren goed over, en elke nieuwkomer (elke 5 min) kent nog
geen woorden. Die fout zit in de toets, niet in de taal. Toch geldt ook: D's echo (49 %) ligt lager dan
C's (58 %). Afkorten veroorzaakt dus echt meer misverstanden en meer aanwijzen (3 136 tegen 2 109). De
faalregel wijst op iets echts.

**Besluit volgens de regels:** niet uitrollen. De code staat erin met de vlag **uit**. Productie
verandert niet. De vervolgkeuze ligt bij de eigenaar (zie het antwoord in de sessie).

## 12. Besluit van de eigenaar: uitrollen (14 dec 2026)

De eigenaar koos, met de uitkomst van §11 voor zich: **"Laat de taal evolueren."** De standaard
van `ONDERWATERTAAL` is daarom `adaptief`. Dat is een bewuste afwijking van de vooraf vastgelegde
faalregel (echo < 80 %). Die regel blijft in dit document staan, net als de reden waarom hij
geraakt werd. Wat geldt: de bars bleven gelijk (faalregel 2 niet geraakt), storingsmeldingen
halveren verkeerde keuzes, en de wet van afkorting ontstaat. Wat niet geldt: de taal is 18 %
zuiniger, geen 30 %, en onder water slaagt maar de helft van de echo's bij de eerste poging.

Zichtbaar gemaakt (F6): belletjes 🫧 in de Construct en `onderwater.html` (woordenboek, Zipf-grafiek,
live uitingen, kraak de code). In productie wordt gevolgd of de bars en de sterfte gelijk blijven.
