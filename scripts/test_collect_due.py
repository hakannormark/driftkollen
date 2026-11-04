import datetime as dt
import unittest
from types import SimpleNamespace
from unittest.mock import Mock
from zoneinfo import ZoneInfo

from collect_due import production_decision, run_due
from collector import UTC


def status(success='2026-11-03T19:40:30Z'):
    return {'sources': [{'source': name, 'successful_at': success, 'status': 'ok'}
                        for name in ('esett', 'entsoe')],
            'kvWrites': {'limit': 500, 'used': 26}}


class DailyCatchUpTests(unittest.TestCase):
    def test_missed_morning_runs_on_next_hourly_job_once(self):
        now = dt.datetime(2026, 11, 4, 8, tzinfo=UTC)
        backend = Mock(); backend.get.return_value = status()
        runner = Mock(return_value=SimpleNamespace(returncode=0))
        self.assertEqual(run_due(backend, now, runner), 0)
        self.assertEqual(runner.call_count, 1)
        self.assertEqual(runner.call_args.args[0][-1], 'production')
        backend.get.return_value = status('2026-11-04T08:03:00Z')
        self.assertEqual(run_due(backend, now + dt.timedelta(hours=1), runner), 0)
        self.assertEqual(runner.call_count, 1, 'A completed daily check is not replayed by every hourly job')

    def test_cutoff_does_not_import_at_midnight_and_both_sources_required(self):
        s = status()
        self.assertEqual(production_decision(s, dt.datetime(2026, 11, 4, 3, 42, tzinfo=UTC)), 'already_checked')
        self.assertEqual(production_decision(s, dt.datetime(2026, 11, 4, 3, 43, tzinfo=UTC)), 'due')
        s['sources'][0]['successful_at'] = '2026-11-04T03:44:00Z'
        self.assertEqual(production_decision(s, dt.datetime(2026, 11, 4, 4, tzinfo=UTC)), 'due')

    def test_failed_import_retries_after_cooldown_and_propagates_failure(self):
        s = status(); s['sources'][1].update(status='failed', checked_at='2026-11-04T08:00:00Z')
        self.assertEqual(production_decision(s, dt.datetime(2026, 11, 4, 9, tzinfo=UTC)), 'retry_cooldown')
        self.assertEqual(production_decision(s, dt.datetime(2026, 11, 4, 10, tzinfo=UTC)), 'due')
        backend = Mock(); backend.get.return_value = s
        self.assertEqual(run_due(backend, dt.datetime(2026, 11, 4, 10, tzinfo=UTC), Mock(return_value=SimpleNamespace(returncode=1))), 1)

    def test_quota_defers_heavy_work_without_claiming_success(self):
        s = status(); s['kvWrites']['used'] = 351
        backend = Mock(); backend.get.return_value = s; runner = Mock()
        self.assertEqual(run_due(backend, dt.datetime(2026, 11, 4, 8, tzinfo=UTC), runner), 1)
        runner.assert_not_called()
        s['kvWrites']['used'] = 0
        self.assertEqual(production_decision(s, dt.datetime(2026, 11, 5, 4, tzinfo=UTC)), 'due')

    def test_missing_success_is_due_and_schedule_uses_utc_through_dst(self):
        s = status(None)
        self.assertEqual(production_decision(s, dt.datetime(2026, 11, 4, 8, tzinfo=UTC)), 'due')
        for month, day in [(7, 1), (11, 4)]:
            now = dt.datetime(2026, month, day, 3, 43, tzinfo=UTC)
            self.assertEqual(production_decision(s, now), production_decision(s, now.astimezone(ZoneInfo('Europe/Stockholm'))))


if __name__ == '__main__':
    unittest.main()
