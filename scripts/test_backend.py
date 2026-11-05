import gzip
import json
import os
import unittest
from unittest.mock import Mock,patch
from collect import Backend,collect_production,SafeError


class BackendReuseTests(unittest.TestCase):
    def backend(self):
        with patch.dict(os.environ,{'DRIFT_DATA_URL':'https://private.test','DRIFT_WRITE_TOKEN':'test-key'}):return Backend()

    def test_duplicate_archive_is_reused_locally_without_network(self):
        b=self.backend();b.request=Mock(return_value=b'{}')
        first=b.archive({'reported':123},'seed');self.assertEqual(b.archive({'reported':123},'seed'),first)
        self.assertEqual(b.request.call_count,1)

    def test_committed_part_index_avoids_unchanged_uploads(self):
        b=self.backend();b.request=Mock(return_value=b'{}');key=b.archive({'same':True},'seed')
        parts={'threads':[key],'production':[],'units':[],'meta':'seed/m','unitMeta':'seed/u','reactors':'seed/r'}
        b=self.backend();b.request=Mock(return_value=gzip.compress(json.dumps(parts).encode()))
        b.prime({'partsKey':'seed/parts','snapshotKey':'snapshots/full','rawKeys':[]})
        before=b.request.call_count;self.assertEqual(b.archive({'same':True},'seed'),key);self.assertEqual(b.request.call_count,before)

    def test_writer_reads_exact_manifest_snapshot_not_an_older_read_fallback(self):
        b=self.backend();b.request=Mock(return_value=gzip.compress(b'{"revision":2}'))
        self.assertEqual(b.snapshot({'snapshotKey':'snapshots/exact'})['revision'],2)
        self.assertIn('snapshots%2Fexact',b.request.call_args.args[0]);self.assertNotEqual(b.request.call_args.args[0],'/v1/snapshot')

    def test_old_plant_history_does_not_require_esett_before_its_coverage(self):
        b=self.backend();b.archive=Mock()
        with patch.dict(os.environ,{'ENTSOE_TOKEN':''}):
            with self.assertRaisesRegex(SafeError,'entsoe_token_missing'):
                collect_production(b,{'production':[]},month='2015-01')
        b.archive.assert_not_called()


if __name__=='__main__':unittest.main()
