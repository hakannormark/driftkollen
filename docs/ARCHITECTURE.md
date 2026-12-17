# Arkitektur och förvaltning

## Daterad reservhistorik och byggflöde

```text
Nord Pool + eSett + PRIS → import_data.py → prepare_data.py → snapshot.json
ENTSO-E A73             → import_entsoe.py               → unit-production.json
web/* + worker/runtime.mjs + worker/live-data.mjs + JSON  → generate-worker.mjs
                                                        → worker/index.js
                                                        → build.sh → dist/server/index.js
                                                        → Sites publik publicering
```

Webbläsaren gör historisk filtrering/visualisering på snapshoten. Den inbäddade historiken är en daterad reserv. Den aktiva historiken hämtas från den separata D1/KV-datatjänsten enligt DRIFTPLAN.md. `/api/live/*` gör fasta serveranrop med separata cachetider. Besöksuppdateringar ändrar inte Git eller grundsnapshoten. `data/live-seed.json` är en daterad reserv vid tom cache/källfel, inte ett aktuellt mätvärde bara för att sidan har laddats om.

## Viktiga filer

| Plats | Ansvar |
| --- | --- |
| `web/analytics.mjs` | händelsekedjor, prognosmått, kapacitetsintegral, produktionsurval, referensberäknad kapacitetsfaktor |
| `web/app.mjs` | navigation, filter, tabeller, dialoger, export, metodsidans urvalssammanställning |
| `web/reactor-year.mjs` | reaktorernas rapporterade begränsningar över kalenderåret |
| `web/reactor-production.mjs` | staplad uppmätt produktion per reaktor och kapacitetsfaktor i periodtabell |
| `web/live-dashboard.mjs`, `web/live-map.mjs` | systemöversikt, reaktorer, källstatus, områdespriser och flödeskarta |
| `worker/live-data.mjs` | källparsers, tidskontroller, cache och reservdata |
| `worker/runtime.mjs` | webbrutter och API, fasta källor och serverhemligheter |
| `scripts/import_entsoe.py` | återupptagbar historikimport av uppmätt produktion |
| `data/audit.json` | importens täckning och kvalitetsmått |

## Hemligheter och GitHub

`ENTSOE_TOKEN` ska finnas som serverhemlighet. Lokal import kan läsa `../.secrets/entsoe-token.txt` utanför repot. Actions-importerna läser hemligheten från GitHub Actions Secrets. Token ska inte hamna i kommandoradsargument, loggar eller versionshanterade filer. `.env*`, hemlighetsfiler, råcache och byggarkiv ignoreras.

Sites håller en egen källhistorik för publicering. GitHub-repot är en separat publik kopia för förvaltning sedan 29 november 2026. En push till GitHub aktiverar inte datainsamling eller Cloudflare-driftsättning. `.openai/hosting.json` identifierar befintlig Sites-publicering och innehåller inga hemligheter. Bevara dess identitet vid Sites-uppdateringar.

## Kontroller och återställning

Kör `node scripts/check.mjs` för projektets tester och bygg-/artefaktkontroll. Importtester använder fixtures och befintlig data; inget test ska kräva en publicerad ENTSO-E-token. Tester täcker bland annat gzip/JSON-regression, DST, luckor, överlapp, återstartsprognoser, kapacitetsreferenser och livesvar.

Återställ publicering genom att publicera en tidigare verifierad version med samma publika åtkomst. Felaktiga källsvar ska inte ersätta en godkänd datautgåva med tomma eller påhittade värden. D1/KV-datatjänsten har beständig arkivering, validerade datautgåvor och oberoende rekonstruktionstest. R2 används inte.

## Separat insamling i användarens Cloudflare-konto

Se [DRIFTPLAN.md](DRIFTPLAN.md) för aktiv D1/KV-arkitektur och begränsningar. GitHub Actions skriver till datatjänsten med en särskild skrivhemlighet. Sites har en separat läshemlighet. Rutinuppdateringar byter databasens utgåvepekare och kräver inte en ny Site-publicering. `/api/collection-status` redovisar senaste kontroll, senaste lyckade hämtning, täckning och arkivstorlek. Workers KV kan ha överföringsfördröjning; tidigare utgåva är reserv under tiden. Stora importer och XML-tolkning för bakgrundshämtningen körs i GitHub, medan Cloudflare-API:t gör begränsade metadataoperationer och binära läsningar.

## Äldre original utanför KV

Från 17 december 2026 kompletteras D1/KV med ett krypterat originalarkiv i GitHub Releases. Daglig arkivering frigör KV först efter autentiserad och kontrollsummerad återläsning. D1 behåller samma objektidentiteter och transparent återläsning. Se [COLD-ARCHIVE.md](COLD-ARCHIVE.md) för gränser, nyckelförvaring och återställning. Ingen R2- eller betalplan aktiveras.
