# Driftkollen

Svenskt analysverktyg för historiska produktionsbegränsningar, ändrade sluttider och uppmätt elproduktion. Byggt på verkliga källsvar; inga syntetiska observationer används.

## Kör lokalt

Node.js 20+ och Python 3.11+ samt curl. Inga npm-beroenden behövs.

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

Elproduktion respekterar anläggningsvalet: eSetts rikssiffror visas bara för Alla anläggningar. Vid specifikt val visas att månadsproduktion per anläggning saknas, och PRIS-tabellen begränsas till vald reaktor. Dess CSV-export innehåller enbart reaktorns officiella livstidsmått. Saknas även PRIS-data är exporten avstängd. `node scripts/test-production.mjs` verifierar dessa avgränsningar och återgång till riksdata.

## Definitioner och begränsningar

- UMM-kedjor är rapporterade händelser och kan inte utan vidare likställas med diskreta fysiska stopp. En kedja med flera anläggningar får en rad per anläggning.
- Andelar använder endast kompletta, ej annullerade kedjor med senaste sluttid i det förflutna. Tidigare och framtida versioner kan finnas i kedjan; detta är en retrospektiv analys av senast rapporterad historik.
- Flyttad sluttid, flyttad start och förändrad rapporterad varaktighet beräknas separat. En förskjutning av hela stoppet i kalendern räknas inte automatiskt som längre varaktighet.
- Sluttid i UMM är rapporterad. Den verifierar inte faktisk återstart/full effekt. Reaktorspecifika mätserier behövs för det.
- Otillgänglig energi är en integral av rapporterade MW över tid, inte mätt produktionsbortfall. Överlapp förenas per generator och begränsas av aktivt rapporterad anläggningseffekt.
- eSett visar uppmätt produktion nationellt per kraftslag. Anläggningsfiltret tillämpas inte som om det fanns reaktorspecifika produktionsmätningar.
- PRIS ger officiell kapacitetsfaktor över reaktorernas livstid t.o.m. 2025. Fast referenseffekt i produktionsvyn är en tydligt märkt referensberäkning, inte en historiskt effektjusterad kapacitetsfaktor.
- Äldre migreringar, rapporteringströsklar och versionsluckor gör att databasen inte kan garantera alla faktiska svenska störningar.
- Ingen schemalagd insamling pågår när sidan är stängd. Uppdatera-knappen hämtar ett begränsat senastefönster och varnar om det kan finnas fler versioner än svaret. Besöksuppdateringar ligger i sidans minne. Grundsnapshoten ändras vid ny import/utgåva.

## Publicering

Sites-identitet och audience finns i `.openai/hosting.json`/Sites. Standard är privat åtkomst för ägaren. `scripts/build.sh` bäddar in komprimerad snapshot och webbfiler i en Worker ESM, utan externa kodpaket. Servern tillåter endast fasta publika datakällor och GET/HEAD; användaren kan inte ange godtyckliga proxy-URL:er. Fel från en extern källa ersätter inte historiken med påhittade värden.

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
