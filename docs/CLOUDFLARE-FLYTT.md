# Plan: egen Cloudflare-drift av Driftkollen

Datum: 2026-11-04. **Planeringsunderlag, inte genomförd flytt.** Befintliga privata Sites-sajten och insamling fortsätter tills en ersättare är verifierad. Solmodellens framtida förbättringar är separat parkerade i [SOLMODELL-BACKLOG.md](SOLMODELL-BACKLOG.md).

## Omfattning och bedömd insats

En avgränsad flytt av presentation och API, inte en ny databas eller en omskrivning av analyserna. Bedömning: cirka **8–16 timmars aktivt arbete (1–2 arbetsdagar)**, därefter **24–48 timmars parallell drift** som även täcker ett dygnsjobb. Detta är en uppskattning, inte en garanti. Gratisnivåns CPU-gräns och privat inloggning är de huvudsakliga osäkerheterna. Om dessa kräver större ändringar revideras omfattningen innan huvuddriften byts.

## Målbild

- HTML, CSS, JavaScript, kartgeometri och daterade reservfiler levereras som Cloudflare Workers Static Assets.
- En separat liten webb-Worker hanterar `/api/*`, cache och serverhemligheter på samma ursprung som webbsidan.
- Befintliga `driftkollen-data`, D1 och KV återanvänds. Importjobben förblir enda skrivande dataflödet; parallella webbplatser ska inte skapa dubbla importer eller arkiv.
- GitHub är källa för kod och dokumentation. Ett särskilt publiceringsjobb bygger och publicerar Cloudflare-versionen efter lämpliga kontroller.
- Den nuvarande privata åtkomsten ersätts med motsvarande kontrollerad åtkomst före lansering. Cloudflare Access är förstahandskandidat; tillgänglighet på det befintliga kontot och krav på kortfri aktivering behöver verifieras. Planen innebär inget beslut om publik åtkomst.
- R2, betalplan och betalningsuppgifter ingår inte. Egen domän är valfri; den parallella versionen kan först provas på en skyddad Cloudflare-adress.

## Steg 1: inventering och mätning, cirka 1–2 timmar

1. Spara aktuell källrevision, aktiv datautgåva och referensresultat för viktiga vyer.
2. Inventera alla API-vägar: snapshot, timarkiv, källstatus, liveproduktion/last, priser, flöden, solmodell, frekvens, operatörer och UMM. Behåll svenska och utländska områden.
3. Mät CPU-tid och minne i Cloudflares runtime för kalla/varma anrop, större JSON/XML-svar och komprimerad historik. Lokala svarstider räcker inte för att bevisa att gratisnivån håller.
4. Kontrollera kontots samlade Worker-, D1- och KV-utrymme samt fungerande privat åtkomst utan betaltjänster. Bestäm cache-/uppdateringsbudget före driftsättning.

Leverans: verifierat minimiflöde och ett tydligt beslut om den planerade lösningen ryms inom gratisnivån, eller vilken anpassning som behövs.

## Steg 2: separera statiska filer och API, cirka 3–5 timmar

1. Behåll samma webbmoduler och beräkningar. Anpassa bygget så att webbfilerna skrivs till en assets-katalog i stället för att bäddas in i den enda genererade Worker-filen. Behåll cachebrytande versionsmarkeringar för modulimporter.
2. Lägg till en egen Cloudflare-konfiguration för webbversionen. Återanvänd inte `cloudflare/wrangler.jsonc` på ett sätt som skriver över den befintliga datatjänsten. Behåll Sites-konfigurationen för återgång.
3. Låt API:t läsa befintlig lagring med strikt avgränsad åtkomst och korrekt komprimering. JSON ska avkodas korrekt i alla vägar; det tidigare gzip/JSON-felet får inte återinföras.
4. Behåll cache, källtider, felreserv och skydd mot att ofullständiga svar ersätter bättre data. Läs framtagna data där det går; undvik upprepade stora parsningar per besökare.
5. Testa särskilt utländska områden och färska on-demand-anrop: allt detta finns inte som färdiga sparade liveobjekt. Utökad förinsamling av alla områden får inte antas rymmas inom nuvarande skrivbudget utan beräkning.

## Steg 3: åtkomst, hemligheter och publicering, cirka 2–4 timmar

1. Skydda både webbsidan och API:t med motsvarande privata inloggning. Kontrollera att reservadresser och preview-adresser inte kringgår skyddet.
2. Lägg servernycklar i Cloudflare Secrets och begränsad deploy-behörighet i GitHub Secrets. Skrivnyckeln till dataarkivet ska inte ges till webbläsaren eller behövas för vanlig sidvisning.
3. Konfigurera automatiskt bygg-/publiceringsflöde och dokumentera hur en tidigare version återställs.
4. Publicera en parallell version. Den nuvarande webbplatsen fortsätter fungera under kontrollperioden.

## Steg 4: funktion, fel och budget, cirka 2–5 timmar

- Jämför ny och befintlig sajt mot samma datautgåva och intervall: reaktorresultat, störningar, prognoser, produktion, alla analyslägen samt Live och Historik.
- Prova karta, områdesval, priser i dag/i morgon, flödesriktningar, tidsreglage, stabil historikaxel, export och mobil layout.
- Kontrollera solmodellens nuvarande resultat och fördröjningen av preliminär svensk A65-last. Dessa metoder ändras inte i flytten.
- Prova saknad data, källfel/429, gammal cache, timeout och en tom webbläsarcache. Källtider och tidigare godkända värden ska förbli begripliga.
- Verifiera att oinloggade anrop nekas och att hemligheter saknas i byggfiler och loggar.
- Följ faktiska Worker-anrop, CPU-tid, D1/KV-läsningar och KV-skrivningar. Vanliga besök ska inte skriva arkivdata. Behåll intern gräns 500 KV-skrivningar per UTC-dygn och 800 MB; övrig kontoanvändning räknas också i leverantörens kvoter.

## Steg 5: parallell drift och byte, 24–48 timmar

1. Följ båda versionerna över flera livekörningar och minst en lyckad dygnsuppdatering. Väntan kan behöva förlängas om schemat inte startar jobbet.
2. Kräv fungerande åtkomst, jämförbara resultat, nya data utan ompublicering, provad felreserv och tillräcklig marginal till kvoter/CPU-gränser.
3. Gör Cloudflare-versionen till huvudlänk när kontrollerna är godkända. Flytta eventuell egen domän sist. Nuvarande Sites-version behålls tills återgång inte längre behövs.

## Insamling och schemaläggning

Första flytten behåller GitHub-jobben, deras idempotens och nuvarande skrivbudget. En domän-/hostingflytt gör inte schemastarter mer punktliga. Tunga Python-importer och större historikbearbetning ska inte flyttas rakt in i en gratis Worker.

Den separata förbättringen av schemaläggningen genomfördes 5 november: en liten Cloudflare Cron-trigger kontrollerar senaste start och kan starta det befintliga GitHub-jobbet. D1-låsning hindrar samtidiga importer och servern reserverar skrivbudget för löpande uppdateringar. Detta minskar beroendet av GitHubs cron-start men eliminerar inte eventuell kö till GitHub-runnern. Förändringen innebär ingen frontendflytt och inget löfte om exakt realtid. Se [driftplanen](DRIFTPLAN.md) för aktuell konfiguration och hemligheter.

## Gratisgränser som styr utformningen

Kontrollerat 2026-11-04: Workers Free har 100 000 inkommande Worker-anrop per konto/dygn och 10 ms CPU-tid per HTTP-anrop. Gratis Cron har också 10 ms CPU-tid. Väntan på nätverk räknas inte som CPU, men parsning och modellberäkningar gör det. Statiska asset-anrop som inte går genom Worker-skriptet är gratis och obegränsade. Sätt därför inte `run_worker_first` för alla statiska filer utan att räkna in konsekvenserna. Separata D1/KV-gränser gäller fortsatt.

Användarens krav är drift utan R2 och betalningsuppgifter. Gratis drift måste verifieras mot uppmätt användning, inte antas obegränsad. Domänköp och betalplan är inte förutsättningar i planen.

## Referenser

- [Nuvarande drift och budget](DRIFTPLAN.md)
- [Workers begränsningar](https://developers.cloudflare.com/workers/platform/limits/)
- [Static Assets: priser och gränser](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)
- [Cloudflare Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
- [Cloudflare Access](https://www.cloudflare.com/sase/products/access/)
