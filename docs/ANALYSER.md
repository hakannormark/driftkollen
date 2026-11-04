# Sammanhängande analyser

Godkänd plan 4 november 2026: åtta analyser byggs in i befintlig navigation. Presentationerna är frågor att pröva, inte faktakällor.

- Reaktorernas år: värmekarta för reaktor × år (produktion, referensfaktor, täckning), klick väljer reaktor/år i befintlig UMM-kalender och produktionsstaplar.
- Översikt: rangordnade sammanhängande begränsningsperioder eller anläggningar, kumulativ otillgänglig energi utan dubbelräkning. Uppmätt produktion visas separat. Det tidigare upprepade integralkortet tas bort.
- Återstartsprognoser: befintliga fördelningar/versionsstaplar; kalender med publiceringspunkt och rapporterad start–slut i händelsedialog. En mätbaserad återstartsindikator använder explicit tröskel och varaktighet i täckta timserier. Den gäller kedjor med minst 90 % rapporterad begränsning och bekräftar inte exakt fysisk återstartstid.
- Elproduktion: samma befintliga produktionstabeller och fem analysflikar (Produktion, När behövs elen?, Svackor, Samvariation, Pris och produktion). Befintlig anläggnings- och kraftslagsfiltrering återanvänds.
- Liveläget: Nu/Historik; samma kartgeometri, prisetiketter och flödespilar. Historiken använder även det befintliga staplade produktions-/förbrukningsdiagrammet.
- Gemensamt områdesfilter, länkar som bevarar urval, samma händelsedialog, gemensamma laddningssymboler och kompakta metoddisclosures. Egenanvänd solel finns som uppskattad separat rad i livekraftslagstabellen; andelarna använder rapporterat + uppskattat, med båda totalerna separat.

## Timarkivet

`scripts/collect_history.py` hämtar A75, A65, A44 per månad och A73 per UTC-dygn. A73 kopplas till samma 33 anläggningar och exakta generator-ID som den befintliga dygnsimporten; det är inte en komplett förteckning över alla svenska kraftverk. A68 hämtas per år. Källorna packas i gemensamma komprimerade råarkiv; normaliserade månadsdelar delas av alla analyser. D1 `history_months` är katalog och aktiv objektpekare. `/api/history` exponerar bara autentiserad datatjänst via befintlig privat Sites-brygga; token lämnar inte servern.

Grundupplösningen för analyserna är timmedel. En timme måste vara helt täckt av ursprungliga intervall. A03 tom punkt bryter täckning. Identiska överlapp förenas; motstridiga värden flaggas och den källserien används inte. Saknade kraftslag, generatorer, last eller flödesriktningar blir inte noll.

A44 väljer kontrakt A01 och klassificeringssekvens tom/1, DE/LU strikt 1. Andra auktionsrundor bevaras i råarkivet men blandas inte. Ett danskt exempel (3 november 2026 första leveranskvarten) jämfördes mot Energinet: DK1 221,90 EUR/MWh och DK2 226,14 EUR/MWh. Klassificeringssekvens 2 är en annan auktionsrunda, inte en rättad version.

A68 är nettoeffekt enligt årsreferens 1 januari, inte historiskt exakt effekt under året. Svensk landserie gav ingen A68-träff för 2026; de fyra svenska elområdenas publicerade årsuppgifter används när de tillsammans täcker kraftslagets rapporterande områden. För 2025 finns landserie men regionala referenser kan saknas. Ingen nationell kapacitet kopieras ned till enskilda områden. Sol kan saknas i A68. Reaktorers anläggningsfaktor behåller tydligt märkt fast PRIS-referens där tidsvarierande referens saknas. EAF-livstidsvärden blir aldrig års-EAF.

Topplasturvalet följer normalt det valda områdets last. Kontrollen Behov i Sverige väljer uttryckligen svenska topplasttimmar även när produktionen hämtas från ett annat område. Lasttimmarna väljs före anslutning till produktion/pris. Samma timmar används för alla jämförda områden; bortfallna timmar ersätts inte med lägre last. Kapacitetsbaserade svackor kräver referenseffekt. Alternativet andel av högsta uppmätta produktion är en annan referens, inte kapacitetsfaktor. Luckor bryter sammanhängande episoder. Korrelation använder exakt gemensamma timmar; konstant serie ger inget definierat r. Pris/produktion visar samband, inte ekonomisk orsak.

## Budget och uppdatering

Ordinarie live- och dygnshämtning prioriteras. Timjobb kan fylla en saknad historikmånad. En bakgrundsimport startas bara när minst 170 interna skrivningar återstår. Den hårda gränsen är fortsatt 500 KV-skrivningar per UTC-dygn och 800 MB. Källfiler lagras inte som ett objekt per timme eller datapunkt. Återläsning bevarar tidigare mätvärden vid källfel. Historiska rättningar ger nya innehållsadresserade objekt. Ett misslyckat månadsförsök får sex timmars återhämtning så att andra månader kan fortsätta importeras. Lokal återupptagning återanvänder källfiler i högst sex timmar; en ny GitHub-körning börjar utan denna lokala cache.

Startimporten börjar med 2025–2026. Automatiken kan fortsätta bakåt till 2020. Gränssnittet måste visa delvis underlag tills hela vald period har täckning; siffrorna får inte beskrivas som ett komplett årsresultat när månader saknas.

## Källreferenser

- ENTSO-E API och dokumentation: https://transparency.entsoe.eu/
- Referensimplementation för frågefönster: https://github.com/EnergieID/entsoe-py/blob/master/entsoe/entsoe.py
- Auktionssekvens: ENTSO-E ECAN §8.8.1.3.12, https://eepublicdownloads.entsoe.eu/clean-documents/EDI/Library/depreciated/03%20ecan%20version%206r0.pdf
- Oberoende danskt prisprov: https://api.energidataservice.dk/dataset/DayAheadPrices

## Genomgång av användargränssnittet 4 november 2026

- Historikkartans period/område är dess filter. Anläggning och stopptyp döljs där; produktionsvyerna inaktiverar anläggningsval utan hämtad anläggningsserie.
- Sliderns tumme och datum uppdateras under dragning. Kartan och diagrammen uppdateras vid släpp så att reglaget inte ersätts under gesten.
- Live efter serveromstart läser aktuella insamlade riksvärden före en gammal byggkopia. Källfel ersätter aldrig värden med noll.
- Kärnkraftens nationella referens beräknas automatiskt från PRIS nettoeffekter och reaktorernas driftliv över täckta svenska dygn, med 23/25 timmar vid tidsomställning. Det är fortsatt en referensberäkning utan historiska effektändringar.
- Svackor visar en kronologisk kurva och en synlig gräns. Standardreferensen är periodens högsta timproduktion, uttryckligen inte installerad effekt. A68 kan väljas där årsreferens finns. Noll som periodmaximum kan inte vara nämnare.
- Samvariation namnger båda serier och axlar. Varje punkt är en matchad timme; färgerna anger båda låga, endast ena låg, ingen låg eller okänd referens. Samtliga timmar används i beräkningar även när punkterna glesas ut visuellt. Vid tidsförskjutning märks timmarna som matchade i stället för samtidiga.
- Elproduktionens fem analyslägen har en gemensam knappmeny med tydligt aktivt läge. Visa timmen öppnar ett liggande stapeldiagram för exakt valt timintervall i befintlig granskningspanel. Utan anläggningsfilter visas områdets rapporterade kraftslag, med valt kraftslag markerat; med anläggningsfilter används dess uppmätta timproduktion. Diagrammet visar timmedeleffekt i MW, inte variation inom timmen. Verkliga nollor, negativa värden och saknade uppgifter bevaras. Fler­timmarsgranskning behåller tidslinjen.
- Framtida reaktorplaner hålls åtskilda från det gemensamma giltiga analysåret. Återstartsprognoser ligger ovanför Metod och data i menyn.
