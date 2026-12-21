# FO Zelfzorg en veroudering (v20): goed voor jezelf zorgen, sterven van ouderdom

Status: aan sinds 18 december 2026 op besluit van de eigenaar, ondanks Z5 (§9).

Doel van de eigenaar: Botty's zorgen goed voor zichzelf en sterven niet meer van
uitputting. Wel worden ze oud door genetisch verval, en daaraan mogen ze overlijden.

## 1. Wat er nu echt gebeurt (metingen, 16–17 december 2026)

**1a. "Uitputting" is meestal ouderdom met het verkeerde etiket.**
- Live (7 dagen): 159 × ouderdom, 86 × uitputting. De mediane leeftijd is bijna gelijk:
  200 en 198 minuten. In de laatste 24 uur stierven de "uitgeputten" zelfs ouder
  (340 min) dan de "ouden" (247 min).
- In de simulatie, met de AI-verzorger aan (seeds 7 en 8, 2 dagen): bij 0 van de 110
  uitputtingsdoden stond er een bar onder 12. Allemaal waren het oude Botty's (elder of
  sage).
- Oorzaak: de levenskracht volgt het dalende ouderdomsplafond met een kleine vertraging
  en raakt 0,5 net vóór de ouderdomsklok op 1 staat. Dan noteert de code "uitputting".

**1b. Zonder AI-verzorger kunnen Botty's zichzelf niet in leven houden.**

| Simulatie, overdag | Met verzorger | Zonder verzorger |
|---|---|---|
| Botty-tijd met een bar < 12 | 0 % | 70–85 % |
| Tijd bezig met zelfzorg | 27 % | 91 % |
| Doodsoorzaak | ouderdom (zie 1a) | bijna altijd uitputting of ziekte |

De verzorger is dus geen vangnet maar de echte voeder. Hij geeft ⌈N/3⌉ beurten van
14–18 punten per tick, ruim meer dan alle Botty's samen verliezen.

**1c. Waarom zelfzorg tekortschiet** (gemeten en in de code nagelopen):
1. **Het budget klopt niet.** Een wakkere Botty verliest ~3,5 punten per seconde over de
   vier bars samen, en wint er 7 per seconde, op één bar tegelijk. Puur bijhouden kost dus
   al meer dan de helft van de wakkere tijd bij een object, nog vóór het lopen.
2. **Afstand telt niet mee.** `kiesObjectVoor` kijkt alleen naar wat een Botty gelooft,
   niet naar hoe ver het object staat. Botty's steken steeds het hele lokaal over.
3. **Ze lopen alleen in een "actieve" tick:** één stap van 55 px per verzoek. Kijkt er
   niemand, dan komt er één verzoek per minuut (de cron), en loopt een Botty 55 px per
   minuut, terwijl het verval gewoon elke seconde doortelt.
4. **De bars schommelen hevig.** Onder inhaal-ticks zakken en stijgen ze in grote sprongen
   (0 ↔ 98 binnen 1,5 minuut). Een uitgeputte Botty valt in "herstellen" en ligt dan
   minutenlang stil op 0.

Proefje: alleen het tempo verhogen (7 → 20) of alleen lopen in inhaal-ticks hielp niet
genoeg: nog steeds ~60–75 % van de tijd een bar onder 12. Het moet dus als geheel
opnieuw ontworpen worden.

## 2. Ontwerp: de zelfzorg-routine

**2.1 Lopen in echte tijd.** Een Botty loopt ook in inhaal-ticks, dus per verstreken
seconde in plaats van per verzoek. Of er iemand kijkt, maakt dan niet meer uit.

**2.2 Een kloppende stofwisseling.** Het budget wordt herijkt: een gezonde volwassene
heeft ~25 % van de wakkere tijd nodig om te eten, te leren, te bewegen en te spelen,
inclusief lopen. De rest is vrij voor gezelschap, nieuwsgierigheid, spel en kweken.
Twee knoppen:
- een object geeft een *maaltijd* (hogere inname, ~15–20 per tick);
- het verval gaat omlaag (~×0,6).

De precieze waarden komen uit proefruns en worden bevroren vóór de beslissende toets.

**2.3 De routine zelf.** Gebaseerd op homeostase en allostase: anticiperen in plaats
van pas reageren als het te laat is (Sterling 2012).
- **Dichtbij telt.** De objectkeuze weegt de verwachte winst tegen de looptijd.
- **Eten tot je vol zit** (verzadiging): beginnen onder 60, doorgaan tot 85.
- **Combineren.** Op de terugweg pakt een Botty een tweede tekort mee (bar < 70) als dat
  object binnen ~150 px staat.
- **Vooruitzien.** Per bar schat een Botty de tijd tot het kritieke niveau. Is die korter
  dan looptijd plus marge, dan gaat ze nu al, ook boven de 60.
- **Avondronde (21:00–22:00).** Data en geluk aanvullen tot ≥ 80, want die herstellen
  niet in de slaap.
- **Noodreflex.** Is een bar onder 25, dan gaat zelfzorg vóór gezelschap, kweken en
  nieuwsgierigheid.
- **Geen instorting.** "Herstellen" wordt een korte rust, geen minutenlang stilliggen
  op 0.

**2.4 De AI-verzorger wordt een echt vangnet.** Hij grijpt alleen nog in onder 20 (nu
58). Een nieuwe maat, *zorgafhankelijkheid*, meet welk deel van de bar-punten van de AI
komt. Die maat komt zichtbaar op de stand-pagina.

## 3. Genetisch verval: oud worden zoals het hoort

**3.1 Erfelijke levensduur.** Het Gompertz-levenseinde uit v19 krijgt een erfelijke
aanleg. Die wordt afgeleid uit bestaande genoom-bytes, dus zonder nieuw gen. Een kind
erft het gemiddelde van de ouders, plus mutatieruis. Doel: een bescheiden erfelijkheid
(h² ≈ 0,1–0,3), zoals bij mensen en dieren, zodat er langlevende stamlijnen kunnen
ontstaan. Het bestaande gen `agingSpeed` blijft het tempo van de klok bepalen.

Optie, als open vraag: *antagonistische pleiotropie* (Williams 1957). Aanleg die jong
vruchtbaar maakt, verkort het leven iets. Dat maakt de evolutie interessanter.

**3.2 Functioneel verval** (de theorie van het wegwerplichaam, Kirkwood 1977). Naarmate
de ouderdomsklok (0 → 1) loopt:
- het verval stijgt (×1 → ×1,5);
- het effect van zelfzorg daalt (×1 → ×0,6);
- de pas wordt korter (×1 → ×0,6), en oude Botty's slapen meer.

Oude Botty's blijven goed voor zichzelf zorgen, maar het kost ze meer moeite. Ze zijn
zichtbaar trager en sterven aan het einde van hun klok van ouderdom.

**3.3 De juiste doodsoorzaak.**
- Ziek bij de dood → ziekte.
- Een bar onder 12 in de laatste 2 minuten → uitputting.
- Anders → ouderdom.

## 4. Wat niet verandert

De v19-overleefmechanismen (slaap, Gompertz, nachtnest, zwervers), de brein-, leer- en
taalsystemen, de bezoekersacties en het tempo van geboorten blijven gelijk. Alles komt
achter vlag `ZELFZORG` (`uit | aan`). Er is geen databasewijziging nodig.

## 5. Toets (vooraf vast te leggen)

Vier armen: v19 en v20, telkens met verzorger aan (zoals productie) en verzorger uit
(zelfredzaamheid). Verse seeds 201–220. Opzet zoals `overleven-toets.ts`: 1 dag opwarmen,
daarna 3 dagen en 3 nachten meten.

| | Eis voor v20 |
|---|---|
| Z1 | Verzorger uit: Botty-tijd met een bar < 12 is < 2 % (nu 70–85 %). |
| Z2 | Verzorger aan: echte uitputting (bar < 12 bij de dood) < 5 % van de doden, ouderdom ≥ 85 %. |
| Z3 | Verzorger aan: zorgafhankelijkheid < 25 % (de nulmeting van v19 komt in het rapport). |
| Z4 | Zelfzorg kost 15–40 % van de wakkere tijd. |
| Z5 | Erfelijkheid van de levensduur (ouder-kindregressie, ≥ 200 paren): h² tussen 0,1 en 0,4. |
| Z6 | De v19-eisen K1–K6 blijven gehaald. |
| Z7 | Leren niet slechter: brein-leerervaringen per Botty-uur ≥ 90 % van v19. |
| Z8 | Oude Botty's zijn zichtbaar trager: de gemiddelde pas van elder en sage is ≤ 80 % van die van adult. |

Haalt v20 een eis niet, dan blijft de vlag uit.

### 5.1 Afstemming na de proef (vóór de beslissende runs)

Proefseeds 1–3. De eerste instellingen (stofwisseling ×0,6, inname 14, eten tot 85,
looppas 0,4, ouderdomsverval 0,5) gaven:
- met verzorger: 0 % echte uitputting, maar zelfzorg kostte 78 % van de wakkere tijd;
- zonder verzorger: 3,3 % van de tijd een bar onder 12, en oude Botty's stierven aan het
  eind toch van uitputting, omdat ze te zwak werden.

Na een raster van 8 instellingen zijn de waarden bevroren op:

| Knop | Was | Bevroren |
|---|---|---|
| Stofwisseling (verval) | ×0,6 | ×0,25 |
| Inname per tick | 14 | 14 |
| Eten tot | 85 | 90 |
| Looppas in inhaal-ticks | ×0,4 | ×0,7 |
| Ouderdomsverval: verval | +0,5 | +0,3 |
| Ouderdomsverval: zelfzorg | −0,4 | −0,24 |
| Ouderdomsverval: looppas | −0,4 | −0,6 |

De looppasmeting is ook verbeterd. Die meet nu de stap in één losse actieve tick; de
eerste meting was onbetrouwbaar.

Proef seed 2 en 3 met deze waarden:
- zelfzorg kost 29–35 % van de wakkere tijd;
- zonder verzorger staat 0,2 % van de tijd een bar onder 12;
- met verzorger sterft 98–100 % van ouderdom;
- de zorgafhankelijkheid is 1 %;
- oude Botty's lopen 69–78 % zo snel als volwassenen.

## 6. Open vragen voor de eigenaar

1. Moet de AI-verzorger een vangnet onder 20 blijven, of helemaal weg (alleen bezoekers
   voeren nog)?
2. Antagonistische pleiotropie (vruchtbaar jong ↔ korter leven) meenemen, of eerst
   alleen de erfelijke levensduur?
3. Mag ouderdom ook zichtbaar worden in de Construct (trager lopen, vaker rusten, grijze
   gloed)?

## 7. Bronnen

- P. Sterling (2012). Allostasis: a model of predictive regulation. *Physiology &
  Behavior* 106(1), 5–15.
- G. C. Williams (1957). Pleiotropy, natural selection, and the evolution of senescence.
  *Evolution* 11(4), 398–411.
- T. B. L. Kirkwood (1977). Evolution of ageing. *Nature* 270, 301–304.
- P. B. Medawar (1952). *An Unsolved Problem of Biology.* H. K. Lewis.
- B. Gompertz (1825), zie `docs/fo-overleven.md`.

## 8. Naschrift: resultaten (seeds 201–220, 4 armen × 20 runs)

Data: `tests/sim/zelfzorg-data-201-220.jsonl`, rapport: `tests/sim/zelfzorg-rapport-201-220.json`.

| Maat | v19 + verzorger | v19 zonder | v20 + vangnet | v20 zonder | Eis | |
|---|---|---|---|---|---|---|
| Botty-tijd met een bar < 12 | 0 % | 66 % | 0 % | 0,2 % | < 2 % (zonder) | Z1 ✔ |
| Echte uitputting / doden | 0 % | 71 % | 0 % | 2,1 % | < 5 % | Z2 ✔ |
| Ouderdom / doden | 100 % | 4 % | 99,8 % | 71 % ¹ | ≥ 85 % | Z2 ✔ |
| Zorgafhankelijkheid | **93 %** | – | **1,2 %** | – | < 25 % | Z3 ✔ |
| Zelfzorg / wakkere tijd | 33 % | 65 % | 35 % | 30 % | 15–40 % | Z4 ✔ |
| Erfelijkheid levensduur (h²) | 0,39 | 0,37 | **0,42** | 0,45 | 0,1–0,4 | Z5 ✘ |
| Leerervaringen per Botty-uur | 146 | 356 | 210 | 212 | ≥ 90 % van v19 | Z7 ✔ |
| Looppas oud / volwassen | 1,00 | 1,03 | 0,70 | 0,70 | ≤ 0,8 | Z8 ✔ |
| Nachtminimum (gem. / waarden) | 5,8 / 7 | 5,9 / 9 | 5,8 / 8 | 5,7 / 7 | ≥ 5 / ≥ 3 | Z6 ✔ |
| Bevolking overdag (gem. / max) | 8,7 / 12 | 8,2 / 12 | 8,7 / 12 | 8,7 / 12 | 7–10 / ≤ 12 | Z6 ✔ |
| Bars | 81,4 | 39,8 | 82,9 | 81,8 | ≥ v19 − 2 | Z6 ✔ |

¹ Zonder verzorger is de rest vooral ziekte: niemand geneest de zieken.

Uitkomst: 7 van de 8 eisen gehaald. Z5 niet: h² = 0,42 is net boven de bovengrens van 0,4.

Eerlijk:

- Ook v19, zónder erfelijke aanleg, komt al op h² = 0,39. Met de aanleg komt daar maar
  0,02 bij. De maat is dus vertekend. Ouders en kinderen delen hun omgeving: ze worden
  rond dezelfde tijd geboren en beleven dezelfde nachten, en slaap rekt het leven. Ook
  het bestaande gen `agingSpeed` is al erfelijk. Bovendien tellen alleen families waarin
  ouders én kind binnen de run stierven. De vooraf gekozen maat meet dus niet zuiver wat
  hij moest meten.
- Volgens de vooraf vastgelegde regel blijft de vlag `uit`. De code staat klaar.

Het hoofdresultaat staat los daarvan: de Botty's zorgen nu echt voor zichzelf. De
zorgafhankelijkheid zakt van 93 % naar 1 %. Zonder verzorger gaat de tijd met een bar
onder 12 van 66 % naar 0,2 %. Er wordt 44 % meer geleerd, en wie sterft, sterft van
ouderdom.

## 9. Besluit van de eigenaar (18 december 2026)

De eigenaar kiest ervoor v20 aan te zetten: "Zet v20 aan". De kern werkt: de Botty's
zorgen zelf voor zich (zorgafhankelijkheid 93 % → 1 %), en wie sterft, sterft van
ouderdom.

Z5 blijft een open punt. De erfelijkheidsmaat is vertekend door een gedeelde omgeving en
door het bestaande gen `agingSpeed`. Een zuiverdere maat volgt later: levensduur in
leeftijdseenheden, gecorrigeerd voor het geboorte-uur. Daarna kan de aanleg (nu
`ZZ_AANLEG_SD` 385) kleiner worden.
