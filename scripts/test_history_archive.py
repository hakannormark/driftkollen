import unittest
import datetime as dt
from unittest.mock import Mock,patch
from collect import SafeError
from collector import UTC
from collect_history import archive_sources,collect_month,main


class HistoryArchiveTests(unittest.TestCase):
    def test_new_month_waits_until_its_first_complete_utc_hour(self):
        midnight=dt.datetime(2026,12,1,tzinfo=UTC).timestamp()
        for offset in [0,48*60,3599]:
            b=Mock()
            with patch('collect_history.time.time',return_value=midnight+offset),patch('collect_history.fetch') as fetch:
                with self.assertRaisesRegex(SafeError,'^history_month_not_ready$'):collect_month('2026-12',b,'test-token')
            fetch.assert_not_called();b.archive.assert_not_called();b.post.assert_not_called()
        with patch('collect_history.time.time',return_value=midnight-1):
            with self.assertRaisesRegex(SafeError,'^future_month$'):collect_month('2026-12',Mock(),'test-token')
        with patch('collect_history.time.time',return_value=midnight+3600),patch('collect_history.concurrent.futures.ThreadPoolExecutor',side_effect=RuntimeError('first_hour_ready')):
            with self.assertRaisesRegex(RuntimeError,'first_hour_ready'):collect_month('2026-12',Mock(),'test-token')

    def test_month_rollover_is_deferred_without_recording_a_source_failure(self):
        b=Mock();b.get.side_effect=lambda path:{'months':[],'failures':[]} if path=='/v1/history-index' else {'available':100}
        fixed_now=dt.datetime(2026,12,1,0,48,tzinfo=UTC)
        with patch('collect_history.dt.datetime',wraps=dt.datetime) as clock,patch('collect_history.Backend',return_value=b),patch.dict('os.environ',{'ENTSOE_TOKEN':'test-token'}),patch('sys.argv',['collect_history.py','--months','2026-12','--refresh']),patch('collect_history.collect_month',side_effect=SafeError('history_month_not_ready')):
            clock.now.return_value=fixed_now
            with self.assertRaises(SystemExit) as result:main()
        self.assertEqual(result.exception.code,75)
        b.post.assert_not_called()

    def test_actual_history_failure_is_still_reported(self):
        b=Mock();b.get.side_effect=lambda path:{'months':[],'failures':[]} if path=='/v1/history-index' else {'available':100}
        fixed_now=dt.datetime(2026,12,1,0,48,tzinfo=UTC)
        with patch('collect_history.dt.datetime',wraps=dt.datetime) as clock,patch('collect_history.Backend',return_value=b),patch.dict('os.environ',{'ENTSOE_TOKEN':'test-token'}),patch('sys.argv',['collect_history.py','--months','2026-11','--refresh']),patch('collect_history.collect_month',side_effect=SafeError('national_load_missing')):
            clock.now.return_value=fixed_now
            with self.assertRaises(SystemExit) as result:main()
        self.assertEqual(result.exception.code,1)
        b.post.assert_called_once_with('/v1/history-failure',{'month':'2026-11'})

    def test_new_xml_creation_time_does_not_duplicate_unchanged_measurements(self):
        b=Mock();b.archive.return_value='raw/first';values={'SE1:load':[{'t':1,'mw':100}]};checks={'SE1:load':'ok'}
        keys,hashes,reused=archive_sources(b,{'SE1:load':'original XML'},values,checks)
        self.assertFalse(reused);self.assertEqual(b.archive.call_count,1)
        keys2,hashes2,reused=archive_sources(b,{'SE1:load':'new XML timestamp, same values'},values,checks,{'rawKeys':keys,'sourceHashes':hashes})
        self.assertTrue(reused);self.assertEqual(keys2,keys);self.assertEqual(hashes2,hashes);self.assertEqual(b.archive.call_count,1)

    def test_corrected_measurement_and_changed_source_status_are_archived(self):
        b=Mock();b.archive.return_value='raw/first';values={'SE1:load':[{'mw':100}]};checks={'SE1:load':'ok'}
        keys,hashes,_=archive_sources(b,{'SE1:load':'first'},values,checks)
        meta={'rawKeys':keys,'sourceHashes':hashes}
        self.assertFalse(archive_sources(b,{'SE1:load':'corrected'},{'SE1:load':[{'mw':101}]},checks,meta)[2])
        self.assertFalse(archive_sources(b,{'SE1:load':'error'},values,{'SE1:load':'unavailable'},meta)[2])
        self.assertEqual(b.archive.call_count,3)

    def test_legacy_metadata_without_hashes_is_refreshed_once(self):
        b=Mock();b.archive.return_value='raw/new'
        self.assertFalse(archive_sources(b,{'x':'XML'},{'x':[]},{'x':'no_data'},{'rawKeys':['raw/legacy']})[2])
        b.archive.assert_called_once()


if __name__=='__main__':unittest.main()
