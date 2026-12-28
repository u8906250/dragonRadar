#!/usr/bin/env python3
"""
地球 3D 大地圖上的路名寫在哪裡（2026-12-22 使用者說「叫車 選目的地 地圖沒有地標顯示 例如101 很難選地點」）：
從抓好的 OpenStreetMap（scripts/.earth3d/map、daan-xinyi、stage-minquan60、zhongshan，跟 gen-earth3d-city.py 同一份；先跑那支）整理成 src/earth-roads.ts，
範圍是大安區、信義區（2026-12-23）、中山區（12-28，public/earth3d/index.json 的 ring）。
同一條路每 SPAN 公尺寫一次，寫在路的中間（分隔島兩邊分開畫的取兩邊的中間）；彎的路一段一段看方向。
用法：python3 scripts/gen-earth-roads.py
"""
import collections
import glob
import json
import math
import os

HERE = os.path.dirname(os.path.abspath(__file__))
O = (25.0394, 121.5596)
MY = 110574
MX = 111320 * math.cos(math.radians(O[0]))
SPAN = 420
BIG = {'trunk', 'primary', 'secondary', 'tertiary'}
SMALL = {'unclassified', 'residential', 'living_street'}
# 世貿旁邊的一小段，沒有人這樣叫
SKIP = {'信義一號道路'}


def rings():
    d = json.load(open(os.path.join(HERE, '..', 'public', 'earth3d', 'index.json'), encoding='utf-8'))
    out = []
    for s in d['ring'].split('/'):
        v, r, x, y = list(map(int, s.split(','))), [], 0, 0
        for i in range(0, len(v) - 1, 2):
            x, y = x + v[i], y + v[i + 1]
            r.append((x / d['q'], y / d['q']))
        out.append((r, (min(p[0] for p in r), min(p[1] for p in r), max(p[0] for p in r), max(p[1] for p in r))))
    return out


def inside(p, rs, m=14):
    """在這幾個區裡面（邊上的馬路多給 m 公尺）"""
    def one(q):
        for r, b in rs:
            if not (b[0] <= q[0] <= b[2] and b[1] <= q[1] <= b[3]):
                continue
            c, j = False, len(r) - 1
            for i in range(len(r)):
                if (r[i][1] > q[1]) != (r[j][1] > q[1]) and q[0] < r[i][0] + (q[1] - r[i][1]) * (r[j][0] - r[i][0]) / (r[j][1] - r[i][1]):
                    c = not c
                j = i
            if c:
                return True
        return False
    return one(p) or any(one((p[0] + a, p[1] + b)) for a, b in ((m, 0), (-m, 0), (0, m), (0, -m)))


def main():
    RS = rings()
    N, W = {}, {}
    for f in [f for d in ('map', 'daan-xinyi', 'stage-minquan60', 'zhongshan') for f in glob.glob(os.path.join(HERE, '.earth3d', d, '*.json'))]:
        for e in json.load(open(f, encoding='utf-8'))['elements']:
            if e['type'] == 'node':
                N[e['id']] = ((e['lon'] - O[1]) * MX, (e['lat'] - O[0]) * MY)
            elif e['type'] == 'way':
                W[e['id']] = e
    pts, big = collections.defaultdict(list), {}
    for e in W.values():
        t = e.get('tags') or {}
        n, c = t.get('name'), t.get('highway')
        # 地下道、高架不寫（地面上沒有那條路）
        if not n or n in SKIP or '地下道' in n or c not in BIG | SMALL or t.get('tunnel') not in (None, 'no') or t.get('bridge') not in (None, 'no'):
            continue
        q = [N[i] for i in e['nodes'] if i in N]
        # 巷弄就算 OSM 標成比較大的路也照巷弄寫（拉近才寫）
        big[n] = big.get(n, False) or (c in BIG and '巷' not in n)
        for a, b in zip(q, q[1:]):
            d = math.dist(a, b)
            k = max(1, round(d / 5))
            for i in range(k):
                p = (a[0] + (b[0] - a[0]) * (i + 0.5) / k, a[1] + (b[1] - a[1]) * (i + 0.5) / k)
                if inside(p, RS):
                    pts[n].append((p, d / k))
    rows = []

    def axis(ps):
        w = sum(l for _, l in ps)
        mx, my = sum(p[0] * l for p, l in ps) / w, sum(p[1] * l for p, l in ps) / w
        xx = sum((p[0] - mx) ** 2 * l for p, l in ps)
        yy = sum((p[1] - my) ** 2 * l for p, l in ps)
        xy = sum((p[0] - mx) * (p[1] - my) * l for p, l in ps)
        a = 0.5 * math.atan2(2 * xy, xx - yy)
        return (mx, my), (math.cos(a), math.sin(a))

    for n, ps in sorted(pts.items()):
        m, u = axis(ps)
        s = sorted((p[0] - m[0]) * u[0] + (p[1] - m[1]) * u[1] for p, _ in ps)
        lo, hi = s[0], s[-1]
        if hi - lo < (60 if big[n] else 30):
            continue
        k = max(1, round((hi - lo) / SPAN)) if big[n] else 1
        for i in range(k):
            at = lo + (hi - lo) * (i + 0.5) / k
            near = [(p, l) for p, l in ps if abs((p[0] - m[0]) * u[0] + (p[1] - m[1]) * u[1] - at) < 14]
            wide = [(p, l) for p, l in ps if abs((p[0] - m[0]) * u[0] + (p[1] - m[1]) * u[1] - at) < 45]
            if not near:
                continue
            c, _ = axis(near)
            # 分隔島兩邊的點攤開來會影響方向：路夠長才看附近的方向，不然看整條
            _, d = axis(wide) if hi - lo > 200 else (m, u)
            if abs(d[0] * u[0] + d[1] * u[1]) < 0.8:
                d = u
            if inside(c, RS):
                rows.append((not big[n], n, round(c[0]), round(c[1]), round(math.degrees(math.atan2(d[1], d[0]))) % 180))
    rows.sort()
    out = [
        '// 用 scripts/gen-earth-roads.py 產生，不要手改。路名、位置：© OpenStreetMap contributors，ODbL',
        '/** 地球 3D 大地圖上的路名：[路名, 東, 北（公尺）, 路的方向（度，東是 0、北是 90）, 巷弄是 1] */',
        'export const EARTH_ROADS: ReadonlyArray<readonly [string, number, number, number, 0 | 1]> = [',
        *(f"  ['{n}', {x}, {y}, {a}, {1 if sm else 0}]," for sm, n, x, y, a in rows),
        '];',
        '',
    ]
    open(os.path.join(HERE, '..', 'src', 'earth-roads.ts'), 'w', encoding='utf-8').write('\n'.join(out))
    print(len(rows), 'labels')


if __name__ == '__main__':
    main()
