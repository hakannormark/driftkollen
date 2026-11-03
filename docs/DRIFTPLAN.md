# Automatisk insamling utan R2 eller betalningsuppgifter

Användaren valde 2026-11-03 en lösning utan R2. R2 har inte aktiverats. Den tidigare planen med R2 har ersatts av D1 + Workers KV i användarens befintliga Cloudflare-konto. Ingen betalplan har aktiverats av denna implementation.

## Arkitektur

- **Nuvarande privata Sites-sajt:** webbsida, analyser, besöksuppdateringar och ett serveranrop till datatjänsten. Åtkomsten för besökare bevaras.
- **Cloudflare Worker `driftkollen-data`:** separat API för maskiner. Alla vägar kräver en läs- eller skrivhemlighet; inga publika data-/skrivvägar öppnas. Ingen Cloudflare-administrationstoken ges till importjobben.
- **D1 `driftkollen`:** aktiv datautgåva, tidigare utgåvor, körstatus, källstatus, händelseindex, nya versionsrättningar, objektstorlekar och skrivbudget.
- **Workers KV `driftkollen-data`:** komprimerade källsvar, normaliserade arkivdelar och de sju senaste materialiserade läskopiorna.
- **Privat GitHub-repo:** källkod, SQL-migreringar och schemalagda Linuxjobb. Importerade driftdata skrivs till Cloudflare, inte som återkommande Git-commits eller kortlivade Actions-artifacts.

Sajten behöver inte byggas om eller publiceras när nya data kommer. `/api/snapshot` hämtar den godkända datautgåvan på servern. Den egna datatjänsten levererar gzip som binär fil med en separat formatmarkering; Sites-servern avkodar till verklig JSON före svaret till webbläsaren. Därmed återinförs inte felet med gzip-byte som tolkas som JSON. En senast godkänd servercache används vid fel; utan den finns den daterade inbäddade reservhistoriken.

## Hämtningar

`collect.yml` innehåller både manuell körning och aktiverade scheman, efter lyckade molnkörningar för UMM, produktion och live. UMM + live körs varje timme vid minut 17 UTC. Produktionshistorik körs kl. 03.43 UTC måndag–lördag; söndagens körning samma tid gör även full UMM-kontroll, en äldre produktionsmånad och arkivets återställningstest. Den faktiska workflowfilen är auktoritativ för tidpunkterna. GitHub kör cron i UTC; svenska klockslag flyttas vid sommartid. Scheman kan försenas eller utebli. De är inte en garanti för exakt minutleverans.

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

## Gratisutrymme och gränser

Workers KV Free omfattar enligt aktuell dokumentation 1 GB lagring, 100 000 läsningar och 1 000 skrivningar per dygn. Gränserna delas med annan användning i kontot. Implementationen stoppar nya arkivobjekt vid **800 MB** och reserverar högst **700 nya KV-skrivningar per UTC-dygn**. Under den initiala migrationsdagen 2026-11-03 är den interna skrivgränsen tillfälligt 850, fortfarande under plattformens 1 000; från nästa UTC-dygn gäller 700. En misslyckad reserverad skrivning räknas konservativt. Det lämnar marginal och aktiverar inte överdebitering eller en betalplan. Plattformens egna gratisgränser kan också stoppa körningar.

Arkivets storlek och källornas senaste lyckade uppdatering visas i Metod & data. Lagringen är inte obegränsad; när gränsen närmar sig krävs ett uttryckligt val om en annan arkivlösning eller bevarandepolicy. Historiska rättningar raderas inte tyst för att hålla budgeten. Aktuella data och senaste godkända utgåva kan fortsätta läsas när nya importer har stoppats.

GitHub-jobbens verkliga körtider och annan kontoanvändning måste följas. Ett privat repo har en begränsad inkluderad Actions-budget, inte obegränsad gratis beräkning. Fel och uteblivna uppdateringar syns i källstatus och Actions körhistorik. Inga automatiska uppgraderingar eller inköp görs.

## Filer och drift

- `cloudflare/wrangler.jsonc`: exakta resurs-ID:n, Worker och bindningar. Inga hemligheter.
- `cloudflare/migrations/`: append-only SQL-migreringar för användarens datatjänst.
- `cloudflare/data-worker.mjs`: autentiserat läs-/skriv-API, utgåvor och kvoter.
- `scripts/collect.py`, `scripts/collector.py`: historikimport, normalisering, arkivering och verifiering.
- `scripts/collect-live.mjs`: oberoende insamling av livelägets data.
- `.github/workflows/collect.yml`: manuell och schemalagd molnkörning, med läsbehörighet till repot.
- `worker/data-service.mjs`: privat Sites-brygga med enbart läsbehörighet.

GitHub Secrets: `ENTSOE_TOKEN`, `DRIFT_WRITE_TOKEN`. GitHub variable: `DRIFT_DATA_URL`. Cloudflare Worker Secrets: `READ_TOKEN`, `WRITE_TOKEN`. Sites runtime: `DRIFT_DATA_URL`, `DRIFT_READ_TOKEN`, befintlig `ENTSOE_TOKEN`. Värdena finns aldrig i versionshanterade filer. Databasen/KV ligger i användarens konto; `.openai/hosting.json` fortsätter identifiera den separata privata Sites-publiceringen och deklarerar inte dessa externa bindningar.

## Officiella referenser

- [Workers KV Free och begränsningar](https://developers.cloudflare.com/kv/platform/pricing/)
- [KV-konsistens](https://developers.cloudflare.com/kv/concepts/how-kv-works/)
- [D1 begränsningar](https://developers.cloudflare.com/d1/platform/limits/)
- [Workers priser och CPU](https://developers.cloudflare.com/workers/platform/pricing/)
- [GitHub Actions scheman](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
- [GitHubs inkluderade användning](https://docs.github.com/en/billing/reference/product-usage-included)
