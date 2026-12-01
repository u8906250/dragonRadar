"""
抓中選會選舉資料庫（db.cec.gov.tw）的議員、立委選舉（v1.900 使用者說政黨雷達加市議員、立委）：各選區的候選人、
各選區每個鄉鎮市區、每個村里的得票，存成 council-年.json、legis-年.json，給 gen-election.py 用。
用法：python3 fetch-election-seats.py 輸出目錄（每秒最多一個請求；抓過的檔案存在 輸出目錄/年/json/，重跑只抓沒有的）
- 議員：直轄市議員（T1）、縣市議員（T2）的區域議員（原住民議員的選區跟一般的重疊，不抓）。跟縣市長一樣 2014 年起同一天選，
  以前分開選，卷軸的一格合兩次（2009/10 是 2009 縣市議員＋2010 直轄市議員）；有到里的資料的才放（2002 起，使用者選的）
- 立委：2008 年起單一選區的區域立委（L1）、不分區政黨票（L4，全國同一張票）；原住民立委不抓
"""
import json, os, sys, time, urllib.error, urllib.request

DATA = 'https://db.cec.gov.tw/static/elections/data'
UA = 'Mozilla/5.0 (compatible; CurrentRadar/1.0; +https://current-radar.pages.dev)'
# 卷軸的一格 → [(類別, theme_id, 投票日)]：T1 直轄市議員、T2 縣市議員（清單照這個順序，直轄市在前面）；後面的蓋掉前面同一個縣市的
COUNCIL = {
    2002: [('T1', '72b2f702b6f4568428a56fb74024152c', '2002-12-07'), ('T2', '8178fcf3d7aabd51203614f208b75031', '2002-01-26')],
    2006: [('T1', 'd8ba2ef626c5e78cb66efb9163de66e4', '2006-12-09'), ('T2', 'b7242ac7d8f160998b8e2d07293c9785', '2005-12-03')],
    2010: [('T1', 'ff2fdc7573bd29b676f87b654d4fb474', '2010-11-27'), ('T2', '6ca2d0e461edce590d76d0270575165c', '2009-12-05')],
    2014: [('T1', 'e3d1446824fd2af8ca06ea6b60fd7981', '2014-11-29'), ('T2', '11316a6845489f12a74b9a505e5212ab', '2014-11-29')],
    2018: [('T1', '1250b1f46d13d83f30143138454d28cd', '2018-11-24'), ('T2', '0863f605f58b84d598be62fabc0b3a7f', '2018-11-24')],
    2022: [('T1', '25e12c45f9f5641aab4193598d5aff6e', '2022-11-26'), ('T2', '72976331a1ea6b85cfb1ed3380ae5f35', '2022-11-26')],
    2026: [('T1', '7b2f866651534cb46df965eb46833293', '2026-11-28'), ('T2', 'af8aa609f3922c09826ebcb168ed305f', '2026-11-28')],
}
# 立委：(區域 L1 theme_id, 不分區 L4 theme_id, 投票日)
LEGIS = {
    2008: ('92981c3de397c3821d2d3688ca494021', 'a4a2d8b6a7d8aa63d053f7feded7f8c1', '2008-01-12'),
    2012: ('081e3c257ceca0979fd3f92797ce4b8a', '49aafb9a733932d689dc0373a81b3966', '2012-01-14'),
    2016: ('d6a7beec795ae3988e9f8d5d6615d931', '65210a966683a5012513f09648b9463d', '2016-01-16'),
    2020: ('be404784efb488c1004009663c892e18', 'e002307160cbb898376da0c9cbb9ba16', '2020-01-11'),
    2024: ('9c96a2080bfc199c590ec54f3a2bda7b', 'e753a8e7a7bcc09fa51d1aea0024a843', '2024-01-13'),
}
out = sys.argv[1]
last = [0.0]


def get(url, cache, missing_ok=False):
    """missing_ok：沒有這個檔（2002 彰化縣議員沒有村里的資料）當成空的，也記下來不再抓"""
    if os.path.exists(cache):
        return json.load(open(cache, encoding='utf-8'))
    wait = 1.05 - (time.time() - last[0])
    if wait > 0:
        time.sleep(wait)
    last[0] = time.time()
    req = urllib.request.Request(url, headers={'user-agent': UA})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            body = r.read().decode('utf-8')
    except urllib.error.HTTPError as e:
        if not (missing_ok and e.code == 404):
            raise
        body = '{}'
    os.makedirs(os.path.dirname(cache), exist_ok=True)
    open(cache, 'w', encoding='utf-8').write(body)
    return json.loads(body)


def rows_of(d):
    return [r for rows in d.values() for r in rows]


def district_election(year, subject, legis, theme, date):
    """一種選舉（一個 theme）各縣市的選區、候選人，各選區每個鄉鎮市區、村里的得票"""
    path = f'{subject}/{legis}/{theme}'
    cache = f'{out}/{year}/json/{theme}'
    areas = rows_of(get(f'{DATA}/areas/ELC/{path}/C/00_000_00_000_0000.json', f'{cache}-areas.json'))
    counties = []
    for a in areas:
        prv, city = a['prv_code'], a['city_code']
        code = prv + city
        top = rows_of(get(f'{DATA}/tickets/ELC/{path}/A/{prv}_{city}_00_000_0000.json', f'{cache}-A-{code}.json'))
        dists = {}
        for r in top:
            d = dists.setdefault(r['area_code'], {'no': r['area_code'], 'name': r['area_name'], 'cands': {}})
            # 2005 臺東縣、雲林縣的資料庫有重複的列（第01選舉區、台東市各兩組數字，台東市、台西鄉沒有鄉鎮市區的票）：
            # 選區名稱用「第…選舉區」那一列，候選人用第一次出現的；那兩區那一年不塗
            if '選' in r['area_name'] and '選' not in d['name']:
                d['name'] = r['area_name']
            if r['cand_no'] not in d['cands']:
                d['cands'][r['cand_no']] = {'no': r['cand_no'], 'name': r['cand_name'], 'party': r['party_name'], 'votes': r['ticket_num'],
                                            'elected': 1 if (r.get('is_victor') or '').strip() else 0}
        towns = {}
        for r in rows_of(get(f'{DATA}/tickets/ELC/{path}/D/{prv}_{city}_00_000_0000.json', f'{cache}-D-{code}.json')):
            t = towns.setdefault((r['area_code'], r['dept_code']), {'district': r['area_code'], 'code': r['dept_code'], 'name': r['area_name'], 'votes': {}, 'villages': {}})
            t['votes'][r['cand_no']] = r['ticket_num']
        for r in rows_of(get(f'{DATA}/tickets/ELC/{path}/L/{prv}_{city}_00_000_0000.json', f'{cache}-L-{code}.json', True)):
            t = towns.get((r['area_code'], r['dept_code']))
            if t is None:
                continue
            v = t['villages'].setdefault(r['li_code'], {'code': r['li_code'], 'name': r['area_name'], 'votes': {}})
            v['votes'][r['cand_no']] = r['ticket_num']
        counties.append({
            'code': code, 'name': a['area_name'], 'date': date, 'type': subject if subject != 'L0' else legis,
            'districts': [{**d, 'cands': sorted(d['cands'].values(), key=lambda c: c['no'])} for d in dists.values()],
            'towns': [{**t, 'votes': sorted(t['votes'].items()), 'villages': [{**v, 'votes': sorted(v['votes'].items())} for v in t['villages'].values()]} for t in towns.values()],
        })
    return counties


def party_list(year, theme, date):
    """不分區政黨票：全國各政黨的得票、席次，各縣市、鄉鎮市區、村里的得票"""
    path = f'L0/L4/{theme}'
    cache = f'{out}/{year}/json/{theme}'
    nat = rows_of(get(f'{DATA}/tickets/ELC/{path}/N/00_000_00_000_0000.json', f'{cache}-N.json'))
    parties = [{'no': r['cand_no'], 'name': r['party_name'], 'votes': r['ticket_num'], 'seats': r.get('elected_num') or 0} for r in sorted(nat, key=lambda r: r['cand_no'])]
    top = rows_of(get(f'{DATA}/tickets/ELC/{path}/C/00_000_00_000_0000.json', f'{cache}-C.json'))
    by = {}
    for r in top:
        by.setdefault((r['prv_code'], r['city_code'], r['area_name']), {})[r['cand_no']] = r['ticket_num']
    counties = []
    for (prv, city, name), votes in by.items():
        code = prv + city
        towns = {}
        for r in rows_of(get(f'{DATA}/tickets/ELC/{path}/D/{prv}_{city}_00_000_0000.json', f'{cache}-D-{code}.json')):
            t = towns.setdefault(r['dept_code'], {'code': r['dept_code'], 'name': r['area_name'], 'votes': {}, 'villages': {}})
            t['votes'][r['cand_no']] = r['ticket_num']
        for r in rows_of(get(f'{DATA}/tickets/ELC/{path}/L/{prv}_{city}_00_000_0000.json', f'{cache}-L-{code}.json', True)):
            t = towns.get(r['dept_code'])
            if t is None:
                continue
            v = t['villages'].setdefault(r['li_code'], {'code': r['li_code'], 'name': r['area_name'], 'votes': {}})
            v['votes'][r['cand_no']] = r['ticket_num']
        counties.append({'code': code, 'name': name, 'date': date, 'votes': sorted(votes.items()),
                         'towns': [{**t, 'votes': sorted(t['votes'].items()), 'villages': [{**v, 'votes': sorted(v['votes'].items())} for v in t['villages'].values()]} for t in towns.values()]})
    return {'parties': parties, 'counties': counties}


only = set(int(a) for a in sys.argv[2:])
for year, themes in COUNCIL.items():
    if only and year not in only:
        continue
    counties = {}
    for subject, theme, date in themes:
        for c in district_election(year, subject, 'T1', theme, date):
            counties[c['code']] = c
    json.dump(list(counties.values()), open(f'{out}/{year}/council-{year}.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('議員', year, len(counties), '縣市', sum(len(c['districts']) for c in counties.values()), '選區', flush=True)
for year, (l1, l4, date) in LEGIS.items():
    if only and year not in only:
        continue
    result = {'districts': district_election(year, 'L0', 'L1', l1, date), 'party': party_list(year, l4, date)}
    json.dump(result, open(f'{out}/{year}/legis-{year}.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('立委', year, len(result['districts']), '縣市', sum(len(c['districts']) for c in result['districts']), '選區', len(result['party']['parties']), '政黨', flush=True)
