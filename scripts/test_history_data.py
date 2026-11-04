import unittest
from history_data import parse, hourly, area_rows

class HistoryTests(unittest.TestCase):
    def test_full_hour_weighting_gaps_negative_and_duplicates(self):
        s=[{'points':[(0,900,100),(900,1800,200),(1800,3600,-50),(3600,4500,0)]}]
        self.assertEqual(hourly(s,0,7200),{0:50})
        self.assertEqual(hourly(s+s,0,7200),{0:50})
        with self.assertRaisesRegex(ValueError,'conflicting'):hourly(s+[{'points':[(0,3600,999)]}],0,7200)
    def test_sparse_fuels_are_not_zero(self):
        s=area_rows([{'fuel':'B19','points':[(0,3600,0)]}],[],[],0,7200)
        self.assertEqual(s['rows'],[[0,None,None,0],[3600,None,None,None]])
    def test_annual_capacity_resolution_is_accepted(self):
        xml=b'<Document><TimeSeries><quantity_Measure_Unit.name>MAW</quantity_Measure_Unit.name><psrType>B19</psrType><Period><resolution>P1Y</resolution><Point><quantity>123</quantity></Point></Period></TimeSeries></Document>'
        self.assertEqual(parse(xml,'capacity'),[{'fuel':'B19','mw':123}])
    def test_auction_rounds_do_not_mix(self):
        def series(sequence,value):
            return f'<TimeSeries><price_Measure_Unit.name>MWH</price_Measure_Unit.name><currency_Unit.name>EUR</currency_Unit.name><contract_MarketAgreement.type>A01</contract_MarketAgreement.type><classificationSequence_AttributeInstanceComponent.position>{sequence}</classificationSequence_AttributeInstanceComponent.position><curveType>A03</curveType><Period><timeInterval><start>2026-11-03T00:00Z</start><end>2026-11-03T01:00Z</end></timeInterval><resolution>PT15M</resolution><Point><position>1</position><price.amount>{value}</price.amount></Point></Period></TimeSeries>'
        payload=('<Document>'+series('',100)+series('2',200)+'</Document>').encode()
        self.assertEqual([p[2] for s in parse(payload,'price','DK1') for p in s['points']],[100])
        self.assertEqual(parse(payload,'price','DELU'),[])
    def test_empty_a03_point_breaks_coverage(self):
        xml=b'<Document><TimeSeries><inBiddingZone_Domain.mRID>x</inBiddingZone_Domain.mRID><quantity_Measure_Unit.name>MAW</quantity_Measure_Unit.name><curveType>A03</curveType><psrType>B14</psrType><Period><timeInterval><start>2025-01-01T00:00Z</start><end>2025-01-01T02:00Z</end></timeInterval><resolution>PT15M</resolution><Point><position>1</position><quantity>100</quantity></Point><Point><position>3</position></Point><Point><position>5</position><quantity>0</quantity></Point></Period></TimeSeries></Document>'
        self.assertEqual(hourly(parse(xml,'generation'),1735689600,1735696800),{1735693200:0})

if __name__=='__main__':unittest.main()
