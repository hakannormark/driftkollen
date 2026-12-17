# Driftkollen

Svenskt analysverktyg för historiska produktionsbegränsningar, ändrade sluttider och uppmätt elproduktion. Byggt på verkliga källsvar; inga syntetiska observationer används.

GitHub-repot är publikt sedan 29 november 2026. Insamlingen körs med standard-Linux i GitHub Actions och belastar därför inte kontots inkluderade beräkningspott för privata repo. ENTSO-E- och lagringsnycklar ligger fortsatt i GitHub Secrets och servermiljön. Cloudflares separata gränser gäller fortfarande.

## Dokumentation

- [Arkitektur, förvaltning och återställning](docs/ARCHITECTURE.md)
- [Driftplan med GitHub Free och Cloudflare](docs/DRIFTPLAN.md)
- [Provkörning, budget och verifiering 5 november](docs/INSAMLINGSKONTROLL-2026-11-05.md)
- [Förslag efter granskning av kärnkrafts- och havsvindspresentationerna](docs/PRESENTATIONSFORSLAG.md)
- [Källor och kartunderlag](docs/SOURCES.md)
- [Plan för egen Cloudflare-drift](docs/CLOUDFLARE-FLYTT.md)
- [Sparade förbättringar av solmodellen · parkerade](docs/SOLMODELL-BACKLOG.md)

Samlad kontroll: `npm test` eller `node scripts/check.mjs`. Beständig insamling använder D1 och Workers KV i det egna Cloudflare-kontot, kompletterat med [krypterade original i GitHub Releases](docs/COLD-ARCHIVE.md) från 17 december 2026; R2 används inte. GitHub Actions kör importerna enligt workflowfilen. Befintlig Sites-publicering är publik och läser senaste godkända datautgåva utan ompublicering. Se driftplanen för faktiska gränser och scheman.

## Kapacitetsfaktor, metodfilter och elkarta

Anläggningstabeller och reaktorproduktionens periodtabell visar kapacitetsfaktor med fast referenseffekt: nettoenergi / (MW × täckta timmar). För kärnkraft används PRIS aktuell/sista nettoeffekt; andra anläggningar får senast rapporterad anläggningseffekt i UMM med uttrycklig notering om att nettoeffekten inte är verifierad. Okänd effekt ger streck. Små saknade generatorer kan underskatta ett helt kraftverks produktion. Historiska effektändringar är inte justerade, och ofullständigt täckta perioder är inte helårsutfall. PRIS officiella livstidsmått visas separat. `test-capacity.mjs` täcker nämnare, datagap, DST, avställning och ändrad referenskälla.

Metod & data har en urvalssammanställning som påverkas av kraftslag, period, anläggning och (för UMM) stopptyp. Databasens totala omfattning och definitionerna nedanför är uttryckligen globala. Filtren visar därför en faktisk förändring utan att källdokumentationen försvinner.

Livelägets karta visar dagen före-pris för aktuellt intervall per elområde och Svenska kraftnäts senast publicerade fysiska flöden med riktningspilar och MW. Välj ett område i kartan eller listan för att se bara dess förbindelser. Priser och flöden har separata tidsstämplar. Kartan använder 17 geografiska elområdespolygoner från entsoe-py (MIT), med NVE/Nätområden/Natural Earth som ursprung. Samma Lambertprojektion och skala används för alla områden. Priser visas direkt i områdena, inklusive NO1–NO5, DK1–DK2, Finland, Baltikum, Polen och Tyskland/Luxemburg. Klick filtrerar livelägets produktion, förbrukning, mix, flöden och svenska driftbesked. Områdesdata hämtas och cachas separat; saknade områdesvärden ersätts inte med landssiffror. Utlandsflöden omfattar bara anslutningar inom kartutsnittet. Tabellen ger samma flödesvärden i läsbar form. `test-live-map.mjs` täcker prisintervall, saknade/negativa/nollvärden, urval, riktning och äldre värden.

## Kör lokalt

Node.js 22.13+ och Python 3.11+ samt curl. Inga npm-beroenden behövs.

```sh
node scripts/generate-worker.mjs
node scripts/preview.mjs
```

Öppna http://localhost:8917. Källor finns i `web/`, serverbeteende i `worker/runtime.mjs`. `worker/index.js` genereras och ska inte redigeras direkt.

## Datainhämtning

```sh
python3 scripts/import_data.py
python3 scripts/prepare_data.py
node scripts/test-analytics.mjs
bash scripts/build.sh
node scripts/validate-artifact.mjs
```

Importen är återupptagbar med lokalt cachade råsvar i `data/raw/` och `data/threads/`. Publikationsdatum används som fallande cursor eftersom API:ts listning inte respekterar `offset`. Gränsen är 1000 meddelandeversioner per anrop. `includeOutdated=true` inkluderar äldre versioner. Versioner dedupliceras med messageId + version. Ofullständiga kedjor kontrolleras separat, och en 429 pausar vidare försök. En ny import av senaste publiceringsfönstret behöver uppdatera den senaste sidcachen; ta endast bort den importens egna `data/raw/umm-page-*.json` om en full ny import uttryckligen önskas.

PRIS-reaktordata är hämtad från det publika API:t som används av IAEA:s egen webbapp: `https://pris-stats.iaea.org/reactor/reactors-by-code/SE` och dess `reactor-by-id/{id}` för samtliga svenska reaktorer. Det officiella livstidsmåttet kommer från `lifetimeFactor.loadFactor`. Snapshoten innehåller källvärdena. För en ny PRIS-import, hämta dessa två steg igen och kör `prepare_data.py`.

`data/snapshot.json` innehåller det normaliserade underlaget. `data/audit.json` redovisar täckning och kvalitetsmått. Dagens ofullständiga eSett-dygn tas bort. Nollor fyller inte dataluckor. Exakta generator/produktionsanläggningskopplingar i källan används för att rätta migrerade generator-ID:n; anläggningar slås inte ihop med osäker namnmatchning.

Elproduktion respekterar anläggningsvalet: eSetts rikssiffror visas för Alla anläggningar. Vid specifikt val används ENTSO-E:s uppmätta A73-serie, med månadsdiagram, dygnstäckning och CSV för just den anläggningen. PRIS-tabellen begränsas till vald reaktor. Saknas produktionsdata för perioden visas det uttryckligen; då kan CSV fortfarande exportera reaktorns tydligt märkta PRIS-livstidsmått. Saknas även PRIS-data är exporten avstängd.

I riksvyn är kraftslagen i ”Kraftslagen i samma period” knappar som öppnar en tabell under jämförelsen. Tabellen visar ENTSO-E:s produktion per anläggning, medelproduktion, kompletta dygn och datatäckning för samma valda period. Den sorteras efter energi i de täckta dygnen. En ny klickning eller Stäng fäller ihop tabellen; anläggningsnamnen öppnar respektive detaljvy. Kraftslag utan importerade anläggningsserier visar ett uttryckligt tomläge. PRIS-tabellen visas i reaktorns detaljvy i stället för att alltid ligga under riksvyn. `node scripts/test-production-breakdown.mjs` kontrollerar kraftslag, periodval, sortering och att jämförelsens värden stämmer med detaljvyn.

### Uppmätt produktion per anläggning, ENTSO-E

```sh
python3 scripts/import_entsoe.py
python3 -m unittest discover -s scripts -p test_entsoe.py
node scripts/test-production.mjs
node scripts/test-unit-production.mjs
bash scripts/build.sh
```

Importören läser `ENTSOE_TOKEN` från processens miljö, eller tokenfilen `../.secrets/entsoe-token.txt` utanför repot. Hemligheten ska aldrig skickas som kommandoradsargument. Den ingår inte i webbplatsen eller dess publicerade snapshot. Valfritt installerat Python-paket `requests` återanvänder anslutningar; annars används standardbiblioteket.

Källan är ENTSO-E REST API, `documentType=A73`, `processType=A16`, svensk kontrollområdeskod `10YSE-1--------K`. De fyra elområdeskoderna gav inga träffar för denna serie vid verifieringen. Ett anrop får omfatta högst ett UTC-dygn; importören begränsar sin egen takt till 300 anrop/minut, under källans 400/minut. Standardperioden är 2015-01-01 till sex dagar före dagens datum. Status och datagap redovisas i `data/unit-production.json`.

Återupptagbar cache finns i ignorerade `.cache/entsoe/`. `--start YYYY-MM-DD --end YYYY-MM-DD` avgränsar importen, `--build-only` bygger från befintlig cache. `--refresh-from YYYY-MM-DD` hämtar om importerade dygn från ett valt datum för att ta med källrättningar. En vanlig återkörning kompletterar nya dygn och återanvänder gamla svar.

A01-punkter gäller bara sitt rapporterade intervall. A03-punkter gäller fram till nästa punkt eller periodens slut; tomma punkter avbryter föregående värde och förblir datagap. MW integreras till MWh, intervallet klipps till det efterfrågade UTC-dygnet och delas sedan vid svenska kalendergränser. Överlapp med samma värde förenas; motstridiga värden avvisas. Produktionsriktning skiljs från konsumtion.

Generatorer kopplas med exakta EIC-relationer från UMM och A73, aldrig med namnlikhet. Alla hämtade generatorer för anläggningen måste ha ett helt svenskt dygn för att dygnets energi ska ingå i diagram och CSV. Små enheter kan saknas helt i källan, särskilt inom andra kraftslag än kärnkraft. Importören förutsätter därför inte att en vattenkraftanläggnings samtliga generatorer rapporteras. Ett uppmätt nollvärde är en observation; ett saknat värde är inte noll. ENTSO-E-underlaget är en daterad import och uppdateras inte av webbplatsens besöksknapp.

## Definitioner och begränsningar

- UMM-kedjor är rapporterade händelser och kan inte utan vidare likställas med diskreta fysiska stopp. En kedja med flera anläggningar får en rad per anläggning.
- Andelar använder endast kompletta, ej annullerade kedjor med senaste sluttid i det förflutna. Tidigare och framtida versioner kan finnas i kedjan; detta är en retrospektiv analys av senast rapporterad historik.
- Flyttad sluttid, flyttad start och förändrad rapporterad varaktighet beräknas separat. En förskjutning av hela stoppet i kalendern räknas inte automatiskt som längre varaktighet.
- Sluttid i UMM är rapporterad. Den verifierar inte faktisk återstart/full effekt. Reaktorspecifika mätserier behövs för det.
- Otillgänglig energi är en integral av rapporterade MW över tid, inte mätt produktionsbortfall. Överlapp förenas per generator och begränsas av aktivt rapporterad anläggningseffekt.
- eSett visar uppmätt produktion nationellt per kraftslag; anläggningsvyn använder separat ENTSO-E-underlag. En ofullständigt täckt månads stapel är summan av täckta dygn, inte en uppskattad hel månads produktion.
- PRIS ger officiell kapacitetsfaktor över reaktorernas livstid t.o.m. 2025. Fast referenseffekt i produktionsvyn är en tydligt märkt referensberäkning, inte en historiskt effektjusterad kapacitetsfaktor.
- Äldre migreringar, rapporteringströsklar och versionsluckor gör att databasen inte kan garantera alla faktiska svenska störningar.
- Serverinsamling kan uppdatera den beständiga historiken även när sidan är stängd; aktuell källstatus visas i sajten. Uppdatera-knappen hämtar ett begränsat senastefönster och varnar om det kan finnas fler versioner än svaret. Besöksuppdateringar ligger i sidans minne. Grundsnapshoten ändras vid ny import/utgåva.

## Publicering

Sites-identitet och audience finns i `.openai/hosting.json`/Sites. Befintlig publik åtkomst ska bevaras. `scripts/build.sh` bäddar in komprimerad snapshot och webbfiler i en Worker ESM, utan externa kodpaket. Servern tillåter endast fasta publika datakällor och GET/HEAD; användaren kan inte ange godtyckliga proxy-URL:er. Fel från en extern källa ersätter inte historiken med påhittade värden.

CSV kan exporteras för valda störningsrader eller produktionsdygn. Originalmeddelanden är länkade i varje versionskedja; full snapshot och enskilda kedjor kan hämtas som JSON.

## Horisontella incidentdiagram

Översikten och prognosvyn visar nu ursprunglig och senaste rapporterade stopplängd med horisontella staplar på gemensam dygnsskala. Varje händelse kan fällas ut till en stapel per meddelandeversion, med publicering, rapporterad start/sluttid, ändrad varaktighet och varsel mot föregående sluttid. Samma diagram finns i händelsedialogerna.

Diagrammen utgår uttryckligen från första publiceringen. Förlängningar av varaktigheten räknas separat från framflyttningar av sluttiden; en ren kalenderflytt ger ingen förlängning av längden. Förkortningar och återkommande förlängningar bevaras i ordning och summeras inte som ett konstlat nettobortfall. Över versionsluckor räknas ingen okänd förlängning. Pågående händelser är märkta som prognoser, och senaste rapporterade slut betecknas inte som verifierad faktisk återstart.

`node scripts/test-incident-bars.mjs` kontrollerar diagrammens verkliga underlag och antal versioner. `revisionSeries` i `web/analytics.mjs` är den testade beräkningskällan för den här vyn.

## Reaktorernas år

Vyn `#year` och kärnkraftens översikt innehåller ett gemensamt årsdiagram med en rad per reaktor. Diagrammet omfattar januari–december, inklusive tydligt skild prognosperiod efter senaste UMM-hämtning. Grönt betyder ingen hittad rapporterad begränsning, inte bekräftad uppmätt drift. Positiva kapacitetsprofiler visar planerade, oplanerade och överlappande typer; vit skraffering skiljer delvis nedsatt effekt från fullstopp. Berörda källkedjor går att öppna genom att klicka eller använda tangentbordet på markeringarna.

Beräkningen använder exakta profilgränser, förenar överlapp per generator och lägger inte hela anläggningens bortfall ovanpå dess generatorer. Migrerade generatorers mindre effekt tas inte som hela reaktorns referenseffekt. Fullstoppsdygn räknar bara förfluten tid fram till datagränsen. PRIS datum avgör vilka historiska reaktorer som visas; avställningsdagen ingår då PRIS anger datum, inte exakt klockslag. Perioder före hämtad historik markeras som okända, och framtid utan rapporterade planer antas inte vara drift.

Förlängningsmarkeringen visar delar som lagts till av direkt efterföljande versioner där både varaktighet och sluttid ökade mer än toleransen, med överlappande gamla och nya intervall. Rena kalenderflyttar markeras inte som förlängning. Förlängningsfönstren klipps till senaste positiva MW-profil, så återtagna eller senare förkortade delar inte ligger kvar. Sammanställningen är retrospektiv och verifierar inte faktisk återstart.

`node scripts/test-reactor-year.mjs` täcker års-/sommargränser, fullstopp kontra delvis nedsättning, noll-MW-profiler, överlapp, generatorer, förlängningar, rena kalenderflyttar, versionsluckor, avställda reaktorer, prognoser och verkliga källrader. Årsvyn exporterar även hela tidsindelningen till CSV.

## Liveläge

`#live` hämtar sex separata datadelar via `/api/live/`: `system`, `prices`,
`flows`, `frequency`, `outages` och `operators`. ENTSO-E använder enbart
serverhemligheten `ENTSOE_TOKEN`; webbläsaren får aldrig token eller källans
anrops-URL. Lokal förhandsvisning läser samma variabel från processmiljön.

Webbläsaren kontrollerar data var 60:e sekund när vyn är synlig. Servercache:
produktion/last och UMM 5 minuter, priser/flöden 15 minuter,
operatörsvärden/frekvens 1 minut. Misslyckade anrop får en minuts paus före nytt
försök. Källor uppdateras oberoende och senast verifierade svar behåller sin
mättid vid fel. Produktionssummor kräver ett gemensamt intervall för alla
publicerade kraftslag; nationellt nettoflöde kräver samtliga konfigurerade
förbindelser i samma period. Frekvensvärden med oförenliga tidsuppgifter döljs.

`data/live-seed.json` är en daterad startkopia från verifierade källanrop.
Den används om serverns cache är tom och som reserv vid källfel. Den är en daterad reserv och ska inte dateras om utan ny hämtning. Rutinuppdateringar
sker via API:erna; bakgrundsinsamlade svar och historik lagras separat i D1/KV enligt driftplanen. Kör `node scripts/test-live.mjs` för parser-, tids-,
täcknings-, cache- och felhanteringstester och bygg därefter Worker-artefakten.

### Geografisk karta och områdesdata

`python3 scripts/generate-map.py` bygger de geografiska SVG-banorna från versionshanterade GeoJSON-filer i `data/geography/`. Licens och källbeskrivning ligger tillsammans med dem. Både områdesytor och prisetiketter kan väljas med mus eller tangentbord. Kartan är nordvänd med gemensam Lambert konform konisk projektion (standardparalleller 54°/67°N); bredd/höjd sträcks inte var för sig. Gränserna är förenklade och avsedda för översikt, inte adressökning.

`/api/live/system?area=SE1` och `/api/live/flows?area=NO1` accepterar bara de 17 fördefinierade områdena i `web/live-zones.mjs`. Svenskt flöde kommer från Svenska kraftnät; utländska områdesflöden från ENTSO-E A11, framriktning minus bakriktning i ett gemensamt avslutat intervall. Inget nettovärde bekräftas om urvalets förbindelser saknar ett gemensamt komplett intervall. För utländska områden ingår endast förbindelser inom kartutsnittet. Områdesurvalets reaktorregister och incidenthistorik omfattar fortfarande Sverige; tomt utlandsunderlag märks uttryckligen.

Prisförfrågningar använder dagligt kontrakt A01. DE/LU avgränsas dessutom till SDAC-sekvens 1, enligt entsoe-py; parallella lokala auktioner blandas inte med huvudauktionen. Prisförfrågningar har begränsad samtidighet för att undvika onödiga källtimeouter. `test-live-scope.mjs` verifierar cacheisolering, områdesurval, nettning av riktade flöden, saknad data, geografisk orientering och åtskilda prisauktioner.

### Priskurva vid områdesval

När ett område väljs visas publicerade dagen före-priser för innevarande och nästa svenska kalenderdygn. Diagrammen delar prisskala och har en markering för aktuell tid. Luckor förblir luckor; noll och negativa priser bevaras. Dygnsmedel är tidsvägda över täckta intervall och ofullständiga dygn märks. Sommartidsdygn får 23 respektive 25 timmar. Exakta intervallpriser kan fällas ut under varje diagram. API-hämtningen omfattar även morgondagens hela dygn; saknade morgondagspriser beskrivs som saknade i det hämtade underlaget. `test-live-prices.mjs` kontrollerar områdesurval, framtida publicerade priser, datagap, negativa/nollvärden, DST och visningen i liveläget.

Flödespilar och MW-etiketter ritas sist i kartans SVG, ovanpå prisskyltarna. Skyltarna är mindre; överlagret fångar inte mus-/tangentbordsval av områden.

### Produktionsfördelning och klickbar tidsaxel

Livelägets tidsdiagram och reglage väljer produktionsintervall oberoende av om förbrukningen finns för samma tid. Reglaget når senaste publicerade produktion; senare tider uppskattas inte. Förbrukningskurvan visas inte i livegrafen. Förbrukningskortets fördröjning och råvärdenas utfällbara tabell behålls. Historikgrafen visar fortsatt förbrukning.

Kraftslagens fördelning visas bredvid grafen på bred skärm och direkt under reglaget på mobil. Tabellen visar valt intervall, MW och andelar samt separat märkt uppskattning av egenanvänd solel. Under dragning uppdateras tabellen och markeringen utan att reglaget eller hela livevyn återskapas; övriga kort uppdateras när reglaget släpps. Klick eller Enter/mellanslag i en grafkolumn väljer samma produktionsintervall. Saknad produktion fylls inte med noll, och uppmätt noll förblir ett valbart värde.

Historikens förbrukning kommer från ENTSO-E A65/A16 och återges oförändrad. Kraftiga förändringar mellan intilliggande perioder markeras med en varningsruta och orange streckad linje: minst 40 % och 250 MW. Regeln är en öppen granskningsmarkering, inte bevis på ett källfel, partiell rapportering eller verkligt bortkopplad last. Markeringen ändrar inte råvärden. Vid kontroll 2026-11-03 innehöll källan själv SE4-fallet 2 705 → 800 MW kl. 15.00 svensk tid; orsaken kunde inte oberoende verifieras. Samtidigt ändrades andra områdens värden kraftigt, medan rikssumman steg. I livevyn används fortsatt två rapporterade timmars marginal för förbrukningskortet; detta begränsar inte längre produktionsreglaget.

De åtta sammanhängande analyserna, timarkivet och beräkningsreglerna finns i [ANALYSER.md](docs/ANALYSER.md). Historik hämtas stegvis; gränssnittet markerar ofullständiga perioder.
