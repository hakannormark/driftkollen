"""Project geographic bidding-zone polygons with one conformal, shared scale.

Lambert conformal conic, standard parallels 54/67 N, central meridian 18 E.
Input: entsoe-py GeoJSON (MIT, preserved license and source README).
Output: compact SVG paths, hit areas and geographical label positions.
"""
import json, math, pathlib, re
ROOT=pathlib.Path(__file__).resolve().parents[1]
RAD=math.pi/180
phi1,phi2=54*RAD,67*RAD
n=math.log(math.cos(phi1)/math.cos(phi2))/math.log(math.tan(math.pi/4+phi2/2)/math.tan(math.pi/4+phi1/2))
F=math.cos(phi1)*math.tan(math.pi/4+phi1/2)**n/n
def raw(point):
    lon,lat=point[:2];rho=6371*F/math.tan(math.pi/4+lat*RAD/2)**n;t=n*(lon-18)*RAD
    return rho*math.sin(t),-rho*math.cos(t)
files=sorted((ROOT/'data/geography').glob('*.geojson'))
geometries={p.stem:json.loads(p.read_text())['features'] for p in files}
def rings(features):
    for f in features:
        g=f['geometry'];polys=g['coordinates'] if g['type']=='MultiPolygon' else [g['coordinates']]
        for poly in polys:
            for ring in poly:yield ring
points=[raw(p) for features in geometries.values() for ring in rings(features) for p in ring]
xmin,xmax=min(p[0] for p in points),max(p[0] for p in points)
ymin,ymax=min(p[1] for p in points),max(p[1] for p in points)
scale=min(920/(xmax-xmin),1020/(ymax-ymin));width=1000;height=1100
dx=(width-(xmax-xmin)*scale)/2;dy=(height-(ymax-ymin)*scale)/2
def project(p):
    x,y=raw(p);return [round(dx+(x-xmin)*scale,2),round(dy+(ymax-y)*scale,2)]
def simplify(ps,tolerance=.6):
    if len(ps)<3:return ps
    a,b=ps[0],ps[-1];vx,vy=b[0]-a[0],b[1]-a[1];den=vx*vx+vy*vy
    def distance(p):
        t=max(0,min(1,((p[0]-a[0])*vx+(p[1]-a[1])*vy)/den)) if den else 0
        return math.hypot(p[0]-a[0]-t*vx,p[1]-a[1]-t*vy)
    i=max(range(1,len(ps)-1),key=lambda i:distance(ps[i]))
    return simplify(ps[:i+1],tolerance)[:-1]+simplify(ps[i:],tolerance) if distance(ps[i])>tolerance else [a,b]
def path(features):
    out=[]
    for ring in rings(features):
        ps=simplify([project(p) for p in ring])
        if len(ps)<4:continue
        out.append('M'+'L'.join(','.join(map(str,p)) for p in ps)+'Z')
    return ''.join(out)
zones={}
config=(ROOT/'web/live-zones.mjs').read_text()
for code,geo,lon,lat in re.findall(r"^ (\w+):\{.*?geo:'([^']+)'.*?label:\[([\d.]+),([\d.]+)\]",config,re.M):
    zones[code]={'path':path(geometries[geo]),'label':project([float(lon),float(lat)])}
output={'width':width,'height':height,'kmToPixel':scale,'projection':'Lambert conformal conic 54°/67°N','zones':zones}
(ROOT/'web/map-geography.mjs').write_text('// Geographic bidding zones: © EnergieID, MIT. See /map-license.txt and docs/SOURCES.md.\nexport const mapGeography='+json.dumps(output,separators=(',',':'))+';\n')
print(f'Geographic map: {len(zones)} zones, {scale:.3f} px/km, shared conformal projection.')
