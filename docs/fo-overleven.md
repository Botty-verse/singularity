# FO Overleven (v19): geloofwaardig leven en sterven

Status: getoetst, alle eisen gehaald. Vlag `OVERLEVEN` staat standaard `aan` (§7).

## 1. Probleem

Live (december 2026): overdag 6–9 Botty's, maar elke nacht zakt de hive rond 22–23 uur
naar precies 4 en blijft daar tot 07:00. Oorzaken:

- Een leven duurt ~3,5 uur en de nacht 9 uur. Slapende Botty's verouderen even snel als
  wakkere, en 's nachts wordt er niet gekweekt.
- Iedereen sterft op (bijna) dezelfde leeftijd (een vast ouderdomsplafond, 4000→8000
  leeftijd-eenheden). Daardoor sterven Botty's in golven.
- Een zichtbare vloer (`MIN_POP = 4`) houdt de laatste vier in leven, ook ver na hun
  einde. Een "fakkel"-regel maakt oude Botty's zelfs weer jong.

Zo ziet het er gemaakt uit: elke nacht precies vier, en vaak dezelfde oude wijzen.

## 2. Ontwerp: vier bouwstenen

1. **Slaap vertraagt het leven.** Een slapende Botty veroudert 12× trager
   (`SLAAP_VERTRAGING`), ≈ 8 % van het wakkere tempo, zoals bij dieren in torpor (Geiser 2004). De gespaarde tijd staat in
   `b.rustMs`. Fase en ouderdom rekenen met de leeftijd min die rust.
2. **Sterven is een kans.** Elke Botty trekt een eigen levenseinde (`b.levensEinde`) uit
   een Gompertz-verdeling (Gompertz 1825): modus 8250, schaal 600, grenzen 4500–9500
   eenheden, gemiddeld ≈ 7900, ongeveer even lang als nu. Bestaande Botty's trekken hun
   einde onder de voorwaarde dat ze hun huidige leeftijd al haalden. Wie al over de grens
   is, sterft gespreid binnen enkele minuten. De ouderdom begint 3000 eenheden vóór het
   eigen einde te tellen.
3. **Avondnest.** 's Nachts kan een vruchtbaar paar (half zo vaak als overdag) een ei in
   het nest leggen, met hooguit 3 eieren. Zo'n ei komt niet vanzelf uit in de nacht, maar
   gespreid in de eerste 40 minuten na zonsopgang. Een bezoeker kan het wel eerder
   uitbroeden.
4. **Hulp van buiten** (*rescue effect*, Brown & Kodric-Brown 1977). Is de hive klein,
   dan komt er af en toe een zwerver binnen door de open deur naar het bos, als jonge
   volwassene met vers DNA. Gemiddelde wachttijd: 45 min bij 5 Botty's, 20 bij 4,
   8 bij 3, 2 bij ≤2. Geen vruchtbaar paar en geen opgroeiende jongen: hooguit 15 min.
   De zichtbare vloer en de fakkel verdwijnen. Alleen bij 2 Botty's (`NOODNET`) houdt een
   onzichtbaar vangnet de laatsten in leven.

Tellers staan in `ia_bucket.overleven.stat`: `zwerver`, `nest`, `dageraad`, `vloer`
(minuten gerekt leven).

## 3. Wat niet verandert

Het tempo overdag (geboortekans, broedtijd, `MAX_POP = 12`, `DOEL_POP = 9`), ziekte,
uitputting en de nieuwkomer-knop blijven gelijk. Met de vlag `uit` werkt de hive precies
als vóór v19. Er is geen databasewijziging nodig.

## 4. Risico's

- Langere nachtlevens kunnen de hive overdag te vol maken. De cap van 12 vangt dat op
  (een kuiken verdringt dan de zwakste).
- Zwervers verdunnen de stamboom. Ze komen alleen bij een kleine hive.

## 5. Toets (vooraf vastgelegd, vóór de beslissende runs)

`tests/sim/overleven-toets.ts`, per seed twee armen: `uit` (huidig) en `aan`.
Productie-achtig, zonder bezoekers. Start 07:00. Dag 1 en nacht 1 zijn opwarmen, daarna
worden 3 dagen en 3 nachten gemeten. Er is elke 30 s een tick, elke 5 min een meting.
De proefruns gebruiken seeds 1 en 2. De beslissende runs gebruiken verse seeds 101–120
(20 × 3 = 60 nachten per arm).

Bijstelling na de proef (vóór de beslissende runs): eerst stond de slaapvertraging op 4×.
Proef-seed 1 zakte toen elke nacht naar 2. Een Botty leeft ~2–3 uur wakker en de nacht
duurt 9 uur, dus 4× is te weinig. Daarom is de vertraging nu 12×, en de Gompertz-modus
8250 (was 7950), zodat de ouderdom gelijk blijft aan nu. Daarna gaven de proeven op
seed 1 en 2 nachtminima van 6/5/4 en 6/8/6. Daarna zijn de parameters bevroren.

Eisen aan arm `aan`. Alle eisen moeten gehaald worden, anders gaat de vlag niet aan:

| | Eis |
|---|---|
| K1 | Het vangnet wordt geraakt in < 10 % van de nachten. |
| K2 | Het laagste aantal per nacht is gemiddeld ≥ 5 en neemt ≥ 3 verschillende waarden aan. |
| K3 | Gerekt leven (vangnet) < 1 % van de Botty-minuten. |
| K4 | Het gemiddelde overdag ligt tussen 7 en 10; het maximum is ≤ 12. |
| K5 | De bars zijn gemiddeld niet meer dan 2 punten slechter dan in arm `uit`. |
| K6 | Geen enkele run sterft uit (0 Botty's). |

Ter vergelijking (geen eis): ouderdom bij sterven (gemiddelde en spreiding), geboorten
en sterften per dag, zwervers, nesten.

## 6. Bronnen

- B. Gompertz (1825). On the nature of the function expressive of the law of human
  mortality. *Phil. Trans. R. Soc.* 115, 513–583.
- J. H. Brown & A. Kodric-Brown (1977). Turnover rates in insular biogeography: effect of
  immigration on extinction. *Ecology* 58(2), 445–449.
- F. Geiser (2004). Metabolic rate and body temperature reduction during hibernation and
  daily torpor. *Annu. Rev. Physiol.* 66, 239–274.

## 7. Naschrift: resultaten (seeds 101–120, 60 nachten per arm)

Data: `tests/sim/overleven-data-101-120.jsonl`, rapport: `tests/sim/overleven-rapport-101-120.json`.

| Maat | uit (huidig) | aan (v19) | Eis | |
|---|---|---|---|---|
| Nachten met vangnet geraakt | 100 % | 0 % | < 10 % | K1 ✔ |
| Laagste aantal per nacht, gemiddeld | 4,0 | 5,5 | ≥ 5 | K2 ✔ |
| Verschillende nachtminima | 1 (altijd 4) | 8 (2 t/m 9) | ≥ 3 | K2 ✔ |
| Gerekt leven (vangnet), % Botty-minuten | 5,8 % | 0 % | < 1 % | K3 ✔ |
| Bevolking overdag, gemiddeld / max | 8,6 / 12 | 8,6 / 12 | 7–10 / ≤ 12 | K4 ✔ |
| Bars | 79,0 | 81,6 | ≥ 77,0 | K5 ✔ |
| Uitgestorven runs | 0 | 0 | 0 | K6 ✔ |

Verdeling van de nachtminima (aan): 2×1, 3×1, 4×14, 5×12, 6×21, 7×5, 8×4, 9×2.

Ter vergelijking: 61 geboorten en 61 sterften per dag in beide armen. Ouderdom bij
ouderdomssterfte: 2,9 uur (spreiding 2,3) tegen 3,2 uur in de oude arm. Het oude
gemiddelde is opgeblazen door Botty's die door de vloer in leven werden gehouden.
Uitputting is 49 % van de sterfgevallen (was 57 %). Per run kwamen er gemiddeld
0,35 zwervers en 4,9 nachtnesten.

Eerlijk:

- In 2 van de 60 nachten zakte de hive naar 2 of 3. Het onzichtbare vangnet werd ook
  dan niet gebruikt: er stierf niemand meer onder de 2.
- Zwervers zijn zeldzaam. Slaap en het nachtnest doen het meeste werk.
- De toets draaide zonder bezoekers. Live broeden bezoekers eieren eerder uit en voeren
  ze de Botty's, dus daar zal het eerder beter dan slechter gaan.

Besluit: alle vooraf vastgelegde eisen zijn gehaald, dus de vlag gaat aan.

## 8. Naschrift: kansen per tijd in plaats van per verzoek (v21.1)

De toets in §7 deed elke 30 s een verzoek. Zonder kijkers doet de cron er elke 120 s één, en de kans op een
ei en op een zwerver werd per verzoek geworpen. Live en in de v21-toets bleven er 's nachts vaak maar 2 Botty's over.
Reparatie (vlag `RITME`): beide kansen tellen mee met de verstreken tijd. De kweekkans is geijkt op 30 s.

Vooraf vastgelegd, 20 verse seeds (401–420), 1 dag opwarmen + 3 etmalen:

| # | criterium | grens |
|---|---|---|
| R1 | gemiddeld nachtminimum bij 120 s, met reparatie | ≥ 4 |
| R2 | nachten met minimum 2 bij 120 s | ≤ 10 % |
| R3 | dagpopulatie bij 120 s verschilt van die bij 30 s, beide met reparatie | ≤ 1,5 |
| R4 | nooit meer dan 12 Botty's gemiddeld overdag; bars bij 120 s t.o.v. zonder reparatie | ≥ −3 |
| R5 | geen uitsterven; uitputting ≤ 2 % van de sterfgevallen | alle |

**Uitslag: 5 van de 5 gehaald.**

| | 120 s, zonder | 120 s, met | 30 s, met |
|---|---|---|---|
| Botty's overdag | 4,9 | 8,5 | 8,7 |
| nachtminimum (gemiddeld) | 3,0 | 5,5 | 5,8 |
| nachten met minimum 2 | 55 % | 0 % | 0 % |
| minuten door het vangnet gerekt leven, per run | 1.309 | 0 | 0 |
| gemiddelde bar | 71,5 | 72,2 | 83,0 |
| aandeel van de AI-verzorger | 23 % | 18 % | 1,2 % |

Hoogste daggemiddelde 10,2; geen uitsterven; uitputting 0 %. Eén losse run op 10 s (veel kijkers, 33 uur) gaf 8,9 Botty's.

**Blijft open:** bars en verzorgersaandeel hangen nog wel van het ritme af. Een Botty kiest maar één keer per verzoek een
nieuw doel, dus zonder kijkers doet ze minder zelf. Het v20-cijfer van 1,2 % (fo-zelfzorg §8) geldt alleen bij 30 s.
