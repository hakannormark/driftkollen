# Solmodell: sparade förbättringar

Status 2026-11-04: **parkerad på användarens begäran**. Modellen ska inte ändras som del av Cloudflare-flytten. Detta dokument sparar beslut och uppföljning inför ett senare uttryckligt återupptagande.

## Nuläge att utgå från

Modellversion 1 finns i `worker/solar-model.mjs`. Underlaget för extern AI-granskning avsåg kodrevision `53c189c0493750499c3eeb0cfb86fdd58e4c7045`. Modellen är ett illustrativt, väderberoende scenario. Den har inte empiriskt validerats för faktisk timvis egenanvändning och saknar belagd felmarginal. Matematiskt korrekta beräkningar och implementationstester innebär inte verifierad träffsäkerhet.

Huvudscenariot använder fasta egenanvändningsandelar 35/60/0 procent per storleksklass. De är modellantaganden, inte verifierade svenska årsmedelvärden. Med befintlig storleksfördelning motsvarar de 39,103 procent av all modellerad solproduktion varje timme och i alla områden.

## Prioriterad arbetslista för version 2

1. **Verifiera täckningen i svenska A65- och A75-serier.** Dokumentera om egenanvänd solel redan ingår helt eller delvis. Ett resonemang om vad som passerar en elmätare är inte tillräckligt bevis för vad en sammanställd statistikserie innehåller. Totalförbrukningstillägget är villkorat tills täckningen verifierats.
2. **Modellera samtidig egenanvändning.** Använd representativa anläggnings- och fastighetsprofiler med installationseffekt, last, säsong och vardag/helg. Utan batteri är grundrelationen `min(P_i(t), L_i(t))`. Summera efter beräkningen per representativ anläggning. `min(sum(P), sum(L))` får inte användas som om olika fastigheters överskott kan delas bakom mätaren. Storleksklass är inte liktydigt med fastighetstyp. Batterier behöver en separat modell med energibalans och styrantaganden.
3. **Förbättra geografi och kapaciteter.** Hämta regionala storleksklasser där de finns. EN0123_1.px har riket, län och kommuner i sin regiondimension, inte färdiga SE1–SE4-rader. Granska koppling till elområden och sekretessmarkerade celler. Ersätt lika ortsvikter med bättre kapacitetsvikter. Uppdatera kapacitet bara från daterade, granskade underlag; en uppskattning av 2026-tillväxt ska redovisas separat.
4. **Pröva orienteringsmix och definiera effekt/förluster.** Skilj AC- och DC-referenser när underlaget medger detta. Pröva flera takriktningar/lutningar med belagda eller tydligt scenariomärkta vikter. Definiera vilka förluster den generella systemfaktorn omfattar innan temperaturkorrektion, klippning eller faktor 0,85 ändras. Snö, skuggning och tillgänglighet behöver bedömas.
5. **Separera scenariernas osäkerheter.** Redovisa ändrat väder, kapacitet och last/egenanvändning var för sig. Känslighetsscenarier är inte konfidensintervall. Undersök mättnad och sambandet mellan instrålning och egenanvänd andel vid given last.
6. **Kalibrera och testa på andra perioder.** Modellens implicita nätinmatning `Ppv - Pself` är ett användbart kontrollmått om referensseriens mätstatus, täckning och tidsupplösning först verifieras. Enbart nätinmatning kan inte identifiera både solproduktion och egenanvändning entydigt; oberoende underlag krävs för att undvika kompenserande fel. Träning/kalibrering och utvärdering ska använda olika perioder. Redovisa bias, MAE/RMSE och energifel per område/säsong samt fördelningen av fel över dygnet. STRÅNG är en kandidat för historiska jämförelser, inte en direkt ersättare för livevädret.
7. **Uppdatera metod och presentation efter validering.** Versionera parametrar och resultat; bevara version 1 som jämförelse. Beskriv kvarstående täckningsrisker, daterad kapacitet och verklig tidsupplösning. Jämför versionerna parallellt innan huvudmodellen byts.

## AI-förslag som inte ska införas utan nya belägg

- Påstådd generell produktionsöverskattning på 10–25 procent.
- Påstådd kapacitetstillväxt under 2026 på 5–10 eller 10–20 procent.
- Ett nationellt tak på 150–200 MW för små anläggningars egenanvändning.
- Ändring av systemfaktorn från 0,85 till 0,89; detta höjer annars beräknad produktion med cirka 4,7 procent.
- Antagandet att EN0123 entydigt avser DC-moduler. Äldre officiell kvalitetsdeklaration anger systemets begränsande effekt; aktuell definition behöver verifieras.
- Att Kontrollrummets solgraf kan behandlas som uppmätt facit. Svenska kraftnät beskriver den som produktionsplaner.
- Att en godtycklig mättnadskurva eller en schablon för baslast automatiskt ger bättre träffsäkerhet. Parametrarna måste beläggas och modellen valideras.

## Referenser att återkomma till

- [Befintliga källor och modellantaganden](SOURCES.md)
- [Implementerad visningsregel för förbrukning](ANALYSER.md)
- [Svenska kraftnäts beskrivning av Kontrollrummet](https://www.svk.se/kontrollrummet)
- [Energimyndighetens tabell för nätanslutna solcellsanläggningar](https://pxexternal.energimyndigheten.se/pxweb/sv/Energimyndighetens_statistikdatabas/Energimyndighetens_statistikdatabas__Officiell_energistatistik__Natanslutna_solcellsanlaggningar/EN0123_1.px/)
- [Äldre kvalitetsdeklaration EN0123, referensår 2017](https://www.energimyndigheten.se/495a01/globalassets/statistik/el-och-fjarrvarme/sol/natanslutna-sol.-anl.-en0123_kvd_2017.pdf)
- [Luthander m.fl.: Photovoltaic self-consumption in buildings: A review](https://www.sciencedirect.com/science/article/pii/S0306261914012859)
- [SMHI: STRÅNG](https://www.smhi.se/data/sok-oppna-data-i-utforskaren/yttackande-modell-for-solstralning-strang)
