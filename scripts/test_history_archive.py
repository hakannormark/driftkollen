import unittest
from unittest.mock import Mock
from collect_history import archive_sources


class HistoryArchiveTests(unittest.TestCase):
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
