# Källor, kartdata och referenser

- **UMM:** Nord Pool, svenska elområden. Original-ID och version bevaras i datasetet. Meddelanden är rapporterade planer och begränsningar, inte uppmätt återstart.
- **eSett EXP16:** nationell uppmätt produktion per kraftslag, sammanställd över svenska områden. Se importskript och audit för period.
- **ENTSO-E:** A73 per produktionsenhet, A75 produktionsmix, A65 last och A44 dagen före-priser. Historisk import kräver privat servertoken. Token ingår aldrig i JSON, byggfiler eller Git.
- **IAEA PRIS:** reaktorernas metadata, aktuell/sista nettoeffekt och officiella livstidsmått. Aktuell nettoeffekt ersätter inte historik över effektändringar.
- **Svenska kraftnät:** fysiska flöden från öppna dataservicen, resurs `4aa94b88-9f42-4f0a-a6a8-8e47aadc782a` i [datasetet för gränsflöden](https://data.svk.se/dataset/net_cross_border_physical_flows).
- **Vattenfall och OKG:** offentliga effektvisare. Netto/brutto är inte kvalitetssäkrat i dessa värden; de används inte som historisk kapacitetsfaktor.
- **Statnett:** offentlig frekvenskälla; ett värde döljs om tidsaxeln inte kan verifieras.
- **Geografiska elområden:** GeoJSON från [EnergieID/entsoe-py](https://github.com/EnergieID/entsoe-py/tree/master/entsoe/geo), MIT, © 2017 EnergieID cvba-so. Originalen och full licens finns i `data/geography/`. Den uppströms källbeskrivningen anger NVE för norska områden, Nätområden för de manuellt återritade svenska gränserna och Natural Earth för länder. Vår version förenklar geometrin och projicerar alla områden med samma Lambert konform konisk projektion (54°/67°N). Elområdesytorna ersätter tidigare schematiska breddgradsband. Prisernas förankringspunkter ligger inom sina geografiska områden. Ledningar är fortfarande schematiska förbindelser; kartan ska inte användas för adressökning.
- **Day-ahead prisurval:** dagligt kontrakt A01; Tyskland/Luxemburg dessutom klassificeringssekvens 1 för SDAC, enligt [entsoe-pys prisimplementation](https://github.com/EnergieID/entsoe-py/blob/master/entsoe/entsoe.py). Sekundära lokala auktioner kan annars ge olika priser på samma tidsstämpel.

Datasetens `meta` samt `data/audit.json` innehåller hämtningstider, antal, täckning och importluckor. Presentationernas egna siffror är inte en datakälla i produktionssajten; se separat förslagsdokument.
