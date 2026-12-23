/**
 * 清邁的地標（2026-12-23 使用者說「標記清邁的路名以及地標」）→ src/pois-chiangmai.ts
 * 用法：node scripts/gen-pois-chiangmai.mjs
 * 位置：OpenFreeMap 的 z14 圖磚（OpenStreetMap）的 poi 圖層，照英文名稱對；圖磚裡沒有的（EXTRA）2026-12-23 用 Nominatim 查。
 * 中文名稱：台灣遊記常見的、OSM 寫的；沒有通用中文的照英文寫，不自己翻。其他的寺廟全部收、寫英文
 */
import { writeFileSync } from 'node:fs';

const Z = 14;
const N = 2 ** Z;
const [S, W, NN, E] = [18.7, 98.88, 18.88, 99.06];

/** [圖磚裡的英文名稱, 寫的名稱, 種類, 大小（公頃，只用來排誰先寫：有名的寫 10 以上）] */
const PICK = [
  ['Wat Phra Singh', '帕邢寺', 'historic', 10],
  ['Wat Chedi Luang', '柴迪隆寺', 'historic', 10],
  ['Wat Chiang Man', '清曼寺', 'historic', 10],
  ['Wat Phan Tao', '潘道寺', 'historic', 1],
  ['Wat Lok Molee', '羅摩利寺', 'historic', 10],
  ['Wat Suan Dok', '松德寺', 'historic', 10],
  ['Wat Umong (Suan Buddha Dhamma)', '悟孟寺', 'historic', 10],
  ['Wat Jed Yod', '柴尤寺', 'historic', 10],
  ['Wat Sri Suphan', '銀廟', 'historic', 10],
  ['Wat Buppharam', '布帕蘭寺', 'historic', 1],
  ['Wat Mahawan', '瑪哈灣寺', 'historic', 1],
  ['Wat Pha Lat', '帕拉寺', 'historic', 10],
  ['Wat Phrathat Doi Suthep Racha Worawihan', '素帖寺（雙龍寺）', 'historic', 10],
  ['Wat Phratat Doikham', 'Wat Phra That Doi Kham', 'historic', 10],
  ['Wat Ton Kwen', 'Wat Ton Kwen', 'historic', 10],
  ['Wat Ket Karam', 'Wat Ket Karam', 'historic', 1],
  ['Wat Ku Tao', 'Wat Ku Tao', 'historic', 1],
  ['Chedi Liam Temple', 'Wat Chedi Liam', 'historic', 1],
  ['Wiang Kum Kam', 'Wiang Kum Kam', 'historic', 10],
  ['Tha Phae Gate', '塔佩門', 'historic', 10],
  ['Three Kings Monument', '三王紀念碑', 'historic', 10],
  ['Chiang Mai City Art & Cultural Center', '清邁藝術文化中心', 'culture', 1],
  ['Lanna Folklife Museum', '蘭納民俗博物館', 'culture', 1],
  ['Chiang Mai National Museum', '清邁國立博物館', 'culture', 10],
  ['Art Center Chiang Mai University', '清邁大學美術館', 'culture', 1],
  ['Museum of World Insects and Natural Wonders', '世界昆蟲博物館', 'culture', 0],
  ['TCDC Chiang Mai', 'TCDC Chiang Mai', 'culture', 0],
  ['Old Chiang Mai Cultural Center', '清邁文化中心', 'culture', 1],
  ['Sunday Market (Walking Street)', '週日夜市', 'attraction', 10],
  ['Wua Lai Saturday Night Walking Street Market', '週六夜市', 'attraction', 10],
  ['Chiang Mai Night Bazaar', '清邁夜市', 'attraction', 10],
  ['Anusarn Market', '阿努善市場', 'attraction', 1],
  ['Warorot Market', '瓦洛洛市場', 'attraction', 10],
  ['Chiang Mai Gate Market', '清邁門市場', 'attraction', 1],
  ['Chang Phuak Gate Night Market Food Stalls', 'Chang Phuak Gate 夜市', 'attraction', 1],
  ['Sompet Market', 'Somphet Market', 'attraction', 0],
  ['Thalat Thannin', 'Thanin Market', 'attraction', 1],
  ['Mueang Mai Market', 'Mueang Mai Market', 'attraction', 0],
  ['Khamtiang Flower Market', 'Kham Thiang 花市', 'attraction', 0],
  ['Maya Lifestyle Shopping Center', 'MAYA 購物中心', 'attraction', 10],
  ['One Nimman', 'One Nimman', 'attraction', 10],
  ['Central Festival Chiang Mai', 'Central 清邁', 'attraction', 10],
  ['Central Plaza Chiang Mai Airport', 'Central 清邁機場', 'attraction', 10],
  ['Baan Kang Wat Artist Village', 'Baan Kang Wat 藝術村', 'attraction', 10],
  ['Doi Suthep', '素帖山', 'attraction', 10],
  ['Chiang Mai Arcade Bus Terminal 3', '清邁巴士總站（Arcade 3）', 'attraction', 10],
  ['Chiang Mai Arcade Bus Terminal 2', '清邁巴士總站（Arcade 2）', 'attraction', 10],
  ['Chang Phuak Bus Station', 'Chang Phuak 巴士站', 'attraction', 1],
  ['Chiang Mai Zoo', '清邁動物園', 'fun', 80],
  ['Chiang Mai Night Safari', '清邁夜間動物園', 'fun', 80],
  ['Chiang Mai University', '清邁大學', 'school', 200],
  ['Payap University', 'Payap University', 'school', 10],
  ['Royal Flora Ratchaphruek Park', '皇家花園（Rajapruek）', 'park', 80],
  ['Nong Buak Haad Park', 'Nong Buak Haad 公園', 'park', 2],
  ['Huay Kaew Arboretum', 'Huay Kaew 植物園', 'park', 10],
  ['Chiang Mai Municipal Stadium', '清邁市立體育場', 'stadium', 5],
  ['700th Anniversary of Chiangmai Stadium', '700 週年紀念體育場', 'stadium', 50],
  ['Chiang Mai City Hall', '清邁府政府', 'gov', 5],
];
/** 圖磚的 poi 裡沒有的（Nominatim） */
const EXTRA = [
  // 航廈（圖磚的點在跑道中間，算搭車時間會接到另一邊的路）
  ['清邁機場', 18.7685, 98.9687, 'airport', 200],
  ['清邁門', 18.78136, 98.98898, 'historic', 10],
  ['Suan Dok Gate', 18.78884, 98.97819, 'historic', 1],
  ['鐵橋', 18.78402, 99.00458, 'attraction', 1],
  ['真心市集 Jing Jai', 18.8081, 98.9949, 'attraction', 10],
  ['Think Park', 18.80104, 98.96738, 'attraction', 1],
  ['Ang Kaew 水庫', 18.80729, 98.95045, 'attraction', 10],
  ['蒲屏皇宮', 18.80449, 98.89945, 'historic', 10],
  ['Huay Tueng Thao 湖', 18.86789, 98.9401, 'attraction', 50],
];
/** 不收：同一間寺廟的另一個點、寺廟裡的一部分、名字不是寺廟的 */
const SKIP = /School|museum|Ubosot|Wihan|Stupa|Parking|^Wat Phrathat Doi Suthep$|^Wat Hua Nong$/i;

const dec = new TextDecoder();
const vi = (b, o) => {
  let r = 0;
  let s = 0;
  let c;
  do {
    c = b[o.p++];
    r += (c & 127) * 2 ** s;
    s += 7;
  } while (c & 128);
  return r;
};
const zz = (n) => (n >> 1) ^ -(n & 1);
/** 一個訊息裡的欄位：[編號, 內容（長度型的是位元組，數字型的是數字）] */
function* fields(b) {
  const o = { p: 0 };
  while (o.p < b.length) {
    const k = vi(b, o);
    if ((k & 7) === 0) yield [k >> 3, vi(b, o)];
    else if ((k & 7) === 2) {
      const l = vi(b, o);
      yield [k >> 3, b.subarray(o.p, o.p + l)];
      o.p += l;
    } else o.p += (k & 7) === 1 ? 8 : 4;
  }
}
const nums = (b) => {
  const o = { p: 0 };
  const out = [];
  while (o.p < b.length) out.push(vi(b, o));
  return out;
};
function parse(buf, tx, ty, out) {
  for (const [f, layer] of fields(buf)) {
    if (f !== 3) continue;
    let name = '';
    let ext = 4096;
    const [keys, vals, feats] = [[], [], []];
    for (const [g, v] of fields(layer)) {
      if (g === 1) name = dec.decode(v);
      else if (g === 2) feats.push(v);
      else if (g === 3) keys.push(dec.decode(v));
      else if (g === 4) vals.push([...fields(v)].map(([t, x]) => (t === 1 ? dec.decode(x) : x))[0]);
      else if (g === 5) ext = v;
    }
    if (!['poi', 'park', 'aerodrome_label', 'mountain_peak'].includes(name)) continue;
    for (const ft of feats) {
      const t = {};
      let geo = null;
      for (const [g, v] of fields(ft)) {
        if (g === 2) nums(v).forEach((x, i, a) => i % 2 === 0 && (t[keys[x]] = vals[a[i + 1]]));
        else if (g === 4) geo = nums(v);
      }
      if (!t.name || !geo) continue;
      const fx = (tx + zz(geo[1]) / ext) / N;
      const fy = (ty + zz(geo[2]) / ext) / N;
      out.push({ en: t['name:latin'] || t.name_en || t.name, sub: t.subclass, lat: +((Math.atan(Math.sinh(Math.PI * (1 - 2 * fy))) * 180) / Math.PI).toFixed(5), lng: +(fx * 360 - 180).toFixed(5) });
    }
  }
}

const X = (lng) => Math.floor(((lng + 180) / 360) * N);
const Y = (lat) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * N);
const meta = await (await fetch('https://tiles.openfreemap.org/planet')).json();
const jobs = [];
for (let x = X(W); x <= X(E); x++) for (let y = Y(NN); y <= Y(S); y++) jobs.push([x, y]);
const all = [];
let next = 0;
await Promise.all(
  [0, 1, 2, 3].map(async () => {
    while (next < jobs.length) {
      const [x, y] = jobs[next++];
      const r = await fetch(meta.tiles[0].replace('{z}', Z).replace('{x}', x).replace('{y}', y));
      if (!r.ok) throw new Error(`${x}/${y} ${r.status}`);
      parse(new Uint8Array(await r.arrayBuffer()), x, y, all);
    }
  }),
);
const metres = (a, b) => Math.hypot((a[1] - b.lat) * 110574, (a[2] - b.lng) * 105400);
const out = EXTRA.map((e) => [...e]);
for (const [en, name, kind, ha] of PICK) {
  const hit = all.find((p) => p.en === en);
  if (!hit) {
    console.error('找不到', en);
    process.exitCode = 1;
    continue;
  }
  out.push([name, hit.lat, hit.lng, kind, ha]);
}
const picked = new Set(PICK.map(([en]) => en));
for (const p of all) {
  if (p.sub !== 'buddhist' || picked.has(p.en) || SKIP.test(p.en) || !/^Wat [A-Za-z' -]+$/.test(p.en)) continue;
  // 同名的、很近的（同一間寺廟標了兩次）只留一個
  if (out.some((o) => o[0] === p.en || ((o[3] === 'historic' || o[3] === 'temple') && metres(o, p) < 60))) continue;
  if (p.lat < S || p.lat > NN || p.lng < W || p.lng > E) continue;
  out.push([p.en, p.lat, p.lng, 'temple', 0]);
}
out.sort((a, b) => b[1] - a[1] || a[2] - b[2]);
writeFileSync(
  new URL('../src/pois-chiangmai.ts', import.meta.url),
  `/**
 * 清邁的地標（2026-12-23 使用者說「標記清邁的路名以及地標」）：[名稱, 緯度, 經度, 種類, 大小]，跟 pois-tw.ts 一樣的格式、一樣的比例尺規則。
 * 由 scripts/gen-pois-chiangmai.mjs 產生，不要手改。位置：OpenStreetMap（© OpenStreetMap contributors，ODbL）。
 * 台灣常見的寫中文，沒有通用中文的寫英文。「大小」只用來排誰先寫（有名的 10 以上），不是真的公頃；
 * 種類 temple 是一般的寺廟（兩百多間），排在路名後面
 */
export const CHIANG_MAI_POIS: Array<[string, number, number, string, number]> = [
${out.map(([n, lat, lng, k, h]) => `  ['${n.replace(/'/g, "\\'")}', ${lat}, ${lng}, '${k}', ${h}],`).join('\n')}
];
/** 這份地標的範圍 [南, 西, 北, 東]：畫面碰到才載入 */
export const CHIANG_MAI_BOX = [${S}, ${W}, ${NN}, ${E}] as const;
`,
);
console.log(out.length, '個地標');
