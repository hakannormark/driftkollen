import datetime as dt
import unittest
import json
import tempfile
from pathlib import Path
from unittest.mock import patch
import import_entsoe
from import_entsoe import normalize, stamp, build_dataset


def xml(points, curve='A03', start='2026-01-01T00:00Z', end='2026-01-02T00:00Z', duplicate=False, direction='in'):
    series = f'''<TimeSeries><{direction}BiddingZone_Domain.mRID>SE</{direction}BiddingZone_Domain.mRID>
    <registeredResource.mRID>parent</registeredResource.mRID><quantity_Measure_Unit.name>MAW</quantity_Measure_Unit.name>
    <curveType>{curve}</curveType><MktPSRType><psrType>B14</psrType><PowerSystemResources><mRID>generator</mRID><name>Unit</name></PowerSystemResources></MktPSRType>
    <Period><timeInterval><start>{start}</start><end>{end}</end></timeInterval><resolution>PT60M</resolution>
    {''.join(f'<Point><position>{pos}</position><quantity>{value}</quantity></Point>' for pos,value in points)}</Period></TimeSeries>'''
    return f'<GL_MarketDocument xmlns="urn:test">{series}{series if duplicate else ""}</GL_MarketDocument>'


class EntsoeTests(unittest.TestCase):
    def rows(self, payload, a='2026-01-01T00:00Z', b='2026-01-02T00:00Z'):
        return normalize(payload, stamp(a), stamp(b))['units'][0]['days']

    def test_a03_constant_covers_period_and_zero_is_observation(self):
        rows = self.rows(xml([(1, 100)]))
        self.assertAlmostEqual(sum(r[1] for r in rows), 2400)
        self.assertAlmostEqual(sum(r[2] for r in rows), 24)
        self.assertEqual(sum(r[1] for r in self.rows(xml([(1, 0)]))), 0)
        self.assertEqual(sum(r[2] for r in self.rows(xml([(1, 0)]))), 24)

    def test_a01_missing_points_are_not_zero_or_carried_forward(self):
        rows = self.rows(xml([(1, 100), (3, 200)], curve='A01'))
        self.assertEqual(sum(r[1] for r in rows), 300)
        self.assertEqual(sum(r[2] for r in rows), 2)

    def test_explicit_a03_gap_ends_preceding_value(self):
        rows = self.rows(xml([(1, 100), (3, ''), (5, 200)]))
        self.assertEqual(sum(r[1] for r in rows), 4200)
        self.assertEqual(sum(r[2] for r in rows), 22)

    def test_duplicate_intervals_are_not_added(self):
        rows = self.rows(xml([(1, 100)], duplicate=True))
        self.assertEqual(sum(r[1] for r in rows), 2400)

    def test_output_is_split_at_swedish_midnight(self):
        rows = self.rows(xml([(1, 100)]))
        self.assertEqual([r[2] for r in rows], [23, 1])
        self.assertEqual(dt.datetime.fromtimestamp(rows[0][0], dt.timezone.utc).isoformat(), '2025-12-31T23:00:00+00:00')

    def test_dst_day_is_23_hours_and_conserves_energy(self):
        a, b = '2026-03-28T23:00Z', '2026-03-29T22:00Z'
        rows = self.rows(xml([(1, 100)], start=a, end=b), a, b)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0][1:], [2300, 23])

    def test_consumption_is_excluded_and_no_data_is_distinct(self):
        self.assertEqual(normalize(xml([(1, 100)], direction='out'),stamp('2026-01-01T00:00Z'),stamp('2026-01-02T00:00Z'))['units'], [])
        ack='<Ack><Reason><code>999</code><text>No matching data found</text></Reason></Ack>'
        self.assertEqual(normalize(ack,0,1)['status'], 'no_data')

    def test_verified_source_alias_preserves_archive_identity_and_energy(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);(root/'data').mkdir();cache=root/'cache';cache.mkdir()
            source='46WPU0000000036O';canonical='46WPU0000000093C';generator='46WGU0000000038Q'
            (root/'data/snapshot.json').write_text(json.dumps({'threads':[{'versions':[{'units':[{'id':source,'sub':generator,'name':'Porsi','fuel':12}]}]}]}))
            day=dt.date(2026,11,4);record={'status':'data','units':[{'id':generator,'parent':source,'name':'Porsi G3','fuel':'B12','days':[[1793746800,1200,24]]}]}
            (cache/(str(day)+'.json')).write_text(json.dumps(record))
            with patch.object(import_entsoe,'ROOT',root),patch.object(import_entsoe,'CACHE',cache):build_dataset([day])
            out=json.loads((root/'data/unit-production.json').read_text())
            self.assertEqual(len(out['units']),1);self.assertEqual(out['units'][0]['id'],canonical)
            self.assertEqual(out['units'][0]['days'][0][1:], [1200,24,1])
            self.assertEqual(out['meta']['productionUnitAliases'][source],canonical)
            self.assertEqual(out['meta']['identityEvidence'][0]['generatorIds'],[generator])
            self.assertEqual(record['units'][0]['parent'],source,'The original source record is not rewritten')

    def test_halmstad_source_id_does_not_create_another_plant(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);(root/'data').mkdir();cache=root/'cache';cache.mkdir()
            source='46WPU00000000024';canonical='46WPU00000000796';generator='46WGU00000000135'
            versions=[{'units':[{'id':parent,'sub':generator,'name':'Halmstad Gas Turbines','fuel':6}]} for parent in [canonical,source]]
            (root/'data/snapshot.json').write_text(json.dumps({'threads':[{'versions':versions}]}))
            day=dt.date(2026,11,19);record={'status':'data','units':[{'id':generator,'parent':source,'name':'Halmstadverket G12','fuel':'B06','days':[[stamp('2026-11-18T23:00Z'),0,24]]}]}
            (cache/(str(day)+'.json')).write_text(json.dumps(record))
            before=json.dumps(record)
            with patch.object(import_entsoe,'ROOT',root),patch.object(import_entsoe,'CACHE',cache):build_dataset([day])
            out=json.loads((root/'data/unit-production.json').read_text())
            self.assertEqual([u['id'] for u in out['units']],[canonical])
            self.assertEqual(out['units'][0]['days'][0][1:],[0,24,1],'Reported zero remains an observed complete day')
            self.assertEqual(out['units'][0]['generators'],{generator:'Halmstadverket G12'})
            self.assertEqual(out['meta']['productionUnitAliases'][source],canonical)
            self.assertEqual(json.dumps(record),before)


if __name__ == '__main__':
    unittest.main()
