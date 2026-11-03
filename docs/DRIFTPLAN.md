# Drift med GitHub Free och Cloudflare

Plan, kontrollerad mot leverantörernas dokumentation 2026-11-03. Ingen migrering eller schemalagd insamling aktiveras av detta dokument.

## Rekommenderad lösning

Cloudflare för webbsida/API och lagring, GitHub Actions på Linux för tyngre importer och historiska omräkningar. Gratis drift är rimlig för en mindre publik eller privat tjänst om CPU, anrop och lagring mäts och begränsas. Det är ingen garanti om obegränsad kostnadsfri drift.

| Del | Tjänst | Gratisutrymme enligt dokumentation |
| --- | --- | --- |
| HTML, CSS, JS och färdigberäknade filer | Workers Static Assets, alternativt Pages | Statiska asset-anrop gratis och obegränsade. Worker-anrop räknas separat. |
| Tunt API och eventuell lätt insamlare | Workers Free | 100 000 anrop/dygn, 10 ms CPU per HTTP-anrop. |
| Frågbara händelser, versionsindex, dygnsaggregat, körstatus | D1 Free | 5 miljoner lästa rader/dygn, 100 000 skrivna rader/dygn, 5 GB totalt men högst 500 MB per databas. Index påverkar skrivkvoten. |
| Komprimerade råsvar och publicerade datautgåvor | R2 Standard | 10 GB-månad, 1 miljon Class A-operationer och 10 miljoner Class B-operationer/månad. Ingen egressavgift. Överutnyttjande kan debiteras. |
| Pythonimporter, kontroller, rättningar | GitHub Actions, privat repo | GitHub Free inkluderar enligt aktuell dokumentation 12 USD beräkningsutrymme/månad, delat med annan berättigad användning. Standard Linux 2-core kostar 0,006 USD/minut, motsvarande 2 000 minuter om hela utrymmet används enbart där. |

GitHub Actions-körningar med standardrunners i publika repos är gratis oberoende av detta utrymme. Repot ska ändå vara privat enligt användarens önskemål. GitHub räknar upp varje jobb till hela minuter. GitHub Actions artifacts/cache ska inte vara permanent databackup eller primär datalagring.

## Anpassning av nuvarande implementation

Nuvarande Sites-publicering körs via Sites och använder en Worker med inbäddad komprimerad historik. Den är inte redan driftsatt i användarens eget Cloudflare-konto. Nuvarande privata åtkomst och serverhemligheter följer inte automatiskt med vid en migrering.

För Workers Free behöver vi separera statiska filer och färdiga datafiler från API-koden. Stora JSON-snapshots ska inte dekomprimeras eller räknas om för varje anrop inom gränsen 10 ms. Pythonimporterna ska köras i Actions; API:t gör små indexerade frågor eller returnerar färdiga JSON-filer. Behåll korrekt Content-Type och svarskropp: tidigare gzip/JSON-fel får inte återinföras. Mät CPU även för livesvarens XML-tolkning innan en gratisdrift utlovas.

## Tre leveranser

1. **Beständig lagring och manuell hämtning:** skapa D1-schema, R2-råarkiv och en manuell Actions-körning. Importera befintlig historik i omgångar inom D1:s skrivkvot. Spara rådata med hash, källans publiceringstid och egen hämtningstid. Samma råsvar återanvänds; rättade svar blir nya bevarade revisioner. Validera datautgåvan innan aktiv pekare byts. Behåll förra utgåvan som reserv. Verifiera att sajten ger samma resultat för oförändrade data.
2. **Schemaläggning:** börja med UMM varje timme och produktion en gång per dygn. Kontrollera senaste 30 dagar igen för rättningar och rotera äldre historik veckovis. PRIS och effektregister kontrolleras separat. Live hämtas från delad cache vid besök; insamling när sidan är stängd kan läggas i en lätt, uppdelad Cloudflare-insamlare om mätt CPU ryms. Actions ska inte startas varje minut för liveläget.
3. **Rättningar och övervakning:** spara revisionsdifferenser, senaste lyckade körning per källa, täckningsgräns och felorsak utan hemligheter. Sajtens källstatus visar mättid och hämtningstid. Kontrollera återställning från backup och behåll föregående godkända utgåva vid källfel eller kvalitetsfel.

Actions-scheman kan försenas eller utebli vid belastning. Välj tider bortom hel timme och använd körstatus med detektion av utebliven uppdatering. En tidsplan i ett dokument ersätter inte ett konfigurerat schema.

## Kapacitets- och kostnadsbudget

Ett exempel, inte en mätning: 720 timjobb à en minut och 30 dygnsjobb à tio minuter ger 1 020 Linuxminuter/månad, cirka 6,12 USD av inkluderat beräkningsutrymme. Första historikimporten och övriga repos använder också utrymme. Mät jobbens verkliga körtid och ändra frekvens/omfattning efter det.

D1 bör innehålla dygnsaggregat och index, medan detaljerade kvartsvärden och råsvar partitioneras och komprimeras i R2. Skriv bara ändrade värden, räkna indexskrivningar och undvik full tabellskanning på varje sidvisning. Sätt interna gränser för antal omhämtade dygn, R2-tillväxt och loggvolym. För bevarad revisionshistorik måste lagringsutrymme planeras; radera inte gamla rättningar tyst för att hålla en budget.

GitHub har budgetinställning som kan stoppa ytterligare användning. R2:s gratisnivå är en inkluderad kvot, inte ett generellt löfte om ett hårt kostnadstak. En kostnadsvarning är inte en spärr. Aktivering och betalningskrav kontrolleras i kontot innan tjänster provisioneras.

## Officiella källor

- [Workers priser och CPU](https://developers.cloudflare.com/workers/platform/pricing/)
- [Static Assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)
- [D1 priser](https://developers.cloudflare.com/d1/platform/pricing/) och [databasgränser](https://developers.cloudflare.com/d1/platform/limits/)
- [R2 Standard gratisnivå](https://developers.cloudflare.com/r2/pricing/)
- [GitHubs inkluderade användning](https://docs.github.com/en/billing/reference/product-usage-included) och [runnerpriser](https://docs.github.com/en/billing/reference/actions-runner-pricing)
- [GitHub schemaläggning och begränsningar](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
