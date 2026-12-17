# Krypterat originalarkiv

Infört 17 december 2026 efter att Driftkollens interna KV-gräns 800 MB nåddes. Detta var ett lagringsstopp, inte en förbrukad dygnsskrivkvot. Ingen betalplan eller R2 används.

## Drift

`Maintain data archive` körs dagligen 02.17 UTC och kan startas manuellt. Varje körning kontrollerar först upp till tre äldre arkivfiler i turordning efter äldsta verifieringstid, även när ingen ny flytt behövs. Ett oläsbart eller skadat original stoppar jobbet och ger en misslyckad körning i GitHub. Vid minst 650 MB flyttar `scripts/archive-storage.mjs` äldre råsvar och gamla livekopior mot ett mål på 500 MB. Högst 300 objekt och cirka 15 minuters arbete per körning; om målet inte nås görs en ny flytt vid nästa kontroll där lagringen fortfarande är minst 650 MB. Det gemensamma insamlingslåset och Actions concurrency-gruppen förhindrar samtidig import. En upptagen insamlare skjuter upp arkiveringen. Första flytten kan också köras manuellt med samma skrivhemlighet.

Sju dygn av original behålls i KV. Aktiva livepekare, samtliga normaliserade arkivdelar, månadsdata och materialiserade helkopior flyttas inte av detta jobb. Det är främst råsvaren som dominerade tillväxten vid införandet. Därför är inte all framtida KV-tillväxt eliminerad: normaliserad historik och kontots andra appar behöver fortsatt övervakning. Om äldre normaliserade delar senare ska flyttas behöver urvalet utökas med skydd för aktuella referenser. Hårda stopp vid 800 MB och 500 nya KV-skrivningar per UTC-dygn behålls.

GitHub Releases används för beständiga krypterade original, inte Git-commits, Git LFS eller tidsbegränsade Actions-artifacts. Varje dygn får en utgåva `archive-YYYY-MM-DD`, markerad som inte senaste programversion. GitHubs aktuella dokumentation anger högst 1000 filer per release och mindre än 2 GiB per fil, utan angiven totalstorleks- eller bandbreddskvot för releasen. Dessa tjänstevillkor kan ändras. Jobbets normala filer är högst cirka 8 MB och första körningen begränsas till 300 objekt. GitHub standard-Linux i det publika repot används fortsatt.

Källor: [GitHub Releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases), [Cloudflare KV-gränser](https://developers.cloudflare.com/kv/platform/limits/), [Cloudflare KV-priser och dygnskvoter](https://developers.cloudflare.com/kv/platform/pricing/).

## Säker flytt

1. Hämta originalets komprimerade byte via det autentiserade API:t. Kontrollera storlek och SHA-256 mot objektets oförändrade innehållsnyckel.
2. Kryptera med AES-256-GCM, ett slumpmässigt 96-bitars nonce per fil och originalnyckeln som autentiserad tilläggsdata (AAD). Format: ASCII `DKA1`, 12 byte nonce och krypterad nyttolast inklusive 16 byte autentiseringstagg.
3. Publicera `object-<ciphertext SHA-256>.bin` som releasefil. Råsvar, originalnycklar och dekrypteringsnycklar publiceras inte i klartext.
4. Publicera även ett krypterat återställningsindex för varje grupp om högst tio objekt **före** någon borttagning ur KV. Indexet innehåller originalnyckel, storlek, ursprunglig lagringstid och releaseadress. Filnamnet anger indexets okrypterade kontrollsumma så dess AAD kan återskapas utan D1.
5. Worker hämtar själv den publicerade filen utan autentiseringshemlighet till GitHub. Den godtar endast fasta releaseadresser i det egna repot och kontrollerar filnamnets kontrollsumma, AES-GCM-autenticitet, originalets SHA-256 och storlek.
6. Först då registreras arkivadressen i D1. Efter lyckad KV-borttagning markeras objektet som flyttat och fysisk KV-användning minskas. Originalets objektpost och alla utgåvereferenser bevaras.
7. Scriptet läser originalet via den vanliga API-vägen efter flytten och kontrollerar kontrollsumman igen. Ett fel stoppar fortsatt flytt.

Ett avbrott efter registrerad adress men före bokföring innebär högst en för högt räknad KV-användning. Läsningen kan redan använda den verifierade arkivkopian och en omkörning är idempotent. Skadat eller otillgängligt arkiv ger ett fel; värden hittas aldrig på eller ersätts med noll. Cloudflare tillåter 1000 KV-borttagningar per UTC-dygn på gratisnivån. Driftkollen reserverar högst 500 totalt för flytt och befintlig rensning av rekonstruerbara helkopior; detta är en separat kvot från KV-skrivningar och lämnar marginal för andra appar.

## Hemligheter och återställning

`COLD_ARCHIVE_KEY` är en slumpmässig 32-byte nyckel representerad med 64 hextecken. Samma nyckel finns som Worker-hemlighet och Actions-secret. Lokal ägarkopia förvaras i `../.secrets/drift-cold-archive-key.txt` utanför repot, med filrättighet 0600. Bevara en separat säker kopia av denna fil: förlorad nyckel innebär att krypterade original inte går att återställa. Byt inte nyckeln utan att först införa stöd för nyckelversioner eller kryptera om befintliga filer.

Normala `GET /v1/blob?key=...` provar KV först och använder därefter D1:s arkivadress. Originalet dekrypteras och verifieras på servern. Ingen automatisk återskrivning till KV görs. Äldre källunderlag kan därför läsas utan att fylla lagringen igen. Den vanliga sajten fortsätter läsa aktuella färdiga underlag direkt ur KV.

Om D1 också behöver återställas: hämta releasefilerna med `gh release download archive-YYYY-MM-DD --repo hakannormark/driftkollen`. För varje `index-<plainhash>-<cipherhash>.bin`, kontrollera filens cipherhash och använd AAD `manifest/<plainhash>` tillsammans med `open()` i `cloudflare/cold-archive.mjs`. Indexets objekt anger respektive originalnyckel/AAD och filadress. Samma `open()` kontrollerar originalets SHA-256. Detta återställer byte och objektidentiteter; utgåvepekare, källstatus och revisionsindex kräver fortfarande D1:s säkerhetskopia/export. Krypterade releasefiler ska inte tas bort som en del av vanlig rensning.

API: `GET /v1/archive/candidates`, `POST /v1/archive/verify` och `POST /v1/archive/move` kräver skrivhemligheten, och flytt kräver ett aktivt insamlingslås med matchande ägare. Statusens `archive.bytes/count` avser fysisk KV-lagring; `archive.cold` redovisar flyttade original separat. Arkiveringsjobbet har `contents: write` för att skapa releasefiler. Det vanliga importjobbet behåller `contents: read`. Inga jobb med hemligheter startas av pull requests.

## Verifierat införande 17 december 2026

Första arkivkörningen [50123141398](https://github.com/hakannormark/driftkollen/actions/runs/50123141398) slutfördes utan fel: 210 original, 291 632 785 byte, flyttades. Fysisk KV-användning minskade från 799 999 847 till 508 367 062 byte. Samtliga 12 054 ursprungliga objektidentiteter och deras sammanlagda byte fanns kvar. Ett original verifierades även separat direkt ur releasefilerna med krypterat index, utan Worker eller D1.

Därefter slutfördes [ordinarie insamling 50123455357](https://github.com/hakannormark/driftkollen/actions/runs/50123455357) utan jobbfel. UMM, eSett och A73 fick status `ok`; live uppdaterade 8 av 9 delar. Operatörsflödets sämre täckning stoppades av befintlig kvalitetskontroll och tidigare uppgifter behölls. Den publika sajten läste den nya produktionsutgåvan `8bbb33bd7cd470b97c64a01b6fdfef2c5b7d2633f7d94553e60c4e91b61b184a`, med eSett till 16 december och A73 till 12 december. Efter månadsuppdateringen användes cirka 512 MB KV och 213 av dagens 500 reserverade skrivningar. Alla 84 målmånader finns, men varje månad har fortfarande luckor i enskilda källserier; detta är ingen ny fullständighetsgaranti.

Projektets samlade tester och bygg-/artefaktkontroll passerade. API-testerna täcker också skadade arkivfiler, fel nyckel/AAD, aktuell data som inte får flyttas, läs-/skrivbehörighet, idempotent flytt, avbrott mellan borttagning och bokföring samt separat borttagningskvot. Senaste ändringen av daglig verifiering kontrollerades med API-tester och verklig återläsning i produktionsmiljön.
