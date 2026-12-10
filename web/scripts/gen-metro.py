"""
產生 web/src/metro-tw.ts：台灣的捷運、輕軌路線（2026-12-10 使用者說顯示車站的同時把紅線、藍線這些線路也畫出來）。
來源：OpenStreetMap（ODbL）的路線關係（route=subway、light_rail、monorail）和線的顏色（colour），用 Overpass 抓一次存在
web/scripts/.metro/raw.json（重抓就刪掉那個檔）。overpass-api.de 不能用（回「永久封鎖」），用 maps.mail.ru 的鏡像。
做法：
- 每條線（同一個 ref、顏色）收路線關係裡角色是空的軌道（月台 platform、停用的 inactive 不要）
- OSM 上下行常是兩條平行的軌道：同一條線已經有軌道經過（35 m 內）的軌道不要，只留一條
- 頭尾相接的接成一條，Douglas-Peucker 簡化（4 m），經緯度留五位小數
用法：python3 web/scripts/gen-metro.py
"""
import json, math, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, '.metro', 'raw.json')
OUT = os.path.join(HERE, '..', 'src', 'metro-tw.ts')
MIRROR = 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
QUERY = '[out:json][timeout:240];area["ISO3166-1"="TW"][admin_level=2]->.tw;(relation["route"~"^(subway|light_rail|monorail)$"](area.tw);)->.r;.r out geom;relation(br.r)["route_master"];out tags;'

if not os.path.exists(CACHE):
    os.makedirs(os.path.dirname(CACHE), exist_ok=True)
    subprocess.run(['curl', '-s', '-m', '280', '-A', 'dragon-radar-gen/1.0', '--data-urlencode', f'data={QUERY}', MIRROR, '-o', CACHE], check=True)
data = json.load(open(CACHE))
rels = [e for e in data['elements'] if e['type'] == 'relation']
routes = [e for e in rels if e['tags'].get('type') == 'route']
masters = [e['tags'] for e in rels if e['tags'].get('type') == 'route_master']

# OSM 的顏色有寫成名字的
NAMED = {'orange': '#FFA500', 'green': '#3FA535', 'red': '#FF0000', 'blue': '#0070BD'}
def norm_colour(c):
    if not c:
        return None
    c = c.strip()
    return NAMED.get(c.lower(), c.upper() if c.startswith('#') else None)

def master_colour(t):
    """路線本身沒寫顏色：用同一個 ref（和系統）的 route_master 的顏色"""
    for m in masters:
        if m.get('ref') == t.get('ref') and (m.get('network') == t.get('network') or not t.get('network')):
            c = norm_colour(m.get('colour'))
            if c:
                return c
    return None

# 機場捷運的普通車、直達車走同一條軌道，OSM 寫了三種顏色（藍、淡紫、紫）：整條用 route_master 直達車的紫色（機場捷運的代表色）
OVERRIDE = {('桃園捷運', 'A'): '#714994'}

def line_of(t):
    ref = t.get('ref') or ''
    net = t.get('network') or ''
    c = OVERRIDE.get((net, ref)) or norm_colour(t.get('colour')) or master_colour(t)
    if not c:
        return None
    # 名稱：寫在說明裡用，去掉方向
    name = t.get('name', '')
    return {'key': f'{ref}|{c}', 'ref': ref, 'colour': c, 'name': name}

M_PER_DEG = 111320.0
def xy(lat, lng, lat0):
    return ((lng) * M_PER_DEG * math.cos(math.radians(lat0)), lat * M_PER_DEG)

def densify(pts, step=10.0):
    out = []
    for (a, b) in zip(pts, pts[1:]):
        d = math.dist(a, b)
        n = max(1, int(d // step))
        for i in range(n):
            out.append((a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n))
    out.append(pts[-1])
    return out

CELL = 40.0
def cells_near(p):
    cx, cy = int(p[0] // CELL), int(p[1] // CELL)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            yield (cx + dx, cy + dy)

def near_kept(grid, p, r=35.0):
    for c in cells_near(p):
        for q in grid.get(c, ()):
            if math.dist(p, q) <= r:
                return True
    return False

def dp(pts, tol):
    """Douglas-Peucker：留下來的點的索引"""
    if len(pts) < 3:
        return list(range(len(pts)))
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        a, b = pts[i], pts[j]
        L = math.dist(a, b) or 1e-9
        best, bi = -1.0, -1
        for k in range(i + 1, j):
            p = pts[k]
            d = abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / L
            if d > best:
                best, bi = d, k
        if best > tol:
            keep[bi] = True
            stack.append((i, bi))
            stack.append((bi, j))
    return [i for i, k in enumerate(keep) if k]

LAT0 = 24.0
lines = {}
skipped = []
for r in sorted(routes, key=lambda e: e['id']):
    t = r['tags']
    ln = line_of(t)
    if not ln:
        skipped.append(t.get('name') or str(r['id']))
        continue
    L = lines.setdefault(ln['key'], {**ln, 'ways': [], 'grid': {}, 'seen': set()})
    for m in r.get('members', []):
        if m['type'] != 'way' or m.get('role', '') != '' or 'geometry' not in m:
            continue
        if m['ref'] in L['seen']:
            continue
        L['seen'].add(m['ref'])
        g = [(p['lat'], p['lon']) for p in m['geometry'] if p]
        if len(g) < 2:
            continue
        pts = [xy(a, b, LAT0) for a, b in g]
        samples = densify(pts)
        # 已經有一條軌道經過（上下行的另一條；車站前後、隧道裡兩條軌道常分開 20～30 m）：九成的點都在 35 m 內就不要
        near = sum(1 for p in samples if near_kept(L['grid'], p))
        if near >= 0.9 * len(samples):
            continue
        for p in samples:
            L['grid'].setdefault((int(p[0] // CELL), int(p[1] // CELL)), []).append(p)
        L['ways'].append(g)

def chains(ways):
    """頭尾相接（1 m 內）的接成一條"""
    ways = [list(w) for w in ways]
    out = []
    close = lambda a, b: abs(a[0] - b[0]) < 1e-5 and abs(a[1] - b[1]) < 1e-5
    while ways:
        cur = ways.pop()
        grown = True
        while grown:
            grown = False
            for i, w in enumerate(ways):
                if close(cur[-1], w[0]):
                    cur += w[1:]
                elif close(cur[-1], w[-1]):
                    cur += w[::-1][1:]
                elif close(cur[0], w[-1]):
                    cur = w[:-1] + cur
                elif close(cur[0], w[0]):
                    cur = w[::-1][:-1] + cur
                else:
                    continue
                ways.pop(i)
                grown = True
                break
        out.append(cur)
    return out

result = []
total = 0
for key, L in lines.items():
    paths = []
    for c in chains(L['ways']):
        # 簡化在公尺座標算，輸出原本的經緯度
        sel = [c[i] for i in dp([xy(a, b, LAT0) for a, b in c], 4.0)]
        flat = []
        for a, b in sel:
            flat += [round(a, 5), round(b, 5)]
        total += len(sel)
        paths.append(flat)
    result.append({'ref': L['ref'], 'colour': L['colour'], 'name': L['name'], 'paths': paths})

result.sort(key=lambda l: (l['colour'], l['ref']))
lines_ts = []
for l in result:
    paths = ','.join('[' + ','.join(f'{v:.5f}'.rstrip('0').rstrip('.') for v in p) + ']' for p in l['paths'])
    lines_ts.append(f"  {{ ref: {json.dumps(l['ref'], ensure_ascii=False)}, color: '{l['colour']}', paths: [{paths}] }},")
header = '''/**
 * 台灣的捷運、輕軌路線（2026-12-10 使用者說顯示車站的同時把紅線、藍線這些線路也畫出來）：
 * web/scripts/gen-metro.py 從 OpenStreetMap（ODbL）的路線關係產生，不要手改。
 * 每條線一個顏色（OSM 的 colour），paths 是一段一段的 [緯度, 經度, 緯度, 經度, …]（上下行兩條軌道只留一條、簡化過）
 */
export interface MetroLine {
  /** 線的代號（R、BL、G…；高雄、台北的紅線都是 R） */
  ref: string;
  color: string;
  paths: number[][];
}
export const METRO_LINES: MetroLine[] = [
'''
open(OUT, 'w').write(header + '\n'.join(lines_ts) + '\n];\n')
print(f'{len(result)} 條線、{sum(len(l["paths"]) for l in result)} 段、{total} 點，跳過：{skipped}')
for l in result:
    print(' ', l['ref'], l['colour'], len(l['paths']), sum(len(p) // 2 for p in l['paths']), l['name'][:24])
