/**
 * 3D 國館的天空（v1.777 使用者說「國館支援白天晚上 支援抬頭看到太陽跟月亮」）：照現在的時間算中山公園看出去太陽、月亮在哪
 * （高度、方位；space.ts 同一套簡化公式，誤差 1、2 度；月亮扣掉人站在地表的視差），月相是真的（照太陽的方向亮一邊）。
 * 天色、光線照太陽的高度慢慢變：白天、日出日落（地平線橘色）、天剛黑（藍紫）、晚上（深藍，城市的天空不會全黑）。
 */
import { boneMoonOffset, moonPosition, subsolar } from './space';

const RAD = Math.PI / 180;
const EARTH_KM = 6371;
/** 方向（長度 1）：往東、往北、往上 */
export type Enu = [number, number, number];

const daysJ2000 = (at: Date): number => at.getTime() / 86_400_000 + 2440587.5 - 2451545.0;
const norm180 = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180;

/** 天上的東西（赤緯 dec、在哪個經度的頭頂 subLng，度；離地心 km 公里，太遠的不用算視差）從 lat、lng 的地面看過去的方向 */
function enuOf(dec: number, subLng: number, lat: number, lng: number, km = Infinity): Enu {
  const [d, s] = [dec * RAD, subLng * RAD];
  let [x, y, z] = [Math.cos(d) * Math.cos(s), Math.sin(s) * Math.cos(d), Math.sin(d)];
  const [p, l] = [lat * RAD, lng * RAD];
  if (Number.isFinite(km)) {
    // 人站在地表，不在地心（月亮差約 1 度）
    [x, y, z] = [x * km - EARTH_KM * Math.cos(p) * Math.cos(l), y * km - EARTH_KM * Math.cos(p) * Math.sin(l), z * km - EARTH_KM * Math.sin(p)];
  }
  const e = -Math.sin(l) * x + Math.cos(l) * y;
  const n = -Math.sin(p) * Math.cos(l) * x - Math.sin(p) * Math.sin(l) * y + Math.cos(p) * z;
  const u = Math.cos(p) * Math.cos(l) * x + Math.cos(p) * Math.sin(l) * y + Math.sin(p) * z;
  const len = Math.hypot(e, n, u) || 1;
  return [e / len, n / len, u / len];
}

/** 從 lat、lng 看太陽的方向 */
export function sunEnu(at: Date, lat: number, lng: number): Enu {
  const s = subsolar(at);
  return enuOf(s.lat, s.lng, lat, lng);
}

/** 從 lat、lng 看月亮的方向（黃道座標換成赤道座標，再看現在轉到哪） */
export function moonEnu(at: Date, lat: number, lng: number): Enu {
  const m = moonPosition(at);
  const n = daysJ2000(at);
  const eps = (23.439 - 0.0000004 * n) * RAD;
  const [lo, la] = [m.lon * RAD, m.lat * RAD];
  const [x, y, z] = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
  const [yq, zq] = [y * Math.cos(eps) - z * Math.sin(eps), y * Math.sin(eps) + z * Math.cos(eps)];
  const ra = Math.atan2(yq, x) / RAD;
  const gmst = 280.46061837 + 360.98564736629 * n;
  return enuOf(Math.asin(zq) / RAD, norm180(ra - gmst), lat, lng, m.dist);
}

/**
 * 從汪星看骨頭月的方向（v1.815 使用者說汪星 3D 也看得到骨頭月）：汪星的天空照台北的時間轉（跟太陽一樣），
 * 骨頭月離汪星的位置（space.ts，黃道座標）換成赤道座標，再看現在轉到哪；離得近，人站在地表的視差不算
 */
export function boneMoonEnu(at: Date, lat: number, lng: number): Enu {
  const [x, y, z] = boneMoonOffset(at);
  const len = Math.hypot(x, y, z) || 1;
  const n = daysJ2000(at);
  const eps = (23.439 - 0.0000004 * n) * RAD;
  const [yq, zq] = [(y * Math.cos(eps) - z * Math.sin(eps)) / len, (y * Math.sin(eps) + z * Math.cos(eps)) / len];
  const ra = Math.atan2(yq, x / len) / RAD;
  const gmst = 280.46061837 + 360.98564736629 * n;
  return enuOf(Math.asin(Math.max(-1, Math.min(1, zq))) / RAD, norm180(ra - gmst), lat, lng);
}

/** 恆星（赤經 ra 小時、赤緯 dec 度，J2000；到現在的歲差約 0.4 度，不算）從 lat、lng 看過去的方向 */
export function starEnu(at: Date, ra: number, dec: number, lat: number, lng: number): Enu {
  const gmst = 280.46061837 + 360.98564736629 * daysJ2000(at);
  return enuOf(dec, norm180(ra * 15 - gmst), lat, lng);
}

/** 天上的一顆星：名字、赤經（小時）、赤緯（度）、視星等、顏色 */
export interface SkyStar {
  name: string;
  ra: number;
  dec: number;
  mag: number;
  color: string;
}

/**
 * 獵戶座（v1.801 使用者說把獵戶座畫出來）：台北市區光害大，肉眼看得到的主要是這幾顆亮星。
 * 座標是 J2000（SIMBAD），星等是視星等（參宿四是變星，0～1.6，取平常的 0.4）；中文名照傳統星名（參宿一～七、觜宿一、伐三）
 */
export const ORION_STARS: SkyStar[] = [
  { name: '參宿四', ra: 5.919529, dec: 7.407064, mag: 0.42, color: '#ffb27a' },
  { name: '參宿七', ra: 5.242298, dec: -8.201639, mag: 0.13, color: '#cddbff' },
  { name: '參宿五', ra: 5.418851, dec: 6.349703, mag: 1.64, color: '#d8e2ff' },
  { name: '參宿六', ra: 5.795941, dec: -9.669606, mag: 2.06, color: '#d6e0ff' },
  { name: '參宿一', ra: 5.679313, dec: -1.942572, mag: 1.77, color: '#d6e0ff' },
  { name: '參宿二', ra: 5.603559, dec: -1.201919, mag: 1.69, color: '#d6e0ff' },
  { name: '參宿三', ra: 5.533445, dec: -0.299094, mag: 2.23, color: '#d6e0ff' },
  { name: '觜宿一', ra: 5.585632, dec: 9.934156, mag: 3.39, color: '#dbe4ff' },
  { name: '伐三', ra: 5.59055, dec: -5.9099, mag: 2.77, color: '#d6e0ff' },
];
/** 連成星座的線（ORION_STARS 的第幾顆）：頭連兩肩、肩連腰帶、腰帶三顆、腰帶連兩腳 */
export const ORION_LINES: Array<[number, number]> = [
  [7, 0],
  [7, 2],
  [0, 4],
  [2, 6],
  [4, 5],
  [5, 6],
  [4, 3],
  [6, 1],
];
/** 獵戶座大星雲（M42）：劍上一小團霧，約 4 等 */
export const ORION_NEBULA: SkyStar = { name: '獵戶座大星雲', ra: 5.588139, dec: -5.391111, mag: 4.0, color: '#c9d4ff' };
/** 「獵戶座」三個字寫在哪：星座西邊（參宿五、參宿七中間外面一點） */
export const ORION_LABEL = { ra: 5.02, dec: 1.2 };

/** 一個星座：亮星、連線（stars 的第幾顆）、一小團霧（星雲、星團：多淡、多大）、名字寫在哪、線和字照哪一顆的高度淡出 */
export interface Constellation {
  name: string;
  stars: SkyStar[];
  lines: Array<[number, number]>;
  soft: Array<{ s: SkyStar; alpha: number; px: number }>;
  label: { ra: number; dec: number };
  anchor: number;
}
export const ORION: Constellation = { name: '獵戶座', stars: ORION_STARS, lines: ORION_LINES, soft: [{ s: ORION_NEBULA, alpha: 0.2, px: 12 }], label: ORION_LABEL, anchor: 5 };
/**
 * 金牛座（2026-11-30 使用者說把金牛座也畫上去）：獵戶座西北邊，11 月晚上 7 點左右從東北東升起。座標 J2000、星等是視星等；
 * 畢宿五（金牛的眼睛，橘色）、五車五（北邊的角尖）、天關（南邊的角尖），畢宿星團排成 V 字的牛臉（γ、δ¹、ε、θ²，γ、δ¹、ε 是橘色的巨星），
 * τ 接到五車五，前腳 λ、ξ、ο；昴宿星團（七姊妹）畫一小團淡淡的光加最亮的昴宿六，不連線。連線照常見的畫法
 */
export const TAURUS_STARS: SkyStar[] = [
  { name: '畢宿五（α Tau）', ra: 4.598677, dec: 16.509303, mag: 0.86, color: '#ffbf85' },
  { name: '五車五（β Tau）', ra: 5.438198, dec: 28.607453, mag: 1.65, color: '#d8e2ff' },
  { name: '天關（ζ Tau）', ra: 5.627413, dec: 21.142544, mag: 2.97, color: '#d6e0ff' },
  { name: '昴宿六（η Tau）', ra: 3.79141, dec: 24.105136, mag: 2.87, color: '#d6e0ff' },
  { name: 'θ² Tau', ra: 4.477706, dec: 15.870889, mag: 3.4, color: '#eef0ff' },
  { name: 'γ Tau', ra: 4.32989, dec: 15.627642, mag: 3.65, color: '#ffd9a8' },
  { name: 'δ¹ Tau', ra: 4.382248, dec: 17.542514, mag: 3.76, color: '#ffd9a8' },
  { name: 'ε Tau', ra: 4.476944, dec: 19.180431, mag: 3.53, color: '#ffd9a8' },
  { name: 'τ Tau', ra: 4.704083, dec: 22.956917, mag: 4.27, color: '#d6e0ff' },
  { name: 'λ Tau', ra: 4.011338, dec: 12.490344, mag: 3.47, color: '#d6e0ff' },
  { name: 'ξ Tau', ra: 3.452819, dec: 9.732667, mag: 3.74, color: '#d6e0ff' },
  { name: 'ο Tau', ra: 3.413553, dec: 9.028861, mag: 3.6, color: '#ffe6c0' },
];
export const TAURUS: Constellation = {
  name: '金牛座',
  stars: TAURUS_STARS,
  // 北邊的角：γ → δ¹ → ε → τ → 五車五；南邊的角：γ → θ² → 畢宿五 → 天關；前腳：γ → λ → ξ → ο
  lines: [[5, 6], [6, 7], [7, 8], [8, 1], [5, 4], [4, 0], [0, 2], [5, 9], [9, 10], [10, 11]],
  soft: [{ s: { name: '昴宿星團（M45）', ra: 3.79, dec: 24.117, mag: 1.6, color: '#cfdcff' }, alpha: 0.34, px: 16 }],
  // 「金牛座」寫在牛臉南邊（畢宿五和 λ 中間下面一點）
  label: { ra: 4.3, dec: 10.6 },
  anchor: 0,
};
/**
 * 大犬座（2026-12-22 使用者說的）：獵戶座東南邊，腰帶三顆往左下延長就是天狼星（全天最亮的恆星）。
 * 座標 J2000、視星等照 HYG 星表（依巴谷衛星）；頭是 θ、γ、ι，胸口天狼星，前腳 β（軍市一），身體 ο²，後半身 δ（弧矢一）、
 * 後腳 ε（弧矢七）、ζ，尾巴 η（弧矢二）
 */
export const CANIS_MAJOR: Constellation = {
  name: '大犬座',
  stars: [
    { name: '天狼星（α CMa）', ra: 6.752481, dec: -16.716116, mag: -1.44, color: '#e4ecff' },
    { name: 'β CMa', ra: 6.378329, dec: -17.955918, mag: 1.98, color: '#d0dcff' },
    { name: 'ε CMa', ra: 6.977097, dec: -28.972084, mag: 1.5, color: '#d0dcff' },
    { name: 'δ CMa', ra: 7.139857, dec: -26.3932, mag: 1.83, color: '#fff3de' },
    { name: 'η CMa', ra: 7.401584, dec: -29.303104, mag: 2.45, color: '#d6e0ff' },
    { name: 'ζ CMa', ra: 6.338553, dec: -30.063367, mag: 3.02, color: '#d3deff' },
    { name: 'ο² CMa', ra: 7.050409, dec: -23.833291, mag: 3.02, color: '#d6e0ff' },
    { name: 'σ CMa', ra: 7.028652, dec: -27.93483, mag: 3.49, color: '#ffc995' },
    { name: 'ο¹ CMa', ra: 6.902209, dec: -24.184211, mag: 3.89, color: '#ffc995' },
    { name: 'θ CMa', ra: 6.903167, dec: -12.038628, mag: 4.08, color: '#ffd3a6' },
    { name: 'γ CMa', ra: 7.062637, dec: -15.633286, mag: 4.11, color: '#d6e0ff' },
    { name: 'ι CMa', ra: 6.935618, dec: -17.054242, mag: 4.36, color: '#d6e0ff' },
  ],
  // 頭：天狼星 → ι → γ → θ → ι；前腳：天狼星 → β；身體：天狼星 → ο² → δ；尾巴：δ → η；後腳：δ → ε → ζ
  lines: [[0, 11], [11, 10], [10, 9], [9, 11], [0, 1], [0, 6], [6, 3], [3, 4], [3, 2], [2, 5]],
  soft: [],
  label: { ra: 6.45, dec: -24 },
  anchor: 0,
};
/** 小犬座（2026-12-22 使用者說的）：獵戶座東邊、大犬座北邊，主要就南河三、南河二兩顆，加上南河二旁邊的 γ */
export const CANIS_MINOR: Constellation = {
  name: '小犬座',
  stars: [
    { name: '南河三（α CMi）', ra: 7.655033, dec: 5.224993, mag: 0.4, color: '#fff7ea' },
    { name: '南河二（β CMi）', ra: 7.452512, dec: 8.289315, mag: 2.89, color: '#d8e2ff' },
    { name: 'γ CMi', ra: 7.469387, dec: 8.92553, mag: 4.33, color: '#ffd3a6' },
  ],
  lines: [[0, 1], [1, 2]],
  soft: [],
  label: { ra: 7.8, dec: 8.5 },
  anchor: 0,
};
export const CONSTELLATIONS: Constellation[] = [ORION, TAURUS, CANIS_MAJOR, CANIS_MINOR];

/** 高度（度，地平線 0、頭頂 90） */
export const altOf = (d: Enu): number => Math.asin(Math.max(-1, Math.min(1, d[2]))) / RAD;
/** 方位（度，北 0、東 90） */
export const azOf = (d: Enu): number => ((Math.atan2(d[0], d[1]) / RAD) % 360 + 360) % 360;
/** 月亮亮的部分（0 新月～1 滿月）：太陽、月亮離得越遠越圓 */
export const moonLit = (sun: Enu, moon: Enu): number => (1 - (sun[0] * moon[0] + sun[1] * moon[1] + sun[2] * moon[2])) / 2;

/** 這個太陽高度的天色和光線（顏色是 0xRRGGBB） */
export interface SkyLook {
  /** 頭頂、地平線（霧也是這個顏色，遠的地面才接得起來）、太陽旁邊的光暈 */
  zenith: number;
  horizon: number;
  glow: number;
  /** 天空光、地面反光、強度 */
  hemiSky: number;
  hemiGround: number;
  hemiI: number;
  /** 太陽光的強度、顏色 */
  sunI: number;
  sunColor: number;
  /** 多暗（0 白天～1 晚上）：路燈亮、不照光的東西（簷下、小法）跟著變暗 */
  night: number;
}

type Key = [alt: number, zenith: number, horizon: number, glow: number, hemiSky: number, hemiGround: number, hemiI: number, sunI: number, sunColor: number];
/** 照太陽高度（度）排：晚上、天剛黑、日落、白天；中間照比例混 */
const KEYS: Key[] = [
  [-18, 0x0d1a3a, 0x283a62, 0x283a62, 0x6f84c4, 0x2c3a3a, 0.75, 0, 0xffffff],
  [-8, 0x16295a, 0x3f4f80, 0x5a5a8a, 0x7a8ac4, 0x34443a, 0.8, 0, 0xffffff],
  [-3, 0x2d4c88, 0x9a7a96, 0xd08a78, 0x9aa2cc, 0x465840, 0.85, 0, 0xffc89a],
  [0, 0x4a74b0, 0xeaa57e, 0xffb070, 0xe0d0d0, 0x5a7048, 1.15, 0.6, 0xffb27a],
  [4, 0x6593cc, 0xf0c8a4, 0xffd0a0, 0xf2eaea, 0x6f8a52, 1.45, 1.35, 0xffd6a8],
  [12, 0x76a8dc, 0xcfe0ea, 0xfff2d8, 0xeef6ff, 0x7f9a58, 1.7, 1.9, 0xfff6e6],
  [90, 0x6aa2dc, 0xcfe0ea, 0xfff6e6, 0xeef6ff, 0x7f9a58, 1.7, 1.9, 0xfff6e6],
];
const mix = (a: number, b: number, t: number): number => {
  let out = 0;
  for (const sh of [16, 8, 0]) out |= Math.round(((a >> sh) & 255) + (((b >> sh) & 255) - ((a >> sh) & 255)) * t) << sh;
  return out;
};

/** 太陽在 alt 度的天色、光線 */
export function skyLook(alt: number): SkyLook {
  let i = 0;
  while (i < KEYS.length - 2 && alt > KEYS[i + 1][0]) i++;
  const [a, b] = [KEYS[i], KEYS[i + 1]];
  const t = Math.max(0, Math.min(1, (alt - a[0]) / (b[0] - a[0])));
  const lerp = (k: number): number => a[k] + (b[k] - a[k]) * t;
  return {
    zenith: mix(a[1], b[1], t),
    horizon: mix(a[2], b[2], t),
    glow: mix(a[3], b[3], t),
    hemiSky: mix(a[4], b[4], t),
    hemiGround: mix(a[5], b[5], t),
    hemiI: lerp(6),
    sunI: lerp(7),
    sunColor: mix(a[8], b[8], t),
    // 太陽下山前一點路燈就亮了，天黑透（-6 度，民用曙光結束）全亮
    night: Math.max(0, Math.min(1, (2 - alt) / 8)),
  };
}
