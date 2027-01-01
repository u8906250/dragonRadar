#!/usr/bin/env python3
"""
小遊戲「守住果菜市場」（2027-01-01 使用者說「第二果菜市場樓上辦中共三中全會慶祝活動 這個有辦法…做成類似塔防的遊戲嗎」、「好 放塔防守 先做果菜市場這個」）的地圖：
- web/src/td-stages/market.json：路線、蔬果和高麗菜可以放的地方、事實卡片的位置和小法跑的路（伺服器重算成績也讀）
- web/public/earth3d/td/market.json：畫面用的房子、路（從 3D 街道的資料 web/public/earth3d 剪出來，OpenStreetMap）
街道、房子是真的；話術從哪裡來、蔬果站哪、卡片在哪是遊戲編的。座標是離中間 C 幾公尺 [往東, 往北]。
用法：python3 web/scripts/gen-td-stage.py [預覽圖.png]
"""
import heapq
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'public', 'earth3d')
OUT_SIM = os.path.join(HERE, '..', 'src', 'td-stages', 'market.json')
OUT_MAP = os.path.join(HERE, '..', 'public', 'earth3d', 'td', 'market.json')
# 中間（3D 街道的座標：離國館幾公尺）、畫面要畫到的範圍（西南東北）
C = (-2220, 2925)
BOX = (-2450, 2660, -1990, 3260)
# 市場那一棟裡面的一點
MARKET = (-2240, 3090)

# 路口（照路的中心線）；name → 位置
N = {
    'S': (-2201, 2768), 's1': (-2205, 2790), 's2': (-2216, 2830), 's3': (-2224, 2852), 's4': (-2231, 2868), 's5': (-2246, 2896), 's6': (-2254, 2908), 'W': (-2283, 2944),
    'a1': (-2240, 2944), 'a2': (-2240.5, 2987), 'J': (-2240, 3034), 'G': (-2246, 3050),
    # 342 巷口那棟的屋角貼著路，繞開一點
    'm': (-2240, 2893),
    'E': (-2148.5, 2768), 'e1': (-2148, 2807), 'e2': (-2148, 2851), 'e3': (-2147, 2894), 'e4': (-2146, 2943), 'e5': (-2146, 2987), 'e6': (-2145, 3034),
}
# 走得通的路（小法找路用）
LINKS = 'S-s1 s1-s2 s2-s3 s3-s4 s4-s5 s5-s6 s6-W W-a1 a1-a2 a2-J J-G E-e1 e1-e2 e2-e3 e3-e4 e4-e5 e5-e6 s3-e2 s5-m m-e3 a1-e4 a2-e5 J-e6'.split()
# 話術走的三條路：斜的那條巷子、東邊巷子轉進來、東邊巷子走到底
ROUTES = ['S s1 s2 s3 s4 s5 s6 W a1 a2 J G', 'E e1 e2 e3 e4 e5 a2 J G', 'E e1 e2 e3 e4 e5 e6 J G']
# 蔬果站的屋頂（那一棟裡面的一點，位置用這一點）
SPOTS = [(-2258, 2972), (-2264, 3018), (-2222, 3018), (-2180, 3018), (-2224, 2978), (-2162, 2978), (-2224, 2960), (-2250, 2928), (-2162, 2927), (-2276, 2914), (-2256, 2885), (-2215, 2881), (-2162, 2864), (-2160, 3003), (-2301, 2954)]
# 高麗菜擋在路上的地方
WALLS = [(-2262, 2944), (-2240.3, 2964), (-2240.2, 3011), (-2195, 2987), (-2195, 3034), (-2146, 2965)]
# 事實卡片：路口（或兩個路口中間的比例），照離市場多遠排
CARDS = [('a2', 'e5', 0.72), ('J', 'e6', 0.24), ('a1', 'e4', 0.3), ('a1', 'W', 0.88), ('a1', 'e4', 0.75), ('m', 'e3', 0.45), ('s6', 'W', 0.3), ('e2', 'e3', 0.5), ('s3', 'e2', 0.5), ('m', 'e3', 0.15)]


def dec(s, q):
    v = [int(x) for x in s.split(',')]
    out, x, y = [], 0, 0
    for i in range(0, len(v) - 1, 2):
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


loc = lambda p: [round(p[0] - C[0], 1), round(p[1] - C[1], 1)]
flat = lambda pts: [v for p in pts for v in loc(p)]


def main():
    I = json.load(open(os.path.join(SRC, 'index.json')))
    q, cell = I['q'], I['cell']
    hit = lambda pts: any(BOX[0] < x < BOX[2] and BOX[1] < y < BOX[3] for x, y in pts)
    blds, seen = [], set()
    for i in range(BOX[0] // cell - 1, BOX[2] // cell + 2):
        for j in range(BOX[1] // cell - 1, BOX[3] // cell + 2):
            f = os.path.join(SRC, 'c', f'{i}_{j}.json')
            if not os.path.exists(f):
                continue
            for s in filter(None, json.load(open(f)).get('b', '').split(';')):
                head, body = s.split(':')
                h, mh = map(float, head.split(',')[:2])
                ring = dec(body.split('/')[0], q)
                if mh > 2 or not hit(ring) or body in seen:
                    continue
                seen.add(body)
                blds.append((h, ring))
    roads = []
    for s in I['r'].split(';'):
        head, body = s.split(':')
        cls, w = head.split(',')[:2]
        pts = dec(body, q)
        # 只留畫面裡的一段
        keep = [p for k, p in enumerate(pts) if hit([p]) or (k and hit([pts[k - 1]])) or (k + 1 < len(pts) and hit([pts[k + 1]]))]
        if len(keep) > 1 and hit(keep):
            roads.append((cls, float(w), keep))
    big = [k for k, (h, r) in enumerate(blds) if in_ring(MARKET, r)]
    assert len(big) == 1, f'市場那一棟找到 {len(big)} 個'

    # 路不能穿過房子（斜巷那個轉角最窄，離牆 1 公尺）
    for l in LINKS:
        a, b = (N[k] for k in l.split('-'))
        L = math.dist(a, b)
        for k in range(int(L) + 1):
            p = (a[0] + (b[0] - a[0]) * k / L, a[1] + (b[1] - a[1]) * k / L)
            if l == 'J-G' and k > L - 3:
                continue
            m = min(seg_dist(p, u, v) for h, r in blds for u, v in zip(r, r[1:] + r[:1]))
            assert m > 0.8 and not any(in_ring(p, r) for h, r in blds), (l, p, m)
    roofs = []
    for p in SPOTS:
        on = [h for h, r in blds if in_ring(p, r)]
        assert on, f'{p} 不在屋頂上'
        roofs.append(max(on))
    for a in range(len(SPOTS)):
        for b in range(a):
            assert math.dist(SPOTS[a], SPOTS[b]) > 15, (SPOTS[a], SPOTS[b])

    # 小法從市場門口跑到卡片：最短的路
    g = {}
    for l in LINKS:
        a, b = l.split('-')
        d = math.dist(N[a], N[b])
        g.setdefault(a, []).append((b, d))
        g.setdefault(b, []).append((a, d))
    dist, prev, pq = {'G': 0}, {}, [(0, 'G')]
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist[u]:
            continue
        for v, w in g[u]:
            if d + w < dist.get(v, 1e9):
                dist[v], prev[v] = d + w, u
                heapq.heappush(pq, (d + w, v))
    cards = []
    for a, b, t in CARDS:
        p = (N[a][0] + (N[b][0] - N[a][0]) * t, N[a][1] + (N[b][1] - N[a][1]) * t)
        end, far = min(((k, dist[k] + math.dist(N[k], p)) for k in (a, b)), key=lambda x: x[1])
        way = [end]
        while way[-1] != 'G':
            way.append(prev[way[-1]])
        cards.append((far, [N[k] for k in way[::-1]] + [p]))
    cards.sort(key=lambda c: c[0])

    sim = {
        'v': 1,
        'routes': [flat(N[k] for k in r.split()) for r in ROUTES],
        'spots': [[*loc(p), h] for p, h in zip(SPOTS, roofs)],
        'walls': [loc(p) for p in WALLS],
        'cards': [flat(way) for _, way in cards],
    }
    os.makedirs(os.path.dirname(OUT_SIM), exist_ok=True)
    os.makedirs(os.path.dirname(OUT_MAP), exist_ok=True)
    json.dump(sim, open(OUT_SIM, 'w'), separators=(',', ':'))
    json.dump({'market': big[0], 'b': [[h, *flat(r)] for h, r in blds], 'r': [[w, *flat(p)] for _, w, p in roads]}, open(OUT_MAP, 'w'), separators=(',', ':'))
    print('房子', len(blds), '路', len(roads), '卡片多遠', [round(c[0]) for c in cards], '路線多長', [round(sum(math.dist(N[a], N[b]) for a, b in zip(r.split(), r.split()[1:]))) for r in ROUTES])
    print(OUT_SIM, os.path.getsize(OUT_SIM), OUT_MAP, os.path.getsize(OUT_MAP))

    if len(sys.argv) > 1:
        from PIL import Image, ImageDraw
        k = 3
        im = Image.new('RGB', ((BOX[2] - BOX[0]) * k, (BOX[3] - BOX[1]) * k), '#e9e6df')
        d = ImageDraw.Draw(im)
        P = lambda p: ((p[0] - BOX[0]) * k, (BOX[3] - p[1]) * k)
        for _, w, pts in roads:
            d.line([P(p) for p in pts], fill='#fff', width=int(w * k))
        for n, (h, r) in enumerate(blds):
            d.polygon([P(p) for p in r], fill='#d9a05b' if n == big[0] else '#9db4c9', outline='#456')
        for r, c in zip(ROUTES, ('#d33', '#37c', '#2a8')):
            d.line([P(N[n]) for n in r.split()], fill=c, width=5)
        for n, p in enumerate(SPOTS):
            x, y = P(p)
            d.ellipse([x - 18, y - 18, x + 18, y + 18], outline='#000', width=3)
            d.text((x - 5, y - 6), str(n), fill='#000')
        for p in WALLS:
            x, y = P(p)
            d.rectangle([x - 10, y - 10, x + 10, y + 10], fill='#7c4')
        for n, (_, way) in enumerate(cards):
            x, y = P(way[-1])
            d.polygon([(x, y - 14), (x + 12, y), (x, y + 14), (x - 12, y)], fill='#fc3', outline='#000')
            d.text((x - 3, y - 6), str(n), fill='#000')
        im.crop((120 * k, 100 * k, 360 * k, 520 * k)).save(sys.argv[1])


main()
