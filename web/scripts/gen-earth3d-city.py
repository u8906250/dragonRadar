#!/usr/bin/env python3
"""
地球 3D 的街道：大安區、信義區（2026-12-23 使用者說「幫我把台北市整個3D街道畫出來」「先做大安區跟信義區」）、中山區（2026-12-28 使用者說）。
產生 web/public/earth3d/index.json（路網、地形、走得到的範圍）和 c/<格>.json（一格 400 公尺：房子、斑馬線、樹、燈…，走近才讀），earth-city3d.ts 畫。

- 詳細資料：OpenStreetMap（© OpenStreetMap contributors，ODbL），官方 API 一塊塊抓好放在 scripts/.earth3d/daan-xinyi/（106 塊，存著不重抓；
  國館到 101 那 16 塊是 gen-earth3d.py 抓的 scripts/.earth3d/map/）。之後做更大的範圍不要再用這個 API 抓，改用整包的檔案
- 中山區：gen-earth3d-tiles.py 從向量圖磚整理成一樣的格式，放在 scripts/.earth3d/zhongshan/（先跑那支）；哪些是估的寫在那支裡
- 規則跟 gen-earth3d.py（國館到 101 那一塊）一樣：房子的高度、外觀、馬路寬、斑馬線、路燈；常數、小函式從那支借
- 區界：taiwan-atlas 的鄉鎮市區界（gen-election.py 用的那份）；走得到的範圍是這幾個區往外 WALK_OUT 公尺（邊上的馬路整條都走得到），
  再往外 VIEW_OUT 公尺的房子、馬路只是看得到
- 地形：汪星那份（woof3d，gen-woof-world.mjs 從 Terrarium 高程磚整理的）。平地一律當 0；比國館高 10 公尺以上、連著真的山的地方才有高度
  （高程磚把大樓也算進去，市區一小塊一小塊的高起來不是真的山）；馬路附近抹平一點
- 公園：草地、遊戲場的軟墊；遊具、涼亭、長椅、健身架照 OSM 標的位置；OSM 沒標樹的公園，樹是估的（5.5 千棵上下）
- 高架橋、捷運高架段：OSM 只寫第幾層，離地多高是估的（LAYER_H）；兩頭接地的地方照坡度慢慢上去
用法：python3 web/scripts/gen-earth3d-city.py
- 小遊戲「滅鼠行動」的一關（2026-12-28）：python3 web/scripts/gen-earth3d-city.py --stage minquan60，只做那個街區一小塊，放在 web/public/earth3d/rat/<關>/；
  鼠洞、垃圾、水管放哪裡是 gen-rat-stage.py 挑的
"""
import base64
import glob
import heapq
import importlib.util
import json
import math
import os
import re
import struct
import collections
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('gen_earth3d', os.path.join(HERE, 'gen-earth3d.py'))
G = importlib.util.module_from_spec(spec)
spec.loader.exec_module(G)
num, area, centroid, in_ring, seg_dist, hash01, enc, en_ = G.num, G.area, G.centroid, G.in_ring, G.seg_dist, G.hash01, G.enc, G.en_
O, MX, MY, Q = G.O, G.MX, G.MY, G.Q

SRC = [os.path.join(HERE, '.earth3d', 'map'), os.path.join(HERE, '.earth3d', 'daan-xinyi'), os.path.join(HERE, '.earth3d', 'stage-minquan60'), os.path.join(HERE, '.earth3d', 'zhongshan')]
TOWNS = os.path.join(HERE, '.election', 'atlas', 'package', 'towns-10t.json')
WOOF = os.path.join(HERE, '..', 'public', 'woof3d')
OUT = os.path.join(HERE, '..', 'public', 'earth3d')
AREA_TS = os.path.join(HERE, '..', 'src', 'earth-area.ts')
DISTRICTS = ('大安區', '信義區', '中山區')
CELL = 400
WALK_OUT = 30
VIEW_OUT = 320
MASK = 10
T_STEP = 20
# 平地多高以內當 0（比國館高幾公尺）、連著多高的才算山
FLAT_M, HILL_M, KNEE_M = 10, 40, 10
LAYER_H = {'road': (6.5, 12.5, 18.5), 'rail': (8.5, 13.5, 19)}
SLOPE = {'road': 0.065, 'rail': 0.05}
OLD = G.AREA
# 滅鼠行動的關卡：中間（鼠患那則市政問題的位置）、往西南東北各走得到多遠（公尺）；
# fill：OSM 還沒畫房子、其實有房子的地方，用公寓補（估的，遊戲裡有註明）：方框（離中間幾公尺）、一棟多寬
STAGES = {'minquan60': {
    'at': (25.0612434, 121.5424023), 'reach': (-48, -66, 68, 104),
    'fill': [((6, -57, 126, -45), 12), ((6, -94, 126, -82), 12), ((6, -78, 126, -66), 12), ((-46, -57, -9, -42), 12), ((-70, -78, -9, -65), 12)],
}}
STAGE = sys.argv[sys.argv.index('--stage') + 1] if '--stage' in sys.argv else None
if STAGE:
    SRC = [os.path.join(HERE, '.earth3d', f'stage-{STAGE}')]
    OUT = os.path.join(OUT, 'rat', STAGE)
    WALK_OUT, VIEW_OUT = 6, 220


def stage_ring():
    (x, y), (x0, y0, x1, y1) = en_(*STAGES[STAGE]['at']), STAGES[STAGE]['reach']
    return [[(x + x0, y + y0), (x + x1, y + y0), (x + x1, y + y1), (x + x0, y + y1)]]


class Grid:
    def __init__(self, s):
        self.s, self.m = s, collections.defaultdict(list)

    def add(self, x0, y0, x1, y1, v):
        s = self.s
        for i in range(math.floor(x0 / s), math.floor(x1 / s) + 1):
            for j in range(math.floor(y0 / s), math.floor(y1 / s) + 1):
                self.m[(i, j)].append(v)

    def at(self, p):
        return self.m.get((math.floor(p[0] / self.s), math.floor(p[1] / self.s)), ())


def box(r):
    return min(p[0] for p in r), min(p[1] for p in r), max(p[0] for p in r), max(p[1] for p in r)


def districts():
    t = json.load(open(TOWNS, encoding='utf-8'))
    tr, arcs = t.get('transform'), []
    for a in t['arcs']:
        x = y = 0
        r = []
        for p in a:
            if tr:
                x, y = x + p[0], y + p[1]
                r.append((x * tr['scale'][0] + tr['translate'][0], y * tr['scale'][1] + tr['translate'][1]))
            else:
                r.append(tuple(p))
        arcs.append(r)
    out = []
    for g in t['objects'][list(t['objects'])[0]]['geometries']:
        s = ' '.join(map(str, g['properties'].values()))
        if '北市' not in s or '新北' in s or not any(d in s for d in DISTRICTS):
            continue
        for poly in [g['arcs']] if g['type'] == 'Polygon' else g['arcs']:
            r = []
            for i in poly[0]:
                a = arcs[i] if i >= 0 else arcs[~i][::-1]
                r += a if not r else a[1:]
            r = [en_(lat, lng) for lng, lat in r]
            if r[0] == r[-1]:
                r = r[:-1]
            out.append(r if area(r) > 0 else r[::-1])
    assert len(out) == len(DISTRICTS), len(out)
    return out


def clip_ring(r, x0, y0, x1, y1):
    """一圈切在一格裡（Sutherland–Hodgman）"""
    for ax, lim, keep_ge in ((0, x0, True), (0, x1, False), (1, y0, True), (1, y1, False)):
        if not r:
            return r
        out = []
        for i in range(len(r)):
            a, b = r[i - 1], r[i]
            ia, ib = (a[ax] >= lim) == keep_ge or a[ax] == lim, (b[ax] >= lim) == keep_ge or b[ax] == lim
            if ia != ib:
                t = (lim - a[ax]) / (b[ax] - a[ax])
                out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
            if ib:
                out.append(b)
        r = out
    return r


def simplify(ring, tol):
    """Douglas–Peucker：少一點的點，離原本的線不超過 tol 公尺"""
    def dp(ps):
        if len(ps) < 3:
            return ps
        d, k = max((seg_dist(p, ps[0], ps[-1]), i) for i, p in enumerate(ps[1:-1], 1))
        return [ps[0], ps[-1]] if d <= tol else dp(ps[:k + 1])[:-1] + dp(ps[k:])
    k = max(range(len(ring)), key=lambda i: math.dist(ring[0], ring[i]))
    return dp(ring[:k + 1])[:-1] + dp(ring[k:] + ring[:1])[:-1]


def main():
    # ---- 範圍
    rings = stage_ring() if STAGE else districts()
    segs_ring = [(a, b) for r in rings for a, b in zip(r, r[1:] + r[:1])]
    dg = Grid(500)
    for a, b in segs_ring:
        dg.add(min(a[0], b[0]) - 500, min(a[1], b[1]) - 500, max(a[0], b[0]) + 500, max(a[1], b[1]) + 500, (a, b))

    def dist_out(p):
        """離兩個區多遠（裡面是 0；500 公尺外是 inf）"""
        if any(in_ring(p, r) for r in rings):
            return 0
        return min((seg_dist(p, a, b) for a, b in dg.at(p)), default=math.inf)

    bx = [box(r) for r in rings]
    X0 = math.floor((min(b[0] for b in bx) - VIEW_OUT) / CELL) * CELL
    Y0 = math.floor((min(b[1] for b in bx) - VIEW_OUT) / CELL) * CELL
    X1 = math.ceil((max(b[2] for b in bx) + VIEW_OUT) / CELL) * CELL
    Y1 = math.ceil((max(b[3] for b in bx) + VIEW_OUT) / CELL) * CELL
    NX, NY = (X1 - X0) // MASK, (Y1 - Y0) // MASK
    # 每 10 公尺一格：離兩個區多遠
    dist_grid = [[dist_out((X0 + (i + 0.5) * MASK, Y0 + (j + 0.5) * MASK)) for i in range(NX)] for j in range(NY)]

    def d_at(p):
        i, j = int((p[0] - X0) // MASK), int((p[1] - Y0) // MASK)
        return dist_grid[j][i] if 0 <= i < NX and 0 <= j < NY else math.inf

    in_view = lambda p: d_at(p) <= VIEW_OUT
    in_walk = lambda p: d_at(p) <= WALK_OUT
    old = lambda p: OLD[0] <= p[0] <= OLD[2] and OLD[1] <= p[1] <= OLD[3]
    bits = bytearray((NX * NY + 7) // 8)
    for j in range(NY):
        for i in range(NX):
            if dist_grid[j][i] <= WALK_OUT:
                k = j * NX + i
                bits[k >> 3] |= 1 << (k & 7)
    print('area', (X0, Y0, X1, Y1), 'walk km2', sum(bin(b).count('1') for b in bits) * MASK * MASK / 1e6)

    # ---- 讀 OSM
    nodes, ways, rels = {}, {}, {}
    for d in SRC:
        fs = glob.glob(os.path.join(d, '*.json'))
        print(os.path.basename(d), len(fs))
        for f in fs:
            for e in json.load(open(f, encoding='utf-8'))['elements']:
                m = {'node': nodes, 'way': ways, 'relation': rels}[e['type']]
                if e['id'] not in m or e.get('version', 0) >= m[e['id']].get('version', 0):
                    m[e['id']] = e
    XY = {i: en_(n['lat'], n['lon']) for i, n in nodes.items()}
    en = XY.__getitem__
    print('nodes', len(nodes), 'ways', len(ways), 'rels', len(rels))
    zs = open(os.path.join(HERE, '..', 'src', 'zhongshan.ts'), encoding='utf8').read()
    park = [en_(a, b) for a, b in json.loads(re.search(r'outline: (\[\[.*?\]\]),', zs).group(1))]
    pb = box(park)
    in_park = lambda p: pb[0] <= p[0] <= pb[2] and pb[1] <= p[1] <= pb[3] and in_ring(p, park)

    def way_pts(w):
        return [en(i) for i in w['nodes'] if i in nodes]

    def closed_ring(w):
        if len(w['nodes']) < 4 or w['nodes'][0] != w['nodes'][-1] or any(i not in nodes for i in w['nodes']):
            return None
        return [en(i) for i in w['nodes'][:-1]]

    def rel_rings(r):
        out = {'outer': [], 'inner': []}
        for role in out:
            segs = [ways[m['ref']]['nodes'] for m in r['members'] if m['type'] == 'way' and m.get('role', 'outer') in ((role,) if role == 'inner' else ('outer', '')) and m['ref'] in ways]
            segs = [s[:] for s in segs if all(i in nodes for i in s)]
            while segs:
                cur = segs.pop()
                while cur[0] != cur[-1]:
                    for k, s in enumerate(segs):
                        if s[0] == cur[-1]:
                            cur += s[1:]
                        elif s[-1] == cur[-1]:
                            cur += s[::-1][1:]
                        elif s[-1] == cur[0]:
                            cur = s + cur[1:]
                        elif s[0] == cur[0]:
                            cur = s[::-1] + cur[1:]
                        else:
                            continue
                        segs.pop(k)
                        break
                    else:
                        break
                if cur[0] == cur[-1] and len(cur) >= 4:
                    out[role].append([en(i) for i in cur[:-1]])
        return out['outer'], out['inner']

    def norm(outer, holes):
        o = outer if area(outer) > 0 else outer[::-1]
        return [o] + [h if area(h) < 0 else h[::-1] for h in holes]

    # ---- 房子
    items = []
    for w in ways.values():
        t = w.get('tags', {})
        if ('building' not in t and 'building:part' not in t) or t.get('building') == 'no' or t.get('location') == 'underground' or (num(t.get('layer')) or 0) < 0:
            continue
        r = closed_ring(w)
        if r and (abs(area(r)) >= 4 or t.get('barrier') == 'guard_rail'):
            items.append({'rings': norm(r, []), 'tags': t, 'id': w['id'], 'part': 'building:part' in t})
    for r in rels.values():
        t = r.get('tags', {})
        if t.get('type') != 'multipolygon' or ('building' not in t and 'building:part' not in t) or t.get('location') == 'underground':
            continue
        outers, inners = rel_rings(r)
        for o in outers:
            holes = [h for h in inners if in_ring(centroid(h), o)]
            if abs(area(o)) >= 4:
                items.append({'rings': norm(o, holes), 'tags': t, 'id': -r['id'], 'part': 'building:part' in t})
    # 滅鼠行動那條巷子：遊戲裡、走路經過看到的房子一樣
    for S in [STAGES[STAGE]] if STAGE else STAGES.values():
        cx, cy = en_(*S['at'])
        for (x0, y0, x1, y1), w in S['fill']:
            n = max(1, round((x1 - x0) / w))
            for k in range(n):
                a, b = cx + x0 + (x1 - x0) * k / n, cx + x0 + (x1 - x0) * (k + 1) / n
                r = [(a, cy + y0), (b, cy + y0), (b, cy + y1), (a, cy + y1)]
                if not any(in_ring(p, it['rings'][0]) for p in r + [centroid(r)] for it in items):
                    items.append({'rings': norm(r, []), 'tags': {'building': 'apartments', 'building:levels': str(4 + int(hash01(a, cy + y0, 7) * 3))}, 'id': -10 ** 12 - len(items), 'part': False})
    for it in items:
        it['c'] = centroid(it['rings'][0])
        it['a'] = area(it['rings'][0]) + sum(area(h) for h in it['rings'][1:])
        it['box'] = box(it['rings'][0])
    items = [it for it in items if in_view(it['c']) and not in_park(it['c'])]
    outl = Grid(100)
    for it in items:
        if not it['part']:
            outl.add(*it['box'], it)
    owner = {}
    for p in items:
        if not p['part']:
            continue
        for b in outl.at(p['c']):
            if in_ring(p['c'], b['rings'][0]):
                owner[p['id']] = b['id']
                b['covered'] = b.get('covered', 0) + p['a']
                break
    # 人行空橋、天橋
    sky = []
    for w in ways.values():
        t = w.get('tags', {})
        if t.get('highway') != 'footway' or t.get('bridge') in (None, 'no') or ((num(t.get('layer')) or 0) < 1 and '空橋' not in t.get('name', '')):
            continue
        pts = way_pts(w)
        if len(pts) >= 2 and any(in_view(p) for p in pts) and not all(in_park(p) for p in pts):
            sky.append((num(t.get('width')) or G.SKY_W, pts))
    skg = Grid(50)
    for _, pts in sky:
        for a, b in zip(pts, pts[1:]):
            skg.add(min(a[0], b[0]) - 8, min(a[1], b[1]) - 8, max(a[0], b[0]) + 8, max(a[1], b[1]) + 8, (a, b))
    sky_roofs, blds = [], []
    stat = collections.Counter()
    for it in items:
        t = it['tags']
        if not it['part'] and it.get('covered', 0) >= 0.5 * it['a']:
            continue
        kind = t.get('building:part') if it['part'] and t.get('building:part') not in (None, 'yes') else t.get('building', 'yes')
        own = owner.get(it['id'], it['id'])
        special = own in (G.CITY_HALL, G.COUNCIL)
        lh = G.SPECIAL_LEVEL_H if special else G.LEVEL_H.get(kind, 3.3)
        h, lv = num(t.get('height')), num(t.get('building:levels'))
        if h is None and lv is not None:
            h = (lv + (num(t.get('roof:levels')) or 0)) * lh
        mh = num(t.get('min_height'))
        if mh is None:
            ml = num(t.get('building:min_level'))
            mh = ml * lh if ml is not None else 0
        if kind == 'construction' and h is None:
            continue
        if kind == 'roof' and mh >= 2.5 and any(seg_dist(it['c'], a, b) < 6 for a, b in skg.at(it['c'])):
            mh, h = G.SKY_ROOF
            sky_roofs.append(it['rings'][0])
        elif kind == 'roof':
            h = h or 4.5
            mh = max(mh, h - 0.6)
        stat['real' if h is not None else 'guess'] += 1
        if h is None:
            a, k = it['a'], hash01(*it['c'])
            h = 3 if a < 30 else (2 + math.floor(k * 3)) * 3.2 if a < 120 else (4 + math.floor(k * 3)) * 3.2
        if math.hypot(it['c'][0] - G.TOWER_101[0], it['c'][1] - G.TOWER_101[1]) < 45 and h > 100:
            continue
        if h <= mh + 0.3:
            continue
        mat = (t.get('building:material') or t.get('building:facade:material') or '').lower()
        col = (t.get('building:colour') or '').lower()
        col = col if re.fullmatch(r'#[0-9a-f]{6}', col) else G.COLOURS.get(col, '')
        if own == G.CITY_HALL:
            style = 'K' if ((lv or 99) <= 5 and it['a'] >= 400) or it['id'] == G.HALL_EAST_PORCH else 'H'
            col = ''
        elif own == G.COUNCIL:
            style = 'D' if it['id'] == G.COUNCIL_DRUM else 'C'
        elif it['id'] == G.MALL_101 or own == G.OUTLINE_101:
            style = 'M'
        elif kind == 'roof':
            style = 'R'
        elif 'glass' in mat:
            style = 'g'
        elif kind in ('residential', 'apartments', 'house', 'dormitory', 'terrace'):
            style = 'r'
        elif h >= 45:
            style = 'g' if hash01(*it['c'], 3) < 0.6 else 'o'
        elif kind in ('commercial', 'office', 'retail', 'hotel', 'government', 'public', 'school', 'university', 'transportation', 'train_station', 'parking', 'hospital', 'college', 'dormitory'):
            style = 'o'
        else:
            style = 'r'
        it['solid'] = mh < 2.2
        blds.append((it['c'], f"{h:.1f},{mh:.1f},{style},{col}:" + '/'.join(enc(r) for r in it['rings'])))
    print('buildings', len(blds), 'from', len(items), dict(stat))
    bg = Grid(40)
    for it in items:
        bg.add(*it['box'], it)

    def in_bld(p, solid=False):
        return any((not solid or it.get('solid')) and it['box'][0] <= p[0] <= it['box'][2] and it['box'][1] <= p[1] <= it['box'][3] and in_ring(p, it['rings'][0]) and not any(in_ring(p, h) for h in it['rings'][1:]) for it in bg.at(p))

    # ---- 馬路
    def skip_way(t):
        return (t.get('tunnel') not in (None, 'no')) or (num(t.get('layer')) or 0) < 0 or t.get('covered') == 'yes' or t.get('area') == 'yes' or t.get('indoor') not in (None, 'no')

    def road_w(cls, two, t):
        lanes = int(num(t.get('lanes')) or 0)
        wd = num(t.get('width'))
        if not wd or not 2 <= wd <= 60:
            wd = lanes * 3.25 + 0.5 if lanes else G.ROAD_W[cls][0 if two else 1]
        return lanes, wd

    roads, up = [], []  # (cls, w, lanes, two, ids)；up：高架 (kind, w, layer, ids, 種類、寬度給短橋用)
    ground = set()
    for w in ways.values():
        t = w.get('tags', {})
        cls = G.ROAD_CLS.get(t.get('highway'))
        ids = [i for i in w['nodes'] if i in nodes]
        rail = t.get('railway') in ('subway', 'light_rail', 'rail')
        if len(ids) < 2 or not (cls or rail):
            continue
        if rail:
            if t.get('bridge') not in (None, 'no') or (num(t.get('layer')) or 0) > 0:
                up.append(('rail', 4.6, max(1, int(num(t.get('layer')) or 1)), ids, None))
            else:
                ground.update(ids)
            continue
        if t.get('highway') in ('construction', 'proposed'):
            continue
        two = t.get('oneway') not in ('yes', '-1', 'true', '1')
        if t.get('oneway') == '-1':
            ids = ids[::-1]
        lanes, wd = road_w(cls, two, t)
        if t.get('bridge') not in (None, 'no') and t.get('tunnel') in (None, 'no'):
            up.append(('road', wd + 1, max(1, int(num(t.get('layer')) or 1)), ids, (cls, wd, lanes, two)))
            continue
        ground.update(ids)
        if skip_way(t):
            continue
        roads.append((cls, wd, lanes, two, ids))
    # 高架的高度：每一層一個高度，接地的那一頭是 0，照坡度慢慢上去
    H, adj = {}, collections.defaultdict(list)
    for kind, wd, lay, ids, _ in up:
        cap = LAYER_H[kind][min(lay, 3) - 1]
        for i in ids:
            H[i] = min(H.get(i, 99), 0 if i in ground else cap)
        for a, b in zip(ids, ids[1:]):
            L = math.dist(en(a), en(b)) * SLOPE[kind]
            adj[a].append((b, L))
            adj[b].append((a, L))
    heap = [(h, i) for i, h in H.items()]
    heapq.heapify(heap)
    while heap:
        h, i = heapq.heappop(heap)
        if h > H[i]:
            continue
        for j, L in adj[i]:
            if h + L < H[j]:
                H[j] = h + L
                heapq.heappush(heap, (H[j], j))
    decks = []
    short = 0
    for kind, wd, lay, ids, rd in up:
        if rd and max(H[i] for i in ids) < 1.6 and ids[0] in ground and ids[-1] in ground:
            roads.append((*rd, ids))  # 水溝上的小橋：跟路一樣平
            short += 1
            continue
        for a, b in zip(ids, ids[1:]):
            if in_view(en(a)) or in_view(en(b)):
                decks.append((kind, wd, a, b))
    use = {}
    for cls, wd, lanes, two, ids in roads:
        for k, i in enumerate(ids):
            u = use.setdefault(i, [0, 0])
            u[0] += 1 if k in (0, len(ids) - 1) else 2
            u[1] = max(u[1], wd / 2)
    junctions = {i: u[1] for i, u in use.items() if u[0] >= 3}
    kept, rg = [], Grid(40)
    for cls, wd, lanes, two, ids in roads:
        pts = [en(i) for i in ids]
        if not any(in_view(p) for p in pts) or all(in_park(p) for p in pts):
            continue
        kept.append((cls, wd, lanes, two, ids, pts))
        for a, b in zip(pts, pts[1:]):
            m = wd / 2 + 3
            rg.add(min(a[0], b[0]) - m, min(a[1], b[1]) - m, max(a[0], b[0]) + m, max(a[1], b[1]) + m, (a, b, wd / 2, cls))

    def on_road(p, m=0):
        return any(seg_dist(p, a, b) < hw + m for a, b, hw, _ in rg.at(p))

    # 穿過房子、開不過去的那幾段（還沒讀到那一格的房子時，自動開找路線用）
    def blocked(a, b, hw, two, mid=False):
        L = math.dist(a, b)
        if L < 0.05:
            return False
        r = ((b[1] - a[1]) / L, -(b[0] - a[0]) / L)
        lane = min(max(hw / 2, 0), hw - min(hw, 1.3)) if two and not mid else 0
        n = max(1, math.ceil(L / 3))
        for sgn in ((1, -1) if lane else (1,)):
            for k in range(n + 1):
                c = (a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)
                for w in (lane - 0.95, lane + 0.95):
                    q = (c[0] + r[0] * w * sgn, c[1] + r[1] * w * sgn)
                    if in_bld(q, True) or in_park(q):
                        return True
        return False

    road_out, nblock, nmid = [], 0, 0
    for cls, wd, lanes, two, ids, pts in kept:
        no = [k for k in range(len(pts) - 1) if blocked(pts[k], pts[k + 1], wd / 2, two)]
        # 房子只壓到路邊（路寬是估的）：車子走路中間過得去
        mid = [k for k in no if two and not blocked(pts[k], pts[k + 1], wd / 2, two, True)]
        no = [k for k in no if k not in mid]
        nblock += len(no)
        nmid += len(mid)
        tail = f",{'.'.join(map(str, no))},{'.'.join(map(str, mid))}".rstrip(',')
        road_out.append(f"{cls},{wd:.1f},{lanes},{1 if two else 0}{tail}:{enc(pts)}")
    junc_out = [f"{en(i)[0]:.1f},{en(i)[1]:.1f},{r + 1.5:.1f}" for i, r in junctions.items() if in_view(en(i))]
    print('roads', len(road_out), 'segs', sum(len(k[5]) - 1 for k in kept), 'blocked', nblock, 'middle', nmid, 'junctions', len(junc_out), 'decks', len(decks), 'short bridges', short)

    # ---- 斑馬線（跟 gen-earth3d.py 一樣）
    crossings, cross_segs, on_cross_way = [], Grid(40), set()

    def add_cross(a, b, sig):
        L = math.dist(a, b)
        if L < 2 or not in_view(a) or in_park(a) or in_park(b):
            return
        crossings.append((a, f"{a[0]:.1f},{a[1]:.1f},{b[0]:.1f},{b[1]:.1f},{5 if L > 25 else 4},{1 if sig else 0}"))
        cross_segs.add(min(a[0], b[0]) - 5, min(a[1], b[1]) - 5, max(a[0], b[0]) + 5, max(a[1], b[1]) + 5, (a, b))

    for w in ways.values():
        t = w.get('tags', {})
        if not (t.get('footway') == 'crossing' or t.get('highway') == 'crossing' or t.get('cycleway') == 'crossing'):
            continue
        if t.get('crossing') in ('unmarked', 'no') or t.get('crossing:markings') == 'no' or skip_way(t):
            continue
        ids = [i for i in w['nodes'] if i in nodes]
        on_cross_way.update(ids)
        sig = t.get('crossing') == 'traffic_signals' or t.get('crossing:signals') == 'yes' or any(nodes[i].get('tags', {}).get('crossing') == 'traffic_signals' for i in ids)
        pts, run = [en(i) for i in ids], []
        for a, b in zip(pts, pts[1:]):
            L = math.dist(a, b)
            for k in range(int(L / 0.5) + 1):
                q = (a[0] + (b[0] - a[0]) * min(1, k * 0.5 / L), a[1] + (b[1] - a[1]) * min(1, k * 0.5 / L)) if L else a
                if on_road(q, 0.2):
                    run.append(q)
                elif run:
                    add_cross(run[0], run[-1], sig)
                    run = []
        if run:
            add_cross(run[0], run[-1], sig)
    road_of = {}
    for cls, wd, lanes, two, ids in roads:
        for k, i in enumerate(ids):
            road_of.setdefault(i, (wd, ids, k))
    for n in nodes.values():
        t = n.get('tags', {})
        if t.get('highway') != 'crossing' or n['id'] in on_cross_way or t.get('crossing') in ('unmarked', 'no') or t.get('crossing:markings') == 'no' or n['id'] not in road_of:
            continue
        wd, ids, k = road_of[n['id']]
        a, b = en(ids[max(0, k - 1)]), en(ids[min(len(ids) - 1, k + 1)])
        d = math.dist(a, b) or 1
        nx, ny = -(b[1] - a[1]) / d, (b[0] - a[0]) / d
        p, half = en(n['id']), wd / 2 + 0.3
        add_cross((p[0] - nx * half, p[1] - ny * half), (p[0] + nx * half, p[1] + ny * half), t.get('crossing') == 'traffic_signals')
    print('crossings', len(crossings))

    # ---- 步道
    paths = []
    for w in ways.values():
        t = w.get('tags', {})
        pw = num(t.get('width')) if t.get('aeroway') in ('runway', 'taxiway') else G.PATHS.get(t.get('highway'))
        if not pw or skip_way(t) or t.get('bridge') not in (None, 'no') or t.get('footway') in ('sidewalk', 'crossing') or t.get('area') == 'yes':
            continue
        pts = way_pts(w)
        if len(pts) >= 2 and any(in_view(p) for p in pts) and not all(in_park(p) for p in pts):
            paths += [(pw, a, b) for a, b in zip(pts, pts[1:]) if math.dist(a, b) > 0.05]
    print('path segs', len(paths))

    # ---- 樹
    trees, tg = [], Grid(5)

    def add_tree(p, t, k):
        if not in_view(p) or in_park(p) or on_road(p, -0.5) or in_bld(p) or any(math.dist(p, q) < 1.5 for q in tg.at(p)):
            return
        r = (num(t.get('diameter_crown')) or 0) / 2 or 2.3 + hash01(*p, k) * 1.2
        h = num(t.get('height')) or 6.5 + hash01(*p, k + 1) * 3.5
        tg.add(p[0] - 1.5, p[1] - 1.5, p[0] + 1.5, p[1] + 1.5, p)
        trees.append((p, f"{p[0]:.1f},{p[1]:.1f},{min(r, 7):.1f},{min(h, 20):.1f}"))

    for n in nodes.values():
        if n.get('tags', {}).get('natural') == 'tree':
            add_tree(en(n['id']), n['tags'], 1)
    for w in ways.values():
        t = w.get('tags', {})
        if t.get('natural') != 'tree_row':
            continue
        pts = way_pts(w)
        for a, b in zip(pts, pts[1:]):
            L = math.dist(a, b)
            for s in range(int(L // 7) + 1):
                f = min(1, (s * 7 + 3.5) / L) if L else 0
                add_tree((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f), t, 5)
    print('trees', len(trees))
    tg4 = Grid(10)
    for p, _ in trees:
        tg4.add(p[0] - 4.5, p[1] - 4.5, p[0] + 4.5, p[1] + 4.5, p)

    # ---- 綠地、水
    def areas(match):
        out = []
        for w in ways.values():
            t = w.get('tags', {})
            r = closed_ring(w)
            if r and match(t) and 'building' not in t:
                out.append((norm(r, []), t))
        for rel in rels.values():
            t = rel.get('tags', {})
            if t.get('type') == 'multipolygon' and match(t) and 'building' not in t:
                outers, inners = rel_rings(rel)
                out += [(norm(o, [h for h in inners if in_ring(centroid(h), o)]), t) for o in outers]
        return [(rs, t, box(rs[0])) for rs, t in out]

    woods = lambda t: t.get('natural') == 'wood' or t.get('landuse') == 'forest'
    green = [(rs, 'w' if woods(t) else 'g', b) for rs, t, b in areas(lambda t: any(t.get(k) in v for k, v in G.GREEN)) if not in_bld(centroid(rs[0]))]
    gg = Grid(100)
    for g in green:
        gg.add(*g[2], g)

    def cover(p):
        """這一點是樹林 w、草地 g 還是沒有"""
        k = ''
        for rs, c, b in gg.at(p):
            if b[0] <= p[0] <= b[2] and b[1] <= p[1] <= b[3] and in_ring(p, rs[0]) and not any(in_ring(p, h) for h in rs[1:]):
                if c == 'w':
                    return 'w'
                k = 'g'
        return k

    # 公園（2026-12-24 使用者說「3D 小公園沒有畫出來」）：裡面沒有另外畫草地的整片當草地；操場、球場；遊戲場鋪軟墊。
    # 遊具、涼亭、長椅、健身架只放 OSM 有標的（樣子、朝哪裡是估的）；樹 OSM 沒標的公園用估的：沿著邊種，避開馬路、步道、房子、遊戲場
    extra = 0
    parks, mats = [], []
    for rs, t, b in areas(lambda t: t.get('leisure') in ('park', 'pitch', 'track', 'playground')):
        c = centroid(rs[0])
        if in_park(c) or not in_view(c):
            continue
        kind = t.get('leisure')
        if kind == 'park' and t.get('name') != '籃球場':
            n = tot = 0
            for i in range(12):
                for j in range(12):
                    p = (b[0] + (b[2] - b[0]) * (i + 0.5) / 12, b[1] + (b[3] - b[1]) * (j + 0.5) / 12)
                    if in_ring(p, rs[0]):
                        tot += 1
                        n += bool(cover(p))
            # 大廣場是鋪面（信義廣場、市民廣場這些），有標草地的照標的
            bare = tot and n / tot <= 0.15 and not (old(c) and '廣場' in t.get('name', '') and area(rs[0]) > 4000)
            parks.append((rs, t, b, bare))
            if not bare:
                continue
            green.append((rs, 'g', b))
        elif kind == 'playground':
            mats.append((rs, b))
        else:
            green.append((rs, 't' if kind == 'track' else 'c', b))
        extra += 1
    water = [(rs, 'a', b) for rs, t, b in areas(lambda t: t.get('natural') == 'water' or t.get('amenity') == 'fountain' or t.get('water') in ('pond', 'basin', 'reflecting_pool')) if not in_park(centroid(rs[0])) and not in_bld(centroid(rs[0]))]
    print('green', len(green), 'extra', extra, 'water', len(water))

    # ---- 路燈
    lamps = [p for p in (en(n['id']) for n in nodes.values() if n.get('tags', {}).get('highway') == 'street_lamp') if in_view(p) and not in_park(p)]
    lg = Grid(20)
    for p in lamps:
        lg.add(p[0] - 10, p[1] - 10, p[0] + 10, p[1] + 10, (p, 10))
    street_lamps = []
    for cls, wd, lanes, two, ids, pts in kept:
        if cls not in ('p', 's', 't', 'm'):
            continue
        big = cls in ('p', 's', 't')
        step, h, arm = (30, 10, 2.0) if big else (25, 7, 1.2)
        sides = ([1, -1] if big else [1]) if two else [-1]
        total = 0
        for a, b in zip(pts, pts[1:]):
            L = math.dist(a, b)
            if L < 0.5:
                continue
            dx, dy = (b[0] - a[0]) / L, (b[1] - a[1]) / L
            nx, ny = -dy, dx
            for side in sides:
                off = (step / 2 if side == -1 and two and big else 0) + step / 2
                s0 = math.ceil((total - off) / step) * step + off - total
                while s0 < L:
                    if s0 >= 0:
                        c = (a[0] + dx * s0, a[1] + dy * s0)
                        q = (c[0] + nx * side * (wd / 2 + 0.7), c[1] + ny * side * (wd / 2 + 0.7))
                        if (in_view(q) and not in_park(q) and not on_road(q, 0.3) and not in_bld(q)
                                and not any(seg_dist(q, u, v) < 4 for u, v in cross_segs.at(q))
                                and not any(math.dist(q, u) < 1.4 for u in tg.at(q)) and not any(math.dist(q, u) < r for u, r in lg.at(q))):
                            lg.add(q[0] - 12, q[1] - 12, q[0] + 12, q[1] + 12, (q, 12))
                            street_lamps.append((q, f"{q[0]:.1f},{q[1]:.1f},{-nx * side:.2f},{-ny * side:.2f},{h},{arm}"))
                    s0 += step
            total += L
    print('lamps', len(lamps), 'street lamps', len(street_lamps))

    # ---- 地形
    W = json.load(open(os.path.join(WOOF, 'index.json')))
    wc = {}
    for k in W['cells']:
        cx, cy = map(int, k.split('_'))
        if X0 - 1000 <= cx * 1000 <= X1 and Y0 - 1000 <= cy * 1000 <= Y1:
            raw = base64.b64decode(json.load(open(os.path.join(WOOF, 'c', k + '.json')))['t'])
            wc[(cx, cy)] = struct.unpack('<%dh' % (len(raw) // 2), raw)
    TX, TY = (X1 - X0) // T_STEP + 1, (Y1 - Y0) // T_STEP + 1

    def dem(i, j):
        x, y = X0 + i * T_STEP, Y0 + j * T_STEP
        cx, cy = math.floor(x / 1000), math.floor(y / 1000)
        v = wc.get((cx, cy))
        v = v[(y - cy * 1000) // T_STEP * W['tN'] + (x - cx * 1000) // T_STEP] if v else W['sea']
        return 0 if v == W['sea'] else v / 10 - W['ref']

    D = [[dem(i, j) for i in range(TX)] for j in range(TY)]
    # 只留連著真的山的；基隆河北邊（圓山大飯店、劍潭山、大直後面）：是樹林、或高過 70 公尺才當起點（大直的大樓也有 40 公尺）
    def north_hill(p, d):
        return p[1] > 3300 and (d > 70 or cover(p) == 'w')

    keep = [[False] * TX for _ in range(TY)]
    st = [(i, j) for j in range(TY) for i in range(TX) if D[j][i] > HILL_M and (X0 + i * T_STEP > 900 and Y0 + j * T_STEP < 1500 or Y0 + j * T_STEP < -1300 or north_hill((X0 + i * T_STEP, Y0 + j * T_STEP), D[j][i]))]
    for i, j in st:
        keep[j][i] = True
    while st:
        i, j = st.pop()
        for a, b in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
            if 0 <= a < TX and 0 <= b < TY and not keep[b][a] and D[b][a] > FLAT_M:
                keep[b][a] = True
                st.append((a, b))

    def knee(d):
        e = d - FLAT_M
        return 0 if e <= 0 else e * e / (2 * KNEE_M) if e < KNEE_M else e - KNEE_M / 2

    T = [[knee(D[j][i]) if keep[j][i] else 0 for i in range(TX)] for j in range(TY)]
    # 馬路、房子附近抹平：高程磚把樹頂、屋頂也算進去，路上會一坑一坑的
    sm = [r[:] for r in T]
    for _ in range(3):
        sm = [[sum(sm[min(TY - 1, max(0, j + b))][min(TX - 1, max(0, i + a))] for a in (-1, 0, 1) for b in (-1, 0, 1)) / 9 for i in range(TX)] for j in range(TY)]
    for j in range(TY):
        for i in range(TX):
            if not T[j][i] and not sm[j][i]:
                continue
            p = (X0 + i * T_STEP, Y0 + j * T_STEP)
            near = min((seg_dist(p, a, b) - hw for a, b, hw, _ in rg.at(p)), default=99)
            k = max(0, min(1, (30 - near) / 25))
            T[j][i] = T[j][i] * (1 - k) + sm[j][i] * k
    hills = sum(1 for r in T for v in r if v > 0.05)
    print('hill km2', round(hills * T_STEP * T_STEP / 1e6, 2), 'max', round(max(map(max, T))))
    for j in range(TY):
        for i in range(TX):
            x, y = X0 + i * T_STEP, Y0 + j * T_STEP
            if G.WALK[0] - 60 <= x <= G.WALK[2] + 60 and G.WALK[1] - 60 <= y <= G.WALK[3] + 60:
                assert T[j][i] < 0.05, ('國館到 101 要是平的', x, y, T[j][i])
    tb = struct.pack('<%dH' % (TX * TY), *(int(round(max(0, v) * 10)) for r in T for v in r))
    # 每一塊 20 公尺的山坡是什麼：w 樹林、g 草地、. 鋪面（房子、馬路旁邊）、空的是平地
    cov = []
    for j in range(TY - 1):
        for i in range(TX - 1):
            if max(T[j][i], T[j][i + 1], T[j + 1][i], T[j + 1][i + 1]) < 0.05:
                cov.append(' ')
                continue
            p = (X0 + (i + 0.5) * T_STEP, Y0 + (j + 0.5) * T_STEP)
            c = cover(p)
            if not c:
                # 房子旁邊、有房子的路邊是鋪面；山裡的路兩邊是樹林
                m = 18 if on_road(p, 3) else 8
                q = [(p[0] + a * m, p[1] + b * m) for a in (-1, 0, 1) for b in (-1, 0, 1)]
                near_b = any(it['box'][0] - m <= p[0] <= it['box'][2] + m and it['box'][1] - m <= p[1] <= it['box'][3] + m for z in q for it in bg.at(z))
                c = '.' if near_b else 'w'
            cov.append(c)
    print('cover', collections.Counter(cov).most_common())

    # ---- 高架、空橋的柱子：大概每 28 公尺一根，中間在馬路上就放兩邊
    deck_out, pillars = [], []
    pg = Grid(20)
    for kind, wd, a, b in decks:
        A, B = en(a), en(b)
        deck_out.append((((A[0] + B[0]) / 2, (A[1] + B[1]) / 2), f"{'t' if kind == 'rail' else 'r'},{wd:.1f},{A[0]:.2f},{A[1]:.2f},{H[a]:.1f},{B[0]:.2f},{B[1]:.2f},{H[b]:.1f}"))
        L = math.dist(A, B)
        n = max(1, round(L / 14))
        for k in range(n):
            f = (k + 0.5) / n
            h = H[a] + (H[b] - H[a]) * f
            c = (A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f)
            if h < 3 or any(math.dist(c, q) < 26 for q in pg.at(c)) or not in_view(c) or in_park(c):
                continue
            nx, ny = -(B[1] - A[1]) / (L or 1), (B[0] - A[0]) / (L or 1)
            for side in (0, 0.42, -0.42):
                q = (c[0] + nx * wd * side, c[1] + ny * wd * side)
                if not on_road(q, 0.8) and not in_bld(q):
                    pillars.append((q, f"{q[0]:.1f},{q[1]:.1f},{h:.1f}"))
                    pg.add(q[0] - 26, q[1] - 26, q[0] + 26, q[1] + 26, q)
                    break
    print('deck segs', len(deck_out), 'pillars', len(pillars))



    # ---- 公園裡的東西
    hill_at = lambda p: T[min(TY - 1, max(0, round((p[1] - Y0) / T_STEP)))][min(TX - 1, max(0, round((p[0] - X0) / T_STEP)))] > 0.05
    inr = lambda p, rs, b: b[0] <= p[0] <= b[2] and b[1] <= p[1] <= b[3] and in_ring(p, rs[0]) and not any(in_ring(p, h) for h in rs[1:])
    edge = lambda p, ring: min(seg_dist(p, u, v) for u, v in zip(ring, ring[1:] + ring[:1]))
    kg, fg, hard = Grid(100), Grid(10), Grid(50)
    for k in parks:
        kg.add(*k[2], k)
    for pw, u, v in paths:
        fg.add(min(u[0], v[0]) - 3, min(u[1], v[1]) - 3, max(u[0], v[0]) + 3, max(u[1], v[1]) + 3, (u, v, pw / 2))
    for rs, k, b in green:
        if k in 'tc':
            hard.add(*b, (rs, b))
    for rs, k, b in water:
        hard.add(*b, (rs, b))
    park_at = lambda p: next((k for k in kg.at(p) if inr(p, k[0], k[2])), None)
    on_path = lambda p, m: any(seg_dist(p, u, v) < w + m for u, v, w in fg.at(p))
    clear = lambda p, m: not on_road(p, m) and not in_bld(p) and not any(in_bld((p[0] + a * m, p[1] + c * m)) for a, c in ((1, 0), (-1, 0), (0, 1), (0, -1)))

    def along(ring):
        """最長的一邊朝哪裡（弧度，從東往北）"""
        u, v = max(zip(ring, ring[1:] + ring[:1]), key=lambda e: math.dist(*e))
        return math.atan2(v[1] - u[1], v[0] - u[0])

    kit, kit_at = [], []

    def put(k, p, ang, w=0, d=0, m=0.0):
        """放一個東西：S 溜滑梯組、L 溜滑梯、W 鞦韆、E 翹翹板、F 健身架、H 涼亭（寬、深）、B 長椅；太靠近房子、馬路、別的東西就不放"""
        need = {'S': 3.4, 'L': 2.6, 'W': 2.9, 'E': 1.8, 'F': 1.6, 'H': max(w, d) / 2 + 0.6, 'B': 0.6}[k]
        if not in_view(p) or in_park(p) or not clear(p, m) or any(math.dist(p, q) < need + e for q, e in kit_at):
            return False
        kit_at.append((p, need))
        kit.append((p, f"{k},{p[0]:.1f},{p[1]:.1f},{ang:.2f}" + (f",{w:.1f},{d:.1f}" if k == 'H' else '')))
        return True

    # 遊具：OSM 標了是什麼的照標的；只標一個點的遊戲場，鋪一塊 5 公尺的軟墊放一組溜滑梯
    PLAY = {'structure': 'S', 'playhouse': 'S', 'climbingframe': 'S', 'slide': 'L', 'swing': 'W', 'basketswing': 'W', 'seesaw': 'E', 'springy': 'E'}
    spots = [(en(n['id']), n['tags']) for n in nodes.values() if 'playground' in n.get('tags', {}) or n.get('tags', {}).get('leisure') == 'playground']
    for w in ways.values():
        if 'playground' in w.get('tags', {}) and closed_ring(w):
            spots.append((centroid(closed_ring(w)), w['tags']))
    for p, t in spots:
        k = park_at(p)
        if not k or t.get('leisure') == 'playground':
            continue
        ang = along(k[0][0])
        if put(PLAY.get(t['playground'], 'S'), p, ang) and not any(inr(p, *q) for q in mats):
            mats.append((lambda o: ([o], box(o)))([(p[0] + 3.6 * math.cos(a * math.pi / 6), p[1] + 3.6 * math.sin(a * math.pi / 6)) for a in range(12)]))
    for p, t in spots:
        k = park_at(p)
        if not k or t.get('leisure') != 'playground' or any(inr(p, *q) for q in mats) or not clear(p, 2):
            continue
        o = [(p[0] + 5 * math.cos(a * math.pi / 6), p[1] + 5 * math.sin(a * math.pi / 6)) for a in range(12)]
        mats.append(([o], box(o)))
    for rs, b in mats:
        # 軟墊上還沒有遊具的：中間一組溜滑梯，夠大的旁邊再放鞦韆、翹翹板
        c = centroid(rs[0])
        green.append((rs, 'p', b))
        hard.add(*b, (rs, b))
        if any(inr(q, rs, b) for q, _ in kit_at) or not inr(c, rs, b):
            continue
        ang = along(rs[0]) if len(rs[0]) != 12 else along((park_at(c) or (rs,))[0][0])
        put('S', c, ang)
        for k, m in (('W', 7.5), ('E', 11.5)):
            for sg in (1, -1):
                q = (c[0] + math.cos(ang) * m * sg, c[1] + math.sin(ang) * m * sg)
                if inr(q, rs, b) and edge(q, rs[0]) > 1.6 and put(k, q, ang + math.pi / 2):
                    break
    # 涼亭（有寫 building 的已經當房子畫了）、健身架、長椅
    for e in list(nodes.values()) + list(ways.values()):
        t = e.get('tags', {})
        if 'building' in t or 'building:part' in t:
            continue
        what = 'H' if t.get('amenity') == 'shelter' and t.get('shelter_type') != 'public_transport' else 'F' if t.get('leisure') == 'fitness_station' else 'B' if t.get('amenity') == 'bench' else ''
        if not what:
            continue
        ring = closed_ring(e) if e['type'] == 'way' else None
        if e['type'] == 'way' and not ring:
            continue
        p = centroid(ring) if ring else en(e['id'])
        k = park_at(p)
        if not k:
            continue
        ang = along(ring or k[0][0])
        w = d = 3.6
        if ring and what == 'H':
            us = [q[0] * math.cos(ang) + q[1] * math.sin(ang) for q in ring]
            vs = [q[1] * math.cos(ang) - q[0] * math.sin(ang) for q in ring]
            w, d = (min(9, max(2.4, max(z) - min(z))) for z in (us, vs))
        if what == 'B' and num(t.get('direction')) is not None:
            ang = -math.radians(num(t['direction']))
        put(what, p, ang, w, d)
    # 樹：OSM 標了夠多的就照標的，不然補到大概每 45 平方公尺一棵（最多 70 棵）
    planted = 0
    for rs, t, b, bare in parks:
        A = area(rs[0])
        name = t.get('name', '')
        if A < 90 or A > 60000 or '平台' in name:
            continue
        have = sum(1 for q, _ in trees if inr(q, rs, b))
        room = min(70, int(A / 45)) - have
        if have > A / 250 or room <= 0 or hill_at(centroid(rs[0])):
            continue
        spots = []
        for i in range(int((b[2] - b[0]) / 5) + 1):
            for j in range(int((b[3] - b[1]) / 5) + 1):
                p = (b[0] + (i + 0.2 + 0.6 * hash01(b[0] + i, b[1] + j, 21)) * 5, b[1] + (j + 0.2 + 0.6 * hash01(b[0] + i, b[1] + j, 22)) * 5)
                if not inr(p, rs, b) or not (bare or cover(p)):
                    continue
                e = edge(p, rs[0])
                if e < 1.2 or not clear(p, 1.8) or on_path(p, 0.8) or any(inr(p, *q) or edge(p, q[0][0]) < 1.5 for q in hard.at(p)) or any(math.dist(p, q) < f + 1 for q, f in kit_at):
                    continue
                spots.append((hash01(*p, 23) + (0 if e < 6 else 0.75), p))
        for _, p in sorted(spots):
            if room > 0 and not any(math.dist(p, q) < 4.5 for q in tg4.at(p)):
                n = len(trees)
                add_tree(p, {'height': str(5.5 + 3 * hash01(*p, 24)), 'diameter_crown': str(4.2 + 2.4 * hash01(*p, 25))}, 1)
                if len(trees) > n:
                    tg4.add(p[0] - 4.5, p[1] - 4.5, p[0] + 4.5, p[1] + 4.5, p)
                    room -= 1
                    planted += 1
    print("parks", len(parks), 'bare', sum(1 for k in parks if k[3]), 'mats', len(mats), 'kit', collections.Counter(z[0] for _, z in kit), 'planted', planted)

    # ---- 一格一格
    cells = collections.defaultdict(lambda: collections.defaultdict(list))
    key = lambda p: (math.floor(p[0] / CELL), math.floor(p[1] / CELL))
    for c, s in blds:
        cells[key(c)]['b'].append(s)
    for a, s in crossings:
        cells[key(a)]['x'].append(s)
    for pw, a, b in paths:
        cells[key(a)]['f'].append(f"{pw}:{enc([a, b])}")
    for p, s in trees:
        cells[key(p)]['t'].append(s)
    for p, s in kit:
        cells[key(p)]['y'].append(s)
    for p in lamps:
        cells[key(p)]['l'].append(f"{p[0]:.1f},{p[1]:.1f}")
    for p, s in street_lamps:
        cells[key(p)]['s'].append(s)
    for c, s in deck_out:
        cells[key(c)]['v'].append(s)
    for p, s in pillars:
        cells[key(p)]['p'].append(s)

    def spread(list_, name):
        for rs, k, b in list_:
            for i in range(math.floor(b[0] / CELL), math.floor(b[2] / CELL) + 1):
                for j in range(math.floor(b[1] / CELL), math.floor(b[3] / CELL) + 1):
                    x0, y0 = i * CELL, j * CELL
                    if not (X0 <= x0 < X1 and Y0 <= y0 < Y1):
                        continue
                    inside = b[0] >= x0 and b[2] <= x0 + CELL and b[1] >= y0 and b[3] <= y0 + CELL
                    cut = rs if inside else [clip_ring(r, x0, y0, x0 + CELL, y0 + CELL) for r in rs]
                    if len(cut[0]) < 3 or abs(area(cut[0])) < 3:
                        continue
                    cut = [cut[0]] + [h for h in cut[1:] if len(h) >= 3 and abs(area(h)) > 1]
                    if in_view(centroid(cut[0])):
                        cells[(i, j)][name].append(f"{k}:" + '/'.join(enc(r) for r in cut))

    # 山上的樹林不用一片片畫（地形那一層就是綠的）：只畫平地上的
    spread([g for g in green], 'g')
    spread(water, 'w')
    for wd, pts in sky:
        pil, posts = [], []
        for a, b in zip(pts, pts[1:]):
            L = math.dist(a, b)
            if L < 0.1:
                continue
            m = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            if not in_view(m):
                continue
            cells[key(m)]['k'].append(f"{wd:.1f},{a[0]:.2f},{a[1]:.2f},{b[0]:.2f},{b[1]:.2f}")
            d = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
            n = (-d[1], d[0])
            for k in range(int(L // 16) + 1):
                q = (a[0] + d[0] * k * 16, a[1] + d[1] * k * 16)
                if in_view(q) and not in_park(q) and not on_road(q, 0.8) and not in_bld(q) and all(math.dist(q, o) > 8 for o in pil):
                    pil.append(q)
            for k in range(int(L // 6)):
                for side in (-1, 1):
                    q = (a[0] + d[0] * (k * 6 + 3) + n[0] * side * (wd / 2 - 0.1), a[1] + d[1] * (k * 6 + 3) + n[1] * side * (wd / 2 - 0.1))
                    if any(in_ring(q, r) for r in sky_roofs if abs(r[0][0] - q[0]) < 200 and abs(r[0][1] - q[1]) < 200):
                        posts.append(q)
        for q in pil:
            cells[key(q)]['kp'].append(f"{q[0]:.1f},{q[1]:.1f}")
        for q in posts:
            cells[key(q)]['ko'].append(f"{q[0]:.1f},{q[1]:.1f}")

    os.makedirs(os.path.join(OUT, 'c'), exist_ok=True)
    for f in glob.glob(os.path.join(OUT, 'c', '*.json')):
        os.remove(f)
    # 山坡也要有一格（樹林）
    for j in range(TY):
        for i in range(TX):
            p = (X0 + i * T_STEP, Y0 + j * T_STEP)
            if T[j][i] > 0.05 and in_view(p):
                cells[key(p)]
    size, biggest = 0, 0
    names = []
    for (i, j), c in sorted(cells.items()):
        if not (X0 <= i * CELL < X1 and Y0 <= j * CELL < Y1):
            continue
        s = json.dumps({k: ';'.join(v) for k, v in c.items()}, ensure_ascii=False, separators=(',', ':'))
        size += len(s)
        biggest = max(biggest, len(s))
        names.append(f'{i}_{j}')
        with open(os.path.join(OUT, 'c', f'{i}_{j}.json'), 'w', encoding='utf-8') as f:
            f.write(s)
    idx = {
        'v': 1, 'q': Q, 'cell': CELL,
        'box': [X0, Y0, X1, Y1],
        # 走得到的範圍：每 mask 公尺一格、一格一個位元（從西南角一列一列往北）
        'mask': MASK, 'walk': base64.b64encode(bytes(bits)).decode(),
        'ring': '/'.join(enc(r) for r in rings),
        'tStep': T_STEP, 'terrain': base64.b64encode(tb).decode(), 'cover': ''.join(cov),
        'r': ';'.join(road_out), 'j': ';'.join(junc_out),
        'cells': names,
    }
    # 地圖上（還沒讀到那一格的時候）也看得到的大片綠地、水
    idx['g'] = ';'.join('/'.join(enc(r) for r in rs) for rs, k, b in green if k in 'gw' and area(rs[0]) > 6000 and in_view(centroid(rs[0])))
    idx['w'] = ';'.join('/'.join(enc(r) for r in rs) for rs, k, b in water if area(rs[0]) > 1500 and in_view(centroid(rs[0])))
    with open(os.path.join(OUT, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump(idx, f, ensure_ascii=False, separators=(',', ':'))
    # 雷達那邊（還沒載入 3D 的時候）也要知道走得到哪裡：簡化的外框（12 公尺內）；關卡不用
    with open(os.devnull if STAGE else AREA_TS, 'w', encoding='utf-8') as f:
        f.write('// 用 scripts/gen-earth3d-city.py 產生，不要手改。區界：taiwan-atlas（內政部鄉鎮市區界）\n')
        f.write("import { inRing, toEN, type Pt } from './woof-land';\n\n")
        f.write('/** 地球的 3D 走得到的範圍：大安區、信義區、中山區的外框（簡化，公尺 [東, 北]，原點是 WOOF_O） */\n')
        f.write('export const EARTH3D_RINGS: ReadonlyArray<Pt[]> = [\n')
        for ring in rings:
            q = simplify(ring, 12)
            f.write('  [' + ', '.join(f'[{round(x)}, {round(y)}]' for x, y in q) + '],\n')
        f.write('];\n/** 在地球 3D 走得到的範圍裡 */\n')
        f.write('export const inEarth3D = (lat: number, lng: number): boolean => {\n  const p = toEN(lat, lng);\n  return EARTH3D_RINGS.some((r) => inRing(p, r));\n};\n')
    import gzip
    raw = open(os.path.join(OUT, 'index.json'), 'rb').read()
    print('cells', len(names), 'KB', size // 1024, 'biggest', biggest // 1024, '| index KB', len(raw) // 1024, 'gz', len(gzip.compress(raw)) // 1024, {k: len(v) // 1024 for k, v in idx.items() if isinstance(v, str)})


if __name__ == '__main__':
    main()
