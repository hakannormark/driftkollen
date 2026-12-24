#!/usr/bin/env python3
"""Prioritised cloud collection with resumable weekly work and bounded backfill."""
import argparse
import datetime as dt
import json
import os
import subprocess
import sys
import time
import uuid

from collect import Backend, ROOT, SafeError
from collect_due import production_decision
from collector import UTC


def weekly_cycle(now):
    cutoff=now.astimezone(UTC).replace(hour=3,minute=43,second=0,microsecond=0)
    cutoff-=dt.timedelta(days=(cutoff.weekday()+1)%7)
    if now<cutoff:cutoff-=dt.timedelta(days=7)
    return cutoff.date().isoformat()


def next_older_month(cursor,now):
    if not cursor:return '2015-01'
    y,m=map(int,cursor.split('-'));y,m=(y+1,1) if m==12 else (y,m+1)
    return '2015-01' if y*12+m>=now.year*12+now.month-1 else f'{y:04}-{m:02}'


def tasks_for_cycle(now,cursor,index):
    cycle=weekly_cycle(now)
    tasks=[{'kind':'umm-audit'},{'kind':'production-history','month':next_older_month(cursor,now)}, {'kind':'verify-backup'}]
    older=[m for m in index.get('months',[]) if m['month']<now.strftime('%Y-%m')]
    if older:tasks.append({'kind':'history-refresh','month':min(older,key=lambda m:m['fetchedAt'])['month']})
    tasks=[{**t,'id':cycle+'.'+t['kind'],'cycle':cycle,'status':'pending'} for t in tasks]
    day=now.date().isoformat();previous=(now.replace(day=1)-dt.timedelta(days=1)).strftime('%Y-%m')
    for month in [previous,now.strftime('%Y-%m')]:
        tasks.append({'id':day+'.history-recent.'+month,'cycle':day,'kind':'history-recent','month':month,'status':'pending'})
    return tasks


class Runner:
    def __init__(self,backend,minutes=16,command=subprocess.run):
        self.backend=backend;self.deadline=time.monotonic()+minutes*60;self.command=command
        self.owner=(os.environ.get('GITHUB_RUN_ID') or uuid.uuid4().hex)+'-'+os.environ.get('GITHUB_RUN_ATTEMPT','1')
        self.failed=False
        self.pause_reason=None

    def lease(self):
        return self.backend.post('/v1/lease',{'action':'acquire','owner':self.owner})['acquired']

    def execute(self,args,work_class):
        self.pause_reason=None
        minimum=240 if args[0]=='collect_history.py' or args[1:] and args[1]=='production' else 120
        if self.deadline-time.monotonic()<minimum:
            self.pause_reason='time_window';print('Next stage deferred to the next run; too little time remains.',flush=True);return 75
        if not self.lease():self.pause_reason='collector_busy';return 75
        env={**os.environ,'DRIFT_WORK_CLASS':work_class}
        print(json.dumps({'stage':args[0],'priority':work_class}),flush=True)
        command=['node',str(ROOT/'scripts'/args[0])] if args[0].endswith('.mjs') else [sys.executable,str(ROOT/'scripts'/args[0])]
        try:
            return self.command(command+args[1:],cwd=ROOT,env=env,timeout=max(1,int(self.deadline-time.monotonic()))).returncode
        except subprocess.TimeoutExpired:
            self.pause_reason='time_window';print('Collection time window ended; completed stages are retained.',flush=True);return 75

    def budget(self,work_class,cost):
        q=self.backend.get('/v1/budget?class='+work_class)
        if q['available']<cost:
            print(json.dumps({'deferred':work_class,'available':q['available'],'needed':cost,'reserved':q['protectedWrites']}),flush=True)
            return False
        return True

    def daily(self,force=False):
        now=dt.datetime.now(UTC);s=self.backend.get('/v1/status')
        decision=production_decision(s,now)
        if not force and decision!='due':return
        if force:print(json.dumps({'manualProductionRecovery':True,'previousDecision':decision}),flush=True)
        if not self.budget('production',150):return
        result=self.execute(['collect.py','production'],'production')
        if result not in (0,75):self.failed=True

    def maintenance(self,max_tasks=1):
        now=dt.datetime.now(UTC);queue=self.backend.get('/v1/maintenance');index=self.backend.get('/v1/history-index')
        for task in tasks_for_cycle(now,queue.get('productionCursor'),index):self.backend.post('/v1/maintenance',task)
        tasks=self.backend.get('/v1/maintenance')['tasks']
        priority={'history-recent':0,'verify-backup':1,'umm-audit':2,'production-history':3,'history-refresh':4}
        tasks.sort(key=lambda t:(priority[t['kind']],t['cycle']))
        count=0
        for task in tasks:
            if count>=max_tasks or time.monotonic()>=self.deadline:break
            retry=task.get('retry_after')
            if retry and dt.datetime.fromisoformat(retry.replace('Z','+00:00'))>now:continue
            cost={'verify-backup':0,'umm-audit':100,'production-history':150,'history-refresh':8,'history-recent':8}[task['kind']]
            base={k:task[k] for k in ('id','kind','cycle','month') if task.get(k)}
            before=self.backend.get('/v1/budget?class=maintenance')
            if before['available']<cost:
                self.backend.post('/v1/maintenance',{**base,'status':'deferred','retryAfter':(now+dt.timedelta(hours=2)).isoformat(),'detail':{'reason':'priority_budget_reserved','estimatedWrites':cost}})
                continue
            self.backend.post('/v1/maintenance',{**base,'status':'running'})
            kind=task['kind'];args=['collect.py',kind]
            if kind=='production-history':args+=['--month',task['month']]
            if kind in ('history-refresh','history-recent'):args=['collect_history.py','--months',task['month'],'--max-months','1','--refresh']
            result=self.execute(args,'maintenance');after=self.backend.get('/v1/budget?class=maintenance')
            detail={'writes':max(0,after['used']-before['used']),'estimatedWrites':cost}
            status='succeeded' if result==0 else 'deferred' if result==75 else 'failed'
            if status!='succeeded':detail['reason']=(self.pause_reason or 'source_or_budget_deferred') if result==75 else 'stage_failed'
            retry_minutes=10 if self.pause_reason in ('time_window','collector_busy') else 120 if result==75 else 360
            self.backend.post('/v1/maintenance',{**base,'status':status,'detail':detail,**({'retryAfter':(dt.datetime.now(UTC)+dt.timedelta(minutes=retry_minutes)).isoformat()} if result else {})})
            if status=='failed':self.failed=True
            count+=1

    def history(self,max_months=3):
        for _ in range(max_months):
            if time.monotonic()>=self.deadline or not self.budget('history',8):break
            before=self.backend.get('/v1/history-index')
            result=self.execute(['collect_history.py','--max-months','1'],'history')
            if result:
                if result!=75:self.failed=True
                break
            after=self.backend.get('/v1/history-index')
            if before==after:break

    def run(self,kind,max_months=3,force_production=False):
        if force_production and kind!='production':raise ValueError('force_requires_production')
        if not self.lease():print('Another collector is running; this trigger is safely skipped.',flush=True);return 0
        try:
            if kind in ('hourly','live'):
                s=self.backend.get('/v1/status');recent={x['source']:x for x in s['sources']};now=dt.datetime.now(UTC)
                last=recent.get('live',{}).get('successful_at')
                if not last or (now-dt.datetime.fromisoformat(last.replace('Z','+00:00'))).total_seconds()>2400:
                    result=self.execute(['collect-live.mjs'],'live')
                    if result not in (0,75):
                        # The live collector fails when no part could be updated.
                        # Retry once within the same lease and work window; an
                        # actual failed first attempt must not become green just
                        # because the retry is deferred for lack of time.
                        print('Live collection failed; retrying once after 10 seconds.',flush=True)
                        time.sleep(10)
                        if self.execute(['collect-live.mjs'],'live')!=0:self.failed=True
            if kind in ('hourly','umm'):
                if self.budget('umm',16):
                    if self.execute(['collect.py','umm'],'umm') not in (0,75):self.failed=True
            if kind in ('hourly','daily','production'):
                if force_production:self.daily(force=True)
                else:self.daily()
            if kind in ('hourly','daily','maintenance','audit'):self.maintenance(6 if kind in ('maintenance','audit') else 2)
            if kind in ('hourly','daily','history'):self.history(max_months)
            return 1 if self.failed else 0
        finally:self.backend.post('/v1/lease',{'action':'release','owner':self.owner})


def main():
    p=argparse.ArgumentParser();p.add_argument('kind',choices=['hourly','daily','umm','production','live','maintenance','audit','history']);p.add_argument('--max-months',type=int,default=3);p.add_argument('--minutes',type=int,default=16);p.add_argument('--force-production',action='store_true');args=p.parse_args()
    if args.force_production and args.kind!='production':p.error('--force-production requires kind production')
    try:return Runner(Backend(),minutes=args.minutes).run(args.kind,max_months=args.max_months,force_production=args.force_production)
    except SafeError as e:
        print('Collection coordinator failed: '+str(e),file=sys.stderr);return 1


if __name__=='__main__':raise SystemExit(main())
