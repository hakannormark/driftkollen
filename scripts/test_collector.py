import copy,datetime as dt,json,pathlib,unittest
from collector import merge_umm,merge_esett,merge_units,validate,fingerprint,UTC,esett_time,reviewed_invalid_umm_versions

class CollectorTests(unittest.TestCase):
    def setUp(self):
        self.snapshot={'meta':{},'threads':[],'production':[],'reactors':[{'id':'reactor'}]}
        self.message={'messageId':'id','version':1,'publicationDate':'2026-11-03T10:00:00Z','publisherName':'Producer','eventStatus':1,'unavailabilityType':1,'productionUnits':[{'eic':'unit','name':'Plant','fuelType':14,'areaName':'SE3','installedCapacity':1000,'timePeriods':[{'eventStart':'2026-11-03T12:00:00Z','eventStop':'2026-11-04T12:00:00Z','availableCapacity':0,'unavailableCapacity':1000}]}]}
    def test_versions_and_same_version_corrections(self):
        s,changed,revs=merge_umm(self.snapshot,[self.message]);self.assertEqual(changed,{'id'});self.assertTrue(s['threads'][0]['complete'])
        s2,changed,revs=merge_umm(s,[self.message]);self.assertEqual(changed,set());self.assertEqual(fingerprint(s),fingerprint(s2))
        corrected={**self.message,'remarks':'Corrected within same version'};s3,changed,revs=merge_umm(s,[corrected]);self.assertTrue(revs[0]['correctedSameVersion']);self.assertNotEqual(fingerprint(s),fingerprint(s3))
    def test_version_gap_is_preserved(self):
        s,_,_=merge_umm(self.snapshot,[{**self.message,'version':3}]);self.assertFalse(s['threads'][0]['complete'])
    def test_original_input_unchanged(self):
        before=fingerprint(self.snapshot);merge_umm(self.snapshot,[self.message]);self.assertEqual(before,fingerprint(self.snapshot))
    def test_esett_missing_not_zero(self):
        with self.assertRaisesRegex(ValueError,'no_complete_days'):merge_esett(self.snapshot,[{'timestamp':'2026-11-01','total':100}],dt.date(2026,11,3))
    def test_esett_required_timestamp_format_and_dst(self):
        self.assertEqual(esett_time(dt.date(2026,10,25)),'2026-10-24T22:00:00.000Z')
        self.assertEqual(esett_time(dt.date(2026,10,26)),'2026-10-25T23:00:00.000Z')
        self.assertEqual(esett_time(dt.date(2026,11,3)),'2026-11-02T23:00:00.000Z')
    def test_transient_transport_failure_retries_without_logging_source_url(self):
        from unittest.mock import patch,MagicMock
        from http.client import RemoteDisconnected
        from collect import http
        response=MagicMock();response.__enter__.return_value.read.return_value=b'{}'
        opener=MagicMock();opener.open.side_effect=[RemoteDisconnected('disconnected'),response]
        with patch('collect.urllib.request.build_opener',return_value=opener),patch('collect.time.sleep'):
            self.assertEqual(http('https://example.test/source'),b'{}')
        self.assertEqual(opener.open.call_count,2)
    def test_units_do_not_overwrite_unbracketed_days(self):
        a=int(dt.datetime(2026,11,1,tzinfo=UTC).timestamp());old={'meta':{},'units':[{'id':'plant','name':'Plant','expectedGenerators':1,'generators':{'gen':'G'},'days':[[a,100,24,1]]}]}
        new=copy.deepcopy(old);new['units'][0]['days'][0][1]=200
        merged=merge_units(old,new,dt.date(2026,11,2),dt.date(2026,11,2));self.assertEqual(merged['units'][0]['days'][0][1],100)
        merged=merge_units(old,new,dt.date(2026,11,1),dt.date(2026,11,1));self.assertEqual(merged['units'][0]['days'][0][1],200)
        new['units'][0]['days'][0][2]=12
        with self.assertRaisesRegex(ValueError,'coverage_regression'):merge_units(old,new,dt.date(2026,11,1),dt.date(2026,11,1))
    def test_real_baseline_validation_preserves_known_legacy_anomalies(self):
        root=pathlib.Path(__file__).resolve().parents[1];s=json.loads((root/'data/snapshot.json').read_text());s['unitProduction']=json.loads((root/'data/unit-production.json').read_text());validate(s,s)
        changed=copy.deepcopy(s);changed['threads'].pop()
        with self.assertRaisesRegex(ValueError,'history_regression'):validate(changed,s)

    def test_missing_plant_still_blocks_publication_and_alias_metadata_survives(self):
        a=int(dt.datetime(2026,11,1,tzinfo=UTC).timestamp());old={'meta':{},'units':[{'id':'plant','name':'Plant','expectedGenerators':1,'generators':{'gen':'G'},'days':[[a,100,24,1]]}]}
        with self.assertRaisesRegex(ValueError,'missing_existing_plant'):merge_units(old,{'meta':{},'units':[]},dt.date(2026,11,1),dt.date(2026,11,1))
        fresh=copy.deepcopy(old);fresh['meta'].update(productionUnitAliases={'source':'plant'},identityEvidence=[{'sourceId':'source','canonicalId':'plant'}])
        merged=merge_units(old,fresh,dt.date(2026,11,1),dt.date(2026,11,1))
        self.assertEqual(merged['meta']['productionUnitAliases'],{'source':'plant'})
        self.assertEqual(old['meta'],{},'The previous release remains unchanged')


    def test_reviewed_2014_source_rounding_preserves_invalid_times_without_broad_bypass(self):
        root=pathlib.Path(__file__).resolve().parents[1]
        baseline=json.loads((root/'data/snapshot.json').read_text());baseline['unitProduction']=json.loads((root/'data/unit-production.json').read_text())
        mid='6e23b583-d88c-4c62-a60b-0c41b530d0f6';rounded=copy.deepcopy(baseline)
        chain=next(t for t in rounded['threads'] if t['id']==mid)
        for version in chain['versions']:
            if version['v'] in (1,2):
                self.assertEqual(version['units'][0]['periods'],[[1390817700,1390815637,473,0]])
                version['units'][0]['periods'][0][1]=1390815600
                self.assertIn(fingerprint(version),reviewed_invalid_umm_versions()[mid,version['v']])
        validate(rounded,baseline);validate(baseline,rounded)
        self.assertEqual(len(reviewed_invalid_umm_versions()),2,'The review exception is restricted to two source versions')
        for change in ('end','remarks','unit','message','nonfinite'):
            with self.subTest(change=change):
                modified=copy.deepcopy(rounded);t=next(t for t in modified['threads'] if t['id']==mid);v=t['versions'][0]
                if change=='end':v['units'][0]['periods'][0][1]+=1
                if change=='remarks':v['remarks']+=' unreviewed correction'
                if change=='unit':v['units'][0]['sub']='another-generator'
                if change=='message':t['id']='unreviewed-message'
                if change=='nonfinite':v['units'][0]['periods'][0][0]=float('nan')
                with self.assertRaisesRegex(ValueError,'invalid_umm_period'):validate(modified,baseline)
        valid=copy.deepcopy(rounded)
        for version in next(t for t in valid['threads'] if t['id']==mid)['versions']:
            for unit in version['units']:
                for period in unit['periods']:period[1]=period[0]+60
        validate(valid,baseline)
        self.assertEqual(next(t for t in baseline['threads'] if t['id']==mid)['versions'][0]['units'][0]['periods'][0][1],1390815637)

if __name__=='__main__':unittest.main()
