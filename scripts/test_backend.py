import gzip
import json
import os
import unittest
from unittest.mock import Mock,MagicMock,patch
import io
import urllib.error
import datetime as dt
import threading
import collections
import contextlib
from collect import Backend,collect_production,SafeError,http,fetch_entsoe_days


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


class HttpRetryTests(unittest.TestCase):
    def failure(self,status,body=b'upstream response with private details'):
        return urllib.error.HTTPError('https://source.test/?securityToken=private-token',status,'private message',{},io.BytesIO(body))

    def test_gateway_599_retries_the_request_and_recovers(self):
        response=MagicMock();response.__enter__.return_value.read.return_value=b'verified payload'
        opener=Mock();opener.open.side_effect=[self.failure(599),response]
        with patch('collect.urllib.request.build_opener',return_value=opener),patch('collect.time.sleep') as sleep:
            self.assertEqual(http('https://source.test/'),b'verified payload')
        self.assertEqual(opener.open.call_count,2);sleep.assert_called_once_with(2)

    def test_repeated_599_is_bounded_and_keeps_safe_error(self):
        opener=Mock();opener.open.side_effect=[self.failure(599) for _ in range(3)]
        with patch('collect.urllib.request.build_opener',return_value=opener),patch('collect.time.sleep') as sleep:
            with self.assertRaises(SafeError) as failed:http('https://source.test/')
        self.assertEqual(str(failed.exception),'http_599');self.assertEqual(opener.open.call_count,3)
        self.assertEqual([c.args[0] for c in sleep.call_args_list],[2,4])

    def test_auth_failure_and_internal_budget_pause_are_not_retried(self):
        for status,payload,expected in [(401,b'private error','http_401'),(429,b'{"error":"priority_budget_reserved"}','budget_deferred'),(507,b'{"error":"archive_budget_reached"}','budget_deferred')]:
            with self.subTest(status=status):
                opener=Mock();opener.open.side_effect=self.failure(status,payload)
                with patch('collect.urllib.request.build_opener',return_value=opener),patch('collect.time.sleep') as sleep:
                    with self.assertRaisesRegex(SafeError,expected):http('https://source.test/')
                self.assertEqual(opener.open.call_count,1);sleep.assert_not_called()


class EntsoeDayRecoveryTests(unittest.TestCase):
    def days(self):return [dt.date(2026,12,1)+dt.timedelta(days=i) for i in range(6)]

    def test_only_failed_days_are_retried_after_other_days_complete(self):
        days=self.days();calls=collections.Counter();lock=threading.Lock();seen_before_retry=[]
        def fetch(day):
            with lock:calls[day]+=1;attempt=calls[day]
            if day in (days[1],days[4]) and attempt==1:raise SafeError('http_599')
            if attempt==2:seen_before_retry.append(set(calls))
            return day,b'original',{'status':'data'}
        output=io.StringIO()
        with patch('collect.time.sleep') as sleep,contextlib.redirect_stdout(output):result=list(fetch_entsoe_days(days,fetch))
        self.assertCountEqual([row[0] for row in result],days)
        self.assertEqual([calls[d] for d in days],[1,2,1,1,2,1]);sleep.assert_called_once_with(15)
        self.assertTrue(all(seen==set(days) for seen in seen_before_retry))
        self.assertIn('2026-12-02',output.getvalue());self.assertNotIn('securityToken',output.getvalue())

    def test_persistent_failure_cannot_finish_an_incomplete_dataset(self):
        day=self.days()[0];fetch=Mock(side_effect=SafeError('http_599'));build=Mock()
        with patch('collect.time.sleep'),contextlib.redirect_stdout(io.StringIO()):
            with self.assertRaisesRegex(SafeError,'http_599'):
                rows=list(fetch_entsoe_days([day],fetch));build(rows)
        self.assertEqual(fetch.call_count,2);build.assert_not_called()

    def test_permanent_auth_error_does_not_enter_recovery_pass(self):
        fetch=Mock(side_effect=SafeError('http_401'))
        with patch('collect.time.sleep') as sleep:
            with self.assertRaisesRegex(SafeError,'http_401'):list(fetch_entsoe_days(self.days()[:1],fetch))
        self.assertEqual(fetch.call_count,1);sleep.assert_not_called()

    def test_first_pass_has_at_most_two_concurrent_requests(self):
        lock=threading.Lock();active=0;peak=0
        def fetch(day):
            nonlocal active,peak
            with lock:active+=1;peak=max(peak,active)
            threading.Event().wait(.02)
            with lock:active-=1
            return day,b'original',{'status':'data'}
        self.assertEqual(len(list(fetch_entsoe_days(self.days(),fetch))),6)
        self.assertEqual(peak,2)


if __name__=='__main__':unittest.main()
