#!/usr/bin/env python3
"""產生 web/src/han-variants.ts：同一個漢字的簡體、日文寫法 → 繁體，比對地名用（plan-locate.ts 的 squash）。需要 uconv（icu-devtools）"""
import pathlib
import subprocess

# GB2312 第一級常用字
simp = "".join(bytes([hi, lo]).decode("gb2312", "ignore") for hi in range(0xB0, 0xD8) for lo in range(0xA1, 0xFF))
trad = subprocess.run(["uconv", "-f", "utf-8", "-t", "utf-8", "-x", "Simplified-Traditional"], input="\n".join(simp), capture_output=True, text=True, check=True).stdout.split("\n")
pairs = {s: t for s, t in zip(simp, trad) if len(t) == 1 and s != t}
# 日文的寫法（店名、地名常見的）
jp = "稲稻沢澤浜濱桜櫻滝瀧竜龍黒黑広廣円圓駅驛鉄鐵県縣図圖仏佛伝傳児兒処處剣劍効效勧勸単單厳嚴団團囲圍堀堀塁壘塩鹽壱壹変變奥奧実實宝寶対對専專尽盡峡峽巌巖巣巢帯帶庁廳弁辨弐貳弾彈従從徳德恵惠悪惡戦戰戸戶払拂抜拔択擇挙舉掲揭揺搖撃擊斉齊斎齋旧舊昼晝晩晚暁曉暦曆楽樂様樣権權横橫歓歡歩步歯齒歳歲歴歷毎每気氣海海涙淚浄淨渋澀渓溪温溫湾灣満滿瀬瀨焼燒煙煙犠犧猟獵獣獸瓶瓶産產畳疊発發盗盜砕碎稗稗穂穗穏穩窯窯粋粹糸絲経經絵繪続續総總緑綠縄繩繊纖羽羽聴聽粛肅脳腦臓臟芸藝茎莖荘莊蔵藏薬藥虫蟲蛍螢蛮蠻覚覺観觀触觸訳譯読讀豊豐賛贊転轉軽輕辺邊逓遞遅遲遥遙郷鄉酔醉醸釀鋭銳錬鍊鎮鎮関關闘鬪陥陷険險隠隱雑雜霊靈静靜頼賴顔顏顕顯験驗髄髓鶏鷄麦麥麺麵黙默点點亀龜亜亞仮假価價会會体體余餘党黨写寫内內冨富剤劑剰剩労勞励勵参參双雙収收叙敘号號営營国國圧壓売賣壮壯声聲姫姬嬢孃学學将將届屆岳嶽島嶋峰峯崎﨑嵐嵐州洲"
pairs.update({a: b for a, b in zip(jp[::2], jp[1::2]) if a != b})
# 換過去的字自己又是別的寫法：一路換到底，兩邊才會一樣
def end(c: str) -> str:
    seen = set()
    while c in pairs and c not in seen:
        seen.add(c)
        c = pairs[c]
    return c
pairs = {a: end(b) for a, b in pairs.items() if end(b) != a}
text = "".join(a + b for a, b in sorted(pairs.items()))
out = pathlib.Path(__file__).resolve().parent.parent / "src" / "han-variants.ts"
out.write_text(f"""/** 同一個漢字的不同寫法（簡體、日文 → 繁體），兩個字一組，{len(pairs)} 組。只拿來比對名稱，不拿來顯示。web/scripts/gen-han.py 產生，不要手改 */
const PAIRS =
  '{text}';
const MAP = new Map<string, string>();
for (let i = 0; i < PAIRS.length; i += 2) MAP.set(PAIRS[i], PAIRS[i + 1]);
export const sameHan = (s: string): string => s.replace(/[\\u3400-\\u9fff]/g, (c) => MAP.get(c) ?? c);
""", encoding="utf-8")
print(len(pairs), "組", out.stat().st_size, "bytes")
