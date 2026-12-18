/**
 * 3D 的狗（dogs.ts 讓牠動、park.ts 放在汪星的中山公園）：一組橢球（身體、胸、屁股、脖子、頭、嘴巴、耳朵、四隻腳、腳掌、尾巴）
 * 照姿勢（DogPose）擺好，照面向的方向從斜上方（CAM）正射投影到畫面，哪個方向都畫得出來（走向畫面上方看到背、走向你看到臉）。
 * 每個橢球畫成一個橢圓（底色）再長滿一根根的毛：像公園的草，從表面往外長、往下垂、捲一點，照光分亮、中、暗三種顏色，
 * 密密的（照畫面上多大決定幾根，整隻最多約 3000 根，背面的不畫）；遠的先畫（照每個橢球中心的深度）。
 * 眼睛、鼻子、舌頭是貼在頭上的小橢球，轉到另一邊就被頭擋住。
 * 單位是公尺，(0, 0, 0) 是四隻腳中間的地上；狗自己的座標 u 往前、v 往左、w 往上。不同的狗只換 DogLook
 */
type V = [number, number, number];

/** 一種狗長什麼樣子（基準是頭頂約 0.37 公尺的小型犬，size 照比例放大） */
export interface DogLook {
  /** 叫什麼（品種） */
  name: string;
  size: number;
  /** 毛色：亮、中（底色）、暗 */
  fur: [string, string, string];
  /** 耳朵的毛色（中），亮、暗照毛色調 */
  ear: string;
  /** 毛多長（公尺）、多捲（0～1） */
  hair: number;
  curl: number;
  /** 耳朵垂下來（drop）或豎起來（prick） */
  ears: 'drop' | 'prick';
  /** 尾巴往上捲過背（plume）或直直往後翹（straight） */
  tail: 'plume' | 'straight';
  /** 嘴巴多長（公尺） */
  muzzle: number;
  /** 臉：每隻狗不一樣的地方 */
  face: DogFace;
}

/**
 * 臉（不同的狗從這裡認出來）：eye 眼睛多大（半徑，公尺）、gap 兩眼分多開（從正前方往旁邊幾度）、up 眼睛多高（往上幾度），
 * iris 眼珠、rim 眼眶的顏色，nose 鼻子多大（半寬，公尺）和顏色，stain 淚痕的顏色（沒有是 null），
 * beard 嘴巴旁邊的毛（鬍子）多長（倍）和顏色，cheek 臉頰的毛多蓬（0 沒有～1）
 */
export interface DogFace {
  eye: number;
  gap: number;
  up: number;
  iris: string;
  rim: string;
  nose: number;
  noseColor: string;
  stain: string | null;
  beard: number;
  beardColor: string;
  cheek: number;
}

/**
 * 使用者的馬爾濟斯（小法）。v1.1043 照使用者給的大相簿重新量比例（2018～2024 年最常出現的樣子，不穿衣服）：
 * - 幾乎全白的捲毛；身體的毛剪得短、瘦瘦的，離地約 15 公分，四隻腳蓬蓬的像柱子、越下面越寬；
 * - 頭圓圓的（連耳朵寬約 22 公分），耳朵跟頭毛連成一片，垂到嘴巴高度、下緣往外翹，像鮑伯頭；
 * - 尾巴是一大把散開的長毛（約 17 公分寬），捲在背上；
 * - 臉：很黑很圓的眼睛、黑鼻子離眼睛很近，嘴巴短短的（不要太長，使用者說的），嘴邊的毛蓬蓬地往兩邊垂、跟身體一樣白（使用者說的），
 *   眼睛內側往下一道淡淡的米色淚痕；在外面常張嘴笑
 */
export const MALTESE: DogLook = {
  name: '馬爾濟斯',
  size: 1,
  fur: ['#ffffff', '#fbf9f4', '#ece6db'],
  ear: '#fcf8f1',
  hair: 0.029,
  curl: 1,
  ears: 'drop',
  tail: 'plume',
  muzzle: 0.033,
  face: { eye: 0.0132, gap: 29, up: 11, iris: '#17100b', rim: '#2b211d', nose: 0.0165, noseColor: '#1e1917', stain: '#f0e4d0', beard: 2.1, beardColor: '#fbf9f4', cheek: 1 },
};

/** 頭頂多高（公尺） */
export const dogHeight = (look: DogLook): number => 0.38 * look.size;

/**
 * 姿勢：legs 四隻腳（左前、右前、左後、右後）往前擺幾度、腳抬多高（公尺，負的是往下壓、貼在地上），bob 身體往上幾公尺，sit 坐下多少（0 站著～1 坐好），
 * lean 身體前面往下幾度（跑步時前後搖、聞的時候前面低下去），nod 脖子和頭往下低幾度，look 頭往左轉幾度，
 * ear 耳朵往後飛幾度（跑步），flap 耳朵往外、往上甩幾度（跑步時一跳一甩），wag 尾巴往左右搖幾度，tail 尾巴放下來多少（0 往上捲過背～1 垂在後面），tongue 吐舌頭，
 * lie 趴下多少（0 站著～1 整個貼地：前腳往前伸平、後腳收在身體兩側），blink 眼睛閉起來多少（眨眼、趴著睡覺），
 * lips 畫嘴唇線（站著、走路時），curl 身體捲起來多少（0～1，睡覺：前半身和屁股往左彎成一圈，頭靠到尾巴旁邊），
 * roll 翻肚（0 沒有～1 肚子朝天：整隻繞身體的長軸翻過去、背貼地，腳朝天；多一點少一點是在地上扭來扭去），
 * rear 搭腳（0 沒有～1 用後腳站起來、身體往上仰，前腳往前伸出去搭在人的腳上）；
 * 表情（2026-12-18 使用者說表情多一點、照當下的情緒）：wide 眼睛睜大（好奇、期待、興奮，0～1）、lid 上眼皮垂下來（放鬆、想睡、專心）、
 * squint 開心瞇眼（下眼皮往上推，眼睛變成彎彎的一條：被摸、翻肚）、tilt 歪頭（度，正的往左歪：好奇、聽你說話）、yawn 打哈欠（0～1：嘴巴張很大、眼睛閉起來）
 */
export interface DogPose {
  legs: Array<[number, number]>;
  bob: number;
  sit: number;
  lean: number;
  nod: number;
  look: number;
  ear: number;
  flap: number;
  wag: number;
  tail: number;
  tongue: boolean;
  /** 張嘴笑（吐一點點舌頭） */
  smile: boolean;
  lie: number;
  blink: number;
  lips: boolean;
  curl: number;
  roll: number;
  rear: number;
  wide: number;
  lid: number;
  squint: number;
  tilt: number;
  yawn: number;
}
export const STILL: DogPose = { legs: [[0, 0], [0, 0], [0, 0], [0, 0]], bob: 0, sit: 0, lean: 0, nod: 0, look: 0, ear: 0, flap: 0, wag: 0, tail: 0, tongue: false, smile: false, lie: 0, blink: 0, lips: false, curl: 0, roll: 0, rear: 0, wide: 0, lid: 0, squint: 0, tilt: 0, yawn: 0 };

const RAD = Math.PI / 180;
/** 從水平往下看幾度（跟銅像、火箭差不多，看得到背） */
const CAM = 22 * RAD;
const [CC, CS] = [Math.cos(CAM), Math.sin(CAM)];
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V, s: number): V => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V): V => mul(a, 1 / (Math.hypot(...a) || 1));
const mix = (a: V, b: V, t: number): V => add(a, mul(sub(b, a), t));
/** 照光的方向（畫面上：往右、往下、朝看的人）：左上前方 */
const LIGHT = norm([-0.5, -0.7, 0.5]);

/** 橢球：中心、三個互相垂直的半軸 */
interface Ell {
  c: V;
  a: [V, V, V];
}
const ell = (c: V, rx: number, ry: number, rz: number): Ell => ({ c, a: [[rx, 0, 0], [0, ry, 0], [0, 0, rz]] });
/**
 * 一個部位：毛多長（0 是沒有毛：眼睛、鼻子）、往下垂多少（倍，鬍子垂得多）、底色和毛的顏色（亮、中、暗）；
 * bias 是深度往前一點（貼在頭上的眼睛、鼻子畫在頭的毛上面）
 */
interface Part {
  key: string;
  e: Ell;
  fill: string;
  hair: number;
  droop?: number;
  /** 毛密幾倍（臉附近密一點，拉近時看得清楚） */
  dense?: number;
  /** 這裡的毛多捲（沒寫照 DogLook；耳朵、尾巴的長毛比較直） */
  curl?: number;
  tones: [string, string, string];
  bias?: number;
  /** 貼在表面上朝哪邊（眼睛、鼻孔、淚痕）：轉到幾乎看不到時不畫（不會凸在輪廓外面） */
  facing?: V;
}

/** 轉動：繞 v 軸（u-w 平面，正的是前面往上）、繞 w 軸（u-v 平面，正的是往左） */
const rotUW = (q: V, ang: number): V => [q[0] * Math.cos(ang) - q[2] * Math.sin(ang), q[1], q[0] * Math.sin(ang) + q[2] * Math.cos(ang)];
const rotUV = (q: V, ang: number): V => [q[0] * Math.cos(ang) - q[1] * Math.sin(ang), q[0] * Math.sin(ang) + q[1] * Math.cos(ang), q[2]];
const rotVW = (q: V, ang: number): V => [q[0], q[1] * Math.cos(ang) - q[2] * Math.sin(ang), q[1] * Math.sin(ang) + q[2] * Math.cos(ang)];
interface Xf {
  p: (q: V) => V;
  d: (q: V) => V;
}
const move = (e: Ell, x: Xf): Ell => ({ c: x.p(e.c), a: e.a.map(x.d) as [V, V, V] });
/** 繞一點轉（先 u-w 再 u-v），再交給外面那一層 */
const joint = (outer: Xf, pivot: V, uw: number, uv = 0): Xf => ({
  p: (q) => outer.p(add(rotUV(rotUW(sub(q, pivot), uw), uv), pivot)),
  d: (q) => outer.d(rotUV(rotUW(q, uw), uv)),
});

/** 調顏色：往白（t > 0）或往暗（t < 0）混 */
function shade(hex: string, t: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(t >= 0 ? v + (255 - v) * t : v * (1 + t)));
  return `#${ch.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** 照姿勢擺好的部位（狗自己的座標） */
function parts(look: DogLook, pose: DogPose): Part[] {
  const s = look.size;
  const S = (v: V): V => mul(v, s);
  const fur = look.fur;
  const earTones: [string, string, string] = [shade(look.ear, 0.6), look.ear, shade(look.ear, -0.05)];
  const sit = pose.sit;
  // 身體繞後腳連到身體的地方轉：坐下前面往上、聞和跑步時前面往下（lean），整個往下坐；走、跑時一上一下
  const P = S([-0.1, 0, 0.16]);
  const drop = (sit * 0.07 + pose.lie * 0.115 - pose.bob) * s;
  const rear = pose.rear ?? 0;
  const roll = pose.roll ?? 0;
  // 搭腳：身體以後腳為支點往上仰 REAR_DEG 度
  const body = joint({ p: (q) => [q[0], q[1], q[2] - drop], d: (q) => q }, P, (sit * 26 - pose.lean + rear * REAR_DEG) * RAD);
  // 捲起來睡覺：前半身（胸、脖子、頭、前腳）和後半身（屁股、尾巴、後腳）繞身體中間都往左彎，彎成一圈
  const curl = pose.curl * 52 * RAD;
  const fore = joint(body, S([0, 0, 0.2]), 0, curl);
  const hind = joint(body, S([0, 0, 0.2]), 0, -curl);
  // 脖子和頭繞肩膀轉：低頭聞（nod，鼻子湊到地上）、左右看（look），坐下時轉回來平平地看；捲起來時頭再往左轉、低到地上，靠到尾巴旁邊
  const neck0 = joint(fore, S([0.09, 0, 0.22]), -(pose.nod + sit * 20 + pose.curl * 22 - (pose.yawn ?? 0) * 14) * RAD, (pose.look + pose.curl * 62) * RAD);
  // 尾巴繞連到屁股的地方：往後放下來（垂在後面）、左右搖；捲起來時繞到前面
  const B = S([-0.15, 0, 0.262]);
  const tail = joint(hind, B, pose.tail * 145 * RAD, (pose.wag - pose.curl * 95) * RAD);
  const H = look.hair;
  const out: Part[] = [];
  const furry = (key: string, e: Ell, hair = H, tones = fur, fill = fur[1], dense = 1, more: Partial<Part> = {}): void => void out.push({ key, e, fill, hair, tones, dense, ...more });
  /** 臉附近的毛密一點 */
  const FACE = 2.5;
  // 身體：v1.1043 照大相簿剪短、變瘦，2026-12-18 使用者說要毛多一點、蓬一點、毛茸茸的、不要太瘦：身體加厚、毛留長（離地還是看得到腳）
  // 身上的毛密一點（3D 從側面、後面看才不會像一顆顆光滑的白球）
  const COAT = 1.6;
  // 身上的毛鬆鬆的、捲度小一點，往外蓬出去
  const loose = { curl: 0.55, droop: 1.15 };
  furry('body', move(ell(S([0, 0, 0.218]), 0.138 * s * (1 - 0.35 * pose.curl), 0.08 * s, 0.066 * s), body), H * 1.3, fur, fur[1], COAT, loose);
  furry('rump', move(ell(S([-0.095, 0, 0.214]), 0.076 * s, 0.082 * s, 0.074 * s), hind), H * 1.3, fur, fur[1], COAT, loose);
  furry('chest', move(ell(S([0.087, 0, 0.21]), 0.078 * s, 0.085 * s, 0.081 * s), fore), H * 1.35, fur, fur[1], COAT, loose);
  furry('neck', move(ell(S([0.12, 0, 0.255]), 0.057 * s, 0.07 * s, 0.07 * s), neck0), H * 1.2, fur, fur[1], COAT, loose);
  // 頭（大大圓圓、毛茸茸，頭頂一團蓬蓬的毛）、嘴巴（藏在毛裡）、臉頰、下巴的鬍子、鼻子（鼻孔、一點光澤）、眼睛、淚痕、舌頭（只有跑步時）
  const F = look.face;
  const Hc = S([0.172, 0, 0.3]);
  // 歪頭：頭繞著往前的方向（脖子接頭的地方）轉
  const tilt = (pose.tilt ?? 0) * RAD;
  const tp = add(Hc, S([-0.03, 0, -0.03]));
  const neck: Xf = tilt ? { p: (q) => neck0.p(add(rotVW(sub(q, tp), tilt), tp)), d: (q) => neck0.d(rotVW(q, tilt)) } : neck0;
  const rH = 0.075 * s;
  furry('head', move(ell(Hc, 0.071 * s, 0.079 * s, 0.073 * s), neck), H * 0.9, fur, fur[1], FACE);
  furry('crown', move(ell(add(Hc, S([-0.012, 0, 0.045])), 0.056 * s, 0.066 * s, 0.034 * s), neck), H * 1.15, fur, fur[1], FACE);
  const mu = look.muzzle + 0.006;
  const M = add(Hc, S([0.046 + look.muzzle * 0.5, 0, -0.026]));
  const beardTones: [string, string, string] = [shade(F.beardColor, 0.5), F.beardColor, shade(F.beardColor, -0.06)];
  const beard = (key: string, e: Ell, hair: number): void => void out.push({ key, e, fill: F.beardColor, hair, droop: 1.8, dense: FACE, tones: beardTones });
  // 鼻子旁邊的毛蓬蓬的（鬍子往兩邊、往下張開，鼻子像埋在一團毛裡；使用者給的照片）
  beard('muzzle', move(ell(M, mu * s, 0.05 * s, 0.035 * s), neck), H * 0.55 * F.beard);
  if (F.cheek > 0)
    for (const side of [1, -1]) furry(`cheek${side}`, move(ell(add(Hc, S([0.024, 0.043 * side, -0.034])), 0.034 * s * F.cheek, 0.032 * s * F.cheek, 0.033 * s * F.cheek), neck), H * 0.8 * F.beard, fur, fur[1], FACE);
  beard('chin', move(ell(add(M, S([-0.006, 0, -0.024])), 0.022 * s, 0.026 * s, 0.014 * s), neck), H * 0.7 * F.beard);
  const solid = (key: string, e: Ell, fill: string, bias = 0.004, facing?: V): void => void out.push({ key, e, fill, hair: 0, tones: [fill, fill, fill], bias: bias * s, facing });
  /** 貼在表面上的一片（朝 n 的方向）：半徑、往兩個方向拉長多少 */
  const patch = (c: V, n: V, r: number, sx = 1, sy = 1, tilt = 0): Ell => {
    const t1 = norm(cross(n, [0, 0, 1]));
    const t2 = cross(n, t1);
    const [a, b] = [add(mul(t1, Math.cos(tilt)), mul(t2, Math.sin(tilt))), add(mul(t1, -Math.sin(tilt)), mul(t2, Math.cos(tilt)))];
    return { c, a: [mul(n, 0.002 * s), mul(a, r * sx * s), mul(b, r * sy * s)] };
  };
  // 鼻子：大大的、有鼻孔、上面一點光澤
  const N = add(M, S([mu * 0.93, 0, 0.009]));
  const fn = norm([1, 0, 0.25]);
  solid('nose', move(ell(N, F.nose * 0.8 * s, F.nose * s, F.nose * 0.72 * s), neck), F.noseColor);
  for (const side of [1, -1]) solid(`nostril${side}`, move(patch(add(N, S([F.nose * 0.72, F.nose * 0.42 * side, -F.nose * 0.12])), fn, F.nose * 0.24, 1, 0.7), neck), '#050404', 0.0045, neck.d(fn));
  solid('noseshine', move(patch(add(N, S([F.nose * 0.55, 0, F.nose * 0.45])), norm([0.6, 0, 0.8]), F.nose * 0.3, 1.4, 0.6), neck), shade(F.noseColor, 0.35), 0.005);
  // 嘴唇線（站著、走路時）：鼻子下面一小段直的，接著一條兩端往下彎的深色嘴唇
  const yawn = pose.yawn ?? 0;
  if (yawn > 0.05) {
    // 打哈欠：嘴巴張得又大又圓，裡面一條捲起來的舌頭
    const fm = norm([1, 0, -0.3]);
    solid('mouth', move(patch(add(M, S([mu * 0.74, 0, -0.02 - 0.01 * yawn])), fm, 0.0125 * (1 + 0.45 * yawn), 1.05, 0.8 + 1.3 * yawn), neck), '#3a2022', 0.0042, neck.d(fm));
    solid('tongue', move(patch(add(M, S([mu * 0.76, 0, -0.024 - 0.017 * yawn])), fm, 0.009 * (1 + 0.3 * yawn), 1, 0.7), neck), '#e8828c', 0.0052, neck.d(fm));
  } else if (pose.smile || pose.tongue) {
    // 張嘴笑（大相簿裡在外面常這樣）：深色的嘴巴、下面露一點粉紅色的舌頭
    const fm = norm([1, 0, -0.3]);
    solid('mouth', move(patch(add(M, S([mu * 0.78, 0, -0.019])), fm, 0.0125, 1.1, 0.8), neck), '#3a2022', 0.0042, neck.d(fm));
    if (!pose.tongue) solid('tongue', move(patch(add(M, S([mu * 0.78, 0, -0.0225])), fm, 0.0085, 1, 0.75), neck), '#e8828c', 0.0052, neck.d(fm));
  } else if (pose.lips) {
    const fm = norm([1, 0, -0.35]);
    const lip = shade(F.noseColor, 0.12);
    solid('philtrum', move(patch(add(M, S([mu * 0.93, 0, -0.006])), fm, 0.0042, 0.25, 1), neck), lip, 0.0042, neck.d(fm));
    for (const side of [1, -1]) solid(`lip${side}`, move(patch(add(M, S([mu * 0.86, 0.008 * side, -0.013])), norm([1, 0.25 * side, -0.35]), 0.0095, 1, 0.22, -0.3 * side), neck), lip, 0.0042, neck.d(fm));
  }
  // 跑步、喘、喝水：舌頭伸出來
  if (pose.tongue && yawn <= 0.05) solid('tongue', move(ell(add(M, S([mu * 0.8, 0, -0.026])), 0.011 * s, 0.0095 * s, 0.006 * s), neck), '#e8828c', 0.006);
  // 眼睛：深色的眼眶、深棕色的眼珠、黑瞳孔、兩點反光（朝光的那邊）；內側往下淡淡的淚痕
  for (const side of [1, -1]) {
    const [g, u] = [F.gap * RAD, F.up * RAD];
    const n: V = [Math.cos(u) * Math.cos(g), Math.cos(u) * Math.sin(g) * side, Math.sin(u)];
    const eye = add(Hc, mul(n, rH * 0.99));
    const t1 = norm(cross(n, [0, 0, 1]));
    const t2 = cross(n, t1);
    const on = (du: number, dv: number): V => add(add(eye, mul(t1, du * s)), mul(t2, dv * s));
    // 睜大眼睛（好奇、期待）：眼睛、瞳孔大一點
    const wide = pose.wide ?? 0;
    const r = F.eye * (1 + 0.12 * wide);
    const toward = neck.d(n);
    // 淚痕：眼睛內側往下、沿著鼻子旁邊一道淡淡的米色
    if (F.stain) solid(`stain${side}`, move(patch(on(0.6 * r * side, 1.4 * r), n, r * 0.55, 0.95, 1.8, 0.35 * side), neck), F.stain, 0.003, toward);
    // 閉眼睛（眨眼、睡覺）：眼睛壓扁成一條，看不到眼珠的反光
    // 閉起來時外側往下斜一點（睏睏的，不會像在生氣）
    // 打哈欠時眼睛也閉起來；想睡、放鬆、專心的上眼皮垂下來一半（眼睛從上面壓扁、外側低一點）
    const [lid, squint] = [pose.lid ?? 0, pose.squint ?? 0];
    const shut = Math.max(pose.blink, 0.95 * yawn, 0.55 * lid);
    // 開心瞇眼：先壓扁（往上縮），瞇到一半以上畫成彎彎的一條（^ ^）
    const happy = shut < 0.5 && squint > 0.5;
    const narrow = shut < 0.5 ? Math.min(1, squint * 2) * 0.55 : 0;
    const open = 1 - 0.85 * Math.max(shut, narrow);
    const droop = -0.35 * side * shut;
    const dv = 0.3 * r * (1 - open) * (narrow > shut ? -1 : 1);
    if (happy) {
      // 五小段深色的短線沿著一段往上拱的弧排起來（兩邊往下彎）
      ['a', 'b', '', 'c', 'd'].forEach((k, i) => {
        const f = ((i - 2) / 2) * 1.05;
        solid(`eye${side}${k}`, move(patch(on(0.72 * r * Math.sin(f), 0.5 * r - 0.72 * r * Math.cos(f)), n, r * 0.34, 1, 0.42, f), neck), F.iris, 0.006, toward);
      });
    } else {
      solid(`rim${side}`, move(patch(on(0, dv), n, r * 1.16, 1, open, droop), neck), F.rim, 0.005, toward);
      solid(`eye${side}`, move(patch(on(0, dv), n, r, 1, open, droop), neck), F.iris, 0.006, toward);
    }
    if (shut < 0.5 && !happy) {
      solid(`pupil${side}`, move(patch(on(0, dv + 0.04 * r * open), n, r * (0.66 + 0.08 * wide), 1, open), neck), '#070505', 0.007, toward);
      solid(`shine${side}`, move(patch(on(-0.3 * r, dv - 0.34 * r * open), n, r * 0.28 * Math.min(1, 0.4 + open)), neck), '#ffffff', 0.008, toward);
      solid(`glint${side}`, move(patch(on(0.32 * r, dv + 0.36 * r * open), n, r * 0.12 * Math.min(1, 0.4 + open)), neck), '#ffffff', 0.009, toward);
    }
  }
  // 耳朵：垂下來的（跑步時往後飛、往外甩），或豎起來的
  for (const side of [1, -1]) {
    if (look.ears === 'drop') {
      // 從頭頂兩側（眼睛後面）長出來，貼著頭長長垂下來，又寬又蓬的捲毛垂到嘴巴、下巴的高度，下面往外張開一點（使用者給的照片）
      // 下緣蓬蓬地往外翹，像剪了鮑伯頭（大相簿裡最常的樣子）：上半貼著頭，下半是往外散開的長毛
      const c = add(Hc, S([-0.016, 0.068 * side, 0.004]));
      // 以耳朵上緣為支點：往後飛（ear）、往外往上甩（flap，左耳往左、右耳往右）
      const pivot = add(c, S([0, 0, 0.05]));
      const out = (q: V): V => rotUW(rotVW(q, side * pose.flap * RAD), -pose.ear * RAD);
      const ear: Xf = { p: (q) => neck.p(add(out(sub(q, pivot)), pivot)), d: (q) => neck.d(out(q)) };
      // 長軸往上是往頭裡面靠（上面貼著頭），往下是往外（下面像鐘一樣散開）
      const strands = { curl: 0.3, droop: 1.5 };
      furry(`ear${side}`, move({ c, a: [[0.042 * s, 0, 0], [0, 0.03 * s, 0], [0, -0.018 * s * side, 0.056 * s]] }, ear), H * 1.1, earTones, look.ear, 1.7, strands);
      furry(`ear${side}tip`, move({ c: add(c, S([0.002, 0.014 * side, -0.038])), a: [[0.045 * s, 0, 0], [0, 0.033 * s, -0.004 * s * side], [0, -0.012 * s * side, 0.032 * s]] }, ear), H * 1.35, earTones, look.ear, 2, strands);
    } else furry(`ear${side}`, move(ell(add(Hc, S([-0.005, 0.042 * side, 0.072])), 0.02 * s, 0.012 * s, 0.045 * s), neck), H * 0.5, earTones, look.ear);
  }
  // 尾巴：一串長毛往上捲過背，或直直往後翹
  const knots: Array<[V, number]> =
    look.tail === 'plume'
      ? [[[-0.014, 0, 0.03], 0.026], [[-0.022, 0, 0.07], 0.036], [[0.008, 0, 0.098], 0.044], [[0.05, 0, 0.088], 0.04], [[0.078, 0, 0.052], 0.028]]
      : [[[-0.035, 0, 0.02], 0.016], [[-0.07, 0, 0.045], 0.014]];
  // 一大把散開的長毛（約 17 公分寬），捲過背往前、往兩邊垂
  knots.forEach(([q, r], i) => furry(`tail${i}`, move(ell(add(B, S(q)), r * s, r * s * 1.05, r * s), tail), H * (look.tail === 'plume' ? 1.9 : 1.4), fur, fur[1], 1.2, look.tail === 'plume' ? { curl: 0.35, droop: 1.4 } : {}));
  // 腳（像穿了毛褲）：照姿勢前後擺、抬起來；坐下時前腳直直撐著地、後腳往前折，屁股旁邊一團大腿
  const legR = 0.035 * s;
  const hips: Array<[number, number, boolean]> = [[0.09, 0.047, true], [0.09, -0.047, true], [-0.1, 0.048, false], [-0.1, -0.048, false]];
  hips.forEach(([u, v, front], i) => {
    const [deg, lift] = pose.legs[i] ?? [0, 0];
    const hip = (front ? fore : hind).p(S([u, v, 0.16]));
    const th = deg * RAD;
    // 腳從連到身體的地方到地上；往前伸很多時（伸懶腰）照腳的長度伸出去，腳往下壓（lift 是負的）就貼在地上；翻肚時腳往兩邊張開
    const L = Math.max(0.02 * s, hip[2], 0.17 * s * Math.abs(Math.sin(th)));
    const spread = hip[1] * Math.min(1, roll) * (front ? 0.4 : 1);
    const step: V = [hip[0] + L * Math.sin(th), hip[1] + spread, Math.max(0, hip[2] - L * Math.cos(th) + lift * s)];
    // 搭腳：前腳從肩膀照腳的長度往前伸出去（搭在人的腳上）
    const reach: V = [hip[0] + 0.135 * s * Math.sin(th), hip[1], hip[2] - 0.135 * s * Math.cos(th)];
    const sat: V = [hip[0] + (front ? 0.015 : 0.1) * s, hip[1], 0];
    // 趴著：後腳收在身體兩側（腳掌往前），前腳照姿勢往前伸平
    const lay: V = [hip[0] + 0.09 * s, hip[1] * 1.5, 0];
    const foot = front ? mix(mix(step, sat, sit), reach, rear) : mix(mix(step, sat, sit), lay, pose.lie);
    const end: V = [foot[0], foot[1], foot[2] + 0.02 * s];
    const dir = sub(end, hip);
    const len = Math.hypot(...dir);
    const a1 = mul(dir, 0.5 + legR / (len || 1));
    const a3 = mul(norm(cross(dir, [0, 1, 0])), legR);
    const key = `leg${front ? 'f' : 'h'}${v > 0 ? 'l' : 'r'}`;
    furry(key, { c: mix(hip, end, 0.5), a: [a1, [0, legR, 0], a3] }, H * 0.95);
    // 小腿蓬蓬的、越下面越寬，腳掌圓圓一團
    const up = norm(sub(hip, end));
    furry(`${key}cuff`, { c: add(mix(end, hip, 0.2), mul(up, 0.006 * s)), a: [mul(up, 0.047 * s), [0, 0.039 * s, 0], mul(norm(cross(up, [0, 1, 0])), 0.041 * s)] }, H * 0.95);
    furry(`${key}paw`, ell(add(foot, S([0.01, 0, 0.022])), 0.043 * s, 0.037 * s, 0.023 * s), H * 0.6);
    const fold = Math.max(sit, pose.lie);
    if (!front && fold > 0.05) furry(`${key}thigh`, ell(add(hip, S([0.015, v > 0 ? 0.03 : -0.03, -0.012])), 0.075 * s * fold, 0.045 * s * fold, 0.062 * s * fold), H * 0.8);
  });
  if (roll <= 0) return out;
  // 翻肚：照上面擺好（站著、腳收起來），整隻繞身體的長軸翻 ROLL_DEG 度（往右邊翻過去），身體中間降到背貼著地的高度
  const zb = 0.218 * s - drop;
  const zt = zb + (ROLL_Z * s - zb) * Math.min(1, roll * 1.8);
  const ang = roll * ROLL_DEG * RAD;
  const flip: Xf = { p: (q) => add(rotVW(sub(q, [0, 0, zb]), ang), [0, 0, zt]), d: (q) => rotVW(q, ang) };
  return out.map((p) => ({ ...p, e: move(p.e, flip), facing: p.facing && flip.d(p.facing) }));
}
/** 搭腳時身體往上仰幾度；翻肚翻幾度（比 180 少一點，有點側躺）、肚子朝天時身體中間離地多高 */
const REAR_DEG = 58;
const ROLL_DEG = 174;
const ROLL_Z = 0.1;

/**
 * 3D 公園用：照姿勢擺好的每個部位（狗自己的座標：往前、往左、往上，公尺）：橢球的中心和三個半軸、顏色、毛多長、
 * 貼在表面上的往外多少（bias）、朝哪邊（facing，眼睛、鼻孔、淚痕、嘴唇）
 */
export function dogParts(
  look: DogLook,
  pose: DogPose,
): Array<{ key: string; c: V; a: [V, V, V]; fill: string; hair: number; bias: number; facing?: V; tones: [string, string, string]; droop: number; dense: number; curl: number }> {
  return parts(look, pose).map((p) => ({ key: p.key, c: p.e.c, a: p.e.a, fill: p.fill, hair: p.hair, bias: p.bias ?? 0, facing: p.facing, tones: p.tones, droop: p.droop ?? 1, dense: p.dense ?? 1, curl: p.curl ?? look.curl }));
}
/** 3D 公園用：每個部位的毛長在哪（跟雷達上的同一批：單位球上的方向、捲的方向、長短） */
export const dogHairRoots = (key: string, n: number): Array<{ s: V; curl: number; len: number }> => hairsOf(key, n);
/** 3D 公園用：橢球的表面積（照面積分配毛） */
export const dogPartArea = (a: [V, V, V]): number => area({ c: [0, 0, 0], a });

/** 固定的亂數（同一根毛每一格都在同一個地方） */
function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** 每個部位的毛長在哪（單位球上隨機的方向，取前幾根還是平均分布）、捲的方向、長短 */
type Hair = { s: V; curl: number; len: number };
const roots = new Map<string, Hair[]>();
function hairsOf(key: string, n: number): Hair[] {
  const had = roots.get(key) ?? [];
  if (had.length >= n) return had;
  let seed = 7;
  for (const ch of key) seed = Math.imul(seed ^ ch.charCodeAt(0), 2654435761);
  const r = mulberry(seed);
  const list: Hair[] = [];
  // 從頭重抽（同一個 seed，前面的跟原來一樣），抽到夠多
  const want = Math.max(n, had.length * 2, 64);
  for (let i = 0; i < want; i++) {
    const z = r() * 2 - 1;
    const t = r() * 2 * Math.PI;
    const q = Math.sqrt(1 - z * z);
    list.push({ s: [q * Math.cos(t), q * Math.sin(t), z], curl: r() * 2 - 1, len: 0.7 + r() * 0.5 });
  }
  roots.set(key, list);
  return list;
}
/** 橢球的表面積（Knud Thomsen 近似） */
function area(e: Ell): number {
  const [a, b, c] = e.a.map((x) => Math.hypot(...x));
  const p = 1.6;
  return 4 * Math.PI * (((a * b) ** p + (a * c) ** p + (b * c) ** p) / 3) ** (1 / p);
}
/** 整隻最多幾根毛（背面的不畫，畫出來的大約一半） */
const MAX_HAIRS = 3600;

/**
 * 畫一隻狗（SVG，單位是畫面像素，(0, 0) 是腳下的地上、往下是正的）：yaw 是牠在畫面上面向哪邊（順時針、0 是往畫面上方走），
 * k 是每公尺幾像素。毛長滿整個身體：畫面上小的時候約每 1.6 像素一根，拉近時整隻最多 MAX_HAIRS 根（毛間距跟著變大，毛比間距長很多，還是蓋滿）
 */
export function dogSvg(look: DogLook, pose: DogPose, yaw: number, k: number): string {
  const [cy, sy] = [Math.cos(yaw * RAD), Math.sin(yaw * RAD)];
  /** 狗的座標 → 畫面（往右、往下，公尺）和朝看的人的深度 */
  const view = (q: V): V => {
    const X = q[0] * sy - q[1] * cy;
    const Y = q[0] * cy + q[1] * sy;
    return [X, -(q[2] * CC + Y * CS), -Y * CC + q[2] * CS];
  };
  const f = (v: number): string => v.toFixed(1);
  // 轉到幾乎看不到的眼睛、鼻孔、淚痕不畫
  const all = parts(look, pose).filter((p) => !p.facing || view(p.facing)[2] > 0.18 * Math.hypot(...p.facing));
  const furred = all.filter((p) => p.hair > 0);
  const total = furred.reduce((sum, p) => sum + area(p.e) * (p.dense ?? 1), 0);
  // 毛根的間距（公尺）：畫面上 1.6 像素，整隻最多 MAX_HAIRS 根
  const gap = Math.max(1.6 / k, Math.sqrt(total / MAX_HAIRS));
  const w = Math.max(0.4, Math.min(2, 0.006 * k));
  /** 橢球投影到畫面是橢圓：半軸投影後的 2×2 形狀矩陣分解成兩個半徑和轉角 */
  const oval = (e: Ell, fill: string): string => {
    const c = view(e.c);
    let [a, b, d] = [0, 0, 0];
    for (const ax of e.a) {
      const p = view(ax);
      a += p[0] * p[0];
      b += p[0] * p[1];
      d += p[1] * p[1];
    }
    const m = (a + d) / 2;
    const r = Math.sqrt(((a - d) / 2) ** 2 + b * b);
    const ang = (0.5 * Math.atan2(2 * b, a - d)) / RAD;
    const [rx, ry] = [Math.sqrt(m + r) * k, Math.sqrt(Math.max(0, m - r)) * k];
    if (rx < 0.05) return '';
    return `<ellipse cx="${f(c[0] * k)}" cy="${f(c[1] * k)}" rx="${f(rx)}" ry="${f(Math.max(0.05, ry))}" transform="rotate(${ang.toFixed(1)} ${f(c[0] * k)} ${f(c[1] * k)})" fill="${fill}" />`;
  };
  const items = all.map((p) => {
    let svg = oval(p.e, p.fill);
    if (p.hair > 0) {
      // 一根根的毛：從表面往外長、往下垂、捲一點，背對看的人的不畫，照光分三種顏色
      const d = ['', '', ''];
      const curl = p.curl ?? look.curl;
      const r2 = p.e.a.map((ax) => dot(ax, ax));
      const n = Math.ceil((area(p.e) * (p.dense ?? 1)) / (gap * gap));
      const hs = hairsOf(p.key, n);
      for (let i = 0; i < n; i++) {
        const h = hs[i];
        const root = add(p.e.c, add(add(mul(p.e.a[0], h.s[0]), mul(p.e.a[1], h.s[1])), mul(p.e.a[2], h.s[2])));
        const nr = norm(add(add(mul(p.e.a[0], h.s[0] / r2[0]), mul(p.e.a[1], h.s[1] / r2[1])), mul(p.e.a[2], h.s[2] / r2[2])));
        const nv = view(nr);
        if (nv[2] < -0.25) continue;
        const L = dot(nv, LIGHT);
        const tone = L > 0.2 ? 0 : L > -0.55 ? 1 : 2;
        const len = p.hair * h.len;
        const side = norm(Math.abs(nr[2]) > 0.95 ? cross(nr, [1, 0, 0]) : cross(nr, [0, 0, 1]));
        // 捲的毛彎成 C 字（往旁邊彎），直的毛往外長再往下垂
        const a = view(sub(root, mul(nr, len * 0.25)));
        const ctl = view(add(add(root, mul(nr, len * (0.6 + 0.3 * curl))), mul(side, len * curl * 0.9 * h.curl)));
        const droop = p.droop ?? 1;
        const tip = view(add(add(root, mul(nr, len * (0.65 - 0.25 * curl))), [0, 0, -len * (0.45 - 0.15 * curl) * droop]));
        d[tone] += `M${f(a[0] * k)} ${f(a[1] * k)}Q${f(ctl[0] * k)} ${f(ctl[1] * k)} ${f(tip[0] * k)} ${f(tip[1] * k)}`;
      }
      // 暗的先畫、亮的蓋在上面
      for (const i of [2, 1, 0]) if (d[i]) svg += `<path d="${d[i]}" fill="none" stroke="${p.tones[i]}" stroke-width="${w.toFixed(2)}" stroke-linecap="round" />`;
    }
    return { d: view(p.e.c)[2] + (p.bias ?? 0), key: p.key, svg };
  });
  items.sort((a, b) => a.d - b.d);
  // 地上的影子（橢圓，跟著身體轉）
  const shadow = oval({ c: [0, 0, 0], a: [[0.21 * look.size, 0, 0], [0, 0.1 * look.size, 0], [0, 0, 0]] }, '#000').replace('<ellipse', '<ellipse class="dog-shadow"');
  return shadow + items.map((it) => `<g data-part="${it.key}">${it.svg}</g>`).join('');
}
