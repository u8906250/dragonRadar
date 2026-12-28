#!/usr/bin/env python3
"""
地球 3D 的中山區（2026-12-28 使用者說「中山區的3D也幫我畫出來」）：把向量圖磚整理成 gen-earth3d-city.py 讀得懂的樣子（跟 OpenStreetMap API 的 JSON 一樣），
放在 scripts/.earth3d/zhongshan/a.json；再跑 gen-earth3d-city.py 就會一起畫。

- 圖磚：網站本來就在用的 OpenFreeMap（OpenMapTiles 格式，z14，© OpenStreetMap contributors，ODbL），gen-woof-world.mjs 抓過整個台北市、
  存在 scripts/.tiles/，這裡只讀檔案、不連網路。官方 API 抓太多會被擋、整包的檔案不讓程式抓，才用這個
- 已經有詳細資料的地方（大安、信義往外多抓的那一圈、民權東路三段60巷周圍 940 公尺）照舊用詳細的，圖磚只補其他地方，馬路在交界接起來
- 圖磚裡沒有、用估的：
  - 車道數：照大安、信義同一級馬路最常見的，兩邊房子之間放不下就少一線
  - 斑馬線：有畫行人穿越道的照畫的；兩條大路的路口四面都畫
  - 行道樹：大路（primary、secondary）人行道上每 9 公尺一棵
  - 有門牌、還沒畫房子的地方：照門牌的位置補一排公寓（門牌大概在房子前緣往裡 2 公尺）
  - 沒寫幾層的房子：巷子裡 4～5 層、大路邊大一點的 7～12 層
- 過基隆河的橋（高速、快速道路以外：大直橋、中山橋）當成平的，才走得過去；兩邊加欄杆
用法：python3 web/scripts/gen-earth3d-tiles.py，再跑 gen-earth3d-city.py、gen-earth-roads.py
"""
import collections
import glob
import gzip
import importlib.util
import json
import math
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
argv, sys.argv = sys.argv, sys.argv[:1]
spec = importlib.util.spec_from_file_location('city', os.path.join(HERE, 'gen-earth3d-city.py'))
C = importlib.util.module_from_spec(spec)
spec.loader.exec_module(C)
sys.argv = argv
G, Grid, box, in_ring, seg_dist, area, centroid, hash01, num = C.G, C.Grid, C.box, C.in_ring, C.seg_dist, C.area, C.centroid, C.hash01, C.num
O, MX, MY = C.O, C.MX, C.MY
DISTRICT = '中山區'
RAW = ['map', 'daan-xinyi', 'stage-minquan60']
OUT = os.path.join(HERE, '.earth3d', 'zhongshan')
MARGIN = 420
Z = 14
HOTEL = (-3368, 4353)
LEVEL = 3.66  # 圖磚的高度＝幾層 × 3.66（OpenMapTiles）；5 是沒寫


# ---- 讀圖磚（Mapbox Vector Tile）
def varint(b, p):
    v = s = 0
    while True:
        x = b[p]
        p += 1
        v |= (x & 127) << s
        s += 7
        if not x & 128:
            return v, p


def fields(b):
    p, n = 0, len(b)
    while p < n:
        k, p = varint(b, p)
        t = k & 7
        if t == 0:
            v, p = varint(b, p)
        elif t == 2:
            m, p = varint(b, p)
            v = b[p:p + m]
            p += m
        else:
            m = 4 if t == 5 else 8
            v = b[p:p + m]
            p += m
        yield k >> 3, v


def packed(b):
    p, out = 0, []
    while p < len(b):
        v, p = varint(b, p)
        out.append(v)
    return out


zz = lambda n: (n >> 1) ^ -(n & 1)


def value(b):
    for f, v in fields(b):
        return v.decode() if f == 1 else struct.unpack('<f', v)[0] if f == 2 else struct.unpack('<d', v)[0] if f == 3 else zz(v) if f == 6 else bool(v) if f == 7 else v


def decode(buf):
    out = {}
    for f, L in fields(buf):
        if f != 3:
            continue
        name, feats, keys, vals, ext = None, [], [], [], 4096
        for g, v in fields(L):
            if g == 1:
                name = v.decode()
            elif g == 2:
                feats.append(v)
            elif g == 3:
                keys.append(v.decode())
            elif g == 4:
                vals.append(value(v))
            elif g == 5:
                ext = v
        rows = []
        for F in feats:
            tags, kind, parts = {}, 0, []
            for g, v in fields(F):
                if g == 2:
                    q = packed(v)
                    tags = {keys[q[i]]: vals[q[i + 1]] for i in range(0, len(q), 2)}
                elif g == 3:
                    kind = v
                elif g == 4:
                    q, i, x, y = packed(v), 0, 0, 0
                    while i < len(q):
                        c, n = q[i] & 7, q[i] >> 3
                        i += 1
                        if c == 7:
                            continue
                        for _ in range(n):
                            x, y = x + zz(q[i]), y + zz(q[i + 1])
                            i += 2
                            if c == 1:
                                parts.append([])
                            parts[-1].append((x * 4096 / ext, y * 4096 / ext))
            rows.append((tags, kind, parts))
        out[name] = rows
    return out


def clip_line(line):
    """線切在圖磚裡（0～4096）"""
    out, cur = [], []
    for a, b in zip(line, line[1:]):
        t0, t1, ok = 0.0, 1.0, True
        dx, dy = b[0] - a[0], b[1] - a[1]
        for p, q in ((-dx, a[0]), (dx, 4096 - a[0]), (-dy, a[1]), (dy, 4096 - a[1])):
            if p == 0:
                ok = ok and q >= 0
            elif p < 0:
                t0 = max(t0, q / p)
            else:
                t1 = min(t1, q / p)
        if not ok or t0 > t1:
            if len(cur) > 1:
                out.append(cur)
            cur = []
            continue
        pa, pb = (a[0] + dx * t0, a[1] + dy * t0), (a[0] + dx * t1, a[1] + dy * t1)
        if not cur or t0 > 0:
            if len(cur) > 1:
                out.append(cur)
            cur = [pa]
        if pb != cur[-1]:
            cur.append(pb)
        if t1 < 1:
            if len(cur) > 1:
                out.append(cur)
            cur = []
    if len(cur) > 1:
        out.append(cur)
    return out


def polygons(parts):
    """外圈（圖磚座標面積是正的）和它的洞"""
    out = []
    for r in parts:
        r = r[:-1] if len(r) > 1 and r[0] == r[-1] else r
        if len(r) < 3:
            continue
        if area(r) > 0 or not out:
            out.append([r])
        else:
            out[-1].append(r)
    return out


def main():
    C.DISTRICTS = (DISTRICT,)
    ring = C.districts()[0]
    b0 = box(ring)
    rg = Grid(500)
    for a, b in zip(ring, ring[1:] + ring[:1]):
        rg.add(min(a[0], b[0]) - MARGIN, min(a[1], b[1]) - MARGIN, max(a[0], b[0]) + MARGIN, max(a[1], b[1]) + MARGIN, (a, b))
    near_zone = lambda p: in_ring(p, ring) or any(seg_dist(p, a, b) < MARGIN for a, b in rg.at(p))

    # ---- 已經有詳細資料的地方：抓的時候的方框
    cov, RN, RW = [], {}, {}
    for d in RAW:
        for f in glob.glob(os.path.join(HERE, '.earth3d', d, '*.json')):
            j = json.load(open(f, encoding='utf-8'))
            m = j['bounds']
            cov.append((*C.en_(m['minlat'], m['minlon']), *C.en_(m['maxlat'], m['maxlon'])))
            for e in j['elements']:
                if e['type'] == 'node':
                    RN[e['id']] = e
                elif e['type'] == 'way':
                    RW[e['id']] = e
    cov = [c for c in cov if c[2] > b0[0] - MARGIN and c[3] > b0[1] - MARGIN and c[0] < b0[2] + MARGIN and c[1] < b0[3] + MARGIN]
    covered = lambda p, m=0: any(c[0] + m <= p[0] <= c[2] - m and c[1] + m <= p[1] <= c[3] - m for c in cov)
    ren = lambda i: C.en_(RN[i]['lat'], RN[i]['lon'])
    print('district', [round(v) for v in b0], 'km2', round(area(ring) / 1e6, 1), 'raw blocks', len(cov))
    raw_b, raw_r = Grid(50), Grid(50)
    raw_roads = {}
    for w in RW.values():
        t = w.get('tags', {})
        ids = [i for i in w['nodes'] if i in RN]
        if len(ids) < 2:
            continue
        if t.get('tunnel') not in (None, 'no') or (num(t.get('layer')) or 0) < 0:
            continue
        p0 = ren(ids[0])
        if not near_zone(p0) and not near_zone(ren(ids[-1])):
            continue
        if ('building' in t or 'building:part' in t) and w['nodes'][0] == w['nodes'][-1] and len(ids) > 3:
            r = [ren(i) for i in ids[:-1]]
            raw_b.add(*box(r), r)
        elif (t.get('highway') in G.ROAD_CLS or t.get('highway') in G.PATHS or t.get('railway') in ('subway', 'light_rail', 'rail')) and t.get('area') != 'yes':
            pts = [ren(i) for i in ids]
            raw_roads[w['id']] = (t, ids, pts)
            for a, b in zip(pts, pts[1:]):
                raw_r.add(min(a[0], b[0]) - 3, min(a[1], b[1]) - 3, max(a[0], b[0]) + 3, max(a[1], b[1]) + 3, (a, b, 'road' if t.get('highway') in G.ROAD_CLS else 'path' if 'highway' in t else 'rail'))
    raw_bld = lambda p: any(in_ring(p, r) for r in raw_b.at(p))

    # ---- 圖磚
    tx = lambda g: int((g + 180) / 360 * 2 ** Z)
    ty = lambda a: int((1 - math.log(math.tan(math.radians(a)) + 1 / math.cos(math.radians(a))) / math.pi) / 2 * 2 ** Z)
    ll = lambda x, y: (O[0] + y / MY, O[1] + x / MX)
    (a0, g0), (a1, g1) = ll(b0[0] - MARGIN, b0[1] - MARGIN), ll(b0[2] + MARGIN, b0[3] + MARGIN)
    blds, addrs, roads, names, areas_, pois, aero = [], [], [], [], [], [], []
    for x in range(tx(g0), tx(g1) + 1):
        for y in range(ty(a1), ty(a0) + 1):
            raw = open(os.path.join(HERE, '.tiles', f'{Z}-{x}-{y}.pbf'), 'rb').read()
            D = decode(gzip.decompress(raw) if raw[:2] == b'\x1f\x8b' else raw)

            def en(p):
                return C.en_(math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + p[1] / 4096) / 2 ** Z)))), (x + p[0] / 4096) / 2 ** Z * 360 - 180)

            inside = lambda p: 0 <= p[0] < 4096 and 0 <= p[1] < 4096
            for t, k, parts in D.get('building', []):
                if t.get('hide_3d'):
                    continue
                for rs in polygons(parts):
                    o = rs[0]
                    cut = any(p[0] < -60 or p[0] > 4156 or p[1] < -60 or p[1] > 4156 for p in o)
                    if cut:
                        # 跨在兩張圖磚上的大房子：各切一半
                        rs = [C.clip_ring(r, 0, 0, 4096, 4096) for r in rs]
                        rs = [r for r in rs if len(r) >= 3 and abs(area(r)) > 2]
                        if not rs:
                            continue
                    elif not inside(centroid(o)):
                        continue
                    blds.append(([[en(p) for p in r] for r in rs], t))
            for t, k, parts in D.get('housenumber', []):
                addrs += [en(p) for q in parts for p in q if inside(p)]
            for layer, dst in (('transportation', roads), ('transportation_name', names), ('aeroway', aero)):
                for t, k, parts in D.get(layer, []):
                    if k == 2:
                        dst += [([en(p) for p in q], t) for r in parts for q in clip_line(r)]
            for layer in ('landcover', 'landuse', 'water'):
                for t, k, parts in D.get(layer, []):
                    for rs in polygons(parts):
                        rs = [C.clip_ring(r, 0, 0, 4096, 4096) for r in rs]
                        if len(rs[0]) >= 3 and abs(area(rs[0])) > 4:
                            areas_.append((layer, t, [[en(p) for p in r] for r in rs if len(r) >= 3]))
            for t, k, parts in D.get('poi', []):
                pois += [(en(p), t) for q in parts for p in q if inside(p)]
    print('tiles: buildings', len(blds), 'addresses', len(addrs), 'lines', len(roads), 'areas', len(areas_))

    # ---- 輸出的東西
    E, nid, wid = [], [0], [0]
    NODES = {}

    def node(p, tags=None):
        nid[0] -= 1
        lat, lon = ll(*p)
        e = {'type': 'node', 'id': nid[0], 'lat': round(lat, 8), 'lon': round(lon, 8)}
        if tags:
            e['tags'] = tags
        E.append(e)
        NODES[nid[0]] = p
        return nid[0]

    def way(ids, tags):
        wid[0] -= 1
        E.append({'type': 'way', 'id': wid[0], 'nodes': ids, 'tags': tags})
        return wid[0]

    def poly(rs, tags):
        ids = [[node(p) for p in r] for r in rs]
        ids = [r + r[:1] for r in ids]
        if len(rs) == 1:
            way(ids[0], tags)
            return
        ms = [{'type': 'way', 'ref': way(r, {}), 'role': 'inner' if k else 'outer'} for k, r in enumerate(ids)]
        wid[0] -= 1
        E.append({'type': 'relation', 'id': wid[0], 'members': ms, 'tags': {**tags, 'type': 'multipolygon'}})

    # ---- 馬路：先拿掉詳細資料已經有的，再把交會的地方接起來
    def is_dup(p, d, kind):
        """跟詳細資料的同一條路重疊（2 公尺內、方向一樣）"""
        for a, b, k in raw_r.at(p):
            L = math.dist(a, b)
            if k == kind and L > 0.1 and seg_dist(p, a, b) < 2 and abs(((b[0] - a[0]) * d[0] + (b[1] - a[1]) * d[1]) / L) > 0.95:
                return True
        return False

    KIND = {'motorway': 'motorway', 'trunk': 'trunk', 'primary': 'primary', 'secondary': 'secondary', 'tertiary': 'tertiary', 'minor': 'residential', 'service': 'service', 'busway': 'busway'}
    lines = []  # [pts, 高架第幾層（0 是地面）, tags, 頭切掉了, 尾切掉了]
    foot = []
    dropped = 0
    for pts, t in roads:
        c, sub, br = t.get('class'), t.get('subclass'), t.get('brunnel')
        if br == 'tunnel' or br == 'ford' or t.get('indoor') or not any(near_zone(p) for p in pts):
            continue
        lay = int(t.get('layer') or 0)
        if lay < 0:
            continue
        if c == 'path':
            if sub in ('footway', 'path', 'steps', 'pedestrian', 'cycleway'):
                foot.append((pts, sub, max(1, lay) if br == 'bridge' else 0))
            continue
        rail = c in ('rail', 'transit')
        if not rail and c not in KIND:
            continue
        tags = {'railway': 'subway'} if rail else {'highway': KIND[c] + ('_link' if t.get('ramp') and c in ('motorway', 'trunk', 'primary', 'secondary', 'tertiary') else '')}
        if t.get('oneway') in (1, -1, True):
            tags['oneway'] = 'yes'
            if t.get('oneway') == -1:
                pts = pts[::-1]
        if t.get('service'):
            tags['service'] = t['service']
        lev = max(1, lay) if br == 'bridge' else 0
        if lev:
            tags['bridge'], tags['layer'] = 'yes', str(lev)
        # 每 4 公尺看一次是不是已經有了
        dense = [pts[0]]
        for a, b in zip(pts, pts[1:]):
            n = max(1, math.ceil(math.dist(a, b) / 4))
            dense += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(1, n + 1)]
        keep = []
        for a, b in zip(dense, dense[1:]):
            L = math.dist(a, b) or 1
            m = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            keep.append(not covered(m) and not is_dup(m, ((b[0] - a[0]) / L, (b[1] - a[1]) / L), 'rail' if rail else 'road') and near_zone(m))
        orig = set(pts)
        i = 0
        while i < len(keep):
            if not keep[i]:
                dropped += 1
                i += 1
                continue
            j = i
            while j < len(keep) and keep[j]:
                j += 1
            run = dense[i:j + 1]
            run = [p for k, p in enumerate(run) if k in (0, len(run) - 1) or p in orig]
            if sum(math.dist(a, b) for a, b in zip(run, run[1:])) > (6 if i or j < len(keep) else 0.5):
                lines.append([run, lev, tags, i > 0, j < len(keep)])
            i = j
    print('road lines', len(lines), 'pieces already in raw', dropped)
    # 過基隆河的橋（高速、快速道路以外）當平面的路，才走得過去：碰到河的、和它前後連著的那幾段；河上的兩邊加欄杆
    river = [rs for layer, t, rs in areas_ if layer == 'water' and t.get('class') == 'river']
    in_river = lambda p: any(in_ring(p, rs[0]) and not any(in_ring(p, h) for h in rs[1:]) for rs in river)
    span = [l for l in lines if l[1] and l[2].get('highway', '').replace('_link', '') in ('primary', 'secondary', 'tertiary', 'residential')]
    flat = [l for l in span if any(in_river(((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) or in_river(a) for a, b in zip(l[0], l[0][1:]))]
    more = True
    while more:
        more = [l for l in span if not any(l is f for f in flat) and any(math.dist(p, q) < 1 for p in (l[0][0], l[0][-1]) for f in flat for q in (f[0][0], f[0][-1]))]
        flat += more
    for l in flat:
        l[1] = 0
        l[2] = {k: v for k, v in l[2].items() if k not in ('bridge', 'layer')}
        l[2]['flat'] = 'yes'
    print('bridges made flat', len(flat), round(sum(math.dist(a, b) for l in flat for a, b in zip(l[0], l[0][1:]))), 'm')

    # 詳細資料裡伸到方框外面的路也放進來（多了路口就重寫那一條）
    fixed = {}
    for i, (t, ids, pts) in raw_roads.items():
        if t.get('highway') not in G.ROAD_CLS or t.get('tunnel') not in (None, 'no') or (num(t.get('layer')) or 0) < 0:
            continue
        if any(not covered(p, 12) for p in pts) and any(near_zone(p) for p in pts):
            lev = max(1, int(num(t.get('layer')) or 1)) if t.get('bridge') not in (None, 'no') else 0
            fixed[i] = [pts, lev, ids]
    # 每一條線：點的編號
    SNAP = 0.9
    vg = collections.defaultdict(list)  # 0.9 公尺一格：(點, 編號, 高架第幾層, 是不是頭尾)
    cell = lambda p: (math.floor(p[0] / SNAP), math.floor(p[1] / SNAP))

    def find(p, lev, end):
        best = None
        cx, cy = cell(p)
        for i in range(cx - 1, cx + 2):
            for j in range(cy - 1, cy + 2):
                for q, n, l2, e2 in vg.get((i, j), ()):
                    d = math.dist(p, q)
                    if d < SNAP and (l2 == lev or (end and e2)) and (best is None or d < best[0]):
                        best = (d, n)
        return best and best[1]

    POS = {}
    for i, (pts, lev, ids) in fixed.items():
        for k, (p, n) in enumerate(zip(pts, ids)):
            vg[cell(p)].append((p, n, lev, k in (0, len(ids) - 1)))
            POS[n] = p
    # 頭尾先排，再排中間的點
    L_ids = [[None] * len(l[0]) for l in lines]
    snapped = 0
    raw_nodes = [(p, n, lev) for pts, lev, ids in fixed.values() for p, n in zip(pts, ids)]
    ng = Grid(30)
    for p, n, lev in raw_nodes:
        ng.add(p[0] - 14, p[1] - 14, p[0] + 14, p[1] + 14, (p, n, lev))
    for li, (pts, lev, tags, cut0, cut1) in enumerate(lines):
        for k, cut in ((0, cut0), (len(pts) - 1, cut1)):
            if cut and 'railway' not in tags:
                # 從詳細資料那邊切開的：接回那條路最近的點
                q = min(((math.dist(pts[k], p), n) for p, n, l2 in ng.at(pts[k]) if l2 == lev), default=None)
                if q and q[0] < 13:
                    L_ids[li][k] = q[1]
                    pts[k] = POS[q[1]]
                    snapped += 1
    for ends in (True, False):
        for li, (pts, lev, tags, _, _) in enumerate(lines):
            for k, p in enumerate(pts):
                if (k in (0, len(pts) - 1)) != ends or L_ids[li][k] is not None:
                    continue
                n = find(p, lev, ends)
                if n is None:
                    n = node(p)
                    POS[n] = p
                    vg[cell(p)].append((p, n, lev, ends))
                L_ids[li][k] = n
                pts[k] = POS[n]
    # 頭尾碰到別條路的中間、兩條路交叉：加一個路口
    segs = [('t', li, k) for li, l in enumerate(lines) if 'railway' not in l[2] for k in range(len(l[0]) - 1)] + [('f', i, k) for i, f in fixed.items() for k in range(len(f[0]) - 1)]
    get = lambda s: (lines[s[1]][0], lines[s[1]][1]) if s[0] == 't' else (fixed[s[1]][0], fixed[s[1]][1])
    idsof = lambda s: L_ids[s[1]] if s[0] == 't' else fixed[s[1]][2]
    sg = Grid(60)
    for s in segs:
        p, _ = get(s)
        a, b = p[s[2]], p[s[2] + 1]
        sg.add(min(a[0], b[0]) - 1.5, min(a[1], b[1]) - 1.5, max(a[0], b[0]) + 1.5, max(a[1], b[1]) + 1.5, s)
    ins = collections.defaultdict(dict)  # (哪一條) → {第幾段: [(t, 編號)]}

    def insert(s, t, n):
        d = ins[s[:2]].setdefault(s[2], {})
        d[n] = t

    deg_end = collections.Counter(ids[k] for ids, l in zip(L_ids, lines) if l[1] for k in (0, -1))
    tj = cr = 0
    ends = [(li, k) for li, l in enumerate(lines) if 'railway' not in l[2] for k in (0, len(l[0]) - 1)]
    for li, k in ends:
        p, lev, n = lines[li][0][k], lines[li][1], L_ids[li][k]
        if lev and deg_end[n] > 1:
            continue
        for s in set(sg.at(p)):
            q, l2 = get(s)
            if s[:2] == ('t', li) or (l2 != lev and not lev) or n in idsof(s):
                continue
            a, b = q[s[2]], q[s[2] + 1]
            L2 = math.dist(a, b) ** 2
            if not L2:
                continue
            t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L2
            if 0 < t < 1 and seg_dist(p, a, b) < 1.2:
                insert(s, t, n)
                tj += 1
    seen = set()
    for cellk, ss in list(sg.m.items()):
        for ii, s in enumerate(ss):
            for u in ss[ii + 1:]:
                if s[:2] == u[:2] or (s[0] == 'f' and u[0] == 'f') or (s, u) in seen:
                    continue
                seen.add((s, u))
                (p, l1), (q, l2) = get(s), get(u)
                if l1 != l2:
                    continue
                if {idsof(s)[s[2]], idsof(s)[s[2] + 1]} & {idsof(u)[u[2]], idsof(u)[u[2] + 1]}:
                    continue
                a, b, c, d = p[s[2]], p[s[2] + 1], q[u[2]], q[u[2] + 1]
                den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0])
                if abs(den) < 1e-6:
                    continue
                t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den
                v = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den
                if not (0 < t < 1 and 0 < v < 1):
                    continue
                x = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
                n = find(x, l1, False)
                if n is None:
                    n = node(x)
                    POS[n] = x
                    vg[cell(x)].append((x, n, l1, False))
                if n not in idsof(s):
                    insert(s, t, n)
                if n not in idsof(u):
                    insert(u, v, n)
                cr += 1

    def with_ins(key, ids):
        out = []
        for k, n in enumerate(ids):
            out.append(n)
            for m, _ in sorted(ins.get(key, {}).get(k, {}).items(), key=lambda z: z[1]):
                if m != out[-1]:
                    out.append(m)
        return [n for k, n in enumerate(out) if k == 0 or n != out[k - 1]]

    changed = 0
    for i, (pts, lev, ids) in fixed.items():
        new = with_ins(('f', i), ids)
        if new != ids:
            e = dict(RW[i])
            e['nodes'], e['version'] = new, e.get('version', 1) + 1000
            E.append(e)
            changed += 1
    print('snapped to raw', snapped, 'T', tj, 'X', cr, 'raw ways with new junctions', changed)

    # ---- 房子
    keep_b = []
    for rs, t in blds:
        c = centroid(rs[0])
        if not near_zone(c) or covered(c) or raw_bld(c):
            continue
        keep_b.append((rs, t, c, abs(area(rs[0]))))
    bg = Grid(40)
    for rs, t, c, a in keep_b:
        bg.add(*box(rs[0]), rs[0])
    in_b = lambda p: any(in_ring(p, r) for r in bg.at(p)) or raw_bld(p)

    # 車道：照大安、信義同一級最常見的，放不下就少一線
    LANES = {('motorway', 1): 2, ('trunk', 1): 2, ('primary', 1): 3, ('secondary', 1): 3, ('tertiary', 1): 2, ('primary', 0): 4, ('secondary', 0): 4, ('tertiary', 0): 2, ('busway', 1): 1, ('busway', 0): 2}
    line_g = Grid(60)
    for li, (pts, lev, tags, _, _) in enumerate(lines):
        if 'highway' in tags and tags['highway'] != 'service':
            for a, b in zip(pts, pts[1:]):
                line_g.add(min(a[0], b[0]) - 30, min(a[1], b[1]) - 30, max(a[0], b[0]) + 30, max(a[1], b[1]) + 30, (a, b, li, lev))
    ng2 = Grid(60)
    for q, t in names:
        if t.get('name'):
            for a, b in zip(q, q[1:]):
                ng2.add(min(a[0], b[0]) - 3, min(a[1], b[1]) - 3, max(a[0], b[0]) + 3, max(a[1], b[1]) + 3, (a, b, t['name']))
    big_segs = Grid(40)  # 種行道樹、路口用：(a, b, 半寬, 哪一條)
    road_seg = Grid(40)
    out_roads, rails = [], []
    lane_stat = collections.Counter()
    for li, (pts, lev, tags, _, _) in enumerate(lines):
        ids = with_ins(('t', li), L_ids[li])
        if len(ids) < 2:
            continue
        tags = dict(tags)
        P = [POS[n] for n in ids]
        total = sum(math.dist(a, b) for a, b in zip(P, P[1:]))
        if total < 0.5:
            continue
        if 'highway' in tags:
            h = tags['highway']
            # 名字：同一個位置的路名
            votes = collections.Counter()
            mids = []
            for a, b in zip(P, P[1:]):
                L = math.dist(a, b)
                n = max(1, int(L // 15))
                for k in range(n):
                    f = (k + 0.5) / n
                    mids.append(((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f), ((b[0] - a[0]) / (L or 1), (b[1] - a[1]) / (L or 1)), L / n))
            for m, d, L in mids:
                for a, b, nm in ng2.at(m):
                    D = math.dist(a, b)
                    if D and seg_dist(m, a, b) < 1.5 and abs(((b[0] - a[0]) * d[0] + (b[1] - a[1]) * d[1]) / D) > 0.9:
                        votes[nm] += L
                        break
            if votes and votes.most_common(1)[0][1] > total * 0.4:
                tags['name'] = votes.most_common(1)[0][0]
            one = 1 if tags.get('oneway') else 0
            base = h.replace('_link', '')
            lanes = 1 if h.endswith('_link') and base != 'trunk' else LANES.get((base, one))
            if lanes:
                room = []
                for m, d, L in mids:
                    side = []
                    for sg_ in (1, -1):
                        lim = 30
                        for s in range(2, 30):
                            q = (m[0] - d[1] * sg_ * s, m[1] + d[0] * sg_ * s)
                            if in_b(q):
                                lim = s - 2.2  # 人行道
                                break
                        for a, b, l2, v2 in line_g.at(m):
                            D = math.dist(a, b)
                            if l2 == li or v2 != lev or not D or abs(((b[0] - a[0]) * d[0] + (b[1] - a[1]) * d[1]) / D) < 0.95:
                                continue
                            x = (m[0] - a[0]) * (b[1] - a[1]) - (m[1] - a[1]) * (b[0] - a[0])
                            k = ((m[0] - a[0]) * (b[0] - a[0]) + (m[1] - a[1]) * (b[1] - a[1])) / D / D
                            off = seg_dist(m, a, b)
                            left = ((a[0] - m[0]) * -d[1] + (a[1] - m[1]) * d[0]) * sg_ > 0
                            if 0 <= k <= 1 and left and off > 2:
                                lim = min(lim, off * 0.52)
                        side.append(lim)
                    room.append(min(side))
                room.sort()
                half = room[len(room) // 3]
                while lanes > 1 and (lanes * 3.25 + 0.5) / 2 > half and not lev:
                    lanes -= 2 if not one and lanes > 2 else 1
                lane_stat[(h, one, lanes)] += total
                tags['lanes'] = str(lanes)
            cls = G.ROAD_CLS[h]
            w = lanes * 3.25 + 0.5 if lanes else G.ROAD_W[cls][1 if one else 0]
            if not lev:
                for a, b in zip(P, P[1:]):
                    box_ = (min(a[0], b[0]) - 25, min(a[1], b[1]) - 25, max(a[0], b[0]) + 25, max(a[1], b[1]) + 25)
                    road_seg.add(*box_, (a, b, w / 2, li))
                    if base in ('primary', 'secondary', 'tertiary', 'trunk'):
                        big_segs.add(*box_, (a, b, w / 2, li))
                out_roads.append((li, P, ids, w, base, one))
                if tags.pop('flat', None):
                    rails.append((P, w, li))
        way(ids, tags)
    print('lanes', {f'{k[0]}{"1" if k[1] else "2"}/{k[2]}': round(v / 1000, 1) for k, v in sorted(lane_stat.items())})
    for i, (t, ids, pts) in raw_roads.items():
        if t.get('highway') not in G.ROAD_CLS or t.get('bridge') not in (None, 'no'):
            continue
        cls = G.ROAD_CLS[t['highway']]
        ln = int(num(t.get('lanes')) or 0)
        w = num(t.get('width')) or (ln * 3.25 + 0.5 if ln else G.ROAD_W[cls][1 if t.get('oneway') == 'yes' else 0])
        for a, b in zip(pts, pts[1:]):
            road_seg.add(min(a[0], b[0]) - 25, min(a[1], b[1]) - 25, max(a[0], b[0]) + 25, max(a[1], b[1]) + 25, (a, b, w / 2, ('raw', i)))
    road_gap = lambda p: min((seg_dist(p, a, b) - hw for a, b, hw, _ in road_seg.at(p)), default=99)

    # 河上的欄杆：離路邊 0.3 公尺、4 公尺一段，別的路接上來的地方不放
    nrail = 0
    for P, w, li in rails:
        for a, b in zip(P, P[1:]):
            L = math.dist(a, b)
            if L < 0.5:
                continue
            d = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
            n = max(1, round(L / 4))
            for k in range(n):
                for sg_ in (1, -1):
                    at = lambda f, z: (a[0] + (b[0] - a[0]) * f - d[1] * z * sg_, a[1] + (b[1] - a[1]) * f + d[0] * z * sg_)
                    z = w / 2 + 0.3
                    if not in_river(at((k + 0.5) / n, z)) or any(l2 != li and seg_dist(at((k + 0.5) / n, z), u, v) < hw + 0.8 for u, v, hw, l2 in road_seg.at(at((k + 0.5) / n, z))):
                        continue
                    poly([[at(k / n, z), at((k + 1) / n, z), at((k + 1) / n, z + 0.3), at(k / n, z + 0.3)]], {'building': 'roof', 'height': '1.15', 'min_height': '0.55', 'barrier': 'guard_rail'})
                    nrail += 1
    print('rails', nrail)

    # ---- 步道、斑馬線
    ncross = nfoot = 0

    def crossing(a, b, sig):
        ids = [node(a), node(b)]
        way(ids, {'highway': 'footway', 'footway': 'crossing', **({'crossing': 'traffic_signals'} if sig else {})})

    cross_at = Grid(20)
    for pts, sub, lev in foot:
        m0 = pts[len(pts) // 2]
        if lev:
            if not covered(m0) and not is_dup(m0, (1, 0), 'path') and not is_dup(m0, (0, 1), 'path'):
                way([node(p) for p in pts], {'highway': 'footway' if sub in ('steps', 'pedestrian', 'path') else sub, 'bridge': 'yes', 'layer': str(lev)})
            continue
        # 一段一段看：在馬路上的是斑馬線、貼著大路的是人行道（不畫）、其他是步道
        run = []

        def flush():
            nonlocal nfoot
            if len(run) > 1 and sum(math.dist(a, b) for a, b in zip(run, run[1:])) > 5:
                way([node(p) for p in run], {'highway': sub})
                nfoot += 1
            run.clear()

        onr = []
        for a, b in zip(pts, pts[1:]):
            L = math.dist(a, b)
            if L < 0.05:
                continue
            n = max(1, math.ceil(L / 2))
            d = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
            for k in range(n):
                p, q = (a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n), (a[0] + (b[0] - a[0]) * (k + 1) / n, a[1] + (b[1] - a[1]) * (k + 1) / n)
                m = ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
                if covered(m) or not near_zone(m) or is_dup(m, d, 'path'):
                    flush()
                    onr.clear()
                    continue
                gap = road_gap(m)
                if gap < 0:
                    flush()
                    onr.append((p, q))
                    continue
                if len(onr) >= 2:
                    u, v = onr[0][0], onr[-1][1]
                    big = any(seg_dist(((u[0] + v[0]) / 2, (u[1] + v[1]) / 2), s0, s1) < hw for s0, s1, hw, _ in big_segs.at(u))
                    if big and math.dist(u, v) < 45:
                        crossing((u[0] - d[0], u[1] - d[1]), (v[0] + d[0], v[1] + d[1]), True)
                        cross_at.add(min(u[0], v[0]) - 9, min(u[1], v[1]) - 9, max(u[0], v[0]) + 9, max(u[1], v[1]) + 9, (u, v))
                        ncross += 1
                onr.clear()
                side = any(0 < seg_dist(m, s0, s1) - hw < 7 and math.dist(s0, s1) and abs(((s1[0] - s0[0]) * d[0] + (s1[1] - s0[1]) * d[1]) / math.dist(s0, s1)) > 0.93 for s0, s1, hw, _ in big_segs.at(m))
                if side and sub == 'footway':
                    flush()
                    continue
                if not run:
                    run.append(p)
                run.append(q)
        flush()
    # 兩條大路的路口：每一面都畫（已經有的不再畫）
    at_node = collections.defaultdict(list)
    for li, P, ids, w, base, one in out_roads:
        if base in ('primary', 'secondary', 'tertiary'):
            for k, n in enumerate(ids):
                at_node[n].append((li, k))
    byli = {r[0]: r for r in out_roads}
    est = 0
    for n, uses in at_node.items():
        arms = []
        for li, k in uses:
            _, P, ids, w, base, one = byli[li]
            for st in (-1, 1):
                if 0 <= k + st < len(P):
                    # 沿著路走出去
                    pts, d = [P[k]], 0
                    i = k + st
                    while 0 <= i < len(P) and d < 45:
                        d += math.dist(pts[-1], P[i])
                        pts.append(P[i])
                        i += st
                    if d > 1:
                        arms.append((pts, d, w, base, li))
        dirs = [math.atan2(a[0][1][1] - a[0][0][1], a[0][1][0] - a[0][0][0]) for a in arms]
        for (pts, d, w, base, li), ang in zip(arms, dirs):
            # 有沒有別的大路斜斜穿過這裡
            other = [a[2] for a, g2 in zip(arms, dirs) if abs(math.sin(ang - g2)) > 0.5]
            if not other:
                continue
            s, acc = max(other) / 2 + 3.2, 0
            for a, b in zip(pts, pts[1:]):
                L = math.dist(a, b)
                if acc + L >= s and L:
                    f = (s - acc) / L
                    c = (a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f)
                    e = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
                    # 站在別的大路上（分隔島兩邊中間那一小段）、旁邊已經有了：不畫
                    if any(seg_dist(c, u, v) < hw + 1.5 and l2 != li and math.dist(u, v) and abs(((v[0] - u[0]) * e[0] + (v[1] - u[1]) * e[1]) / math.dist(u, v)) < 0.8 for u, v, hw, l2 in big_segs.at(c)):
                        break
                    if any(seg_dist(c, u, v) < 9 for u, v in cross_at.at(c)) or covered(c):
                        break
                    h2 = w / 2 + 0.6
                    u, v = (c[0] - e[1] * h2, c[1] + e[0] * h2), (c[0] + e[1] * h2, c[1] - e[0] * h2)
                    crossing(u, v, True)
                    cross_at.add(min(u[0], v[0]) - 9, min(u[1], v[1]) - 9, max(u[0], v[0]) + 9, max(u[1], v[1]) + 9, (u, v))
                    est += 1
                    break
                acc += L
    print('foot', nfoot, 'crossings', ncross, 'estimated', est)

    # ---- 綠地、水
    GREEN = {'grass': ('landuse', 'grass'), 'garden': ('leisure', 'garden'), 'park': ('leisure', 'park'), 'recreation_ground': ('landuse', 'grass'), 'scrub': ('natural', 'scrub'), 'meadow': ('landuse', 'meadow'),
             'flowerbed': ('landuse', 'flowerbed'), 'shrubbery': ('landuse', 'flowerbed'), 'village_green': ('landuse', 'village_green'), 'grassland': ('natural', 'grassland'), 'heath': ('natural', 'heath'),
             'forest': ('landuse', 'forest'), 'wood': ('natural', 'wood'), 'allotments': ('landuse', 'grass'), 'wetland': ('landuse', 'grass'), 'orchard': ('landuse', 'grass'), 'farmland': ('landuse', 'grass'), 'plant_nursery': ('landuse', 'grass')}
    parks, blocked_area, soft = [], Grid(60), Grid(60)
    stat = collections.Counter()
    pname = [(p, t['name']) for p, t in pois if t.get('subclass') == 'park' and t.get('name')]
    for layer, t, rs in areas_:
        c = centroid(rs[0])
        if not any(near_zone(p) for p in rs[0] + [c]):
            continue
        k = t.get('subclass') or t.get('class')
        big = abs(area(rs[0])) > 60000
        if layer == 'water':
            if k in ('swimming_pool', 'dock'):
                continue
            tag = {'natural': 'water', 'water': k}
        elif layer == 'landuse':
            if k not in ('pitch', 'track', 'playground', 'school', 'military'):
                continue
            if k in ('school', 'military'):
                soft.add(*box(rs[0]), rs[0])
                continue
            tag = {'leisure': k}
        elif k in GREEN:
            tag = dict([GREEN[k]])
        else:
            continue
        if covered(c) and not big:
            continue
        if k == 'park':
            nm = next((n for p, n in pname if in_ring(p, rs[0])), None)
            if nm:
                tag['name'] = nm
        blocked_area.add(*box(rs[0]), rs[0])
        poly(rs, tag)
        stat[k] += 1
    print('areas', dict(stat))
    on_area = lambda p: any(in_ring(p, r) for r in blocked_area.at(p))

    # ---- 房子（接著寫）：用途照店家、學校、旁邊的馬路猜，外觀才不會每一棟都像公寓
    biz = Grid(30)
    for p, t in pois:
        if t.get('class') in ('bank', 'lodging', 'office', 'hospital', 'cinema', 'theatre') or t.get('subclass') in ('department_store', 'mall', 'supermarket'):
            biz.add(p[0], p[1], p[0], p[1], (p, t.get('class')))

    def has_biz(r):
        b = box(r)
        for i in range(math.floor(b[0] / 30), math.floor(b[2] / 30) + 1):
            for j in range(math.floor(b[1] / 30), math.floor(b[3] / 30) + 1):
                for p, c in biz.m.get((i, j), ()):
                    if in_ring(p, r):
                        return True
        return False

    bstat = collections.Counter()
    for rs, t, c, a in keep_b:
        h, mh = t.get('render_height', 5), t.get('render_min_height', 0)
        lv = round(h / LEVEL)
        real = not (h == 5 or (h > 0 and abs(math.ceil(lv * LEVEL) - h) > 1))
        gap = min(road_gap(p) for p in rs[0])
        big = any(seg_dist(p, u, v) - hw < 14 for p in rs[0] for u, v, hw, l2 in big_segs.at(p))
        school = any(in_ring(c, r) for r in soft.at(c))
        k = hash01(math.floor(c[0] / 26), math.floor(c[1] / 26), 5)  # 一排房子差不多高
        tags = {'building': 'school' if school else 'commercial' if a > 250 and (has_biz(rs[0]) or (big and hash01(*c, 9) < 0.55)) else 'apartments'}
        if h == 5:
            lv = (1 if a < 30 else 3 if school else 2 + int(k * 3) if a < 55 else 4 + int(k * 2) if a < 160 or not big else 5 + int(k * 3) if a < 320 else 7 + int(k * 6)) if gap < 60 else 1 + int(k * 2)
            if a > 2500:
                lv = min(lv, 4)
            tags['building:levels'] = str(lv)
            bstat['guess'] += 1
        elif real:
            tags['building:levels'] = str(max(1, lv))
            if mh:
                tags['building:min_level'] = str(round(mh / LEVEL))
            bstat['levels'] += 1
        else:
            tags['height'] = str(h)
            if mh:
                tags['min_height'] = str(mh)
            bstat['height'] += 1
        if isinstance(t.get('colour'), str):
            tags['building:colour'] = t['colour']
        if a > 800 and in_ring(HOTEL, rs[0]):
            # 圓山大飯店：紅色的（不然照高度會變成玻璃帷幕）
            tags.update({'building': 'apartments', 'building:colour': '#a8453a'})
            bstat['grand hotel'] += 1
        poly(rs, tags)
    print('buildings', len(keep_b), dict(bstat))

    # ---- 有門牌、沒有房子的地方：照門牌補一排公寓
    fill_g = Grid(40)
    in_fill = lambda p: any(in_ring(p, r) for r in fill_g.at(p))
    lone = []
    seen_a = set()
    # 滅鼠行動那條巷子兩邊照關卡補的（gen-earth3d-city.py 的 STAGES）
    stages = [C.en_(*s['at']) for s in C.STAGES.values()]
    for w in RW.values():
        t = w.get('tags', {})
        if t.get('natural') == 'water' or t.get('leisure') in ('park', 'pitch', 'garden', 'playground', 'track') or t.get('landuse') in ('grass', 'flowerbed') or t.get('amenity') == 'school':
            r = [ren(i) for i in w['nodes'][:-1] if i in RN]
            if len(r) > 2 and w['nodes'][0] == w['nodes'][-1] and near_zone(r[0]):
                blocked_area.add(*box(r), r)
    for p in addrs:
        key = (round(p[0] / 1.5), round(p[1] / 1.5))
        if key in seen_a or not near_zone(p) or (covered(p, -6) and not in_ring(p, ring)) or any(math.dist(p, s) < 140 for s in stages):
            continue
        seen_a.add(key)
        if in_b(p) or any(in_b((p[0] + a * 5, p[1] + b * 5)) for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1))) or on_area(p):
            continue
        best = min(((seg_dist(p, a, b), li, a, b, hw) for a, b, hw, li in road_seg.at(p)), key=lambda z: z[0], default=None)
        if best and best[4] + 0.5 < best[0] < 26:
            _, li, a, b, hw = best
            L = math.dist(a, b)
            d = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
            side = 1 if (p[0] - a[0]) * -d[1] + (p[1] - a[1]) * d[0] > 0 else -1
            ang = round((math.degrees(math.atan2(d[1], d[0])) % 180) / 6)
            lone.append((li, side, ang, p, d, best[0], hw))
    rows = collections.defaultdict(list)
    for li, side, ang, p, d, dist, hw in lone:
        rows[(li, side, ang % 30)].append((p[0] * d[0] + p[1] * d[1], p, d, dist, hw))
    nfill = 0
    for (li, side, _), v in sorted(rows.items(), key=lambda z: (str(z[0][0]), z[0][1], z[0][2])):
        v.sort()
        groups, cur = [], [v[0]]
        for q in v[1:]:
            if q[0] - cur[-1][0] <= 13 and abs(q[3] - cur[-1][3]) < 5:
                cur.append(q)
            else:
                groups.append(cur)
                cur = [q]
        groups.append(cur)
        for g_ in groups:
            d, hw = g_[0][2], g_[0][4]
            nrm = (-d[1] * side, d[0] * side)
            s0, s1 = g_[0][0] - 3.5, g_[-1][0] + 3.5
            front = max(hw + 1.2, sorted(q[3] for q in g_)[len(g_) // 4] - 2.1)
            p0, d0 = g_[0][1], g_[0][3]
            base = (p0[0] - nrm[0] * d0, p0[1] - nrm[1] * d0)  # 路中間
            t0 = base[0] * d[0] + base[1] * d[1]
            n = max(1, round((s1 - s0) / 10.5))
            for k in range(n):
                u0, u1 = s0 + (s1 - s0) * k / n - t0, s0 + (s1 - s0) * (k + 1) / n - t0
                at = lambda u, z: (base[0] + d[0] * u + nrm[0] * z, base[1] + d[1] * u + nrm[1] * z)
                # 往裡面多深放得下
                depth = 0
                for z in (4, 6, 8, 10, 12):
                    line = [at(u0 + (u1 - u0) * f, front + z) for f in (0.04, 0.3, 0.7, 0.96)] + [at(u0 + (u1 - u0) * f, front + z - 1) for f in (0.04, 0.5, 0.96)] + ([at(u0 + (u1 - u0) * f, front + 0.2) for f in (0.04, 0.5, 0.96)] if z == 4 else [])
                    if any(in_b(p) or in_fill(p) or on_area(p) or road_gap(p) < 0.6 for p in line):
                        break
                    depth = z
                if depth < 6:
                    continue
                r = [at(u0 + 0.02, front), at(u1 - 0.02, front), at(u1 - 0.02, front + depth), at(u0 + 0.02, front + depth)]
                fill_g.add(*box(r), r)
                m = centroid(r)
                k2 = hash01(math.floor(m[0] / 26), math.floor(m[1] / 26), 5)
                poly([r], {'building': 'apartments', 'building:levels': str(4 + int(k2 * 2))})
                nfill += 1
    print('addresses without building', len(lone), 'rows', len(rows), 'filled', nfill)

    # ---- 行道樹：大路的人行道上每 9 公尺一棵
    ntree = 0
    tg = Grid(8)
    for li, P, ids, w, base, one in out_roads:
        if base not in ('primary', 'secondary'):
            continue
        tot = 0
        for a, b in zip(P, P[1:]):
            L = math.dist(a, b)
            if L < 0.1:
                continue
            d = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
            s = 9 - tot % 9
            while s < L:
                for sg_ in (1, -1):
                    z = w / 2 + 1.4
                    p = (a[0] + d[0] * s - d[1] * z * sg_, a[1] + d[1] * s + d[0] * z * sg_)
                    if road_gap(p) > 1 and not covered(p) and not in_b(p) and not in_fill(p) and not in_b((p[0] - d[1] * 1.6 * sg_, p[1] + d[0] * 1.6 * sg_)) \
                            and not any(seg_dist(p, u, v) < 4 for u, v in cross_at.at(p)) and not any(math.dist(p, q) < 6 for q in tg.at(p)) and near_zone(p) and not any(in_ring(p, r) for r in water_rings(areas_, p)):
                        tg.add(p[0] - 6, p[1] - 6, p[0] + 6, p[1] + 6, p)
                        node(p, {'natural': 'tree'})
                        ntree += 1
                s += 9
            tot += L
    # ---- 公園的涼亭、遊戲場；機場的跑道、滑行道（只是看得到）
    for p, t in pois:
        if covered(p) or not near_zone(p):
            continue
        if t.get('subclass') == 'shelter':
            node(p, {'amenity': 'shelter'})
        elif t.get('subclass') == 'playground':
            node(p, {'leisure': 'playground'})
    na = 0
    for pts, t in aero:
        if t.get('class') in ('runway', 'taxiway') and any(near_zone(p) for p in pts):
            way([node(p) for p in pts], {'aeroway': t['class'], 'width': '45' if t['class'] == 'runway' else '18'})
            na += 1
    print('street trees', ntree, 'aeroway', na)
    os.makedirs(OUT, exist_ok=True)
    f = os.path.join(OUT, 'a.json')
    # 沒用到的點不寫
    used = {n for e in E if e['type'] == 'way' for n in e['nodes']}
    E = [e for e in E if e['type'] != 'node' or e['id'] in used or e.get('tags')]
    json.dump({'elements': E}, open(f, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('wrote', f, len(E), 'elements', os.path.getsize(f) // 1024, 'KB')


_water = {}


def water_rings(areas_, p):
    """這附近的水（行道樹不要種在河上）"""
    if not _water:
        g = Grid(200)
        for layer, t, rs in areas_:
            if layer == 'water':
                g.add(*box(rs[0]), rs[0])
        _water['g'] = g
    return _water['g'].at(p)


if __name__ == '__main__':
    main()
