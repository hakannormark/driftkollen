# Insamling: genomförande och verifiering 5 november 2026

## Publicerad funktion

- Cloudflare kontrollerar var femte minut om ett GitHub-jobb behöver startas. Ordinarie liveinsamling har cirka en timmes intervall. GitHubs egna scheman finns kvar som reserv.
- Global D1-låsning hindrar samtidiga moln- och manuella importer. Importerna körs på GitHub, inte på den lokala datorn.
- Servern skyddar kvarvarande live-, UMM- och dygnsbudget före äldre historik och veckokontroller. Hård gräns: 500 nya KV-skrivningar per UTC-dygn och 800 MB arkiv. Kontots andra appar delar fortfarande Cloudflares externa kvoter.
- Veckans fyra kontroller har oberoende sparade statusar. Färdiga delar upprepas inte när en annan del behöver nytt försök.
- Engångspåfyllning av januari 2020 till aktuell månad kan fortsätta i avgränsade bakgrundsjobb. Den pausar vid otillräcklig budget och stängs av när alla målmånader behandlats.
- Oförändrade arkivdelar återanvänds utan onödiga nätverksanrop. Timarkivet återanvänder råunderlag när samtliga normaliserade källserier och deras statusar är oförändrade. Verkliga ändringar bevaras.

## Verifierade molnkörningar

Cloudflares dispatch-funktion startade [42001519328](https://github.com/hakannormark/driftkollen/actions/runs/42001519328) den 5 november kl. 09.20 UTC. Live, UMM, dygnsproduktion samt oktober och november publicerades. Jobbet nådde därefter sitt arbetsfönster mitt i ett nytt historikförsök. Detta fångade behovet av en startmarginal för långa deljobb. Den senare implementationen skjuter upp nya tunga delar när för lite tid återstår och behandlar arbetsfönstrets slut som en paus.

I den första kontrollen av anläggningsproduktion för januari 2015 krävdes eSett-data trots att dess täckning börjar 2022. Den kopplingen är borttagen för äldre perioder. Ett tomt uppdateringspaket till D1 behandlas nu också som en legitim no-op. Den korrigerade äldre kontrollen lyckades i [42004716346](https://github.com/hakannormark/driftkollen/actions/runs/42004716346).

Alla fyra veckodelar provkördes mot verkliga källor och beständig lagring:

| Del | Utfall | Nya KV-skrivningar |
|---|---|---:|
| Full UMM-kontroll | Klar; inga nya eller rättade versioner vid kontrollen | 31 |
| Äldre anläggningsproduktion, januari 2015 | Klar efter rättningen ovan | 37 |
| Äldre timhistorik, april 2025 | Klar; 149 av 153 källförfrågningar gav serier | 4 |
| Oberoende återställning av aktiv snapshot | Exakt överensstämmelse med publicerad kopia | 0 |
| **Summa veckodelar** | **Samtliga klara** | **72** |

Daglig omhämtning av oktober och november använde ytterligare 5 respektive 2 skrivningar. Vid avslutad provkörning var dagens interna räknare 138 av 500. Dessa siffror avser observerade körningar, inte ett framtida maximalt behov. En kontroll utan ändrade normaliserade värden kan ändå behöva nytt råunderlag, exempelvis när UMM-pagineringens sidgränser flyttats.

Vid starten fanns 28 av 83 timmånader (augusti 2024–november 2026); 55 äldre månader återstod. Engångspåfyllningen behandlar dessa från nyare till äldre. En behandlad månad är inte bevis på fullständiga serier: no-data, saknade kraftslag och tidigare publiceringsluckor kan kvarstå.

Den ordinarie Cloudflare-timern startade utan manuell dispatch ett historikjobb kl. 10.00 UTC: [42007004706](https://github.com/hakannormark/driftkollen/actions/runs/42007004706). Den första nya månaden, juli 2024, publicerades och status ökade till 29 av 83. Publicerade Metod & data kontrollerades i webbläsaren: veckodelarna visades som klara och historikens antal/återstående månader samt aktiv automatisk påfyllning var direkt synliga.

Juli 2024 lästes även tillbaka från den beständiga månadsfilen: 744 unika, jämnt fördelade UTC-timmar med nationell last i alla 744 timmar, 18 områdesposter och 33 anläggningsposter. Detta verifierar inte full täckning i samtliga andra serier. Metadata innehöll 154 källkontrollsummor. Efter att juni också publicerats fanns 30 av 83 månader, dagens räknare var 150 av 500 och arkivet cirka 231 MB. Den extra påfyllningen var fortsatt aktiverad.

Det första automatiska påfyllningsjobbet avslutades lyckat med sex nya månader, februari–juli 2024: 34 av 83 totalt. Det använde 18 skrivningar. Statusräknaren i Metod & data uppdateras var femte minut när sidan är synlig och när användaren återvänder till fliken; detta bygger inte om resten av metodsidan eller stänger dess öppna texter.

Månadsindex och status läser endast små sammanställningsfält. Fulla källreferenser och kontrollsummor hämtas separat för den enskilda månad som importören återkontrollerar. Därmed växer inte varje vanligt statusanrop med arkivets fulla kontrollsummemetadata.

## Tester

`npm test` täcker bland annat serverstyrda reserver, UTC-dygnsgräns, att live kan skriva efter att lågprioriterad budget stoppats, parallella skribenter, bibehållna veckocheckpunkter, budget- och tidspauser, oberoende dispatch och automatisk avstängning av engångspåfyllning. Regressionstester täcker produktionskontroll före eSetts täckning, exakt snapshot-bas, återanvändning av arkivdelar och oförändrade historiska källvärden. Befintliga analyser, livegrafer, källreserv och publiceringsartefakt ingår också.

## Det som ännu inte kan verifieras i en provkörning

- En hel kalendervecka med verkliga schemastarter och nya källrättningar har inte passerat. Kontrollerna är provkörda; sju dygns stabil drift är ännu ingen observation.
- Källor kan fortfarande ge ofullständiga livevärden. Sex av nio delar lyckades i den första livehämtningen; bättre sparade värden behölls för övriga. Det är skilt från om schemat fungerar.
- GitHub Actions-minuter och kontots andra Cloudflare-appar har egna budgetar. Tillgänglig GitHub-behörighet gav inte tillgång till kontots fullständiga faktureringsrapport. Inga betalplaner eller nya betalsätt har aktiverats.
- Lagringen växer med nya data och verkliga rättningar. Reserverna och 800 MB-spärren skyddar driftens kvot men gör inte lagringen obegränsad. Se [driftplanen](DRIFTPLAN.md).
