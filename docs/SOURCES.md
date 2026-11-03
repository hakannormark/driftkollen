# Källor, kartdata och referenser

- **UMM:** Nord Pool, svenska elområden. Original-ID och version bevaras i datasetet. Meddelanden är rapporterade planer och begränsningar, inte uppmätt återstart.
- **eSett EXP16:** nationell uppmätt produktion per kraftslag, sammanställd över svenska områden. Se importskript och audit för period.
- **ENTSO-E:** A73 per produktionsenhet, A75 produktionsmix, A65 last och A44 dagen före-priser. Historisk import kräver privat servertoken. Token ingår aldrig i JSON, byggfiler eller Git.
- **IAEA PRIS:** reaktorernas metadata, aktuell/sista nettoeffekt och officiella livstidsmått. Aktuell nettoeffekt ersätter inte historik över effektändringar.
- **Svenska kraftnät:** fysiska flöden från öppna dataservicen, resurs `4aa94b88-9f42-4f0a-a6a8-8e47aadc782a` i [datasetet för gränsflöden](https://data.svk.se/dataset/net_cross_border_physical_flows).
- **Vattenfall och OKG:** offentliga effektvisare. Netto/brutto är inte kvalitetssäkrat i dessa värden; de används inte som historisk kapacitetsfaktor.
- **Statnett:** offentlig frekvenskälla; ett värde döljs om tidsaxeln inte kan verifieras.
- **Natural Earth:** landkonturer i `web/map-geography.mjs` från [ne_110m_admin_0_countries.geojson](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_admin_0_countries.geojson), hämtade 2026-11-03. Natural Earth är [public domain](https://www.naturalearthdata.com/about/terms-of-use/). Projektion och förenkling görs lokalt. Svenska elområdens indelning är schematisk med breddgradsband, inte officiella gränspolygoner. Anslutningspunkter är schematiska och linjerna visar inte ledningarnas sträckning. Kartan kan inte avgöra vilket elområde en adress tillhör.

Datasetens `meta` samt `data/audit.json` innehåller hämtningstider, antal, täckning och importluckor. Presentationernas egna siffror är inte en datakälla i produktionssajten; se separat förslagsdokument.
