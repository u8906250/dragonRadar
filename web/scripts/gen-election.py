"""
產生政黨雷達的資料：web/src/election-shapes.ts（鄉鎮市區的形狀，各年共用）、web/src/election-年.ts（卷軸那一格縣市長選舉各鄉鎮市區的得票）。
用法：python3 gen-election.py towns-10t.json mayor-1994.json … mayor-2026.json（檔名裡的年就是卷軸那一格；寫到 ../src/）
- mayor-年.json：fetch-election-db.py（1994～2026 選舉資料庫；2026 開票當晚用過 fetch-election-2026.py 抓開票網頁）抓的
- towns-10t.json：taiwan-atlas（npm，MIT）的鄉鎮市區界 TopoJSON，原始資料是內政部國土測繪中心的鄉鎮市區界線（政府資料開放授權條款）
鄉鎮市區的形狀照 TopoJSON 的共用邊簡化（相鄰兩區的邊一起簡化，不會有縫），座標存成 0.0001 度的整數、差值。
2014 年起中選會的縣市代碼（省市 2 碼 + 縣市 3 碼）、鄉鎮市區代碼（3 碼）跟內政部的一樣；以前的（直轄市是 01000 這種、
2010 年合併前的縣）照名稱找現在的區：臺北縣 → 新北市、桃園縣 → 桃園市、臺中縣 → 臺中市、臺南縣 → 臺南市、高雄縣 → 高雄市，
鄉鎮市改區照名稱（板橋市 → 板橋區）；高雄縣三民鄉是現在的那瑪夏區（不是高雄市三民區），臺南市 2004 年前的中區、西區合成中西區（票加起來）
"""
import json, os, re, sys

TOL = 0.0003  # 簡化的容許誤差（度，約 30 公尺）
Q = 10000  # 座標存成 0.0001 度的整數
SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src')

topo = json.load(open(sys.argv[1], encoding='utf-8'))
sx, sy = topo['transform']['scale']
tx, ty = topo['transform']['translate']


def decode(arc):
    x = y = 0
    out = []
    for dx, dy in arc:
        x += dx
        y += dy
        out.append((x * sx + tx, y * sy + ty))
    return out


def dp(pts, tol):
    """Douglas-Peucker：頭尾一定留著（共用邊的端點兩邊都一樣）"""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = pts[a], pts[b]
        dx, dy = bx - ax, by - ay
        L = (dx * dx + dy * dy) ** 0.5
        best, bi = -1.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            d = abs(dy * (px - ax) - dx * (py - ay)) / L if L > 0 else ((px - ax) ** 2 + (py - ay) ** 2) ** 0.5
            if d > best:
                best, bi = d, i
        if best > tol:
            keep[bi] = True
            stack += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]


norm = lambda s: s.replace('台', '臺')
# 卷軸每一格：標籤、標題（2014 年以前直轄市長、縣市長分開選，一格合兩次）
STOPS = {
    1994: ('1994', '1994 直轄市長選舉'),
    1998: ('1997/98', '1997 縣市長・1998 直轄市長選舉'),
    2002: ('2001/02', '2001 縣市長・2002 直轄市長選舉'),
    2006: ('2005/06', '2005 縣市長・2006 直轄市長選舉'),
    2010: ('2009/10', '2009 縣市長・2010 直轄市長選舉'),
}
# 總統選舉（v1.873 使用者說跟縣市長放在同一個卷軸）：卷軸上寫「1996 總統」
PRESIDENT_YEARS = {1996, 2000, 2004, 2008, 2012, 2016, 2020, 2024}
for _y in PRESIDENT_YEARS:
    STOPS[_y] = (f'{_y} 總統', f'{_y} 總統選舉')
OLD_COUNTY = {'臺北縣': '新北市', '桃園縣': '桃園市', '臺中縣': '臺中市', '臺南縣': '臺南市', '高雄縣': '高雄市'}
# （以前的縣市, 鄉鎮市區去掉最後一個字）→ 現在的名稱（去掉最後一個字）
OLD_TOWN = {('高雄縣', '三民'): '那瑪夏', ('臺南市', '中'): '中西', ('臺南市', '西'): '中西'}
base = lambda name: name[:-1] if len(name) > 1 and name[-1] in '鄉鎮市區' else name
arcs = [dp(decode(a), TOL) for a in topo['arcs']]
used = set()
towns = {}
by_name = {}
for g in topo['objects']['towns']['geometries']:
    pr = g['properties']
    polys = [g['arcs']] if g['type'] == 'Polygon' else g['arcs']
    towns[pr['TOWNCODE']] = polys
    by_name[(norm(pr['COUNTYNAME']), base(norm(pr['TOWNNAME'])))] = pr['TOWNCODE']
    for p in polys:
        for r in p:
            for i in r:
                used.add(i if i >= 0 else ~i)

order = sorted(used)
newid = {old: i for i, old in enumerate(order)}
enc = []
for old in order:
    q = [(round(x * Q), round(y * Q)) for x, y in arcs[old]]
    flat = [q[0][0], q[0][1]]
    for (x0, y0), (x1, y1) in zip(q, q[1:]):
        flat += [x1 - x0, y1 - y0]
    enc.append(flat)
shapes = {code: [[[newid[i] if i >= 0 else ~newid[~i] for i in r] for r in p] for p in polys] for code, polys in towns.items()}
print(f'形狀：邊 {len(enc)} 條、{sum(len(e) // 2 for e in enc)} 點、{len(shapes)} 區', file=sys.stderr)

open(os.path.join(SRC, 'election-shapes.ts'), 'w', encoding='utf-8').write(f"""/**
 * 政黨雷達：鄉鎮市區的形狀（各年共用）。內政部國土測繪中心的鄉鎮市區界線（政府資料開放授權條款第 1 版），
 * 經 taiwan-atlas（MIT）轉成 TopoJSON，共用邊簡化到約 30 公尺。由 web/scripts/gen-election.py 產生，不要手改。
 */

/** 鄉鎮市區的邊：每條是 [經度, 緯度, 差值…]（0.0001 度的整數），相鄰兩區共用 */
export const TOWN_ARCS: number[][] = {json.dumps(enc, separators=(',', ':'))};

/** 每個鄉鎮市區（內政部代碼）的形狀：多邊形 → 外圈、洞 → 邊的編號（負的是 ~編號，反過來走） */
export const TOWN_SHAPES: Record<string, number[][][]> = {json.dumps(shapes, separators=(',', ':'))};
""")

# 村里的形狀（v1.876 使用者說投票資料細到里，先做總統跟 2014 以後的縣市長）：taiwan-atlas 的 villages-10t.json（跟 towns 同一個資料夾），
# 共用邊簡化到約 10 公尺、座標存 0.0001 度；寫到 election-villages.ts（拉近到看里才載入）
vtopo_path = os.path.join(os.path.dirname(sys.argv[1]), 'villages-10t.json')
# 里名比對：臺台不分、去掉最後的村、里（2010、2014 年鄉改區時「○○村」都改成「○○里」）
vbase = lambda name: re.sub(r'[村里]$', '', norm(name)) or norm(name)


def vtokens(name):
    """里名一個字一個字：罕用字當成任一個字（None）——中選會用私用區的造字（廍、磘…，每屆的編碼不一樣），內政部寫成「[那]」這種"""
    return [None if t.startswith('[') or '\ue000' <= t <= '\uf8ff' else t for t in re.findall(r'\[[^\]]*\]|.', vbase(name))]


def vsame(a, b):
    """兩個里名一樣（罕用字不比；只用在里代碼一樣的時候，不然「後廍里」會對到別的「後壁里」）"""
    x, y = vtokens(a), vtokens(b)
    return len(x) == len(y) and all(p is None or q is None or p == q for p, q in zip(x, y))
vtopo = json.load(open(vtopo_path, encoding='utf-8'))
vsx, vsy = vtopo['transform']['scale']
vtx, vty = vtopo['transform']['translate']
def vdecode(arc):
    x = y = 0
    out = []
    for dx, dy in arc:
        x += dx
        y += dy
        out.append((x * vsx + vtx, y * vsy + vty))
    return out
varcs = [dp(vdecode(a), 0.0001) for a in vtopo['arcs']]
vused = set()
villages = {}
vill_by_name = {}
for g in vtopo['objects']['villages']['geometries']:
    pr = g['properties']
    if not pr.get('VILLCODE') or g.get('type') not in ('Polygon', 'MultiPolygon'):
        continue
    polys = [g['arcs']] if g['type'] == 'Polygon' else g['arcs']
    villages[pr['VILLCODE']] = (pr['VILLNAME'], polys)
    vill_by_name[(pr['TOWNCODE'], vbase(pr['VILLNAME']))] = pr['VILLCODE']
    for p_ in polys:
        for r in p_:
            for i in r:
                vused.add(i if i >= 0 else ~i)
vorder = sorted(vused)
vnew = {old: i for i, old in enumerate(vorder)}
venc = []
for old in vorder:
    q = [(round(x * Q), round(y * Q)) for x, y in varcs[old]]
    flat = [q[0][0], q[0][1]]
    for (x0, y0), (x1, y1) in zip(q, q[1:]):
        if (x1, y1) != (x0, y0):
            flat += [x1 - x0, y1 - y0]
    venc.append(flat)
vshapes = {code: [name, [[[vnew[i] if i >= 0 else ~vnew[~i] for i in r] for r in p_] for p_ in polys]] for code, (name, polys) in villages.items()}
print(f'村里形狀：邊 {len(venc)} 條、{sum(len(e) // 2 for e in venc)} 點、{len(vshapes)} 里', file=sys.stderr)
open(os.path.join(SRC, 'election-villages.ts'), 'w', encoding='utf-8').write(f"""/**
 * 政黨雷達：村里的形狀（拉近到看里才載入）。內政部國土測繪中心的村里界（政府資料開放授權條款第 1 版），
 * 經 taiwan-atlas（MIT）轉成 TopoJSON，共用邊簡化到約 10 公尺。由 web/scripts/gen-election.py 產生，不要手改。
 */

/** 村里的邊：每條是 [經度, 緯度, 差值…]（0.0001 度的整數），相鄰兩里共用 */
export const VILLAGE_ARCS: number[][] = {json.dumps(venc, separators=(',', ':'))};

/** 每個村里（內政部代碼：鄉鎮市區 8 碼 + 3 碼）：[名稱, 多邊形 → 外圈、洞 → 邊的編號（負的是 ~編號，反過來走）] */
export const VILLAGE_SHAPES: Record<string, [string, number[][][]]> = {json.dumps(vshapes, ensure_ascii=False, separators=(',', ':'))};
""")

for path in sys.argv[2:]:
    year = int(re.search(r'(\d{4})', os.path.basename(path)).group(1))
    mayor = json.load(open(path, encoding='utf-8'))
    counties = []
    problems = []
    # 村里的得票：內政部村里代碼 → 每位候選人的票數（照縣市的候選人順序）；里的代碼是鄉鎮市區代碼加中選會的里代碼後 3 碼，名稱對不上照名稱找
    vvotes = {}
    vmiss = 0
    for c in mayor:
        cands = sorted(c['candidates'], key=lambda x: x['no'])
        nos = [x['no'] for x in cands]
        cname = norm(c['name'])
        tw = {}
        for t in c['towns']:
            # 代碼對得上、名稱也一樣才用代碼；不然照名稱找現在的區
            b = base(norm(t['name']))
            code = c['code'] + t['code']
            if by_name.get((OLD_COUNTY.get(cname, cname), b)) != code:
                code = by_name.get((OLD_COUNTY.get(cname, cname), OLD_TOWN.get((cname, b), b)))
            if code is None:
                problems.append(f"{c['name']}{t['name']}")
                continue
            by = {x['no']: x['votes'] for x in t['candidates']}
            votes = [by.get(n, 0) for n in nos]
            if code in tw:
                # 合併過的區（臺南市中區＋西區）：票加起來
                old = tw[code]
                old['votes'] = [a + v for a, v in zip(old['votes'], votes)]
                old['sent'] += t['sent'] or 0
                old['total'] += t['total'] or 0
                old['name'] = '中西區' if OLD_TOWN.get((cname, b)) == '中西' else old['name']
            else:
                tw[code] = {'code': code, 'name': t['name'], 'sent': t['sent'] or 0, 'total': t['total'] or 0, 'votes': votes}
            for v in t.get('villages', []):
                vn = vbase(v['name'])
                vcode = code + v['code'][-3:]
                if vcode not in villages or not vsame(villages[vcode][0], v['name']):
                    vcode = vill_by_name.get((code, vn))

                if vcode is None:
                    vmiss += 1
                    continue
                vb = {x['no']: x['votes'] for x in v['candidates']}
                vv = [vb.get(n, 0) for n in nos]
                vvotes[vcode] = [a + b for a, b in zip(vvotes[vcode], vv)] if vcode in vvotes else vv
        counties.append({'code': c['code'], 'name': c['name'], 'date': c.get('date'), 'sent': c['sent'], 'total': c['total'], 'victor': c.get('victor'),
                         'cands': [[x['no'], x['name'], x['party'], x['votes']] for x in cands], 'towns': list(tw.values())})
    if vvotes:
        print(f'{year}：村里 {len(vvotes)} 里有得票、對不上 {vmiss} 里', file=sys.stderr)
        open(os.path.join(SRC, f'election-{year}-li.ts'), 'w', encoding='utf-8').write(f"""/**
 * 政黨雷達：{year} 年各村里的候選人得票數（中選會選舉資料庫），照那個縣市的候選人順序。由 web/scripts/gen-election.py 產生，不要手改。
 */

export const VILLAGE_VOTES: Record<string, number[]> = {json.dumps(vvotes, separators=(',', ':'))};
""")
    covered = {t['code'] for c in counties for t in c['towns']}
    missing = [k for k in shapes if k not in covered]
    updated = max((c.get('updated') or '') for c in mayor) or None
    print(f'{year}：縣市 {len(counties)}、鄉鎮市區 {len(covered)}' + (f'；對不上形狀：{"、".join(problems)}' if problems else '') + (f'；沒有得票 {len(missing)} 區' + (f'：{"、".join(missing)}' if len(missing) <= 20 else '') if missing else ''), file=sys.stderr)
    source = f'中選會開票網頁（vote.cec.gov.tw），{updated} 抓的；正式結果以中選會公告為準' if updated else '中選會選舉資料庫（db.cec.gov.tw）'
    label, title = STOPS.get(year, (str(year), f'{year} 縣市長選舉'))
    # 總統：全國的得票（各縣市加起來）、當選的號次（中選會標的）
    extra = {}
    if year in PRESIDENT_YEARS:
        nat = {}
        for c in counties:
            for no, name, party, votes in c['cands']:
                nat.setdefault(no, [no, name, party, 0])[3] += votes
        victors = {c.get('national_victor') for c in mayor} - {None}
        extra = {'kind': 'president', 'national': {'cands': sorted(nat.values()), 'victor': victors.pop() if len(victors) == 1 else None}}
    open(os.path.join(SRC, f'election-{year}.ts'), 'w', encoding='utf-8').write(f"""/**
 * 政黨雷達：{title}各鄉鎮市區的候選人得票數。資料：{source}。
 * 由 web/scripts/gen-election.py 產生，不要手改。
 */
import type {{ ElectionYear }} from './election';

export const ELECTION: ElectionYear = {json.dumps({'year': year, 'label': label, 'title': title, 'updated': updated, **extra, 'counties': counties}, ensure_ascii=False, separators=(',', ':'))};
""")
