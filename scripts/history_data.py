"""Hourly interval joins. Full covered hours only; never extrapolate missing data."""
import collections
import datetime as dt
import math
import xml.etree.ElementTree as ET
from import_entsoe import text, stamp, resolution


def parse(payload, kind='power', area=''):
    if b'<!DOCTYPE' in payload or b'<!ENTITY' in payload:
        raise ValueError('invalid_xml')
    root = ET.fromstring(payload); result = []
    series = root.findall('.//{*}TimeSeries')
    if not series:
        if text(root, 'code') == '999' and 'no matching data' in text(root, 'text').lower():
            return []
        raise ValueError('source_rejected')
    for s in series:
        if kind == 'generation' and s.find('{*}inBiddingZone_Domain.mRID') is None:
            continue
        if kind == 'price':
            if text(s, 'currency_Unit.name') != 'EUR' or text(s, 'price_Measure_Unit.name') != 'MWH':
                raise ValueError('unsupported_currency_or_unit')
            sequence=text(s, 'classificationSequence_AttributeInstanceComponent.position')
            if text(s, 'contract_MarketAgreement.type') not in ('', 'A01') or sequence not in ('', '1') or area == 'DELU' and sequence != '1':
                continue
        elif text(s, 'quantity_Measure_Unit.name') != 'MAW':
            raise ValueError('unsupported_unit')
        fuel = text(s, 'psrType')
        if kind == 'capacity':
            values = [float(text(p, 'quantity')) for p in s.findall('.//{*}Point') if text(p, 'quantity')]
            if values: result.append({'fuel': fuel, 'mw': values[0]})
            continue
        curve = text(s, 'curveType')
        if curve not in ('A01', 'A03'): raise ValueError('unsupported_curve')
        resource = s.find('.//{*}PowerSystemResources')
        ident = text(resource, 'mRID') if resource is not None else ''
        points = []
        for p in s.findall('{*}Period'):
            start, end, step = stamp(text(p, 'start')), stamp(text(p, 'end')), resolution(text(p, 'resolution'))
            ps = sorted(p.findall('{*}Point'), key=lambda q: int(text(q, 'position')))
            for i, q in enumerate(ps):
                a = start + (int(text(q, 'position')) - 1) * step
                b = start + (int(text(ps[i+1], 'position'))-1)*step if curve == 'A03' and i+1 < len(ps) else end if curve == 'A03' else min(a+step, end)
                value = text(q, 'price.amount' if kind == 'price' else 'quantity')
                if not value: continue
                v = float(value)
                if not math.isfinite(v) or a < start or b > end or b <= a: raise ValueError('invalid_point')
                points.append((a, b, v))
        result.append({'fuel': fuel, 'id': ident, 'parent': text(s, 'registeredResource.mRID'), 'points': points})
    return result


def hourly(series, start, end):
    # Unify equal overlaps first. Conflicting duplicate reports invalidate the series.
    changes = collections.defaultdict(list)
    for i, (a,b,v) in enumerate(p for s in series for p in s['points']):
        a,b=max(a,start),min(b,end)
        if b>a: changes[a].append((i,v));changes[b].append((i,None))
    active={};previous=None;hours=collections.defaultdict(lambda:[0,0])
    for t in sorted(changes):
        if previous is not None and t>previous and active:
            if max(active.values())-min(active.values())>1e-5:raise ValueError('conflicting_intervals')
            a=previous;v=next(iter(active.values()))
            while a<t:
                h=int(a//3600)*3600;b=min(t,h+3600);hours[h][0]+=v*(b-a);hours[h][1]+=b-a;a=b
        for i,v in changes[t]:
            if v is None:active.pop(i,None)
            else:active[i]=v
        previous=t
    return {h:round(v/3600,5) for h,(v,covered) in hours.items() if abs(covered-3600)<.01}


def area_rows(generation, load, prices, start, end):
    fuels=sorted({s['fuel'] for s in generation});maps=[hourly([s for s in generation if s['fuel']==f],start,end) for f in fuels]
    loads=hourly(load,start,end);price=hourly(prices,start,end)
    return {'fuels':fuels,'rows':[[t,loads.get(t),price.get(t),*[m.get(t) for m in maps]] for t in range(int(start),int(end),3600)]}
