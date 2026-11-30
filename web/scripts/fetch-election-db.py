"""
抓中選會選舉資料庫（db.cec.gov.tw）1994～2026 年直轄市長、縣市長選舉各縣市、各鄉鎮市區的候選人得票數，
存成跟 fetch-election-2026.py 一樣格式的 JSON（mayor-年.json），給 gen-election.py 用。
用法：python3 fetch-election-db.py 輸出目錄（每秒最多一個請求；抓過的檔案存在 輸出目錄/年/json/，重跑只抓沒有的）
2014 年起直轄市長、縣市長同一天選；以前分開選，卷軸的一格合兩次（例如 2010 那格是 2009 縣市長＋2010 直轄市長），
1994 只有直轄市長（臺北市、高雄市；1993 縣市長資料庫沒有）。2022 年嘉義市長延到 12 月 18 日重行選舉，嘉義市用重行選舉的結果。
總統（P0，1996～2024，v1.873 使用者說跟縣市長放在同一個卷軸）：正、副總統各一列，合成「正／副」一組；is_victor 標的是全國當選，
縣市的 victor 不填（各縣市得票最多的照票數算），全國當選的號次記在 national_victor
"""
import json, os, sys, time, urllib.request

BASE = 'https://db.cec.gov.tw/static/elections/data/tickets/ELC'
UA = 'Mozilla/5.0 (compatible; CurrentRadar/1.0; +https://current-radar.pages.dev)'
# 卷軸的一格 → [(類別, theme_id, 投票日)]：C1 直轄市長、C2 縣市長；後面的蓋掉前面同一個縣市的
THEMES = {
    # 115 年（2026-11-30 使用者說資料庫有里的資料了）：取代開票網頁（fetch-election-2026.py）那份
    2026: [('C1', '30c6d409ffd4adbb8c006ce93b1527a1', '2026-11-28'), ('C2', 'a6c6cd25c412b6f615fd67cf86a33ca1', '2026-11-28')],
    2022: [('C1', '05cc7b904c7a30cc7c88d5b10898c98e', '2022-11-26'), ('C2', '63615098f5afa8ec53159c4a86fc01d3', '2022-11-26'), ('C2', '1275d73551f2c0caf202e803b1766057', '2022-12-18')],
    2018: [('C1', 'a0222f6529a3ff2192a1a04f209eaac3', '2018-11-24'), ('C2', 'f75e94cad2958f8764f9d090e72b5567', '2018-11-24')],
    2014: [('C1', '45ca615ee3ff7b12238c79783524bd8f', '2014-11-29'), ('C2', '4d5371ae79267a6fd9bb78199c636cfb', '2014-11-29')],
    2010: [('C2', 'ca9356e2d1cdde43ef4f7115f4898bf5', '2009-12-05'), ('C1', 'e613c42ee1eddb1fc8c7a75a420ef033', '2010-11-27')],
    2006: [('C2', '0da76d11a1f55dded2bbc358b26cd293', '2005-12-03'), ('C1', 'd2ce132760640611c410338a3136e810', '2006-12-09')],
    2002: [('C2', '333346bf02c9949349a6735cebaddf4f', '2001-12-01'), ('C1', 'a31daef43bd42a9613254e2d3d18fdbd', '2002-12-07')],
    1998: [('C2', '8a062c6eb5089dceb912a02713b136d8', '1997-11-29'), ('C1', '1cc537ea416941769d8e715a4c37ee6b', '1998-12-05')],
    1994: [('C1', '81714e9f8f0072a65451bac5810796fa', '1994-12-03')],
    1996: [('P0', 'c818e628012243a0ea7eb3c3c3b81565', '1996-03-23')],
    2000: [('P0', 'bc69efc4ab84479137e749aac2078116', '2000-03-18')],
    2004: [('P0', '38b0ef91b5866696f58891ecf69cb3c7', '2004-03-20')],
    2008: [('P0', '54deeba50d3cc135f45018059c0cb062', '2008-03-22')],
    2012: [('P0', 'fddf766f2a250a2e3688d644fda346d2', '2012-01-14')],
    2016: [('P0', '61b4dda0ebac3332203ef3729a9a0ada', '2016-01-16')],
    2020: [('P0', '1f7d9f4f6bfe06fdaf4db7df2ed4d60c', '2020-01-11')],
    2024: [('P0', '4d83db17c1707e3defae5dc4d4e9c800', '2024-01-13')],
}
# 有抓到里的格（v1.876 使用者說先做總統跟 2014 以後的縣市長）：每個縣市多抓一個 L（村里）的檔案
VILLAGE_YEARS = {1996, 2000, 2004, 2008, 2012, 2016, 2020, 2024, 2014, 2018, 2022, 2026}
out = sys.argv[1]
last = [0.0]


def get(url, cache):
    if os.path.exists(cache):
        return json.load(open(cache, encoding='utf-8'))
    wait = 1.05 - (time.time() - last[0])
    if wait > 0:
        time.sleep(wait)
    last[0] = time.time()
    req = urllib.request.Request(url, headers={'user-agent': UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        body = r.read().decode('utf-8')
    os.makedirs(os.path.dirname(cache), exist_ok=True)
    open(cache, 'w', encoding='utf-8').write(body)
    return json.loads(body)


def cands(rows):
    """候選人（總統是正、副兩列，合成「正／副」一組，票數照正的那列）"""
    out = {}
    for r in sorted(rows, key=lambda r: (r['cand_no'], (r.get('is_vice') or '').strip() == 'Y')):
        vice = (r.get('is_vice') or '').strip() == 'Y'
        c = out.get(r['cand_no'])
        if c is None:
            out[r['cand_no']] = {'no': r['cand_no'], 'name': r['cand_name'], 'votes': r['ticket_num'], 'pct': r['ticket_percent'], 'party': r['party_name']}
        elif vice:
            c['name'] += '／' + r['cand_name']
    return list(out.values())


for year, themes in THEMES.items():
    counties = {}
    for subject, theme, date in themes:
        top = get(f'{BASE}/{subject}/00/{theme}/C/00_000_00_000_0000.json', f'{out}/{year}/json/{theme}-C.json')
        rows = next(iter(top.values()))
        by = {}
        for r in rows:
            by.setdefault((r['prv_code'], r['city_code'], r['area_name']), []).append(r)
        for (prv, city, name), rs in by.items():
            code = prv + city
            d = get(f'{BASE}/{subject}/00/{theme}/D/{prv}_{city}_00_000_0000.json', f'{out}/{year}/json/{theme}-D-{code}.json')
            towns = {}
            for r in next(iter(d.values())):
                towns.setdefault((r['dept_code'], r['area_name']), []).append(r)
            # 村里：一個縣市一個檔案，裡面照鄉鎮市區分
            villages = {}
            if year in VILLAGE_YEARS:
                lv = get(f'{BASE}/{subject}/00/{theme}/L/{prv}_{city}_00_000_0000.json', f'{out}/{year}/json/{theme}-L-{code}.json')
                for rows in lv.values():
                    for r in rows:
                        villages.setdefault(r['dept_code'], {}).setdefault((r['li_code'], r['area_name']), []).append(r)
            victor = [r['cand_no'] for r in rs if (r['is_victor'] or '').strip() and (r.get('is_vice') or '').strip() != 'Y']
            president = subject == 'P0'
            counties[code] = {
                'code': code, 'name': name, 'date': date, 'sent': 1, 'total': 1, 'updated': None,
                'victor': None if president else (victor[0] if victor else None),
                **({'national_victor': victor[0] if victor else None} if president else {}),
                'candidates': cands(rs),
                'towns': [{'code': dept, 'name': tn, 'sent': 1, 'total': 1, 'candidates': cands(trs),
                           **({'villages': [{'code': li, 'name': vn, 'candidates': cands(vrs)} for (li, vn), vrs in villages[dept].items()]} if dept in villages else {})}
                          for (dept, tn), trs in towns.items()],
            }
    result = list(counties.values())
    json.dump(result, open(f'{out}/{year}/mayor-{year}.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(year, len(result), '縣市', sum(len(c['towns']) for c in result), '鄉鎮市區', flush=True)
