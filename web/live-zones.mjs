// Bidding-zone EICs from ENTSO-E / entsoe-py. No credentials in this module.
export const LIVE_AREA_CONFIG={
 SE1:{id:'10Y1001A1001A44P',name:'SE1 · norra Sverige',country:'Sverige',geo:'SE_1',label:[21.5,67]},
 SE2:{id:'10Y1001A1001A45N',name:'SE2 · norra Mellansverige',country:'Sverige',geo:'SE_2',label:[16,63.2]},
 SE3:{id:'10Y1001A1001A46L',name:'SE3 · södra Mellansverige',country:'Sverige',geo:'SE_3',label:[15,59.1]},
 SE4:{id:'10Y1001A1001A47J',name:'SE4 · södra Sverige',country:'Sverige',geo:'SE_4',label:[14.3,56.5]},
 NO1:{id:'10YNO-1--------2',name:'NO1 · östra Norge',country:'Norge',geo:'NO_1',label:[10.7,61.2]},
 NO2:{id:'10YNO-2--------T',name:'NO2 · södra Norge',country:'Norge',geo:'NO_2',label:[7.4,58.8]},
 NO3:{id:'10YNO-3--------J',name:'NO3 · mellersta Norge',country:'Norge',geo:'NO_3',label:[10.7,64]},
 NO4:{id:'10YNO-4--------9',name:'NO4 · norra Norge',country:'Norge',geo:'NO_4',label:[22,69.6]},
 NO5:{id:'10Y1001A1001A48H',name:'NO5 · västra Norge',country:'Norge',geo:'NO_5',label:[6.6,61.3]},
 DK1:{id:'10YDK-1--------W',name:'DK1 · västra Danmark',country:'Danmark',geo:'DK_1',label:[9.3,56.2]},
 DK2:{id:'10YDK-2--------M',name:'DK2 · östra Danmark',country:'Danmark',geo:'DK_2',label:[11.8,55.15]},
 FI:{id:'10YFI-1--------U',name:'Finland',country:'Finland',geo:'FI',label:[26,64]},
 EE:{id:'10Y1001A1001A39I',name:'Estland',country:'Estland',geo:'EE',label:[25.8,58.8]},
 LV:{id:'10YLV-1001A00074',name:'Lettland',country:'Lettland',geo:'LV',label:[25.5,56.9]},
 LT:{id:'10YLT-1001A0008Q',name:'Litauen',country:'Litauen',geo:'LT',label:[24.1,55.2]},
 PL:{id:'10YPL-AREA-----S',name:'Polen',country:'Polen',geo:'PL',label:[19.4,52.2]},
 DELU:{id:'10Y1001A1001A82H',name:'Tyskland / Luxemburg',country:'Tyskland / Luxemburg',geo:'DE_LU',label:[10.4,51.3]}
};
// Only connections between the areas drawn on the map. Not every country's
// external border is in this view, so foreign totals are explicitly scoped.
export const LIVE_CONNECTIONS=[['SE1','SE2'],['SE1','FI'],['SE1','NO4'],['SE2','SE3'],['SE2','NO3'],['SE2','NO4'],['SE3','SE4'],['SE3','NO1'],['SE3','FI'],['SE3','DK1'],['SE4','DK2'],['SE4','DELU'],['SE4','PL'],['SE4','LT'],['NO1','NO2'],['NO1','NO3'],['NO1','NO5'],['NO2','NO5'],['NO2','DK1'],['NO2','DELU'],['NO3','NO4'],['NO3','NO5'],['NO4','FI'],['DK1','DK2'],['DK1','DELU'],['DK2','DELU'],['FI','EE'],['EE','LV'],['LV','LT'],['LT','PL'],['PL','DELU']];
