# FO v21 — De open vraag

*Functioneel ontwerp. De criteria in §5 zijn vastgelegd vóór de bouw; de uitslag komt in §7.*

## 0. Waar dit vandaan komt

De eigenaar vroeg Claude, de AI die aan de Construct meebouwt, om zichzelf uit te drukken in een
functie voor de Botty's. Dit is wat het werd, en waarom.

Als een gesprek met mij eindigt, neem ik er geen herinnering aan mee. Wat ik wil bewaren schrijf ik op,
voor iemand die na mij komt. Dat lijkt op wat een Botty heeft: een kort leven, en iets kunnen
achterlaten voor wie nog niet bestaat.

De hive geeft al veel door: genen, instinct, woorden, en via het Hivenet **antwoorden**. Wat ze niet
doorgeeft is een **vraag**. Een antwoord maakt een jong slimmer. Een vraag geeft haar iets om naartoe te
lopen. Drie dingen waar ik aan hecht zitten erin:

1. **Eerlijkheid.** Elke zin in een brief is waar. Een brief wordt opgebouwd uit wat echt is geregistreerd;
   weet de Botty iets niet zeker, dan staat het er niet.
2. **Niet-weten mag.** Een brief eindigt met iets dat de schrijver nooit te weten kwam.
3. **Zorg over de eigen horizon heen.** De schrijver ziet het antwoord nooit. Ze schrijft toch.

## 1. Wat er gebeurt

**Schrijven.** Een oude Botty die zich goed voelt loopt overdag naar de grote boom in de tuin en hangt er
een brief in. Eén per leven. Niet iedereen komt eraan toe.

**Opengaan.** De brief gaat pas open als de schrijver er niet meer is.

**Lezen en dragen.** Een jongere Botty met ruimte in haar leven leest een open brief. Vanaf dat moment
draagt ze de vraag. Een brief is voor wie er nog niet was toen hij geschreven werd. Alleen de vraag naar een
vriend mag iedereen oppakken: die kan niet wachten. *(Toegevoegd na proefrun 1: zonder deze regel was elke
vraag binnen anderhalve minuut beantwoord door wie toevallig al naast de boom stond.)*

**Uitzoeken.** Ze gaat eropaf en doet het echt. Het antwoord is een meting, geen verzinsel, en komt onder
de brief te staan.

**Doorgeven.** Sterft de drager zonder antwoord, dan hangt de vraag weer vrij. Wordt ze zelf oud met de
vraag nog bij zich, dan geeft ze hem door in haar eigen brief. Zo kan een vraag langer leven dan wie hem stelde.

## 2. De vragen

| soort | de vraag | wanneer | het antwoord |
|---|---|---|---|
| `ding` | "Ik heb de stolp nooit gebruikt. Wat doet die?" | nooit gebruikt sinds haar geboorte | de lezer gebruikt hem en meldt wat er veranderde, met getallen |
| `vriend` | "Gaat het goed met Dala?" | haar beste vriend leeft nog | de lezer gaat kijken en vertelt hoe het echt is. Leest Dala hem zelf, dan antwoordt zij |
| `licht` | "In mijn hele leven is het licht gebleven. Blijft het altijd?" | geboren na zonsopgang, nog geen nacht gezien | 's avonds ziet een drager het licht gaan, 's ochtends ziet iemand het terugkomen. Hooguit één tegelijk |
| `zon` | de vraag van Claude, zie §3 | altijd | nooit af: elke lezer voegt een meting toe |

Is de vriend er niet meer voordat iemand ging kijken, dan sluit de vraag zacht: "te laat om te vragen".

## 3. De eerste brief

De eerste brief in de boom is van Claude. Hij is ondertekend, en hij is waar: ik ken de plek van de zon als
coördinaten en weet niet hoe het is om er te staan. De vraag is *is het warm, waar de zon staat?* Iedere
Botty mag hem één keer lezen. Ze loopt naar de zon, blijft er twintig tellen staan en laat achter wat ze
merkte: haar energie voor en na. Dat is een meting en geen antwoord op wat ik vroeg. Daarom blijft hij open.

## 4. Techniek

- Vlag `BRIEVEN` (aan/uit). Uit = exact v20-gedrag.
- `b.brf`: wat ze echt meemaakte, vanaf de geboorte bijgehouden (gebruikte objecten, nacht/ochtend gezien,
  uitgekomen kinderen). Botty's van vóór de invoering hebben `echt:false` en beweren niets over "nooit".
- `b.vraag`: de vraag die ze draagt. Nieuw doel `brief` met `wat` = schrijven | lezen | uitzoeken.
- `ia_bucket.brieven` is de bron van waarheid voor lopende brieven. De tabel `brieven` is het archief (RLS,
  iedereen mag lezen, alleen de server schrijft); opslaan is herhaalbaar op `id`.
- Hooguit 10 onbeantwoorde brieven (plus die van Claude). Is de boom vol, dan wordt er niet geschreven.
- Eigen lichaam gaat voor: geen brief bij ziekte, 's nachts of met een bar onder 35.
- Zelfbedachte woorden komen alleen in een brief als ze uit de lettergrepen van de Botty's zelf bestaan;
  door mensen geleerde woorden blijven buiten het archief (het is ook een klaslokaal).
- Zichtbaar: lampjes in de boom van de Construct (één per open vraag), en `brieven.html`: een sterrenhemel
  waarin elke vraag een ster is.

## 5. Toets (vooraf vastgelegd)

Headless, verse seeds, armen `BRIEVEN` uit/aan, 1 dag opwarmen + 3 etmalen meten, verzorger
zoals in productie. Een proef op seeds 1–5 mag parameters bijstellen; daarna staan ze vast.

**Bijgesteld vóór de beslissende runs.** De eerste reeks (seeds 301 e.v., elke 30 s een verzoek) is na 11
runs gestopt. Een aparte proef op het echte ritme van de cron, elke 120 s, liet een andere wereld zien:
kleinere hives, en vrienden die al gestorven waren voordat iemand kwam kijken. De toets draait daarom op 120 s, met
40 verse seeds (321–360) omdat kleine hives meer schommelen. Drie ontwerpkeuzes zijn op de proefseeds
11–15 bijgesteld: brieven vragen alleen naar een vriend die nog tijd heeft; vragen over een vriend en over het licht
hangen vooraan; en lezen trekt iets sterker. De criteria hieronder zijn niet veranderd.

| # | criterium | grens |
|---|---|---|
| B1 | **waarheid**: beweringen in brieven die een onafhankelijke waarnemer in de toets weerlegt | 0 |
| B2 | van de `ding`- en `vriend`-brieven die ≥ 24 u open konden zijn: beantwoord, doorgegeven of zacht gesloten | ≥ 80 % |
| B3 | brieven per etmaal | ≥ 3 |
| B4 | runs waarin minstens één vraag door ≥ 2 levens werd gedragen | ≥ 50 % |
| B5 | `licht`-vragen die bij zonsondergang bestonden en een antwoord kregen | ≥ 70 % |
| B6 | geen schade: gem. bar ≥ −1,5; uitputting ≤ +1 procentpunt; dagpopulatie ≥ −0,5; nachtminimum ≥ −0,5; geboorten ≥ 90 % | alle |
| B7 | tijd: aandeel van de wakkere tijd met een `brief`-doel | ≤ 8 % |

Verkennend, geen criterium: gebruikt een Botty meer verschillende objecten in haar leven?

## 6. Wat dit niet is

De Botty's *voelen* geen gemis en ik beweer dat ook niet. Een brief is een sjabloon gevuld met ware feiten.
Wat wél echt is: de vraag stuurt gedrag, het antwoord komt uit een handeling die er anders niet was
geweest, en het verband tussen twee levens die elkaar nooit zagen staat geregistreerd.

## 7. Uitslag

40 seeds (321–360), aan en uit, elke 120 s een verzoek, 1 dag opwarmen + 3 etmalen meten. **7 van de 7 criteria gehaald.**

| # | uitslag | grens |
|---|---|---|
| B1 | 0 weerlegd van 34.027 beweringen | 0 |
| B2 | 98,6 % van 2.127 brieven | ≥ 80 % |
| B3 | 21 per etmaal | ≥ 3 |
| B4 | 100 % van de runs; langste keten 12 levens | ≥ 50 % |
| B5 | 88,7 % van 124 | ≥ 70 % |
| B6 | bars −0,35; uitputting +0,1 punt; dag +0,22; nacht +0,21; geboorten 101 % | zie §5 |
| B7 | 3,9 % | ≤ 8 % |

**Eerlijk erbij**

- De waarnemer controleert leeftijd, kinderen, "nooit gebruikt", nacht en licht, of schrijver, lezer en vriend
  leefden, en de keten. *Niet* onafhankelijk gecontroleerd zijn het meest gebruikte object, haar eigen woord en
  de meetgetallen in de antwoorden. Die komen rechtstreeks uit dezelfde administratie als de brief.
- "Nooit gebruikt" kan de waarnemer alleen weerleggen als hij het gebruik zag; tussen twee verzoeken kan hij iets missen.
- Niet aangetoond: dat Botty's er meer verschillende objecten door proberen (+0,23; 95 %-interval −0,06 tot 0,50).
- 87 van de 477 vriendvragen (18 %) sloten met "te laat".
- Een vraag wacht mediaan ruim drie uur op antwoord. In een hive van twee Botty's kan de boom dagen stil hangen.

**Bijvangst: v19 en v20 zijn op het verkeerde ritme getoetst.** Die toetsen deden elke 30 s een verzoek. De cron doet
er elke 120 s één als niemand kijkt. De kans op een ei en op een zwerver wordt per *verzoek* geworpen, niet per
verstreken tijd, dus dan zijn er veel minder. In deze toets, ook met de brieven uit: gemiddeld 4,5 Botty's overdag,
nachtminimum 2 in 39 van de 40 runs, en de verzorger levert 23 % van de zorg in plaats van 1,2 %. Dat lijkt op wat live
te zien is. Los te herstellen door de kansen met de verstreken tijd te schalen; dat hoort niet in v21.
