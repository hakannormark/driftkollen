# Förslag efter genomgång av presentationerna

Granskning 2026-11-03. Underlag: Bo Normarks ”Svensk havsvind 2026 – läge och framtid” (48 bilder) och ”Svensk kärnkraft 2020–2026” (25 bilder), oktober 2026. Presentationerna används som uppslag till frågor att pröva. Deras siffror, slutsatser och förslag är inte importerade som verifierade observationer. Originalfilerna ligger utanför repot i användarens Downloads.

## Rekommenderad ordning

1. Bygg en jämförelsematris per reaktor och år, samt ett diagram över vilka långa händelsekedjor som står för mest rapporterad otillgänglig energi. Det mesta av underlaget finns redan.
2. Hämta historisk tim-/kvartsproduktion, svensk last, priser och tidsvarierande installerad effekt. Det möjliggör en rättvis jämförelse vid höglast och låg produktion.
3. Lägg till ett separat scenarioverktyg och ett verifierat projektregister för havsvind. Scenarier ska inte blandas med uppmätta historiska värden.

## Föreslagna vyer

| Vy | Frågan som prövas | Diagram och val | Underlag och gräns |
| --- | --- | --- | --- |
| Reaktorernas resultat | Beror svaga år på enstaka reaktorer eller hela flottan? | Värmekarta reaktor × år. Växla mellan GWh, kapacitetsfaktor, datatäckning och separat officiell EAF. Klick leder till årsdiagram och händelser. | A73-produktion finns. Historiskt korrekt nettoeffekt och PRIS årliga EAF behöver importeras. Nuvarande PRIS-livstidsvärden får inte användas som årsvärden. |
| Vad dominerar bortfallet? | Är det några långa begränsningar som dominerar? | Sorterade horisontella staplar och kumulativ andel. Växla planerat/oplanerat, MW, rapporterad GWh och längd. Bredvid visas uppmätt produktion. | UMM finns. GWh måste förenas per generator över kedjor, annars dubbelräknas överlapp. UMM-integralen är inte uppmätt förlorad produktion. |
| Hur tillförlitligt var beskedet? | Hur växte tidsplanen, och när blev förskjutningen känd? | Befintliga versionsstaplar kompletteras med publiceringstid på kalenderaxeln. Visa första plan, sista besked före stopp och senaste rapporterade plan. Fördelning över alla jämförbara kedjor. | UMM finns. Urvalet ska omfatta alla jämförbara fall, även oförändrade och tidigarelagda. Pågående fall hålls separata. Verklig återstart kräver mätserier med uttrycklig effekttröskel och varaktighet. |
| När behövs elen? | Vad levererar kraftslagen vid Sveriges höga last? | Välj alla timmar, svensk topplasttimme, de 100 högsta svenska lasttimmarna eller högsta 10 %. Jämför kapacitetsfaktor, MW, andel av lasten och årsfördelning. Visa flöde och områdespris bredvid. | Kräver historisk A65-last och samtidig A75/A73-produktion samt kapacitet. Alla jämförda länder måste använda exakt samma svenska lasttimmar. Redovisa bortfallna intervall och vilken täckningsregel som används. |
| Hur långa är svackorna? | Hur ofta och hur länge är produktionen låg? | Varaktighetskurva, kalender med lågproduktion och sammanhängande episoder. Reglera tröskel 5/10/20 % och tidsupplösning. Jämför svensk landvind, svensk/dansk havsvind och kärnkraft. | Kräver samtidiga tidsserier och effektregister. Saknade timmar ska bryta eller flagga episoder, inte räknas som lugn vind. Timmedel och dygnsmedel får inte blandas. |
| Samvariation över gränser | Kompletterar vind i olika områden varandra? | Spridningsdiagram, korrelation per säsong och gemensamma lågproduktionsperioder. Förskjutning i timmar kan granskas med ett reglage. | Kräver samtidiga DK/SE/FI-serier och kapacitet. Korrelation är inget leveranslöfte. Dansk havsvind är inte en verifierad svensk framtida park. |
| Pris och produktion | Hur ser driften ut under låga priser? | Produktionsfördelning per prisklass, timmar med negativt pris och händelsedialog för nedregleringar. Välj elområde och reaktor. | Kräver historisk A44 och A73 med samma intervall. Samvariation kan inte fastställa ekonomisk orsak; revision, nätfel och provdrift behöver skiljas ut med originalmeddelanden. |
| Var behövs och produceras elen? | Hur skiljer sig områdenas produktion, last och överföring? | Den nya livekartan som grund. Nästa steg är historisk tidslinje och jämförbara områdessummor. Visa absoluta MW och nettoriktning, med separata tidsstämplar. | Livepris/flöde finns. Historik och verifierade geografiska områdesgränser återstår. Flöde ensamt bevisar inte en nätflaskhals; kapacitet och marknadskoppling behövs. |
| Havsvindens projektkedja | Hur mycket är faktiskt byggt respektive bara planerat? | Karta och statussteg: ansökan, tillstånd, investeringsbeslut, byggstart, drift. TWh och MW visas separat. Historik för ändrad status. | Ett nytt projektregister med primärkällor, beslut och giltighetsdatum behövs. Projektöverlapp och alternativa ansökningar får inte adderas som oberoende möjlig produktion. |
| Vad skulle en ny park förändra? | Hur känsligt är resultatet för teknik, ränta, nät och driftstart? | Separat scenariovy: MW, kapacitetsfaktor, investering, ränta, livslängd och byggtid. Visa TWh, fullasttimmar och kostnadsintervall. Valfri skalning av uppmätt dansk profil märks som proxy. | Antaganden ska kunna ändras och återställas. En uppskalad profil är ingen prognos. Högre faktor för nyare turbiner kräver separat modell; multiplikation av en gammal profil motiverar inte förbättringen. |

## Kontroller som behövs innan presentationernas siffror återanvänds

- Havsvind bild 22 anger 86 % i diagrammet men 75 % i texten för havsvind vid de 100 högsta lasttimmarna. Dessutom hänvisar källtexten till last i det egna landet medan löptexten gäller svensk last. Detta måste räknas om med gemensamma tidsstämplar.
- Havsvind bild 21 märker Vesterhavs värde som designvärde. Det får inte presenteras i samma serie som uppmätt parkproduktion utan tydlig åtskillnad.
- Havsvind bilder 8–11 blandar statusdatum och antagna fullasttimmar. Ett projektregister behöver ett gemensamt jämförelsedatum och får inte summera överlappande projekt.
- Havsvind bild 25: 2,7 TWh / (640 MW × 8 760 timmar) = cirka 48,2 %. Intervallet 45–48 % behöver därför specificera vilken årlig energi och period det avser.
- Kärnkraft bilder 5–8 använder energitillgänglighet (EAF), lastfaktor och drifttimmar. De är olika mått. Skillnaden mellan EAF och lastfaktor kan inte ensam identifiera prisdriven nedreglering.
- Kärnkraft bild 9 beräknar avvikelse mot ett antaget 90-procentsår. Det är ett scenario mot en referens, inte uppmätt förlust från de åtta namngivna stoppen. Visa referensreglage och känslighet om måttet införs.
- Kärnkraft bilder 10–14 blandar faktisk återstart, full effekt och prognoser vid olika datum. Varje datapunkt måste få datum, källa och typ. UMM:s senaste sluttid ska inte märkas som faktiskt utfall.
- Presentationerna väljer särskilt långa exempel. För prognosernas pålitlighet behövs hela populationen, inklusive oförändrade och kortare stopp, samt en tydlig definition av ett fysiskt stopp kontra UMM-kedja.
- För driftårets kapacitetsfaktor krävs effektens tidsutveckling. Nuvarande/sista nettoeffekt ger en öppen referensberäkning, inte ett effektjusterat historiskt facit.
- Kostnader, stödregler, beslut, reservvolymer och projektstatus behöver kontrolleras mot daterade primärkällor innan de visas som aktuella fakta. De har inte faktagranskats färdigt i denna leverans.

## Det som redan stödjer frågorna

Sajten har versionsstaplar, helårsdiagram över rapporterade begränsningar, uppmätt produktion per reaktor/anläggning, fördelning av prognosförskjutningar och nu kapacitetsfaktorer med synlig referens. Liveläget visar en karta över priser och fysiska flöden. De åtta första analyserna har byggts in i befintliga vyer; se ANALYSER.md för placering, timarkiv, beräkningsregler och stegvis historikimport. Projektregister för havsvind och scenarioverktyg är fortsatt förslag och ingår inte i denna leverans.
