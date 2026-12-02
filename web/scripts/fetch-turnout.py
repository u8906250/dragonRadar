"""
抓中選會選舉資料庫（db.cec.gov.tw）臺北市、新北市各里的「選舉概況表」（選舉人數、投票數、投票率），給 gen-lean.mts 的投票率用
（2026-12-02 使用者說政黨雷達加年齡＋投票率的分析，選了 2026 市長跟 2022 比、臺北新北）。
用法：python3 fetch-turnout.py web/scripts/.election（每秒最多一個請求；抓過的存在 .election/年/json/，重跑只抓沒有的）
"""
import json, os, sys, time, urllib.request

BASE = 'https://db.cec.gov.tw/static/elections/data/profiles/ELC'
UA = 'Mozilla/5.0 (compatible; CurrentRadar/1.0; +https://current-radar.pages.dev)'
# 年 → (類別, theme_id)：C1 直轄市長（跟 fetch-election-db.py 的一樣）
THEMES = {
    2022: ('C1', '05cc7b904c7a30cc7c88d5b10898c98e'),
    2026: ('C1', '30c6d409ffd4adbb8c006ce93b1527a1'),
}
CITIES = ['63000', '65000']
out = sys.argv[1]
last = [0.0]

for year, (subject, theme) in THEMES.items():
    for code in CITIES:
        cache = f'{out}/{year}/json/{theme}-profiles-L-{code}.json'
        if os.path.exists(cache):
            continue
        wait = 1.05 - (time.time() - last[0])
        if wait > 0:
            time.sleep(wait)
        last[0] = time.time()
        url = f'{BASE}/{subject}/00/{theme}/L/{code[:2]}_{code[2:]}_00_000_0000.json'
        req = urllib.request.Request(url, headers={'user-agent': UA})
        with urllib.request.urlopen(req, timeout=30) as r:
            body = r.read().decode('utf-8')
        json.loads(body)
        os.makedirs(os.path.dirname(cache), exist_ok=True)
        open(cache, 'w', encoding='utf-8').write(body)
        print(year, code, len(body), flush=True)
