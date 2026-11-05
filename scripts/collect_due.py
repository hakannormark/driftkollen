"""Recover a missed daily import when another scheduled job next gets a runner."""
import datetime as dt
import json
import subprocess
import sys

from collect import Backend, ROOT, SafeError
from collector import UTC


def timestamp(value):
    try:
        result = dt.datetime.fromisoformat(value.replace('Z', '+00:00'))
        return result.astimezone(UTC) if result.tzinfo else None
    except (AttributeError, TypeError, ValueError):
        return None


def production_decision(status, now):
    now = now.astimezone(UTC)
    target = now.replace(hour=3, minute=43, second=0, microsecond=0)
    if now < target:
        target -= dt.timedelta(days=1)
    sources = {s['source']: s for s in status.get('sources', [])}
    recent = [sources.get(name, {}) for name in ('esett', 'entsoe')]
    if all((timestamp(s.get('successful_at')) or dt.datetime.min.replace(tzinfo=UTC)) >= target for s in recent):
        return 'already_checked'
    # A failing source should not trigger a full 33-day replay every hour.
    failures = [timestamp(s.get('checked_at')) for s in recent if s.get('status') == 'failed']
    if any(t and now - t < dt.timedelta(hours=2) for t in failures):
        return 'retry_cooldown'
    # Leave room for the archive parts of an ordinary daily import. The server
    # independently enforces its hard cap if an unusually large correction occurs.
    quota = status.get('kvWrites')
    if quota and quota.get('productionAvailable',quota['limit'] - quota['used']) < 150:
        return 'write_budget_low'
    return 'due'


def run_due(backend, now, run=subprocess.run):
    decision = production_decision(backend.get('/v1/status'), now)
    print(json.dumps({'dailyProduction': decision}), flush=True)
    if decision == 'due':
        return run([sys.executable, str(ROOT / 'scripts/collect.py'), 'production'], cwd=ROOT).returncode
    # Budget exhaustion must be visible in the job, while preserving stored data.
    return 1 if decision == 'write_budget_low' else 0


if __name__ == '__main__':
    try:
        result = run_due(Backend(), dt.datetime.now(UTC))
    except (SafeError, KeyError, ValueError, TypeError):
        print('Daily catch-up check failed; stored data retained.', file=sys.stderr)
        result = 1
    raise SystemExit(result)
