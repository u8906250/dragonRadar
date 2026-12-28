#!/usr/bin/env python3
"""
小遊戲「滅鼠行動」（2026-12-28 使用者說「幫我想一個解決台北鼠患的遊戲」）一關裡的東西放哪裡：web/src/rat-stages/<關>.json（伺服器檢查成績也讀）。
街道、房子是真的（gen-earth3d-city.py --stage 從 OpenStreetMap 做的那一小塊）；鼠洞、垃圾、牆上的水管是這支挑的，**不是真的鼠洞**：
- 都在走得到的巷子裡、貼著牆，離地圖上寫了名字的店、診所、銀行 SHOP_M 公尺以上（不要看起來像在說哪一家）
- 候選的位置先排好，每一場照伺服器給的種子從裡面挑（web/src/rat-sim.ts）
用法：python3 web/scripts/gen-rat-stage.py minquan60 [預覽圖.png]
"""
import base64
import json
import glob
import math
import os
import sys
import collections

HERE = os.path.dirname(os.path.abspath(__file__))
STAGE = sys.argv[1]
BASE = os.path.join(HERE, '..', 'public', 'earth3d', 'rat', STAGE)
O = (25.0394, 121.5596)
MY = 110574
MX = 111320 * math.cos(math.radians(O[0]))
# 關卡的中間、走得到的方框（西南東北，跟 gen-earth3d-city.py 的 STAGES 一樣）、一開始站哪（離中間）、面向哪（度，北是 0、順時針）
STAGES = {'minquan60': {'at': (25.0612434, 121.5424023), 'box': (-48, -66, 68, 104), 'start': (3, 90), 'yaw': 180}}
SHOP_M = 9
BODY = 0.3


def en(lat, lng):
    return ((lng - O[1]) * MX, (lat - O[0]) * MY)


def dec(s, q):
    v = [int(x) for x in s.split(',')]
    out, x, y = [], 0, 0
    for i in range(0, len(v), 2):
        x, y = x + v[i], y + v[i + 1]
        out.append((x / q, y / q))
    return out


def in_ring(p, r):
    c = False
    for a, b in zip(r, r[-1:] + r[:-1]):
        if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]:
            c = not c
    return c


def seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = dx * dx + dy * dy
    t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) if L else 0
    return math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1])


def main():
    S = STAGES[STAGE]
    I = json.load(open(os.path.join(BASE, 'index.json')))
    q = I['q']
    cx, cy = en(*S['at'])
    X0, Y0, X1, Y1 = cx + S['box'][0], cy + S['box'][1], cx + S['box'][2], cy + S['box'][3]
    blds, trees = [], []
    for f in glob.glob(os.path.join(BASE, 'c', '*.json')):
        c = json.load(open(f))
        for s in filter(None, c.get('b', '').split(';')):
            head, body = s.split(':')
            h, mh = map(float, head.split(',')[:2])
            rings = [dec(r, q) for r in body.split('/')]
            xs, ys = [p[0] for p in rings[0]], [p[1] for p in rings[0]]
            if max(xs) < X0 - 5 or min(xs) > X1 + 5 or max(ys) < Y0 - 5 or min(ys) > Y1 + 5:
                continue
            blds.append({'h': h, 'mh': mh, 'r': rings, 'box': (min(xs), min(ys), max(xs), max(ys))})
        for s in filter(None, c.get('t', '').split(';')):
            x, y = map(float, s.split(',')[:2])
            trees.append((x, y))
    roads = []
    for s in I['r'].split(';'):
        head, body = s.split(':')
        cls, w = head.split(',')[:2]
        pts = dec(body, q)
        roads += [(a, b, float(w)) for a, b in zip(pts, pts[1:])]
    shops = []
    for f in glob.glob(os.path.join(HERE, '.earth3d', f'stage-{STAGE}', '*.json')):
        E = json.load(open(f))['elements']
        N = {e['id']: e for e in E if e['type'] == 'node'}
        for e in E:
            t = e.get('tags', {})
            if t.get('name') and any(k in t for k in ('shop', 'amenity', 'office', 'healthcare', 'tourism', 'craft', 'leisure')):
                n = e if e['type'] == 'node' else N.get(e.get('nodes', [0])[0])
                if n:
                    shops.append(en(n['lat'], n['lon']))

    def in_b(p, m=0.0, low=2.2):
        for b in blds:
            if b['mh'] >= low:
                continue
            x0, y0, x1, y1 = b['box']
            if x0 - m <= p[0] <= x1 + m and y0 - m <= p[1] <= y1 + m:
                if in_ring(p, b['r'][0]) and not any(in_ring(p, h) for h in b['r'][1:]):
                    return True
                if m and any(seg_dist(p, a, c) < m for r in b['r'] for a, c in zip(r, r[1:] + r[:1])):
                    return True
        return False

    # 走得到的地方：1 公尺一格，從起點淹過去
    W, H = int(X1 - X0), int(Y1 - Y0)
    free = [[not in_b((X0 + i + 0.5, Y0 + j + 0.5), BODY) and not any(math.dist((X0 + i + 0.5, Y0 + j + 0.5), t) < 0.6 for t in trees) for i in range(W)] for j in range(H)]
    si, sj = int(cx + S['start'][0] - X0), int(cy + S['start'][1] - Y0)
    assert free[sj][si], '起點在房子裡'
    seen = {(si, sj)}
    dq = collections.deque(seen)
    while dq:
        i, j = dq.popleft()
        for a, b in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
            if 0 <= a < W and 0 <= b < H and free[b][a] and (a, b) not in seen:
                seen.add((a, b))
                dq.append((a, b))
    ok = lambda p: (math.floor(p[0] - X0), math.floor(p[1] - Y0)) in seen
    road_d = lambda p: min((seg_dist(p, a, b) - w / 2 for a, b, w in roads), default=99)
    print('walkable', len(seen), 'of', W * H, 'buildings', len(blds), 'shops', len(shops))

    # 牆：每一邊往外的法線；離馬路 7 公尺內（巷子邊）的才用
    walls = []
    for b in blds:
        if b['mh'] > 0.5 or b['h'] < 5:
            continue
        r = b['r'][0]
        for a, c in zip(r, r[1:] + r[:1]):
            L = math.dist(a, c)
            if L < 1.6:
                continue
            d = ((c[0] - a[0]) / L, (c[1] - a[1]) / L)
            n = (d[1], -d[0])  # 外圈逆時針，外面在右手邊
            walls.append((a, c, L, d, n, b['h']))

    def spot(a, d, n, s, off):
        return (a[0] + d[0] * s + n[0] * off, a[1] + d[1] * s + n[1] * off)

    cand = []
    for a, c, L, d, n, h in walls:
        k = max(1, int(L // 1.5))
        for i in range(k):
            s = (i + 0.5) * L / k
            if s < 0.7 or L - s < 0.7:
                continue
            w = spot(a, d, n, s, 0)
            if not (X0 + 4 < w[0] < X1 - 4 and Y0 + 4 < w[1] < Y1 - 4):
                continue
            # 前面 0.6～2 公尺站得到人，離巷子不遠
            if not all(ok(spot(a, d, n, s, o)) for o in (0.7, 1.3, 2.0)) or in_b(spot(a, d, n, s, 0.25)) or road_d(w) > 6 or road_d(w) < 0.2:
                continue
            if any(math.dist(w, t) < SHOP_M for t in shops):
                continue
            cand.append((w, n, h))
    print('wall spots', len(cand))

    def pick(n, gap, avoid, key):
        """離得最遠的先挑（分散），離 avoid 裡的 gap 公尺以上"""
        out = []
        pool = sorted(cand, key=key)
        while pool and len(out) < n:
            best = max(pool, key=lambda c: min([math.dist(c[0], o[0]) for o in out] + [40]) + min([math.dist(c[0], o[0]) for o in avoid] + [15]) * 0.5)
            if out and min(math.dist(best[0], o[0]) for o in out) < gap:
                break
            if not avoid or min(math.dist(best[0], o[0]) for o in avoid) >= 4:
                out.append(best)
            pool.remove(best)
        return out

    start = (cx + S['start'][0], cy + S['start'][1])
    holes = pick(16, 11, [], lambda c: math.dist(c[0], start))
    trash = pick(16, 9, holes, lambda c: -math.dist(c[0], start))
    # 水管：牆夠長（10 公尺以上）、夠高，沿著牆 3.4 公尺高橫著走一段，兩頭往下接到地上
    pipes = []
    for a, c, L, d, n, h in sorted(walls, key=lambda w: -w[2]):
        if L < 9 or h < 7:
            continue
        s0, s1 = 0.8, min(L - 0.8, 0.8 + 18)
        ps = [spot(a, d, n, s0 + (s1 - s0) * k / 8, 0) for k in range(9)]
        fr = [spot(a, d, n, s0 + (s1 - s0) * k / 8, 1.4) for k in range(9)]
        if not all(ok(p) for p in fr) or any(road_d(p) > 6 for p in ps) or not all(X0 + 2 < p[0] < X1 - 2 and Y0 + 2 < p[1] < Y1 - 2 for p in ps):
            continue
        if any(math.dist(ps[4], o['m']) < 12 for o in pipes) or any(min(math.dist(ps[0], t), math.dist(ps[8], t)) < SHOP_M - 3 for t in shops):
            continue
        pipes.append({'a': ps[0], 'b': ps[8], 'n': n, 'm': ps[4]})
        if len(pipes) >= 8:
            break
    print('holes', len(holes), 'trash', len(trash), 'pipes', len(pipes))
    r2 = lambda p: [round(p[0], 2), round(p[1], 2)]
    # 走得到的範圍邊上：有路的地方放圍欄（一段一段）
    fence = []
    for name, cells, line in (
        ('w', [(0, j) for j in range(H)], lambda a, b: ((X0, Y0 + a), (X0, Y0 + b))),
        ('e', [(W - 1, j) for j in range(H)], lambda a, b: ((X1, Y0 + a), (X1, Y0 + b))),
        ('s', [(i, 0) for i in range(W)], lambda a, b: ((X0 + a, Y0), (X0 + b, Y0))),
        ('n', [(i, H - 1) for i in range(W)], lambda a, b: ((X0 + a, Y1), (X0 + b, Y1))),
    ):
        run = None
        for k, c in enumerate(cells + [None]):
            if c in seen:
                run = k if run is None else run
            elif run is not None:
                if k - run >= 1:
                    fence.append([v for p in line(run, k) for v in r2(p)])
                run = None
    print('fence', len(fence), round(sum(math.dist(f[:2], f[2:]) for f in fence)))
    # 走得到的格子（1 公尺一格、一格一個位元，從西南角一列一列往北）：老鼠照這個找路
    bits = bytearray((W * H + 7) // 8)
    for i, j in seen:
        k = j * W + i
        bits[k >> 3] |= 1 << (k & 7)
    out = {
        'v': 1,
        'c': r2((cx, cy)),
        'box': [round(v, 2) for v in (X0, Y0, X1, Y1)],
        'start': [*r2(start), S['yaw']],
        'fence': fence,
        'size': [W, H],
        'walk': base64.b64encode(bytes(bits)).decode(),
        'holes': [[*r2(w), round(n[0], 3), round(n[1], 3)] for w, n, _ in holes],
        'trash': [[*r2((w[0] + n[0] * 0.75, w[1] + n[1] * 0.75)), round(n[0], 3), round(n[1], 3)] for w, n, _ in trash],
        'pipes': [[*r2(p['a']), *r2(p['b']), round(p['n'][0], 3), round(p['n'][1], 3)] for p in pipes],
    }
    json.dump(out, open(os.path.join(HERE, '..', 'src', 'rat-stages', f'{STAGE}.json'), 'w'), separators=(',', ':'))
    if len(sys.argv) > 2:
        from PIL import Image, ImageDraw
        k = 6
        im = Image.new('RGB', (W * k, H * k), '#e8e4da')
        g = ImageDraw.Draw(im)
        P = lambda p: ((p[0] - X0) * k, (Y1 - p[1]) * k)
        for a, b, w in roads:
            g.line([P(a), P(b)], fill='#8a8c90', width=int(w * k))
        for i, j in seen:
            x, y = P((X0 + i + 0.5, Y0 + j + 0.5))
            g.point((x, y), fill='#2a7')
        for b in blds:
            g.polygon([P(p) for p in b['r'][0]], fill='#c9b79c' if b['mh'] < 2.2 else '#d9d2ff', outline='#6b5')
        for t in trees:
            x, y = P(t)
            g.ellipse([x - 8, y - 8, x + 8, y + 8], fill='#5a5')
        for t in shops:
            x, y = P(t)
            g.rectangle([x - 4, y - 4, x + 4, y + 4], fill='#36f')
        for p in pipes:
            g.line([P(p['a']), P(p['b'])], fill='#f0f', width=4)
        for lst, col in ((holes, '#000'), (trash, '#e33')):
            for w, n, _ in lst:
                x, y = P(w)
                g.ellipse([x - 6, y - 6, x + 6, y + 6], fill=col)
                g.line([(x, y), P((w[0] + n[0] * 3, w[1] + n[1] * 3))], fill=col, width=2)
        x, y = P(start)
        g.ellipse([x - 9, y - 9, x + 9, y + 9], fill='#0c0')
        im.save(sys.argv[2])


if __name__ == '__main__':
    main()
