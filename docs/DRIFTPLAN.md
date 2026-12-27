# Automatisk insamling utan R2 eller betalningsuppgifter

Användaren valde 2026-11-03 en lösning utan R2. R2 har inte aktiverats. Den tidigare planen med R2 har ersatts av D1 + Workers KV i användarens befintliga Cloudflare-konto. Ingen betalplan har aktiverats av denna implementation.

## Arkitektur

- **Nuvarande publika Sites-sajt:** webbsida, analyser, besöksuppdateringar och ett serveranrop till datatjänsten. Åtkomsten för besökare bevaras.
- **Cloudflare Worker `driftkollen-data`:** separat API för maskiner. Alla vägar kräver en läs- eller skrivhemlighet; inga publika data-/skrivvägar öppnas. Ingen Cloudflare-administrationstoken ges till importjobben.
- **D1 `driftkollen`:** aktiv datautgåva, tidigare utgåvor, körstatus, källstatus, händelseindex, nya versionsrättningar, objektstorlekar och skrivbudget.
- **Workers KV `driftkollen-data`:** aktuella komprimerade källsvar, normaliserade arkivdelar och de sju senaste materialiserade läskopiorna.
- **Krypterade GitHub Releases:** äldre original flyttas med verifierad återläsning när KV passerar 650 MB. Samma originalnycklar kan fortfarande läsas via API:t. Se [COLD-ARCHIVE.md](COLD-ARCHIVE.md).
- **Publikt GitHub-repo:** källkod, SQL-migreringar och schemalagda Linuxjobb. Aktuella driftdata skrivs till Cloudflare; äldre original kan bevaras i krypterade releasefiler. Inga återkommande data-commits eller kortlivade Actions-artifacts används.

Sajten behöver inte byggas om eller publiceras när nya data kommer. `/api/snapshot` hämtar den godkända datautgåvan på servern. Den egna datatjänsten levererar gzip som binär fil med en separat formatmarkering; Sites-servern avkodar till verklig JSON före svaret till webbläsaren. Därmed återinförs inte felet med gzip-byte som tolkas som JSON. Webbläsaren hämtar historiken utan att återanvända en tidigare dygnscachad startläsning. API-svaret har högst fem minuters klientcache; den interna reservkopian kan finnas i ett dygn och kontrolleras mot datatjänsten efter fem minuter. En senast godkänd servercache används vid fel; utan den finns den daterade inbäddade reservhistoriken.

## Hämtningar

Cloudflare är från 5 november den primära schematriggern. `*/5 * * * *` UTC gör en liten kontroll och startar vid behov arbetsflödet i det publika GitHub-repot via GitHubs dispatch-API. Ordinarie insamling startas när senaste livekörningen är minst 60 minuter gammal. Mellan dessa tillfällen kan en uttryckligen aktiverad engångspåfyllning fortsätta äldre historik. Kontrollen är alltså tätare än själva liveinsamlingen. Själva importerna körs fortfarande på Linux i GitHub Actions; inga stora importer flyttas till Workerns korta CPU-budget. Aktivt insamlingslås eller en dispatch under de senaste fem minuterna hindrar dubbelstart. GitHubs egna scheman finns som reserv: `37 */4 * * *` och en daglig körning `43 3 * * *`. Svenska klockslag för dygnskörningen är 04.43 på vintern och 05.43 på sommaren. Ingen exakt leveranstid garanteras av dessa tjänster.

`scripts/run_collection.py` samordnar jobben. En tidsbegränsad D1-låsning förhindrar att molnjobb och manuella importer skriver samtidigt. Jobb prioriteras live → senaste UMM → eventuell saknad dygnsproduktion → återupptagbara kontroller → äldre timhistorik. Färsk, lyckad liveinsamling återanvänds vid dubbla triggers. Varje timjobb kontrollerar båda dygnskällornas senaste lyckade hämtning mot gränsen 03.43 UTC. En missad dygnshämtning hämtas ikapp när nästa jobb faktiskt startar. Äldre månadsrättningar räknas inte som en kontroll av dagens produktion.

Efter misslyckad dygnsproduktion gäller två timmars väntan före nytt försök. En dygnsimport startar bara om dess prioriterade budget har minst 150 skrivningar. Backend upprätthåller reserverna vid varje nytt KV-objekt, även från manuella importer. Om marginalen ändå tar slut returneras en budgetpaus, inte ett påhittat lyckat resultat. Tidigare utgåva behålls. UMM och produktion får separata kör-ID:n inom samma GitHub-jobb.

Cloudflares trigger kräver `GITHUB_DISPATCH_TOKEN` som Worker-hemlighet. Token används enbart mot den fasta adressen för det egna repots `collect.yml`; den lämnas aldrig till sajten, importdata eller besökare. Befintlig GitHub CLI-autentisering används för den initiala konfigurationen. Vid återkallad GitHub-behörighet behöver hemligheten bytas. Schematriggerns status bekräftar bara att GitHub accepterade starten. Källstatus och läst publicerad data verifierar importens resultat. Ingen Codex-session eller öppen dator behövs för molnjobben.

## Återupptagbara kontroller

Varje veckocykel börjar söndag 03.43 UTC och får separata D1-uppgifter för full UMM-kontroll, en äldre produktionsmånad, oberoende återställningstest och en äldre timmånad. Slutförda uppgifter körs inte om under samma cykel. Uppskjutna eller misslyckade delar finns kvar och körs igen när marginalen finns; en källa blockerar inte andra kontroller. Rotationen av äldre produktionsmånader går vidare från senast slutförda månad, inte från kalenderveckans nummer.

Aktuell och föregående timmånad får också varsin daglig kontroll med egen status. Timarkivets aktuella månad kan dessutom uppdateras efter tolv timmar. Budgetpaus ger två timmars återhållsamhet, källfel sex timmar. En avbruten körning kan tas över när låset löpt ut efter 30 minuter. Orkestratorn förnyar låset mellan delarna; ordinarie arbetsflöde har 16 minuters arbetsfönster och 20 minuters yttre gräns.

Statusrutan skiljer mellan **försenad hämtning**, **ofullständig hämtning** och **misslyckad hämtning**, och namnger berörd källa. Försening mäts från senaste kontrollen: två timmar för live, tre för UMM och 36 timmar för dygnskällorna. Produktionskällornas normala publiceringsfördröjning räknas inte som ett insamlingsfel. En förseningsvarning efter en lyckad körning betyder att nästa kontroll dröjer, inte att den förra misslyckades. Länken till Metod & data visar alla källtider. Eventuell skrivbudgetvarning visas samtidigt med källproblemen.

- UMM hämtas med överlapp och paginering. Händelser och versioner ersätts inte av ett trunkerat senastefönster. Ändrat innehåll inom samma version bevaras som separat rättning.
- eSett hämtas igen för senaste 33 dagar. Hela svenska kalenderdygn används, inklusive korrekt UTC-gräns vid sommartid.
- ENTSO-E A73 hämtas per UTC-dygn med överlapp på båda sidor av de svenska kalenderdygn som ersätts. Saknad data är inte noll. Försämrad täckning av tidigare kompletta dygn stoppar den produktionsutgåvan.
- Veckokontrollen återläser hela den paginerbara UMM-historiken och en roterande äldre produktionsmånad. Detta är inte en full omhämtning av alla produktionsår varje vecka.
- Livelägets svenska systemdata, områdespriser, svenska flöden, solmodell och operatörsvärden hämtas och sparas även utan besök. Ett besök kan fortfarande hämta färskare värden enligt befintliga separata cachetider. Insamlingens intervall ska inte förväxlas med källans kvartsvärden eller garanterad realtid.
- PRIS och installerad soleffekt förblir daterade, granskade register. De antas inte uppdaterade bara för att ett annat jobb lyckades.

Väder hämtas av GitHub-jobbet och beräknas med samma solmodell som sajten. Detta ger en oberoende serverväg när värdplattformens gemensamma utgående IP når väderleverantörens anropsgräns. Webbläsarens tidigare reservväg finns kvar vid behov.

## Validering, historik och återställning

1. Källsvar sparas komprimerat med kontrollsumma. ENTSO-E-token eller kompletta autentiserade käll-URL:er får aldrig skrivas i arkiv eller loggar.
2. Nya data förenas med godkänd historik. Versionsluckor, verkliga nollor, negativa mätvärden och tidigare kvalitetsmarkeringar behåller sina betydelser.
3. Datautgåvan valideras. Tomt svar eller tappade tidigare versioner får inte ersätta hela historiken.
4. Oförändrade arkivdelar återanvänds. UMM delas i stabila ID-grupper, produktionsdygn per år och anläggningsproduktion per anläggning. Metadata och ordning sparas så att samma datautgåva kan återskapas exakt.
5. D1 byter aktiv pekare med jämför-och-byt-kontroll. Samtidiga eller försenade skrivare får inte skriva över en nyare utgåva.
6. Det publicerade objektet läses tillbaka och jämförs innan körningen rapporteras lyckad. KV är eventualkonsistent: kort överföringsfördröjning hanteras med omförsök och föregående utgåva.
7. Bara äldre materialiserade helkopior rensas. Råsvar, rättningar, arkivdelar och utgåvornas rekonstruktionsmanifest raderas inte av rensningen.

`python3 scripts/collect.py verify-backup` gör en oberoende rekonstruktion från arkivdelarna och jämför med aktiv helkopia. Gamla normaliserade A73-cachefiler har bevarats som just normaliserat äldre underlag; de beskrivs inte som ursprunglig XML. Startsnapshotens två redan befintliga bakvända UMM-perioder bevaras oförändrade. Befintliga analyser utesluter sådana perioder; nya ogiltiga perioder stoppar en ny utgåva.

Skrivaren läser alltid exakt den helkopia som hör till dess utgåvemanifest, inte en eventuell äldre läsreserv. Det förhindrar att en fördröjd KV-replik leder till import ovanpå fel bas. Redan publicerade arkivnycklar läses från manifestet och återanvänds lokalt utan hundratals upprepade PUT-anrop. Det sparar D1-läsningar, nätverkstid och GitHub Actions-minuter. Oberoende återställningstest läser fortfarande själva arkivdelarna.

Timarkivets metadata sparar även semantiska kontrollsummor per källserie. Om samtliga normaliserade värden och källstatusar är oförändrade återanvänds tidigare råunderlag, även om leverantörens XML har en ny genereringstid. Den nya kontrolltiden och `rawReused` registreras. Ändrade observationer eller källstatusar skapar nytt underlag. Äldre månadsdelar utan kontrollsummor får en första ny arkivering innan återanvändning kan ske. Detta begränsar onödiga kopior, men är ingen policy för obegränsad lagring: nya mätningar och verkliga rättningar ökar fortfarande arkivet.

`/v1/history-index` innehåller bara månadsgränser, kontrolltid, områden och källtäckning. Importören läser fulla referenser och kontrollsummor via `/v1/history-meta?month=YYYY-MM` för just den månad som kontrolleras igen. Status- och besöksanrop behöver därmed inte avkoda hela arkivets växande metadata i Workerns CPU-budget.

## Gratisutrymme och gränser

Workers KV Free omfattar enligt aktuell dokumentation 1 GB lagring, 100 000 läsningar och 1 000 skrivningar per UTC-dygn. Gränserna delas med annan användning i kontot. Implementationen stoppar nya arkivobjekt vid **800 MB** och reserverar högst **500 nya KV-skrivningar per UTC-dygn** från 2026-11-04. En misslyckad reserverad skrivning räknas konservativt. Oförändrade objekt återanvänds utan KV-skrivning. Gränsen gäller enbart Driftkollen; den lämnar 500 skrivningar för annan kontoanvändning men kan inte garantera att andra appar håller sig inom den marginalen. Ingen betalplan eller automatisk uppgradering aktiveras.

Cloudflares varning den 3 november avsåg en ovanligt tung startdag: deras GraphQL-statistik visade 945 skrivningar i kontot, varav 724 i Driftkollens namespace och 221 i två andra namespaces. Driftkollens interna räknare visade 721 reserverade skrivningar (manuella direktoperationer ingår inte i dess räknare). De kvarvarande objekten var 627 arkivdelar, 73 råsvar, 18 livedelar och tre helkopior. Startimport och verifiering är inte normal dygnsdrift. Den tidigare interna gränsen 700, med 850 under migrationsdagen, har ersatts med 500 utan migrationsundantag. Kontots kvot återställdes 2026-11-04 00.00 UTC.

Livelägets nio delar ger högst 216 nya objekt vid 24 ordinarie timkörningar. Därutöver kommer nya UMM-versioner, produktionsvärden och rättningar. Serverns prioritering reserverar nio skrivningar per återstående påbörjad UTC-timme för live, två per timme (minst fyra) för UMM och 150 för dygnsproduktion tills båda källorna har kontrollerats efter dygnsgränsen. Respektive högprioriterat jobb får använda sin egen reserv. Historik och veckokontroller får bara använda överskottet. Reserverna är försiktiga antaganden; de lovar inte att ovanligt stora källrättningar alltid ryms. Den gemensamma hårda gränsen 500 gäller ändå. Ofärdiga arkivdelar får återanvändas vid nästa försök och tidigare publicerade data bevaras.

Arkivets storlek, Driftkollens använda/reserverade dygnsskrivningar med återställningstid och källornas senaste lyckade uppdatering visas i Metod & data. Skrivbudgeten varnas vid 80 procent. Kontots övriga användning ingår inte i sajtens räknare och måste följas i Cloudflare. Den interna gränsen nåddes 17 december 2026. Ett dagligt arkiveringsjobb flyttar nu äldre råsvar och gamla livekopior till verifierade, krypterade GitHub Releases vid 650 MB, med 500 MB som mål. Original och rättningar förblir tillgängliga och raderas inte ur historiken. KV-borttagningar begränsas separat till 500 per UTC-dygn. Se [COLD-ARCHIVE.md](COLD-ARCHIVE.md) för begränsningar, krypteringsnyckel och återställning. Normaliserade arkivdelar och andra appar kräver fortsatt utrymmesövervakning. Aktuella data och senaste godkända utgåva kan fortsätta läsas när nya importer har stoppats, förutsatt att kontots läskvot också är tillgänglig.

GitHub-repot gjordes publikt 29 november 2026 efter skanning av hela Git-historiken och kontroll mot de aktiva nycklarna, utan fynd. Standard-Linuxjobben i det publika repot är kostnadsfria och drar inte från kontots inkluderade beräkningspott för privata repo. Ingen betalplan aktiverades och insamlingstakten behölls. GitHubs tjänstegränser, eventuella andra GitHub-produkter och Cloudflares separata kvoter gäller fortsatt. Fel och uteblivna uppdateringar syns i källstatus och Actions körhistorik. Inga automatiska uppgraderingar eller inköp görs.

## Filer och drift

- `cloudflare/wrangler.jsonc`: exakta resurs-ID:n, Worker och bindningar. Inga hemligheter.
- `cloudflare/migrations/`: append-only SQL-migreringar för användarens datatjänst.
- `cloudflare/data-worker.mjs`: autentiserat läs-/skriv-API, utgåvor och kvoter.
- `scripts/run_collection.py`: prioritering, låsning, sparade delstatusar, veckorotation och kontrollerad påfyllning.
- `scripts/collect_due.py`: bedömning av missad dygnsimport.
- `cloudflare/collection-policy.mjs`: skrivreserver och oberoende schematrigger.
- `scripts/collect.py`, `scripts/collector.py`: historikimport, normalisering, arkivering och verifiering.
- `scripts/collect-live.mjs`: oberoende insamling av livelägets data.
- `.github/workflows/collect.yml`: manuell och schemalagd molnkörning, med läsbehörighet till repot.
- `worker/data-service.mjs`: autentiserad Sites-brygga med enbart läsbehörighet.

GitHub Secrets: `ENTSOE_TOKEN`, `DRIFT_WRITE_TOKEN`. GitHub variable: `DRIFT_DATA_URL`. Cloudflare Worker Secrets: `READ_TOKEN`, `WRITE_TOKEN`, `GITHUB_DISPATCH_TOKEN`. Sites runtime: `DRIFT_DATA_URL`, `DRIFT_READ_TOKEN`, befintlig `ENTSOE_TOKEN`. Värdena finns aldrig i versionshanterade filer. Databasen/KV ligger i användarens konto; `.openai/hosting.json` fortsätter identifiera den separata publika Sites-publiceringen och deklarerar inte dessa externa bindningar.

## Officiella referenser

- [Workers KV Free och begränsningar](https://developers.cloudflare.com/kv/platform/pricing/)
- [KV-konsistens](https://developers.cloudflare.com/kv/concepts/how-kv-works/)
- [D1 begränsningar](https://developers.cloudflare.com/d1/platform/limits/)
- [Workers priser och CPU](https://developers.cloudflare.com/workers/platform/pricing/)
- [GitHub Actions scheman](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
- [GitHubs inkluderade användning](https://docs.github.com/en/billing/reference/product-usage-included)

## Gemensam timhistorik

De åtta analyslägena och timarkivet beskrivs i [ANALYSER.md](ANALYSER.md). Målet är januari 2020 till aktuell månad. Importen går från nyare till äldre saknade månader, normalt högst tre per jobb. Manuell `history`-körning kan välja fler genom `max_months`; samma serverreserver gäller. En månad startas med minst åtta tillgängliga lågprioriterade skrivningar, utifrån att observerade månadsdelar krävt 3–5 objekt. Detta är en startmarginal; servern kan pausa en större månad. Den gamla generella startmarginalen 170 har tagits bort och ersatts av uttryckliga reserver för högprioriterat arbete.

`POST /v1/backfill` med skrivbehörighet kan aktivera eller pausa engångspåfyllningen. Den fortsätter i tids- och budgetbegränsade GitHub-jobb även när datorn är avstängd. Arbetsfönstret kortas inför nästa ordinarie livehämtning; ingen extra historikkörning startas med mindre än sex minuter kvar till denna. Cloudflare startar heller ingen extra historikkörning när lågprioriterad budget saknas eller arkivet har nått 790 MB. De hårda gränserna är fortfarande 500 skrivningar och 800 MB. När alla målmånader finns stängs den extra påfyllningen av automatiskt; ordinarie insamling och rättningskontroller fortsätter. Målet avser behandlade månadsdelar, inte garanterat kompletta serier. Sista minuterna i ett jobb används inte för att starta en ny tung månad; återstående arbete lämnas till nästa körning.

Råserier packas tillsammans i komprimerade objekt. `history_months` pekar ut aktuell månadsdel och `history_revisions` bevarar tidigare versioner med källreferenser. Vid kort KV-fördröjning kan föregående version levereras med en äldre-markering. När alla månader har behandlats upphör engångspåfyllningen, medan nya månader och historiska rättningar fortsätter. En hämtad månad är inte ett löfte om full täckning i varje källserie.

Misslyckad hämtning av en historikmånad får sex timmars återhållsamhet i D1. Under tiden kan andra saknade månader fyllas, så en felande källperiod inte blockerar hela återläsningen. Delar som tidigare publicerats behålls.

## Operatörsvisare: separat återhämtning per reaktor

Från 18 december 2026 förenas operatörernas effektvärden per reaktor och mättid, i både serverinsamlingen och webbservern. En ofullständig Vattenfallshämtning blockerar inte längre OKG:s nya O3-värde (eller tvärtom). Saknade reaktorer behåller senast giltiga värde med ursprunglig mättid och en reservmarkering; de räknas inte som färska lyckade mätningar. Nya nollvärden accepteras, medan äldre tidsstämplar, ogiltiga effekter, framtida tider och duplicerade reaktorvärden inte får skriva över verifierad data. Källfel och bristande färskhet behåller ofullständig status även när en del värden kan publiceras.

Vid kontrollen 18 december nekades Node `fetch` med HTTP 403 på Vattenfalls publika HTML-sida. Ett vanligt HTTPS-sidanrop med uttrycklig HTML-Accept och identifierande Driftkollen-User-Agent fungerade och gav sidans fem tidsstämplade effektvärden. Linuxinsamlingen använder därför Node:s inbyggda HTTPS-klient för denna fasta sida, utan extra paket, omdirigeringar eller autentisering. Parsningen och värdekontrollerna är samma som på sajten. OKG:s fasta JSON-källa används separat. Webbservern kan återläsa insamlade operatörsvärden även när en nyare partiell sidkontroll redan gjorts; förbättring jämförs per reaktors mättid, inte bara hela svarets hämtningstid. Effektsiffrorna beskrivs fortfarande som operatörernas visare, utan antagande om verifierad nettoproduktion.

## Övergående HTTP 599 vid produktionshämtning

Den 21 december 2026 avbröts dygnshämtningen vid ett A73-anrop till ENTSO-E med HTTP 599, både 04.05- och 07.10-körningen. Live och UMM kunde samtidigt uppdateras; tidigare godkänd produktion behölls. Detta var inte ett lagrings- eller skrivbudgetstopp. HTTP-hjälparen försöker nu om även 599, med samma gräns som övriga utvalda serverfel: totalt tre försök, med två respektive fyra sekunders paus mellan försöken. Bestående fel rapporteras fortfarande som misslyckad hämtning och får inte publicera ofullständig produktion. Token, käll-URL och svarsbody loggas inte.

### Selektiv återhämtning av ENTSO-E-dygn, 24 december 2026

Tre omedelbara försök per anrop räckte inte: den 24 december misslyckades ett A73-dygn fortfarande med HTTP 599 och avbröt hela produktionshämtningen. A73-passet använder nu högst två samtidiga anrop och minst 0,5 sekunder mellan anropsstarter. Övergående nätfel/utvalda serverfel samlas per UTC-dygn medan övriga dygn slutförs. Efter att första passet är klart följer 15 sekunders paus och en andra, seriell genomgång av enbart de misslyckade dygnen. Lyckade dygn hämtas inte om under samma körning. Återhämtningen är begränsad till ett sådant extra pass; HTTP-hjälparens högst tre försök per anrop gäller fortfarande. Felaktig autentisering och ogiltiga värden försöks inte om i återhämtningspasset.

Loggen anger berört UTC-dygn och sanerad felkod, aldrig autentiserad URL, token eller svarsinnehåll. Databygge, sammanslagning och publicering görs först när alla efterfrågade dygn har behandlats. Ett bestående fel ger fortfarande misslyckad körning och tidigare publicerade data behålls. Lyckade mellanresultat används endast i samma körnings temporära arbetskatalog; detta är inte en beständig cache mellan olika Actions-körningar.

För avsiktlig manuell återhämtning kan `Collect electricity data` startas med `kind=production` och `force_production=true`. Det motsvarar `run_collection.py production --force-production`: den normala tvåtimmars väntan efter källfel kan då kringgås en gång, men insamlingslåset, budgetkontrollen, prioriterade reserver, datavalideringen och tidsgränserna gäller fortsatt. Ordinarie scheman sätter inte denna flagga. Exempel: `gh workflow run collect.yml --repo hakannormark/driftkollen -f kind=production -f force_production=true -f work_minutes=16 -f max_months=0`.

## Granskad historisk UMM-avvikelse, 27 december 2026

Körningen 04.15 UTC den 27 december hämtade och publicerade dygnsproduktionen korrekt, men den efterföljande veckokontrollen stoppades av `invalid_umm_period`. Den fullständiga återläsningen visade två versioner av samma Oskarshamn 1 G1-händelse från 27 januari 2014: `6e23b583-d88c-4c62-a60b-0c41b530d0f6`, version 1 och 2. Båda fanns redan i startdata med start 10.15.00 UTC och sluttid 09.40.37 UTC. Källan återger nu samma sluttid som 09.40.00 UTC. Perioden var bakvänd redan innan källan ändrade sekundprecisionen; alla övriga normaliserade fält jämfördes och var oförändrade.

`data/umm-reviewed-anomalies.json` dokumenterar händelse-ID, källenhet, granskningstidpunkt, båda observerade tidsvarianter och exakta innehållshashar för respektive version. Valideraren kan bevara dessa exakt granskade källvarianter utan att stoppa övrig historik. Ingen tidsgräns gissas eller flyttas för att göra perioden giltig. De ogiltiga perioderna förblir uteslutna genom analysens befintliga villkor `slut > start`. Andra ogiltiga perioder, andra ändringar av dessa versioner och icke-finita tider stoppas fortfarande. Tidigare oförändrade startdata omfattas också fortsatt av den ursprungliga bevaranderegeln.

Tester verifierar båda granskade varianter, fortsatt stopp vid ändrad sekund/anmärkning/enhet/händelse-ID eller NaN och oförändrade analysobjekt för just denna sekundavrundning. Råsvar, tidigare utgåvor och rättningsindex bevaras enligt ordinarie arkivpolicy.
