/**
 * 法國北邊的海岸：皮卡第（北緯 49.9～50.6 度）和加萊、敦克爾克（北緯 50.6 度以北，到東經 2.9 度接荷蘭那一塊 netherlands.ts）。
 * 兩塊方框（陸地不能跟荷蘭那一塊重疊），大區界、國界在 france.ts。
 * 資料：Natural Earth 1:10m（公有領域），web/scripts/gen-france.py 產生；格式跟 eastasia.ts 一樣（decodeRings）
 */
import { decodeRings, type RegionMap } from './geo';

const PICARDY_COAST = '49960,1172,14,25,5,25,29,40,67,129,49,65,61,33,30,32,2,36,-30,97,5,18,7,0,1,-18,12,-11,0,22,9,0,3,-40,8,-14,24,-18,14,-43,8,-7,71,7,27,21,-5,40,7,0,27,-58,40,22,88,4,15,32,27,-29,25,-3,0,3421,-700,0,0,-4116,60,288';
const PICARDY_LINES = '';
const PICARDY_REGIONS: Array<[string, number, number]> = [

];
const PICARDY_CITIES: Array<[string, number, number]> = [

];
const CALAIS_COAST = '50698,1564,19,4,73,39,60,-25,19,0,15,33,5,39,37,43,17,33,54,191,-3,18,13,36,12,158,41,184,-5,68,13,83,37,111,65,137,68,184,-638,0,0,-1321,98,-15';
const CALAIS_LINES = '';
const CALAIS_REGIONS: Array<[string, number, number]> = [

];
const CALAIS_CITIES: Array<[string, number, number]> = [
  ['敦克爾克', 51.0344, 2.3768],
  ['加萊', 50.9504, 1.8333],
];

/** 雷達加畫的（main.ts 的 REGION_SLOTS） */
export const PICARDY_MAP: RegionMap = { coast: decodeRings(PICARDY_COAST), lines: decodeRings(PICARDY_LINES), far: PICARDY_REGIONS, near: PICARDY_CITIES, nearKm: 100 };
export const CALAIS_MAP: RegionMap = { coast: decodeRings(CALAIS_COAST), lines: decodeRings(CALAIS_LINES), far: CALAIS_REGIONS, near: CALAIS_CITIES, nearKm: 100 };
