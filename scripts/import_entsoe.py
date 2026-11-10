"""Import measured generation per unit (A73), one UTC day per API request.

Token stays outside the repository. Cache and output never contain credentials.
Only exact source EIC links connect generators to production units.
"""
import argparse
import collections
import concurrent.futures as futures
import datetime as dt
import json
import math
import os
from pathlib import Path
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from zoneinfo import ZoneInfo
try:
    import requests
except ImportError:
    requests = None

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.cache' / 'entsoe'
UTC = dt.timezone.utc
SE = ZoneInfo('Europe/Stockholm')
ENDPOINT = 'https://web-api.tp.entsoe.eu/api'
DOMAIN = '10YSE-1--------K'
SOURCE = 'https://transparency.entsoe.eu/'


def text(node, tag):
    return node.findtext('.//{*}' + tag, default='')


def stamp(s):
    return dt.datetime.fromisoformat(s.replace('Z', '+00:00')).timestamp()


def resolution(s):
    m = re.fullmatch(r'PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?', s)
    if not m:
        raise ValueError('unsupported_resolution')
    n = sum(int(v or 0) * multiplier for v, multiplier in zip(m.groups(), [3600, 60, 1]))
    if n <= 0:
        raise ValueError('invalid_resolution')
    return n


def normalize(payload, start, end):
    root = ET.fromstring(payload)
    series = root.findall('.//{*}TimeSeries')
    if not series:
        code, message = text(root, 'code'), text(root, 'text').lower()
        return {'status': 'no_data' if code == '999' and 'no matching data' in message else 'rejected', 'units': []}
    generators = {}
    for s in series:
        # Pumping/own consumption is a separate direction, not generation.
        if s.find('{*}inBiddingZone_Domain.mRID') is None:
            continue
        if text(s, 'quantity_Measure_Unit.name') != 'MAW':
            raise ValueError('unsupported_measurement_unit')
        curve = text(s, 'curveType')
        if curve not in ('A01', 'A03'):
            raise ValueError('unsupported_curve')
        resource = s.find('.//{*}PowerSystemResources')
        if resource is None or not text(resource, 'mRID'):
            raise ValueError('missing_generator_id')
        gid = text(resource, 'mRID')
        g = generators.setdefault(gid, {'id': gid, 'parent': text(s, 'registeredResource.mRID'),
                                       'name': text(resource, 'name'), 'fuel': text(s, 'psrType'), 'segments': []})
        for p in s.findall('{*}Period'):
            a, b, step = stamp(text(p, 'start')), stamp(text(p, 'end')), resolution(text(p, 'resolution'))
            points = sorted(p.findall('{*}Point'), key=lambda q: int(text(q, 'position')))
            for i, q in enumerate(points):
                left = a + (int(text(q, 'position')) - 1) * step
                right = a + (int(text(points[i + 1], 'position')) - 1) * step if curve == 'A03' and i + 1 < len(points) else b if curve == 'A03' else left + step
                value = text(q, 'quantity')
                # Empty A03 points explicitly start a gap. Do not extend the preceding value through it.
                if not value:
                    continue
                mw = float(value)
                left, right = max(left, a, start), min(right, b, end)
                if right > left and math.isfinite(mw):
                    g['segments'].append((left, right, mw))
    for g in generators.values():
        # Unite duplicate intervals; conflicting overlaps are an error, never a sum.
        changes = collections.defaultdict(list)
        for i, (a, b, mw) in enumerate(g.pop('segments')):
            changes[a].append((i, mw))
            changes[b].append((i, None))
        active, previous, daily = {}, None, collections.defaultdict(lambda: [0., 0.])
        for t in sorted(changes):
            if previous is not None and t > previous and active:
                if max(active.values()) - min(active.values()) > 0.00001:
                    raise ValueError('conflicting_generation_intervals')
                left, mw = previous, next(iter(active.values()))
                while left < t:
                    local = dt.datetime.fromtimestamp(left, SE)
                    midnight = dt.datetime.combine(local.date(), dt.time(), SE)
                    next_midnight = dt.datetime.combine(local.date() + dt.timedelta(days=1), dt.time(), SE).timestamp()
                    right = min(t, next_midnight)
                    key = int(midnight.timestamp())
                    daily[key][0] += mw * (right - left) / 3600
                    daily[key][1] += (right - left) / 3600
                    left = right
            for i, mw in changes[t]:
                if mw is None:
                    active.pop(i, None)
                else:
                    active[i] = mw
            previous = t
        g['days'] = [[k, *v] for k, v in sorted(daily.items())]
    return {'status': 'data', 'units': list(generators.values())}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class Importer:
    def __init__(self, token):
        self.token = token
        self.lock = threading.Lock()
        self.next_request = 0.
        self.sessions = threading.local()
        self.stop = threading.Event()

    def fetch(self, day):
        if self.stop.is_set():
            return {'status': 'cancelled', 'units': []}
        path = CACHE / (str(day) + '.json')
        if path.exists():
            cached = json.loads(path.read_text())
            if cached['status'] in ('data', 'no_data'):
                return cached
        start = dt.datetime.combine(day, dt.time(), UTC)
        end = start + dt.timedelta(days=1)
        params = {'securityToken': self.token, 'documentType': 'A73', 'processType': 'A16',
                  'in_Domain': DOMAIN, 'periodStart': start.strftime('%Y%m%d%H%M'), 'periodEnd': end.strftime('%Y%m%d%H%M')}
        url = ENDPOINT + '?' + urllib.parse.urlencode(params)
        for attempt in range(3):
            with self.lock:
                wait = max(0., self.next_request - time.monotonic())
                self.next_request = max(time.monotonic(), self.next_request) + .2
            time.sleep(wait)
            try:
                if requests is not None:
                    if not hasattr(self.sessions, 'client'):
                        self.sessions.client = requests.Session()
                    with self.sessions.client.get(url, timeout=45, allow_redirects=False, stream=True) as r:
                        body, status = r.raw.read(10_000_001, decode_content=True), r.status_code
                else:
                    try:
                        with urllib.request.build_opener(NoRedirect).open(url, timeout=45) as r:
                            body, status = r.read(10_000_001), r.status
                    except urllib.error.HTTPError as e:
                        body, status = e.read(1_000_000), e.code
                if status in (401, 403):
                    self.stop.set()
                    return {'status': 'unauthorized', 'units': []}
                if status == 429 or status >= 500:
                    time.sleep(2 ** (attempt + 1))
                    continue
                if len(body) > 10_000_000:
                    raise ValueError('response_too_large')
                result = normalize(body, start.timestamp(), end.timestamp())
                # Error text and request URLs are never persisted or printed.
                output = json.dumps(result, ensure_ascii=False, separators=(',', ':'))
                if self.token in output:
                    raise ValueError('credential_in_response')
                temp = path.with_suffix('.tmp')
                temp.write_text(output)
                temp.replace(path)
                return result
            except (urllib.error.URLError, TimeoutError, ET.ParseError, ValueError):
                if attempt == 2:
                    return {'status': 'failed', 'units': []}
                time.sleep(2 ** attempt)
            except Exception:
                # Network libraries may include the complete URL in exceptions.
                # Never log their raw exception text or traceback.
                if attempt == 2:
                    return {'status': 'failed', 'units': []}
                time.sleep(2 ** attempt)
        return {'status': 'failed', 'units': []}


def build_dataset(days):
    snapshot = json.loads((ROOT / 'data' / 'snapshot.json').read_text())
    identity = json.loads((Path(__file__).resolve().parents[1] / 'data' / 'unit-identities.json').read_text())
    aliases = {r['sourceId']: r['canonicalId'] for r in identity['aliases']}
    if len(aliases) != len(identity['aliases']) or any(k == v or v in aliases for k,v in aliases.items()):
        raise ValueError('invalid_unit_identity_aliases')
    canonical = lambda parent: aliases.get(parent, parent)
    parents, names, fuels = {}, {}, {}
    for thread in snapshot['threads']:
        for v in thread['versions']:
            for u in v['units']:
                names[canonical(u['id'])], fuels[canonical(u['id'])] = u['name'], u['fuel']
                if u['sub'] != u['id']:
                    parents[u['sub']] = canonical(u['id'])
    records, statuses = [], collections.Counter()
    for day in days:
        path = CACHE / (str(day) + '.json')
        if not path.exists():
            statuses['failed'] += 1
            continue
        record = json.loads(path.read_text())
        statuses[record['status']] += 1
        records.append(record)
        for g in record['units']:
            if g['parent']:
                parents.setdefault(g['id'], canonical(g['parent']))
    generators, expected, unmatched = {}, collections.Counter(), set()
    for record in records:
        counts = collections.Counter()
        for g in record['units']:
            parent = parents.get(g['id'])
            if not parent:
                unmatched.add(g['id'])
                continue
            key = (parent, g['id'])
            target = generators.setdefault(key, {'name': g['name'], 'fuel': g['fuel'], 'days': collections.defaultdict(lambda: [0., 0.])})
            counts[parent] += 1
            for stamp_, mwh, hours in g['days']:
                target['days'][stamp_][0] += mwh
                target['days'][stamp_][1] += hours
        for parent, count in counts.items():
            expected[parent] = max(expected[parent], count)
    plants = {}
    for (parent, gid), generator in generators.items():
        plant = plants.setdefault(parent, {'id': parent, 'name': names.get(parent, parent),
                    'fuel': int(generator['fuel'][1:]), 'expectedGenerators': expected[parent], 'generators': {}, 'days': {}})
        plant['generators'][gid] = generator['name']
        for stamp_, (mwh, hours) in generator['days'].items():
            if hours > 25.00001:
                raise ValueError('overlapping_cached_days')
            row = plant['days'].setdefault(stamp_, [0., 26., 0])
            row[0] += mwh
            row[1] = min(row[1], hours)
            row[2] += 1
    for plant in plants.values():
        plant['days'] = [[s, round(mwh, 3), round(hours, 6), count] for s, (mwh, hours, count) in sorted(plant['days'].items())]
    stamps = [r[0] for p in plants.values() for r in p['days']]
    result = {'meta': {'generatedAt': dt.datetime.now(UTC).isoformat(), 'source': SOURCE,
               'documentType': 'A73', 'domain': DOMAIN, 'requestedFromUTC': str(days[0]), 'requestedToUTC': str(days[-1]),
               'firstDate': dt.datetime.fromtimestamp(min(stamps), SE).date().isoformat() if stamps else None,
               'lastDate': dt.datetime.fromtimestamp(max(stamps), SE).date().isoformat() if stamps else None,
               'requestDays': dict(statuses), 'unmatchedGenerators': sorted(unmatched),
               'plantCount': len(plants), 'generatorCount': len(generators),
               'productionUnitAliases': aliases, 'identityEvidence': identity['aliases']},
              'units': sorted(plants.values(), key=lambda p: p['name'])}
    (ROOT / 'data' / 'unit-production.json').write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')))
    print('Dataset:', json.dumps(result['meta'], ensure_ascii=False), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--start', type=dt.date.fromisoformat, default=dt.date(2015, 1, 1))
    parser.add_argument('--end', type=dt.date.fromisoformat, default=dt.datetime.now(UTC).date() - dt.timedelta(days=6))
    parser.add_argument('--workers', type=int, default=24)
    parser.add_argument('--build-only', action='store_true')
    parser.add_argument('--refresh-from', type=dt.date.fromisoformat,
                        help='Hämta om egna cachade dygn från och med detta datum, exempelvis efter källrättningar.')
    args = parser.parse_args()
    days = [args.start + dt.timedelta(days=i) for i in range((args.end - args.start).days + 1)]
    if not days:
        raise SystemExit('Ogiltigt datumintervall.')
    CACHE.mkdir(parents=True, exist_ok=True)
    if args.refresh_from and not args.build_only:
        for day in days:
            if day >= args.refresh_from:
                (CACHE / (str(day) + '.json')).unlink(missing_ok=True)
    if not args.build_only:
        token = os.environ.get('ENTSOE_TOKEN') or (ROOT.parent / '.secrets' / 'entsoe-token.txt').read_text().strip()
        if not token or any(c.isspace() for c in token):
            raise SystemExit('Tokenfilen ska innehålla en enda token.')
        importer, counts = Importer(token), collections.Counter()
        with futures.ThreadPoolExecutor(max_workers=min(args.workers, 32)) as pool:
            tasks = {pool.submit(importer.fetch, day): day for day in reversed(days)}
            for i, task in enumerate(futures.as_completed(tasks), 1):
                result = task.result()
                counts[result['status']] += 1
                if result['status'] == 'unauthorized':
                    raise SystemExit('API-åtkomst nekades. Ingen token visas.')
                if i % 50 == 0 or i == len(days):
                    print(f'{i}/{len(days)} dygn', dict(counts), flush=True)
        failed = [tasks[t] for t in tasks if t.result()['status'] == 'failed']
        if failed:
            print('Misslyckade dygn (ej nollfyllda):', len(failed), flush=True)
    build_dataset(days)


if __name__ == '__main__':
    main()
