import datetime as dt
import unittest
from unittest.mock import Mock,patch
from types import SimpleNamespace
from run_collection import Runner,weekly_cycle,next_older_month,tasks_for_cycle
from collector import UTC


class CollectionCoordinatorTests(unittest.TestCase):
    def test_live_retry_is_bounded_and_does_not_hide_persistent_errors(self):
        for attempts,expected in [([1,0],0),([1,1],1),([1,75],1),([75],0),([0],0)]:
            with self.subTest(attempts=attempts):
                b=Mock();b.post.return_value={'acquired':True};b.get.return_value={'sources':[],'available':100}
                r=Runner(b);r.execute=Mock(side_effect=attempts+[0])
                r.daily=Mock();r.maintenance=Mock();r.history=Mock()
                with patch('run_collection.time.sleep') as sleep:
                    self.assertEqual(r.run('hourly'),expected)
                live_calls=[c for c in r.execute.call_args_list if c.args==(['collect-live.mjs'],'live')]
                self.assertEqual(len(live_calls),len(attempts))
                if len(attempts)==2:sleep.assert_called_once_with(10)
                else:sleep.assert_not_called()
                self.assertEqual(r.execute.call_args.args,(['collect.py','umm'],'umm'),'UMM continues after a failed live source')
                r.daily.assert_called_once();r.maintenance.assert_called_once();r.history.assert_called_once()
                self.assertEqual(b.post.call_args.args[1]['action'],'release')

    def test_weekly_boundary_and_rotation_advance_only_from_saved_cursor(self):
        self.assertEqual(weekly_cycle(dt.datetime(2026,11,8,3,42,tzinfo=UTC)),'2026-11-01')
        self.assertEqual(weekly_cycle(dt.datetime(2026,11,8,3,43,tzinfo=UTC)),'2026-11-08')
        now=dt.datetime(2026,11,5,8,tzinfo=UTC)
        self.assertEqual(next_older_month(None,now),'2015-01')
        self.assertEqual(next_older_month('2015-12',now),'2016-01')
        self.assertEqual(next_older_month('2026-09',now),'2015-01')
        tasks=tasks_for_cycle(now,None,{'months':[{'month':'2025-01','fetchedAt':'2026-11-01T00:00Z'}]})
        self.assertEqual(len(tasks),6)
        self.assertEqual(len(set(t['id'] for t in tasks)),6)

    def test_unavailable_lease_starts_no_import_and_does_not_release_other_owner(self):
        b=Mock();b.post.return_value={'acquired':False};command=Mock();r=Runner(b,command=command)
        self.assertEqual(r.run('history'),0);command.assert_not_called();self.assertEqual(b.post.call_count,1)

    def test_history_budget_protects_core_and_resumes_without_failed_source(self):
        b=Mock();b.post.return_value={'acquired':True};b.get.return_value={'available':0,'protectedWrites':{'live':100}}
        command=Mock();r=Runner(b,command=command)
        self.assertEqual(r.run('history',max_months=5),0);command.assert_not_called()
        self.assertEqual(b.post.call_args.args[1]['action'],'release')

    def test_subprocess_gets_priority_without_putting_credentials_in_arguments(self):
        b=Mock();b.post.return_value={'acquired':True};command=Mock(return_value=SimpleNamespace(returncode=0));r=Runner(b,command=command)
        self.assertEqual(r.execute(['collect.py','production'],'production'),0)
        self.assertEqual(command.call_args.kwargs['env']['DRIFT_WORK_CLASS'],'production')
        self.assertEqual(command.call_args.args[0][-1],'production')

    def test_late_history_stage_is_deferred_without_starting_or_failing(self):
        b=Mock();command=Mock();r=Runner(b,minutes=3,command=command)
        self.assertEqual(r.execute(['collect_history.py','--max-months','1'],'history'),75)
        self.assertEqual(r.pause_reason,'time_window');self.assertFalse(r.failed);command.assert_not_called()

    def test_failed_stage_is_checkpointed_and_unrelated_checks_continue(self):
        b=Mock();b.post.return_value={'acquired':True}
        tasks=[{'id':'2026-11-01.verify-backup','kind':'verify-backup','cycle':'2026-11-01','status':'pending'}, {'id':'2026-11-01.history-refresh','kind':'history-refresh','cycle':'2026-11-01','month':'2025-01','status':'pending'}]
        def get(path):
            if path=='/v1/maintenance':return {'tasks':tasks}
            if path=='/v1/history-index':return {'months':[]}
            return {'available':200,'used':10}
        b.get.side_effect=get;command=Mock(side_effect=[SimpleNamespace(returncode=1),SimpleNamespace(returncode=0)])
        r=Runner(b,command=command);r.maintenance(max_tasks=2)
        self.assertTrue(r.failed);self.assertEqual(command.call_count,2)
        statuses=[c.args[1]['status'] for c in b.post.call_args_list if c.args[0]=='/v1/maintenance']
        self.assertIn('failed',statuses);self.assertIn('succeeded',statuses)

    def test_new_month_deferral_is_retried_without_failing_the_workflow(self):
        b=Mock();b.post.return_value={'acquired':True}
        task={'id':'2026-12-01.history-recent.2026-12','kind':'history-recent','cycle':'2026-12-01','month':'2026-12','status':'pending'}
        b.get.side_effect=lambda path:{'tasks':[task]} if path=='/v1/maintenance' else {'months':[]} if path=='/v1/history-index' else {'available':100,'used':0}
        r=Runner(b,command=Mock(return_value=SimpleNamespace(returncode=75)));r.maintenance(max_tasks=1)
        self.assertFalse(r.failed)
        saved=b.post.call_args.args[1]
        self.assertEqual(saved['status'],'deferred');self.assertIn('retryAfter',saved)
        self.assertEqual(saved['detail']['reason'],'source_or_budget_deferred')


    def test_manual_production_recovery_bypasses_cooldown_but_keeps_budget_and_lease(self):
        b=Mock();b.post.return_value={'acquired':True};b.get.return_value={}
        r=Runner(b);r.budget=Mock(return_value=True);r.execute=Mock(return_value=0)
        with patch('run_collection.production_decision',return_value='retry_cooldown'):
            self.assertEqual(r.run('production'),0);r.execute.assert_not_called()
            self.assertEqual(r.run('production',force_production=True),0)
        r.execute.assert_called_once_with(['collect.py','production'],'production');r.budget.assert_called_once_with('production',150)
        self.assertEqual(b.post.call_args.args[1]['action'],'release')
        r.execute.reset_mock();r.budget.return_value=False
        with patch('run_collection.production_decision',return_value='retry_cooldown'):
            self.assertEqual(r.run('production',force_production=True),0)
        r.execute.assert_not_called()
        b.post.return_value={'acquired':False};r.budget.reset_mock()
        self.assertEqual(r.run('production',force_production=True),0);r.budget.assert_not_called()
        with self.assertRaisesRegex(ValueError,'force_requires_production'):r.run('hourly',force_production=True)


if __name__=='__main__':unittest.main()
