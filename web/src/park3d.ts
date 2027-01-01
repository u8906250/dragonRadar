/**
 * 3D 的中山公園（「3D 國館」，第一人稱走走看；大家都進得來，標記路燈、長椅要有管理 token）：
 * 照雷達同一份資料（zhongshan.ts：OpenStreetMap 的範圍、草地、步道、水面、橋、建築，正射影像判讀的樹冠、屋頂顏色、橋寬、映池石頭邊、旗台）
 * 蓋出來，平面的位置都是真的；高度大多沒有資料，是估的（下面的常數註明哪些是估的，找到資料再改）。
 * 記得上次站哪、面向哪（這個瀏覽器的 dr.park3d），下次接著走；第一次（或那裡現在站不到）從左下（西南角，光復南路那邊）的入口進去，面向南邊那條步道往東。
 * 電腦：拖曳轉頭、WASD 或方向鍵走路（Shift 快走）；手機：左下的搖桿走路、拖曳畫面轉頭。人走得到哪裡照 park.ts 的 personOk
 * （公園裡、不進建築、不下水，橋上可以），樹幹也擋。
 * 小法只在從汪星進來的時候在（地球的中山公園沒有）：跟汪星同一隻（PARK_DOGS，同一個時間在同一個地方做同一件事），
 * 照雷達上的畫法：dog.ts 同一組橢球照姿勢擺出來，表面長出一根根的毛（同一批位置）。
 * 汪星的國館外面（v1.812）：從入口走出去是荒廢了幾萬年的街道（woof-city3d.ts，國館附近 2 公里），整個畫面照汪星的大小彎（地平線很近）。
 * 標記（右上「標記」打開）：選種類（路燈、長椅、垃圾桶、其他），點地面放一個，可以轉方向、寫備註，按「儲存」存到伺服器
 * （/api/admin/park-marks，只有管理 token 能讀寫）；點已經標的可以移動、轉向、改備註、刪除。
 * 草地、地板（2026-12-08）是一塊長方形：點地面放、拖四個角拉大小、轉方向、打寬長，畫在 OSM 的草地、步道上面；
 * 樹：點航照判讀的樹再點地面就是把它移到正確的位置（原本那棵不畫），點空地是補一棵，樹冠寬可以改。
 * three.js 只在打開時才載入（main.ts 用 import()），平常的雷達不會變大
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { bodySegments, CRAWL_EYE, CROUCH_EYE, EYE, jointAt, Jumper, READY_DIP, type Motion } from './body-motion';
import { askCivicAdvice, decideCivicProposal, deleteParkMark, fetchCivicProposals, fetchEvents, fetchParkMarks, fetchPublicParkMarks, fetchWoofBuilds, rateCivicProposal, saveParkMark, woofBuilderApi, type ParkMark, type ParkMarkIn, type ParkMarkKind, type WoofBuilderApi } from './api';
import { dogHairRoots, dogPartArea, dogParts, type DogPose } from './dog';
import { DogPal, HOP_MS, palPose, type PalCritter } from './dog-pal';
import { DogLeash, ROPE_M } from './leash3d';
import { dogPose, dogTurned, happyWag, type DogSeg, type SpotKind } from './dogs';
import { arriveRocket, ARRIVE_MS, DEPART_MS, departRocket, HATCH_CENTER, moveDogs, PARK_DOGS, personOk, petDog, rocketNow, setSniffMarks, stowRocket, STOW_MS, summonRocket, SUMMON_MS } from './park';
import { cloudLayer, puffTexture, rocketModel, ROCKET_H, ROCKET_WINDOW_Y, spaceScene, type SpaceTrip } from './rocket3d';
import { countWalk, feedJerky, hasLeash, ITEM_DEFS, jerkyCount, openItems, setCoins, setFeed, spendTaxiCoin, spendTeleportCoin, TELEPORT_COST, teleportFlash } from './cards';
import { mountAdvice } from './civic-advice';
import { compassSupported, startOrientation } from './compass';
import { buildTaipei101 } from './taipei101';
import { BIG_ICON, issueName, ringBoxes, ringIcon, ringIssues, TAG_H, type IssueMark } from './issue-marks';
import { drawPlaceMarks, drawRoadMarks, kindSvg } from './earth-map-labels';
import { FramePace } from './frame-pace';
import { GrassTiles } from './grass-tiles';
import { EARTH_PLACES, layoutMap, placeAt, type EarthPlace, type PlaceMark } from './earth-places';
import { CLIMB, craftPoint, FLY_FAST, flyCam, flyStep, flyZoom, getOffSpot, homeStep, wrapAngle, type Fly, type Sky } from './woof-fly';
import { Aside, autoSpeed, badness, carGap, curbSide, DODGE_M, DRIVE_FAST, driveStep, exitSpot, laneGap, poseOn, RIDE_CAM, rideZoom, sideOf, stepKmh, sweep, TAXI_KMH, TAXI_KMH_0, TaxiRoads, type Drive, type Pose, type Side, type TaxiPath } from './taxi-road';
import { buildTaxi, CABIN_EYE, CABIN_EYE_TALL, prepareTaxi, type Taxi3d } from './taxi3d';
import { atEdge, climbStep, fallStep, grab, leap as leapOff, groundBelow, LEDGES, place as holdAt, tangent, toLocal, walkLedge, type Hold } from './tower101';
import { altOf, azOf, boneMoonEnu, CONSTELLATIONS, type Enu, moonEnu, moonLit, skyLook, starEnu, sunEnu } from './sky';
import { toWoof, WOOF_KM } from './space';
import { blockers, floorSpan, PILOT_EYE, restLevel, STEP_UP, type Craft, type Span, type WoofBuild } from './woof-build';
import type { WoofBuilds } from './woof-build3d';
import type { Builder, BuilderHost, Shot } from './woof-builder3d';
import type { WoofCity, WoofWorld } from './woof-city3d';
import { inBox, type Box, type ParkMap } from './woof-land';
import type { Civic3D, CivicSpot } from './civic3d';
import { clip, mergeSpots, SPOT_MODULES, type RadarSpot } from './radar-spots';
import type { SpotMark, Spots3D } from './radar-spots3d';
import type { EarthCell, EarthCity, EarthIndex } from './earth-city3d';
import { drifting, setWaterTime } from './water3d';
import { inLake, Wildlife } from './park-wildlife';
import { wildlife3d } from './park-wildlife3d';
import { ZHONGSHAN_PARK as Z } from './zhongshan';
import { MIN_HALF, widthSides, withWidths as alongWidths } from './zhongshan-widths';

/**
 * 影子畫到離鏡頭多遠（公尺），從七成的地方開始慢慢淡掉：影子圖只有四周一塊、每走 20 公尺挪一次，不淡掉的話
 * 馬路遠一點的地方大樓的影子會一下子出現、不見（2026-12-22 使用者說「道路有時候在移動的時候會改變 重畫之類的」）
 */
const SHADOW_FAR = 110;
/** 市政小幫手幫得上忙的地方（公尺）：先只有國館到 101 那一塊（worker 的 earth3d/xinyi.json walk），其他地方還沒有 */
const HELPER_BOX: Box = [-215, -730, 640, 215];
{
  const at = 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]';
  const src = THREE.ShaderChunk.lights_fragment_begin;
  const i = src.indexOf(at);
  const end = src.indexOf(': 1.0;', i);
  if (i >= 0 && end > 0 && !src.includes('shadowFade')) {
    const call = src.slice(src.indexOf('getShadow(', i), end).trim();
    THREE.ShaderChunk.lights_fragment_begin = `${src.slice(0, i)}float shadowFade = smoothstep( ${(SHADOW_FAR * 0.7).toFixed(1)}, ${SHADOW_FAR.toFixed(1)}, length( vViewPosition ) );
		directLight.color *= ( directLight.visible && receiveShadow && shadowFade < 1.0 ) ? mix( ${call}, 1.0, shadowFade ) : 1.0;${src.slice(end + 6)}`;
  }
}


/** 畫得順不順、現在畫多細（frame-pace.ts） */
const pace = new FramePace();

type Pt = [number, number];
/** 線上的一點和那裡的寬（公尺） */
type WP = [number, number, number];

/** 公尺座標的原點（跟 park.ts 走路的一樣）：x 往東、z 往南（北是 -z）、y 往上 */
const O: Pt = [25.0394, 121.5596];
const MY = 110_574;
const MX = 111_320 * Math.cos((O[0] * Math.PI) / 180);
/** 台北的經緯度 → 公尺（東、北） */
const en = ([lat, lng]: Pt): Pt => [(lng - O[1]) * MX, (lat - O[0]) * MY];
/** 公尺（東、北）→ 台北的經緯度 */
const ll = (e: number, n: number): Pt => [O[0] + n / MY, O[1] + e / MX];

// 高度、寬度（公尺）：國父紀念館高 30.4 公尺、每邊 100 公尺是公開的資料；橋寬、映池石頭邊的寬是正射影像量的；其他都是估的
const HALL_TOP = 30.4;
/** 紀念館屋簷多高（估的） */
const HALL_EAVE = 13;
/** 紀念館的牆從屋頂外框往內縮多少（屋簷、走廊，估的） */
const HALL_WALL_IN = 4;
/** 一般建築、很小的（短邊不到 2 公尺的柱子、小亭）多高（估的） */
const HOUSE_H = 4;
const SMALL_H = 2.6;
/**
 * 翠湖小島上的翠亨亭（照使用者給的照片估的，屋頂外框照 OSM）：台基多高、從屋簷往內縮多少；台基邊上的矮牆多高、多厚，短邊中間留多寬上台階；
 * 柱子從屋簷往內縮多少、多粗，橫樑頂多高；屋簷（長邊中間）、正脊多高，屋面多厚，四個角往上翹多少、往外多少（比例）
 */
const PAV_BASE_H = 0.6;
const PAV_BASE_IN = 0.55;
const PAV_SEAT_H = 0.45;
const PAV_SEAT_T = 0.28;
const PAV_GATE = 1.2;
const PAV_COL_IN = 1.1;
const PAV_COL_R = 0.17;
const PAV_BEAM_TOP = 3.05;
const PAV_EAVE = 3.35;
const PAV_RIDGE = 4.5;
const PAV_ROOF_T = 0.22;
const PAV_CORNER_UP = 0.4;
const PAV_FLARE = 0.05;
/** 旗桿多高（估的，跟雷達一樣）、旗台多高（估的）；台座兩層（跟雷達一樣，估的） */
const FLAG_POLE_H = 15;
const FLAG_BASE_H = 0.3;
/** 映池那一圈石頭邊：寬（量的）、多高（估的：坐的高度），水面多高（估的） */
const RIM_W = 1.35;
const RIM_H = 0.45;
const POOL_WATER = 0.2;
/** 翠湖的水面、岸多深（估的） */
const LAKE_WATER = -0.35;
const BANK_DEPTH = 0.7;
/**
 * 橋（照使用者給的翠亨亭旁曲橋的照片）：寬（正射影像量的）、橋面多高（照片上兩頭跟岸上的路差不多平，比地面高一點點，走得上去）、多厚；兩邊淺色的邊多寬；白色方石柱多粗、多高、頂上石球的半徑，
 * 柱子中心離橋邊多遠、大約幾公尺一根；朱紅色欄杆最上面那道圓橫桿多高（橋面算起）、多粗（寬度以外都是看照片估的）
 */
const BRIDGE_W = 2.6;
const BRIDGE_TOP = 0.1;
const BRIDGE_DECK_T = 0.3;
const BRIDGE_EDGE = 0.3;
const BRIDGE_POST_W = 0.26;
const BRIDGE_POST_H = 1.0;
const BRIDGE_BALL_R = 0.13;
const BRIDGE_POST_IN = 0.15;
const BRIDGE_PANEL = 2;
const BRIDGE_RAIL_H = 0.85;
const BRIDGE_RAIL_T = 0.07;
/**
 * 外圍一圈（公園外框，入口 Z.gates 斷開）：淺灰色的水泥矮牆，上面黑色的鐵欄杆（照使用者給的南邊步道照片：上下兩道橫桿、
 * 一根根尖頭的直桿、下面一帶一圈圈的花紋，每一片中間一根粗一點、頂上圓頭的柱子）；高度、寬度看照片估的
 */
const WALL_H = 0.5;
const WALL_T = 0.3;
const FENCE_H = 1.0;
const FENCE_PANEL = 2.4;
/** 入口兩邊再多拿掉幾公尺的牆（入口大一點） */
const GATE_CLEAR = 3;
/** 步道寬：照配置圖量的（zhongshan-widths.ts）；量不到、對不上的用這個（估的；OSM 只有中線） */
const PATH_W = 2;
/**
 * 南邊的櫻花步道（預設入口那一條，Z.sakuraLane）照使用者給的照片畫：深灰色的鋪面約 3.6 公尺寬，中間兩條淺色的磁磚線
 * （各 0.15 公尺寬、離中線 0.4 公尺）；寬度、線的位置看照片估的
 */
const SAKURA_W = 3.6;
const SAKURA_LINE_OFF = 0.4;
const SAKURA_LINE_W = 0.15;
/** 櫻花步道兩邊補草地：離路邊這麼多公尺內有草地，就補到草地為止 */
const SAKURA_GRASS_M = 6;
/**
 * 草（像雷達上一叢叢的草）：草地上每 GRASS_CELL 公尺一格，大多長一叢（2～4 根往上長、往兩邊散開一點的草葉，7～16 公分），
 * 只長在你附近 GRASS_NEAR 公尺內（遠的本來就小到看不到），一塊 GRASS_CHUNK 公尺、算過就記著（grass-tiles.ts）；路上不長
 */
const GRASS_CELL = 0.22;
const GRASS_NEAR = 14;
/** 立體的草叢從離你多遠開始越來越矮，到 GRASS_NEAR 沒入地面（跟遠處的平面草接起來） */
const GRASS_FADE = 6;
const GRASS_CHUNK = 5;
const GRASS_MAX = 20000;
/** 草地上那張一叢叢草的圖多大（公尺見方，重複鋪） */
const GRASS_TILE = 2;
/**
 * 銅像廣場（碑林，Z.statuePlaza）：位置照正射影像，樣子照使用者給的照片看的、大小是估的——墊高的灰色石頭平台、東邊幾階石階下到人行道
 * （南邊一道不鏽鋼扶手、兩邊各一排圓圓的矮樹叢：北邊照照片，南邊使用者說跟北邊一樣），花台是石頭邊框、種滿紅色粉紅色的花，西邊一道長長的黑色石牆（碑林），銅像坐在中間面向東邊的紀念館
 */
const PLAZA_H = 0.7;
const PLAZA_STEPS = 5;
const STEP_DEPTH = 0.32;
const STELE_WALL_H = 2.1;
const STELE_WALL_T = 0.45;
const BED_H = 0.35;
/** 花台中間那一塊米色石板（從中間花台的中心往外幾公尺）、平台上草皮邊上的石條多寬 */
const PINK_HALF = 9.7;
const LAWN_EDGE = 0.22;
/** 站在鋪面上的樹，移到多近以內的草地（再遠的是廣場上種的，留著） */
const TREE_TO_LAWN_M = 5;
/** 樹多高（估的：照樹冠大小，最高 20 公尺）、樹幹多粗 */
const treeH = (r: number): number => Math.min(20, 2.5 + 1.9 * r);
const trunkR = (r: number): number => Math.max(0.1, Math.min(0.4, r * 0.06));
/**
 * 標記畫出來的樣子照使用者給的公園照片（南邊那條步道）：路燈是黑色的細燈桿（底下一段粗一點的座），上面方形、上寬下窄的白玻璃燈箱，
 * 黑色的框和尖頂蓋、頂上一顆小圓頭；長椅（第二張照片看得清楚）是一整塊淺灰色、細細點點的花崗石，側面看像一張椅子：前面坐的地方、
 * 後面圓圓往上翹的靠背，底下往內收成比較窄的腳（BENCH_PROFILE 沿著長邊拉長）。大小是看照片估的：路燈約 4 公尺高，長椅約 1.6 公尺長
 */
const LAMP_POLE_H = 3.3;
const BENCH_LEN = 1.6;
/**
 * 石板凳（v1.803 使用者給的照片）：一塊平的淺灰色花崗石板（四個角稍微圓），底下兩塊石板當腳、離兩頭往內縮；沒有椅背，前後一樣。
 * 照片裡沒有量得到大小的東西，照一般公園石凳估：長 1.8、深 0.45、板厚 0.1、座面高 0.45 公尺，腳厚 0.17、離兩頭 0.4 公尺
 */
const SLAB = { len: 1.8, depth: 0.45, thick: 0.1, seat: 0.45, legW: 0.17, legDepth: 0.36, legIn: 0.4 };
/**
 * 長石板凳（2026-12-03 使用者給照片：國館草地邊一張長的花崗石凳）：一整塊很厚的座面石板（約跟腳一樣高）、兩塊方正的石塊腳離兩頭約六分之一，
 * 座面頂面平滑、正面和腳四周一圈平滑的邊框、中間粗粗的麻點；座面前緣底下一條暖黃色的燈，晚上把底下的地面照亮。
 * 長度使用者說兩倍長再短一點：照片裡長大約是高的 7 倍，座面高 0.45 公尺 → 長 3.2 公尺。
 * 照片裡底下墊著一塊水泥平台，試畫過但草地的草會從平台穿出來（草是另外整片長的），先不畫
 */
const SLAB_LONG = { len: 3.2, depth: 0.5, seat: 0.45, thick: 0.2, legW: 0.21, legIn: 0.54, pad: 0 };
/**
 * 販賣機（v1.805 使用者給的照片：公園裡的飲料販賣機）：白色機身，上面一大片會亮的展示窗（最上面綠色橫條、三層飲料、每層底下一排藍色按鈕燈），
 * 右邊付款的面板（小螢幕），下面紅色廣告板、出貨口，最底下深色的底座。大小照一般飲料販賣機：高 1.83、寬 1.03、深 0.72 公尺；
 * 商標、文字不畫（只照顏色）；展示窗自己會亮，晚上前面地上一圈光
 */
const VEND = { w: 1.03, h: 1.83, d: 0.72, base: 0.42 };
/** 石椅的側面（往後、往上，公尺；前面是 -）：從腳的前面往後繞一圈 */
const BENCH_PROFILE: Pt[] = [
  [-0.07, 0], [0.11, 0], [0.19, 0.14], [0.25, 0.34], [0.27, 0.55], [0.25, 0.71], [0.19, 0.79], [0.12, 0.79], [0.07, 0.73],
  [0.04, 0.6], [0.0, 0.49], [-0.07, 0.44], [-0.19, 0.43], [-0.26, 0.41], [-0.29, 0.37], [-0.27, 0.31], [-0.2, 0.22], [-0.12, 0.1],
];

/** 走多快（公尺／秒，比真的走路快一點；Shift 快走 2.5 倍）、蹲著走是用爬的（2026-12-17 使用者說要慢） */
const WALK = 2.2;
const CRAWL = 0.75;
/** 跳起來在空中：改方向、沒按方向時慢下來多快（每秒靠近的比例；跑著跳會照原本的速度往前飛） */
const AIR_TURN = 4;
const AIR_DRAG = 0.4;
/**
 * 跳、蹲下（2026-12-14 使用者說 3D 新增跳以及坐下兩種動作，之後說坐下改成蹲下；怎麼跳、姿勢在 body-motion.ts）：
 * 坐在椅子上眼睛比座面高多少、站起來蹲下多快（每秒靠近的比例）、坐下時移過去多久（毫秒）、點椅子多近才能坐（公尺）
 */
const SEAT_EYE = 0.75;
const SIT_RATE = 7;
const SEAT_MOVE_MS = 650;
const SEAT_REACH = 6;
/**
 * 可以坐的（2026-12-14 使用者說有椅子可以點選詢問要不要坐）：座位長的一半（hx）、前後深的一半（hz）、座面多高、坐的地方從中間往前多少、
 * 有沒有椅背（沒有的兩邊都能坐，面向你在的那一邊）。大小照畫的樣子（BENCH_PROFILE、SLAB、SLAB_LONG）
 */
const SEAT_MARKS: Partial<Record<ParkMarkKind, { hx: number; hz: number; seat: number; seatZ: number; back: boolean }>> = {
  bench: { hx: BENCH_LEN / 2, hz: 0.29, seat: 0.45, seatZ: 0.12, back: true },
  slab: { hx: SLAB.len / 2, hz: SLAB.depth / 2, seat: SLAB.seat, seatZ: 0, back: false },
  slablong: { hx: SLAB_LONG.len / 2, hz: SLAB_LONG.depth / 2, seat: SLAB_LONG.seat, seatZ: 0, back: false },
};
/**
 * 椅子跳得上去（2026-12-14 使用者說椅子跟映池都可以跳上去）：頂面多高（f 是從椅子中間往前多少公尺；長椅前面是座面、後面是椅背頂），
 * 站上去的範圍比椅子大 PLAT_EDGE（腳踩到邊就算；走過去也是在這裡被擋住，要跳才上得去）
 */
const SEAT_TOP: Partial<Record<ParkMarkKind, (f: number) => number>> = {
  bench: (f) => (f > -0.03 ? 0.46 : 0.79),
  slab: () => SLAB.seat,
  slablong: () => SLAB_LONG.seat,
};
const PLAT_EDGE = 0.15;
/** 擋路的標記（2026-12-14 使用者說椅子可以穿過去不太合理；椅子改成跳得上去的台子 SEAT_TOP）：長的一半、深的一半（公尺，照畫的大小）；人再多算 PERSON_R */
const SOLID_MARKS: Partial<Record<ParkMarkKind, Pt>> = {
  vending: [VEND.w / 2, VEND.d / 2],
  stele: [0.48, 0.38],
  bin: [0.25, 0.25],
};
const PERSON_R = 0.2;
/**
 * 拉近拉遠（2026-12-14 使用者說第一人稱視角拉近可拉遠，拉遠出現一個虛線的人物線條）：鏡頭最遠退到人後面幾公尺、
 * 比這個近就是第一人稱（不畫人）；滾輪一格、兩指一像素拉遠多少；鏡頭繞著轉的地方比眼睛低多少（肩膀，整個人在畫面中間）
 */
const CAM_MAX = 6;
const CAM_MIN = 1.2;
/** 開車的時候往下看多少（弧度）：從車子後面、坐在車裡；鏡頭離車子多近就換到車裡（公尺） */
const RIDE_PITCH = -0.17;
const CABIN_PITCH = -0.07;
const CABIN_NEAR = 3.2;
/** 離車子多近可以上車（公尺） */
const BOARD_M = 4.5;
const CAM_WHEEL = 0.006;
const CAM_PINCH = 0.02;
const CAM_LIFT = -0.3;
/**
 * 第一人稱再拉近：放大（像望遠鏡，2026-12-18 使用者說想拉近看小法的表情）：最多幾倍、滾輪一格（拉近拉遠的 0.6）放大幾倍的指數；
 * 放大時拖曳、方向鍵轉頭照倍數慢下來
 */
const MAG_MAX = 8;
const MAG_RATE = 0.45;
/** 走一步多遠（公尺，手腳擺一次來回是兩步） */
const STRIDE_M = 0.75;
const CRAWL_STRIDE_M = 0.4;
/** 轉頭多快：方向鍵左右每秒最多幾弧度（約 52 度，按下去 TURN_RAMP_S 秒慢慢加速）、拖曳左右每像素幾弧度（上下看照 LOOK_DRAG） */
const TURN_KEY = 0.9;
const TURN_RAMP_S = 0.35;
const TURN_DRAG = 0.0028;
const LOOK_DRAG = 0.0045;
const FAST = 2.5;
/** 手機搖桿推到底多久開始加速（秒） */
const STICK_RUN_S = 0.5;
const TAP_MAX_M = 150;

const KIND_NAME: Record<ParkMarkKind, string> = { lamp: '路燈', bench: '長椅', slab: '石板凳', slablong: '長石板凳', vending: '販賣機', bin: '垃圾桶', stele: '石碑', grass: '草地', floor: '灰色石板', ground: '地板', tree: '樹', other: '其他' };
/** 標記選單列的種類：灰色石板、地板拿掉了（2026-12-22 使用者說的）；以前標的照樣畫，選「草地」點得到、可以刪 */
const KINDS = (Object.keys(KIND_NAME) as ParkMarkKind[]).filter((k) => k !== 'floor' && k !== 'ground');
/** 草地、地板（2026-12-08 使用者說加；地板在標記那邊叫「灰色石板」）：一塊長方形，w 寬、l 長（公尺，長的那邊朝 heading），拖四個角拉大小 */
const isArea = (k: ParkMarkKind): k is AreaKind => k === 'grass' || k === 'floor' || k === 'ground';
/** 草地、灰色石板、地板（2026-12-08 使用者給截圖：映池前面那種，跟公園的地面一樣） */
type AreaKind = 'grass' | 'floor' | 'ground';
const AREA_MIN = 0.5;
const AREA_MAX = 150;
const AREA_DEFAULT = 4;
/** 草地畫在 OSM 的草地（0.02）上面、步道（0.035）下面；地板（跟公園的地面一樣）蓋過草地、在步道下面；灰色石板蓋過步道 */
const AREA_Y = { grass: 0.027, ground: 0.031, floor: 0.05 } as const;
/** 樹（2026-12-08）：w 是樹冠多寬（公尺） */
const TREE_MIN = 1;
const TREE_MAX = 30;
const TREE_DEFAULT = 6;
const round1 = (v: number): number => Math.round(v * 10) / 10;

/** 一圈經緯度在不在裡面（公尺座標，射線法） */
function inside([x, y]: Pt, r: Pt[]): boolean {
  let o = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i];
    const [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) o = !o;
  }
  return o;
}

/** 一圈往內縮 d 公尺（每個角照兩邊往內平移後的交點，太尖的角最多縮 3 倍） */
function inset(r: Pt[], d: number): Pt[] {
  const n = r.length;
  const area = r.reduce((s, [x, y], i) => s + x * r[(i + 1) % n][1] - r[(i + 1) % n][0] * y, 0);
  // 逆時針時左手邊是裡面
  const k = area > 0 ? 1 : -1;
  const nrm = (u: Pt, v: Pt): Pt => {
    const [dx, dy] = [v[0] - u[0], v[1] - u[1]];
    const l = Math.hypot(dx, dy) || 1;
    return [(-dy / l) * k, (dx / l) * k];
  };
  return r.map((p, i) => {
    const [n1, n2] = [nrm(r[(i + n - 1) % n], p), nrm(p, r[(i + 1) % n])];
    const c = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    let [mx, my] = [((n1[0] + n2[0]) * d) / (c || 1), ((n1[1] + n2[1]) * d) / (c || 1)];
    const l = Math.hypot(mx, my);
    if (l > 3 * d) [mx, my] = [(mx / l) * 3 * d, (my / l) * 3 * d];
    return [p[0] + mx, p[1] + my];
  });
}

/** 去掉重複的最後一點（OSM 的圈頭尾一樣） */
const open = (r: Pt[]): Pt[] => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r);
const ringEN = (r: Pt[]): Pt[] => open(r).map(en);

function shapeOf(ring: Pt[], holes: Pt[][] = []): THREE.Shape {
  const s = new THREE.Shape(ring.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const h of holes) s.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  return s;
}
/** 平平的一塊（公尺座標的圈）放在 y 高 */
function flatGeo(shapes: THREE.Shape[], y: number): THREE.BufferGeometry {
  const g = new THREE.ShapeGeometry(shapes);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}
/** 一圈往上長 h（從 y0 開始）：上面、側面兩種材質 */
function prismGeo(shape: THREE.Shape, y0: number, h: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0, 0);
  return g;
}
/** 一條線兩邊各 w/2 的帶子（中間的轉角每一段多 w/2 接起來，頭尾不多），放在 y 高 */
function stripGeo(lines: Pt[][], w: number, y: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const l of lines)
    for (let i = 1; i < l.length; i++) {
      const [a, b] = [l[i - 1], l[i]];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const len = Math.hypot(dx, dy);
      if (len < 0.01) continue;
      const [ux, uy] = [dx / len, dy / len];
      const [nx, ny] = [-uy * (w / 2), ux * (w / 2)];
      const [ex, ey] = [ux * (w / 2), uy * (w / 2)];
      const p0: Pt = i > 1 ? [a[0] - ex, a[1] - ey] : a;
      const p1: Pt = i < l.length - 1 ? [b[0] + ex, b[1] + ey] : b;
      const q = [
        [p0[0] + nx, p0[1] + ny],
        [p0[0] - nx, p0[1] - ny],
        [p1[0] - nx, p1[1] - ny],
        [p1[0] + nx, p1[1] + ny],
      ];
      for (const k of [0, 1, 2, 0, 2, 3]) pos.push(q[k][0], y, -q[k][1]);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
/**
 * 兩條一樣幾點的線之間的帶子（a 放在 ya 高、b 放在 yb 高；v 從 a 的 0 到 b 的 1，照 v 畫漸層）：
 * a、b 是同一條線就是直立的（橋的側面），不同的兩條平移線、一樣高就是平放的（水面、橋面）
 */
function bandGeo(a: Pt[], b: Pt[], ya: number, yb: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  for (let i = 1; i < a.length; i++) {
    const q: Array<[Pt, number, number]> = [
      [a[i - 1], ya, 0],
      [a[i], ya, 0],
      [b[i], yb, 1],
      [b[i - 1], yb, 1],
    ];
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const [p, y, v] = q[k];
      pos.push(p[0], y, -p[1]);
      uv.push(0, v);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
/** 一條線往左（d > 0）或往右平移 d 公尺（轉角斜接） */
function offsetLine(l: Pt[], d: number): Pt[] {
  const dir = (a: Pt, b: Pt): Pt => {
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / n, (b[1] - a[1]) / n];
  };
  return l.map((p, i) => {
    const u0 = dir(l[Math.max(0, i - 1)], l[Math.max(1, i)]);
    const u1 = dir(l[Math.min(l.length - 2, i)], l[Math.min(l.length - 1, i + 1)]);
    const [mx, my] = [u0[0] + u1[0], u0[1] + u1[1]];
    const m = Math.hypot(mx, my) || 1;
    // 兩段方向的平均往左轉 90 度，長度 d / cos(轉角的一半)
    const k = d / Math.max(0.3, (mx / m) * u1[0] + (my / m) * u1[1]);
    return [p[0] - (my / m) * k, p[1] + (mx / m) * k];
  });
}
/** 寬度一段段不一樣的帶子（每一點照前後兩段的方向平均往兩邊各 w/2，碰到 blocked 的地方停），放在 y 高 */
function varStripGeo(lines: WP[][], y: number, blocked?: (p: Pt, m: number) => boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const l of lines) {
    const side = widthSides(l, blocked).map((s) => [s.left, s.right]);
    for (let i = 1; i < l.length; i++) {
      const q = [side[i - 1][0], side[i - 1][1], side[i][1], side[i][0]];
      for (const k of [0, 1, 2, 0, 2, 3]) pos.push(q[k][0], y, -q[k][1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
/** 一圈的牆（從 y0 到 y1，往裡、往外都看得到） */
function wallGeo(ring: Pt[], y0: number, y1: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
    const q = [
      [a[0], y0, -a[1]],
      [b[0], y0, -b[1]],
      [b[0], y1, -b[1]],
      [a[0], y1, -a[1]],
    ];
    for (const k of [0, 1, 2, 0, 2, 3]) pos.push(...q[k]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * 屋頂：從外框（屋簷高 y0）斜斜往上接到中間的長方形（平頂，高 y1；長方形縮成一點就是尖的）。
 * 外框每一點接到長方形上最近的一點，經過長方形的角時補一塊三角形（角上就是斜脊）。c 是長方形中心（公尺），ax 是長方形的方向（單位向量），a、b 是半寬
 */
function roofGeo(ring: Pt[], c: Pt, ax: Pt, a: number, b: number, y0: number, y1: number): THREE.BufferGeometry {
  const ay: Pt = [-ax[1], ax[0]];
  const st = ([x, y]: Pt): Pt => [(x - c[0]) * ax[0] + (y - c[1]) * ax[1], (x - c[0]) * ay[0] + (y - c[1]) * ay[1]];
  const xy = ([s, t]: Pt): Pt => [c[0] + s * ax[0] + t * ay[0], c[1] + s * ax[1] + t * ay[1]];
  const clamp = ([s, t]: Pt): Pt => [Math.max(-a, Math.min(a, s)), Math.max(-b, Math.min(b, t))];
  /** 在長方形的哪幾邊上（'s+'、's-'、't+'、't-'） */
  const sides = ([s, t]: Pt): string[] => [...(s >= a - 1e-6 ? ['s+'] : []), ...(s <= -a + 1e-6 ? ['s-'] : []), ...(t >= b - 1e-6 ? ['t+'] : []), ...(t <= -b + 1e-6 ? ['t-'] : [])];
  const pos: number[] = [];
  const tri = (p: number[], q: number[], r: number[]): void => void pos.push(...p, ...q, ...r);
  const lo = (p: Pt): number[] => [p[0], y0, -p[1]];
  const hi = (p: Pt): number[] => {
    const q = xy(p);
    return [q[0], y1, -q[1]];
  };
  for (let i = 0; i < ring.length; i++) {
    const [p, q] = [ring[i], ring[(i + 1) % ring.length]];
    const [cp, cq] = [clamp(st(p)), clamp(st(q))];
    const [sp, sq] = [sides(cp), sides(cq)];
    tri(lo(p), lo(q), hi(cq));
    if (a === 0 && b === 0) continue;
    if (sp.some((x) => sq.includes(x))) tri(lo(p), hi(cq), hi(cp));
    else {
      // 經過長方形的一個角：角在 cp、cq 各自那一邊的交點
      const corner: Pt = [sp.includes('s+') || sq.includes('s+') ? a : -a, sp.includes('t+') || sq.includes('t+') ? b : -b];
      tri(lo(p), hi(cq), hi(corner));
      tri(lo(p), hi(corner), hi(cp));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** 長方形四個角（公尺座標）的中心、方向、半寬 */
function rectOf(r: Pt[]): { c: Pt; ax: Pt; a: number; b: number } {
  const c: Pt = [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
  const [dx, dy] = [r[1][0] - r[0][0], r[1][1] - r[0][1]];
  const l = Math.hypot(dx, dy) || 1;
  const ax: Pt = [dx / l, dy / l];
  const ay: Pt = [-ax[1], ax[0]];
  const ss = r.map(([x, y]) => (x - c[0]) * ax[0] + (y - c[1]) * ax[1]);
  const ts = r.map(([x, y]) => (x - c[0]) * ay[0] + (y - c[1]) * ay[1]);
  return { c, ax, a: (Math.max(...ss) - Math.min(...ss)) / 2, b: (Math.max(...ts) - Math.min(...ts)) / 2 };
}

/** 照編號固定的亂數（0～1） */
const hash = (i: number): number => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export interface Park3DOptions {
  /** 管理 token（標記路燈、長椅要有；大家都進得來，沒有 token 只看得到標好的） */
  token?: string;
  /** 從哪一邊進來：地球的中山公園沒有小法，汪星的才有 */
  world: 'earth' | 'woof';
  /** 在 3D 裡搭火箭到了另一邊（main.ts：你換到那一邊、雷達跟著換） */
  onWorld?: (to: 'earth' | 'woof') => void;
  /** 點到小法（main.ts：還沒有小法卡就拿一張） */
  onPetDog?: (id: string) => void;
  /** 爬到台北 101 的最頂端（main.ts：還沒有那張收集卡就拿一張；2026-12-29 使用者說的） */
  onTop101?: () => void;
  /** 離開的時候小法還跟著你：牠回國館了 */
  onDogHome?: () => void;
  /** 離開（at：最後站的台北經緯度、在哪一邊；main.ts 把雷達上的汪星轉到那裡） */
  onExit: (at?: [number, number], world?: 'earth' | 'woof') => void;
  /** 第一個看得到的畫面畫好了（街道要等的話是載入以後）：外面的「載入中」收起來 */
  onReady?: () => void;
  /**
   * 公民雷達的市政問題卡片點「在 3D 看」（2026-12-22 使用者說公民雷達也放 3D 連結）：進地球的 3D，不管上次停在哪，
   * 站到那則問題前面看得到它的地方、面向它（lookSpot）；ask：卡片的「到 3D 問小幫手」（問建議只在 3D 裡問，2026-12-22），小幫手出來就打開問建議
   */
  look?: { id: number; lat: number; lng: number; ask?: boolean };
  /** 地球：從這附近的路上開始（雷達中間在走得到的範圍裡面，而且離上次進 3D 的時候挪過了；沒有的話接著上次停的地方、國館） */
  near?: { lat: number; lng: number };
  /**
   * 小遊戲（2026-12-28 使用者說「也可以從3D進入遊戲」，滅鼠行動、守住果菜市場）：name 是那則市政問題的遊戲叫什麼，沒有的是 null。
   * 走到它附近下面出現按鈕（電腦按 G）、點它的圖示卡片上也有；離開 3D、玩完再回來由 main.ts 做
   */
  game?: { name: (issue: number) => string | null; play: (issue: number) => void };
}

/**
 * 一開始站的地方：左下（西南角）的入口——公園南邊那條步道（OSM）從光復南路那邊進來、穿過公園外框的地方往裡面一點，
 * 面向步道往裡面走的方向（東南東）
 */
const START: Pt = [25.0381268, 121.5577984];
const START_HEADING = 109;
/**
 * 上次在 3D 站哪、面向哪（只記在這個瀏覽器；每 2 秒有動就記一次、離開時記）；讀不到、現在站不到就從入口開始。
 * 汪星的記在 dr.park3d（就是你在汪星的位置：雷達的藍點、定位、瞬間移動，main.ts 也讀這個），地球的記在 dr.park3dEarth
 * （v1.820 起分開：3D 裡可以瞬間移動到另一邊，在地球走不會蓋掉你在汪星的位置）
 */
const LS_SPOT: Record<'earth' | 'woof', string> = { woof: 'dr.park3d', earth: 'dr.park3dEarth' };
function loadSpot(w: 'earth' | 'woof'): { at: Pt; yaw: number; pitch: number } | null {
  try {
    const v = JSON.parse(localStorage.getItem(LS_SPOT[w]) ?? 'null') as { lat?: unknown; lng?: unknown; yaw?: unknown; pitch?: unknown } | null;
    if (v && [v.lat, v.lng, v.yaw, v.pitch].every((x) => typeof x === 'number' && Number.isFinite(x))) return { at: [v.lat as number, v.lng as number], yaw: v.yaw as number, pitch: v.pitch as number };
  } catch {
    /* 沒有 localStorage（隱私模式）就從入口開始 */
  }
  return null;
}
function saveSpot(w: 'earth' | 'woof', at: Pt, yaw: number, pitch: number): void {
  try {
    localStorage.setItem(LS_SPOT[w], JSON.stringify({ lat: +at[0].toFixed(7), lng: +at[1].toFixed(7), yaw: +yaw.toFixed(3), pitch: +pitch.toFixed(3) }));
  } catch {
    /* 存不了就算了 */
  }
}
/**
 * 小法（照雷達上的畫法）：每個部位一個橢球（毛底下的身體，撐胖一點點 FUR_BASE 倍的毛長），表面長出一根根的毛（跟雷達上同一批位置：
 * 從表面往外長、捲成 C 字、往下垂，照太陽分亮中暗三種顏色），整隻 DOG_HAIRS 根照面積分；眼睛、鼻子、嘴唇往外推 FUR_PUFF 倍的毛長（在毛的外面）
 */
const FUR_PUFF = 0.55;
// 毛底下的身體只撐胖一點點（2026-12-18 使用者說要毛茸茸：毛要伸出輪廓外面，看得出一根根，不像光滑的球）
const FUR_BASE = 0.12;
/** 最暗的地方（肚子下面、毛的縫裡）剩多少光（紅、綠、藍） */
const FUR_DARK = [0.62, 0.6, 0.6];
/** 毛照畫面上朝哪邊（往右、往上、朝你）多亮：0 最暗～1 最亮，光從左上前方來 */
const furShade = (x: number, y: number, z: number): number => Math.max(0, Math.min(1, 0.4 - 0.16 * x + 0.46 * y + 0.34 * z));
const DOG_HAIRS = 6000;
/** 一根毛分幾段畫（二次曲線） */
const HAIR_SEGS = 3;
const DOG_FAR_M = 120;
/** 坐在駕駛座上的姿勢 */
const SEATED: Motion = { kind: 'chair', low: 1, crawl: 0, phase: 0, swing: 0, run: 0, bend: 0, air: 0, leap: 0, lead: 1, climb: 0 };
/** 點小法的範圍（看不到的球的半徑，公尺；5 公尺外照距離放大） */
const DOG_HIT_M = 0.45;
/** 小法的頭（眼睛）大概多高（抬頭看你時照這個算往上看幾度） */
const DOG_HEAD_Y = 0.3;
/** 離小法多近可以餵牠（公尺） */
const FEED_M = 4;
/** 小愛心 */
function heartTex(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  [cv.width, cv.height] = [64, 64];
  const g = cv.getContext('2d')!;
  g.fillStyle = '#ff8fab';
  g.beginPath();
  g.moveTo(32, 56);
  g.bezierCurveTo(2, 34, 6, 8, 22, 8);
  g.bezierCurveTo(29, 8, 32, 14, 32, 18);
  g.bezierCurveTo(32, 14, 35, 8, 42, 8);
  g.bezierCurveTo(58, 8, 62, 34, 32, 56);
  g.fill();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const wrap = (deg: number): number => ((((deg % 360) + 540) % 360) - 180);
/**
 * 汪星的弧度（openPark3D 的 bendMat）：照 three.js 的 project_vertex 算，只是先換到世界座標，照離鏡頭的水平距離 d 往下沉 d² × uBend（= 1/2R）
 */
const BEND_VERTEX = `vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
vec4 bendW = modelMatrix * mvPosition;
vec2 bendD = bendW.xz - cameraPosition.xz;
bendW.y -= dot( bendD, bendD ) * uBend;
mvPosition = viewMatrix * bendW;
gl_Position = projectionMatrix * mvPosition;`;
/** 汪星彎的時候三角形最長的邊（公尺）：只有頂點會沉下去，大三角形中間會浮起來（8 公尺差不到 2 毫米） */
const BEND_EDGE_M = 8;
/**
 * 把大三角形切小（最長的邊超過 max 就從那一邊的中點切成兩個，所有屬性跟著內插、法線重新算長度）；
 * 分組的（好幾塊形狀合在一份的草皮、上面側面不同材質的柱體）每一組各自切、組照樣留著。不用切（整個不到 max 大）、有變形動畫的不處理，回傳 null
 */
function tessellate(geo: THREE.BufferGeometry, max: number): THREE.BufferGeometry | null {
  if (Object.keys(geo.morphAttributes).length || !geo.getAttribute('position')) return null;
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  if (Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z) <= max) return null;
  const src = geo.index ? geo.toNonIndexed() : geo;
  const names = Object.keys(src.attributes);
  const attrs = names.map((n) => src.getAttribute(n));
  const pi = names.indexOf('position');
  const ni = names.indexOf('normal');
  const out: number[][] = names.map(() => []);
  type V = number[][];
  const vtx = (i: number): V => attrs.map((a) => Array.from({ length: a.itemSize }, (_, c) => a.getComponent(i, c)));
  const mid = (a: V, b: V): V =>
    a.map((arr, k) => {
      const m = arr.map((x, c) => (x + b[k][c]) / 2);
      if (k === ni) {
        const l = Math.hypot(m[0], m[1], m[2]) || 1;
        return m.map((x) => x / l);
      }
      return m;
    });
  const len2 = (a: V, b: V): number => (a[pi][0] - b[pi][0]) ** 2 + (a[pi][1] - b[pi][1]) ** 2 + (a[pi][2] - b[pi][2]) ** 2;
  let split = false;
  const stack: V[][] = [];
  const total = src.getAttribute('position').count;
  // 沒分組就當成一整組（toNonIndexed 之後組的 start、count 是頂點的位置）
  const groups = src.groups.length ? src.groups : [{ start: 0, count: total, materialIndex: 0 }];
  const outGroups: Array<{ start: number; count: number; materialIndex?: number }> = [];
  const made = (): number => out[pi].length / 3;
  for (const grp of groups) {
    const from = made();
    const end = Math.min(total, grp.start + grp.count);
    for (let i = grp.start; i + 2 < end; i += 3) {
      stack.push([vtx(i), vtx(i + 1), vtx(i + 2)]);
      while (stack.length) {
        const [a, b, c] = stack.pop()!;
        const [ab, bc, ca] = [len2(a, b), len2(b, c), len2(c, a)];
        const m = Math.max(ab, bc, ca);
        if (m <= max * max) {
          for (const v of [a, b, c]) v.forEach((arr, k) => out[k].push(...arr));
          continue;
        }
        split = true;
        // 從最長的那一邊切開（順序不變，正反面不會翻）
        if (m === ab) {
          const d = mid(a, b);
          stack.push([a, d, c], [d, b, c]);
        } else if (m === bc) {
          const d = mid(b, c);
          stack.push([a, b, d], [a, d, c]);
        } else {
          const d = mid(c, a);
          stack.push([a, b, d], [d, b, c]);
        }
      }
    }
    outGroups.push({ start: from, count: made() - from, materialIndex: grp.materialIndex });
  }
  if (!split) return null;
  const g = new THREE.BufferGeometry();
  names.forEach((n, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(out[k], attrs[k].itemSize, attrs[k].normalized)));
  if (src.groups.length) for (const grp of outGroups) g.addGroup(grp.start, grp.count, grp.materialIndex);
  return g;
}

/** 正在開著的 3D（main.ts 在 3D 裡用順幣瞬間移動時用）：換到另一邊、打開大地圖、關掉 */
export interface Park3DControl {
  setWorld: (to: 'earth' | 'woof') => void;
  openBigMap: () => boolean;
  /** 這一邊的大地圖打得開（街道載入了；道具的「地圖上選一點」用） */
  canMap: () => boolean;
  /** 現在在哪一邊 */
  world: () => 'earth' | 'woof';
  close: () => void;
}
let active3D: Park3DControl | null = null;
export const current3D = (): Park3DControl | null => active3D;

/** 打開 3D 公園（蓋在整個畫面上面），回傳關掉的函式 */
export function openPark3D(o: Park3DOptions): () => void {
  const root = document.createElement('div');
  root.className = 'p3d';
  root.innerHTML = `
    <div class="p3d-top">
      <button type="button" class="chip p3d-exit">離開</button>
      <span class="p3d-title">3D</span>
      <button type="button" class="chip p3d-items" title="道具：點順幣可以許願、瞬間移動、買雞肉乾">道具</button>
      <button type="button" class="chip p3d-map-toggle" aria-pressed="false" hidden title="打開、收起小地圖">地圖</button>
      <button type="button" class="chip p3d-mark-toggle" aria-pressed="false">標記</button>
    </div>
    <!-- 指北針（v1.800 使用者說 3D 國館放指北針）：紅色那頭指北，跟著轉頭轉；點一下轉回面向北 -->
    <button type="button" class="p3d-compass" title="指北針：點一下轉回面向北" aria-label="指北針，點一下面向北"><svg viewBox="-20 -20 40 40" aria-hidden="true"><g class="p3d-needle"><path class="needle-n" d="M0 -13 L5 0 L-5 0 Z"/><path class="needle-s" d="M0 13 L5 0 L-5 0 Z"/><text class="needle-letter" y="-14.5" text-anchor="middle">N</text></g></svg></button>
    <!-- 汪星的小地圖（v1.818 使用者說 3D 裡可以打開小地圖）：北朝上、你是中間的箭頭，點一下放大看整個 2 公里 -->
    <canvas class="p3d-minimap" hidden role="button" aria-label="小地圖，點一下放大"></canvas>
    <div class="p3d-bigmap" hidden role="dialog" aria-label="大地圖"><div class="p3d-bigrow"><canvas></canvas>
      <!-- 常去的地方（2026-12-22）：開車選目的地的時候才有，按了就出發 -->
      <div class="p3d-places" hidden role="group" aria-label="常去的地方"><b>常去的地方</b>${EARTH_PLACES.map((p, i) => (p.chip ? `<button type="button" data-place="${i}">${kindSvg(p.kind)}${p.chip}</button>` : '')).join('')}</div></div><small></small></div>
    <div class="p3d-hint"></div>
    <!-- 現況／提案切換列（2026-12-22 使用者說「建議在圖上顯示切換提案」）：走到有提案的市政問題附近出現 -->
    <div class="p3d-switch" hidden role="group" aria-label="換著看現況和提案"><button type="button" class="p3d-sw-step" data-sw="-1" aria-label="上一個">‹</button><button type="button" class="p3d-sw-now" data-sw="0"><small></small><b></b></button><button type="button" class="p3d-sw-step" data-sw="1" aria-label="下一個">›</button></div>
    <div class="p3d-cross" hidden></div>
    <div class="p3d-stick" hidden><div class="p3d-knob"></div></div>
    <!-- 小法的按鈕：跟著小法（2026-12-18，點了小法才出現）、餵小法（2026-12-17：有雞肉乾、走到小法旁邊才出現） -->
    <div class="p3d-dogacts">
      <button type="button" class="p3d-trail" hidden>跟著小法</button>
      <button type="button" class="p3d-feed" hidden></button>
      <!-- 牽繩（2026-12-29）：有牽繩、小法跟著你的時候，點牠就出現 -->
      <button type="button" class="p3d-feed p3d-leash" hidden></button>
      <button type="button" class="p3d-trail p3d-game" hidden></button>
    </div>
    <!-- 調速度（2026-12-23 使用者說「坐進車內可以調速度」）：在車上才有（CSS） -->
    <div class="p3d-speed"><div class="p3d-now"><i>目前速度</i><strong>0</strong><small>km/h</small></div><div class="p3d-alt"><i>離地</i><strong>0</strong><small>公尺</small></div><div class="p3d-limit" role="group" aria-label="上限速度：最快開多快"><button type="button" class="p3d-slower" aria-label="上限慢一點">−</button><b aria-live="polite"><i>上限速度</i><span></span><small>km/h</small></b><button type="button" class="p3d-faster" aria-label="上限快一點">＋</button></div></div>
    <!-- 跳、蹲下（2026-12-14）：標記的面板打開時收起來（CSS） -->
    <div class="p3d-acts">
      <!-- 爬 101（2026-12-22）：走到 101 的牆邊、平台的牆邊或外緣才出現；爬的時候是「放手」，滑下去的時候是「抓住」 -->
      <button type="button" class="p3d-act p3d-climb" hidden>爬</button>
      <!-- 叫車（2026-12-22）：地球的馬路邊才出現；車子停在旁邊是「上車」，開車的時候是「下車」 -->
      <button type="button" class="p3d-act p3d-taxi" hidden></button>
      <!-- 選目的地（2026-12-22）：開車的時候才有，在地圖上點一個地方，車子自動開過去 -->
      <button type="button" class="p3d-act p3d-dest" hidden></button>
      <!-- 開飛船（2026-12-29）：飛的時候才有，按著往上、往下；叫車那一顆這時候是「駕駛」「降落」「下來」 -->
      <div class="p3d-lift"><button type="button" class="p3d-act p3d-rise">上升</button><button type="button" class="p3d-act p3d-sink">下降</button></div>
      <button type="button" class="p3d-act p3d-crouch" aria-pressed="false">蹲下</button>
      <button type="button" class="p3d-act p3d-jump">跳</button>
    </div>
    <div class="p3d-panel" hidden>
      <div class="p3d-kinds">${KINDS.map((k) => `<button type="button" class="chip" data-kind="${k}">${KIND_NAME[k]}</button>`).join('')}</div>
      <div class="p3d-edit" hidden>
        <div class="p3d-row"><button type="button" class="chip p3d-rot" data-rot="-15" title="往左轉 15 度">⟲</button><button type="button" class="chip p3d-rot" data-rot="-1" title="往左轉 1 度">‹</button><button type="button" class="chip p3d-rot" data-rot="1" title="往右轉 1 度">›</button><button type="button" class="chip p3d-rot" data-rot="15" title="往右轉 15 度">⟳</button><input class="p3d-note" maxlength="60" placeholder="備註（可以不寫）" /></div>
        <div class="p3d-row p3d-size" hidden><label><span class="p3d-w-name">寬</span><input class="p3d-num p3d-w" type="number" inputmode="decimal" step="0.5" /></label><label class="p3d-l-box">長<input class="p3d-num p3d-l" type="number" inputmode="decimal" step="0.5" /></label><span>公尺</span></div>
        <div class="p3d-row"><button type="button" class="chip primary p3d-save">儲存</button><button type="button" class="chip p3d-cancel">取消</button><button type="button" class="chip p3d-del" hidden>刪除</button></div>
      </div>
      <div class="p3d-status"></div>
    </div>
    <div class="p3d-msg" hidden></div>
    <small class="p3d-attrib" hidden>街道、房子的位置：<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a></small>
    <div class="p3d-cockpit" hidden><div class="p3d-porthole"></div><div class="p3d-gauge"></div></div>
    <div class="p3d-flash"></div>`;
  document.body.appendChild(root);
  /** 現在在哪一邊（搭火箭會換） */
  let world = o.world;
  const $ = <T extends Element>(s: string): T => root.querySelector(s) as T;
  const msg = (text: string, ms = 3500): void => {
    const m = $<HTMLElement>('.p3d-msg');
    m.textContent = text;
    m.hidden = !text;
    if (text && ms) setTimeout(() => m.textContent === text && (m.hidden = true), ms);
  };

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
  } catch {
    root.remove();
    o.onExit();
    alert('這個瀏覽器不能顯示 3D（沒有 WebGL）');
    return () => {};
  }
  const touch = matchMedia('(pointer: coarse)').matches;
  // 畫得慢就自動畫粗一點（frame-pace.ts）；記在外面，再進 3D 一次不用重新試
  const finePx = Math.min(devicePixelRatio, touch ? 1.5 : 2);
  const setFine = (): void => renderer.setPixelRatio(Math.min(finePx, Math.max(0.8, finePx * pace.scale)));
  setFine();
  /** 斜著看的地面、路多清楚：手機開到最大，路上每一點要多讀十幾次圖，很慢 */
  const ANISO = Math.min(renderer.capabilities.getMaxAnisotropy(), touch ? 4 : 8);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  root.prepend(renderer.domElement);
  // 正式網站不檢查著色器有沒有寫錯（每一種材質第一次畫的時候要停下來等顯示卡回答）
  renderer.debug.checkShaderErrors = import.meta.env.DEV;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xbcd6ea);
  scene.fog = new THREE.Fog(0xcfe0ea, 140, 700);
  const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 1500);
  camera.rotation.order = 'YXZ';
  // 天空光、地面反光（帶一點草地的綠）亮一點：樹蔭下的草還是綠的（顏色、強度照現在的天色，見下面的「天空」）
  const hemi = new THREE.HemisphereLight(0xeef6ff, 0x7f9a58, 1.7);
  scene.add(hemi);
  // 太陽（晚上是月亮）照下來的方向照現在的時間（sky.ts），影子跟著變
  const sun = new THREE.DirectionalLight(0xfff6e6, 1.9);
  /** 光照下來的方向（updateSky 照太陽、月亮改） */
  const lightDir = new THREE.Vector3(-0.5, 1.1, 0.6).normalize();
  sun.castShadow = true;
  // 影子算四周 SH 公尺（跟著人每 20 公尺挪一次），SHADOW_FAR 以前就慢慢淡掉（檔案最上面），挪的時候才看不出來
  const SH = SHADOW_FAR + 16;
  const SHADOW_PX = touch ? 1536 : 3072;
  sun.shadow.mapSize.set(SHADOW_PX, SHADOW_PX);
  Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 1, far: 1000 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.00015;
  // 影子淡一點、邊緣柔和（像真的樹蔭，不是一塊黑）
  sun.shadow.intensity = 0.72;

  scene.add(sun, sun.target);

  // ---- 天空（sky.ts，v1.777）：照現在的時間是白天、黃昏還是晚上，抬頭看得到太陽、月亮（真的位置、月相）；
  // 汪星的中山公園也照台北的天空（汪星跟台北同一個時間）。一個跟著鏡頭的天空球（頭頂到地平線的顏色，地平線跟霧同色），
  // 太陽、月亮放在球裡面（鏡頭看得到的距離內），樹、建築擋得住
  const SKY_R = 1300;
  const SKY_D = 1200;
  /** 太陽、月亮畫多大（度）：真的約 0.5 度，手機上只剩幾個像素、看不出月相，畫成約 4 倍 */
  const DISC_DEG = 2.2;
  const skyGroup = new THREE.Group();
  scene.add(skyGroup);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(SKY_R, 32, 16),
    new THREE.ShaderMaterial({
      uniforms: { zenith: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, glow: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, glowAmt: { value: 1 } },
      vertexShader: 'varying vec3 vDir;\nvoid main() {\n  vDir = position;\n  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n}',
      // 地平線往頭頂變深；太陽旁邊一圈光暈（日出日落時地平線那一邊橘紅），地平線下面照地平線的顏色（遠的地面在霧裡也是這個顏色）
      fragmentShader: [
        'uniform vec3 zenith;',
        'uniform vec3 horizon;',
        'uniform vec3 glow;',
        'uniform vec3 sunDir;',
        'uniform float glowAmt;',
        'varying vec3 vDir;',
        'void main() {',
        '  vec3 d = normalize(vDir);',
        '  vec3 c = mix(horizon, zenith, pow(max(d.y, 0.0), 0.5));',
        '  float s = max(dot(d, sunDir), 0.0);',
        '  c += glow * glowAmt * (0.35 * pow(s, 8.0) * smoothstep(-0.02, 0.1, d.y) + 0.2 * pow(s, 64.0));',
        '  gl_FragColor = vec4(c, 1.0);',
        '  #include <colorspace_fragment>',
        // 晚上深藍色的漸層會一圈一圈的（色階不夠），加一點點雜訊打散
        "  gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;",
        '}',
      ].join('\n'),
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );
  // 最先畫，其他東西都蓋在上面
  dome.renderOrder = -10;
  skyGroup.add(dome);
  const domeU = (dome.material as THREE.ShaderMaterial).uniforms;
  // 太陽：白黃色的圓、外面一圈淡淡的光（中間那個圓是整張的 1/5）
  const sunDisc = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: (() => {
        const cv = document.createElement('canvas');
        [cv.width, cv.height] = [128, 128];
        const g = cv.getContext('2d')!;
        const rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
        rg.addColorStop(0, 'rgba(255,253,236,1)');
        rg.addColorStop(0.18, 'rgba(255,246,206,1)');
        rg.addColorStop(0.2, 'rgba(255,240,190,0.55)');
        rg.addColorStop(0.45, 'rgba(255,228,170,0.16)');
        rg.addColorStop(1, 'rgba(255,220,160,0)');
        g.fillStyle = rg;
        g.fillRect(0, 0, 128, 128);
        const t = new THREE.CanvasTexture(cv);
        t.colorSpace = THREE.SRGBColorSpace;
        return t;
      })(),
      depthWrite: false,
      fog: false,
    }),
  );
  sunDisc.scale.setScalar(2 * SKY_D * Math.tan(((DISC_DEG * 5) / 2) * (Math.PI / 180)));
  skyGroup.add(sunDisc);
  // 月亮：一顆球，照太陽的方向亮一邊（月相、亮的那邊朝哪都是真的）；照不到的那邊是天空的顏色（眉月的晚上淡淡看得到，地球照）。
  // 月面是 NASA 的月球地圖（LROC 彩色拼接圖，NASA SVS 的 CGI Moon Kit，公有領域）只取地球看得到的那一半（經度 ±90 度）縮成 192 px 灰階
  // （public/moon.jpg）；球的 +z 朝著你、北邊轉向天球的北極（晚上月亮會慢慢斜過去）
  const moonMap = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}moon.jpg`, () => (dirty = true));
  moonMap.colorSpace = THREE.SRGBColorSpace;
  // 汪星的天上是骨頭月（v1.815，space.ts）：同一張月面圖，中間加一個骨頭形狀的坑（一條、兩頭各兩顆圓，合成一個形狀塗一次）；圖畫好之前先用月面圖
  const boneMap = new THREE.CanvasTexture(document.createElement('canvas'));
  boneMap.colorSpace = THREE.SRGBColorSpace;
  let boneReady = false;
  const boneImg = new Image();
  boneImg.onload = () => {
    const cv = boneMap.image as HTMLCanvasElement;
    [cv.width, cv.height] = [boneImg.width, boneImg.height];
    const g = cv.getContext('2d')!;
    g.drawImage(boneImg, 0, 0);
    const [L, t] = [cv.width * 0.15, cv.height * 0.06];
    g.translate(cv.width * 0.53, cv.height * 0.46);
    g.rotate(-0.5);
    g.beginPath();
    g.rect(-L, -t / 2, 2 * L, t);
    for (const e of [-1, 1])
      for (const sd of [-1, 1]) {
        g.moveTo(e * L + t * 0.95, sd * t * 0.75);
        g.arc(e * L, sd * t * 0.75, t * 0.95, 0, Math.PI * 2);
      }
    g.fillStyle = 'rgba(62, 58, 52, 0.55)';
    g.fill('nonzero');
    boneMap.needsUpdate = true;
    boneReady = true;
    skyCheckedAt = -Infinity;
  };
  boneImg.src = `${import.meta.env.BASE_URL}moon.jpg`;
  const moonBall = new THREE.Mesh(
    new THREE.SphereGeometry(SKY_D * Math.tan((DISC_DEG / 2) * (Math.PI / 180)), 48, 32),
    new THREE.ShaderMaterial({
      uniforms: { sunDir: { value: new THREE.Vector3(0, 1, 0) }, day: { value: 0 }, ashen: { value: 0 }, map: { value: moonMap } },
      // 不管在畫面哪裡都是正圓、一樣大（2026-12-23 使用者說「看月亮視角往下移的時候 形狀會越來越橢圓」：廣角鏡頭會把畫面邊邊的球拉長）：
      // 整顆轉到像正對著看的樣子，再照它在畫面上的中心擺上去；月相、月面朝哪不變
      vertexShader: [
        'varying vec3 vN;',
        'varying vec3 vO;',
        'void main() {',
        '  vO = normal;',
        '  vN = normalize(mat3(modelMatrix) * normal);',
        '  vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);',
        '  vec3 d = normalize(c.xyz);',
        '  vec3 p = mat3(modelViewMatrix) * position;',
        // 把 d 轉到正前方（0, 0, -1）的旋轉
        '  vec3 v = cross(d, vec3(0.0, 0.0, -1.0));',
        '  p += cross(v, p) + cross(v, cross(v, p)) / max(0.001, 1.0 - d.z);',
        '  gl_Position = projectionMatrix * c;',
        '  gl_Position.xy += p.xy * vec2(projectionMatrix[0][0], projectionMatrix[1][1]) / length(c.xyz) * gl_Position.w;',
        '}',
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 sunDir;',
        'uniform float day;',
        'uniform float ashen;',
        'uniform sampler2D map;',
        'varying vec3 vN;',
        'varying vec3 vO;',
        'void main() {',
        '  vec3 o = normalize(vO);',
        // 月面的經緯度：+z 是經度 0（正對地球），往右（+x）是東經
        '  vec2 uv = vec2(0.5 + atan(o.x, o.z) / 3.14159265, 0.5 + asin(clamp(o.y, -1.0, 1.0)) / 3.14159265);',
        '  vec3 c = texture2D(map, uv).rgb;',
        // 對比拉高一點（月海、高地分得出來），整體亮一點
        '  c = clamp((c - 0.3) * 1.35 + 0.42, 0.0, 1.0);',
        '  float k = dot(normalize(vN), sunDir);',
        // 明暗交界清楚，靠近交界的地方暗一點
        '  float lit = smoothstep(-0.015, 0.03, k);',
        '  c *= mix(0.7, 1.0, smoothstep(0.0, 0.35, k));',
        // 白天：暗的月海透出天空（淡淡的），晚上整個亮；暗的那邊只有眉月的晚上淡淡看得到（地球照，ashen）
        '  float a = max(lit, ashen) * mix(1.0, 0.45 + 0.5 * c.r, day);',
        '  gl_FragColor = vec4(c, a);',
        '  #include <colorspace_fragment>',
        '}',
      ].join('\n'),
      transparent: true,
      depthWrite: false,
    }),
  );
  skyGroup.add(moonBall);
  // 獵戶座（v1.801 使用者說把獵戶座畫出來）：照現在的時間從中山公園看出去的真實位置（11 月晚上 8 點左右從東邊升起、半夜在南邊、天亮前在西邊落下），
  // 天黑才看得到，地平線附近被光害、霧擋掉慢慢變淡；亮星照星等畫大小、顏色照星的顏色（參宿四橘紅、參宿七藍白），
  // 淡淡的線連成星座、旁邊寫「獵戶座」，劍上的大星雲畫一小團霧。樹、建築擋得住（照深度畫，不寫深度）
  const STAR_D = SKY_D * 0.98;
  // 星座（sky.ts 的 CONSTELLATIONS：獵戶座 v1.801、金牛座 2026-11-30、大犬座、小犬座 2026-12-22 使用者說也畫上去）：亮星、一小團霧（星雲、星團）
  // （連接線 2026-12-18、名字 2026-12-22 使用者說拿掉）。全部的星一次畫完，不一顆一顆畫（晚上開車才不會多幾十次）
  const starList = CONSTELLATIONS.flatMap((c) => [
    ...c.stars.map((s) => ({ s, soft: 0, alpha: null as number | null, px: null as number | null })),
    ...c.soft.map((x) => ({ s: x.s, soft: 1, alpha: x.alpha as number | null, px: x.px as number | null })),
  ]);
  const starGeo = new THREE.BufferGeometry();
  const starPos = new THREE.Float32BufferAttribute(new Float32Array(starList.length * 3), 3);
  /** 畫多大（CSS 像素）、多亮、是不是一小團霧 */
  const starLook = new THREE.Float32BufferAttribute(new Float32Array(starList.length * 3), 3);
  starGeo.setAttribute('position', starPos);
  starGeo.setAttribute('look', starLook);
  starGeo.setAttribute('tint', new THREE.Float32BufferAttribute(starList.flatMap((x) => new THREE.Color(x.s.color).toArray()), 3));
  const starMat = new THREE.ShaderMaterial({
    uniforms: { px: { value: 1 } },
    vertexShader: `
      attribute vec3 look;
      attribute vec3 tint;
      uniform float px;
      varying vec3 vTint;
      varying vec2 vLook;
      void main() {
        vTint = tint;
        vLook = look.yz;
        gl_PointSize = look.x * px;
        gl_Position = look.y > 0.01 ? projectionMatrix * modelViewMatrix * vec4(position, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    // 中間亮、往外很快變淡；一小團霧淡得比較慢
    fragmentShader: `
      varying vec3 vTint;
      varying vec2 vLook;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        vec2 a = mix(vec2(0.22, 0.95), vec2(0.1, 0.8), vLook.y);
        vec2 b = mix(vec2(0.38, 0.22), vec2(0.45, 0.3), vLook.y);
        float k = r < a.x ? mix(1.0, a.y, r / a.x) : r < b.x ? mix(a.y, b.y, (r - a.x) / (b.x - a.x)) : mix(b.y, 0.0, min(1.0, (r - b.x) / (1.0 - b.x)));
        gl_FragColor = vec4(vTint, k * vLook.x);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const starDots = new THREE.Points(starGeo, starMat);
  starDots.renderOrder = -8;
  starDots.frustumCulled = false;
  // 畫得慢會自動畫粗一點（setFine）：星星在畫面上一樣大
  starDots.onBeforeRender = () => {
    starMat.uniforms.px.value = renderer.getPixelRatio();
    starMat.uniformsNeedUpdate = true;
  };
  skyGroup.add(starDots);
  /** 星等 → 畫多大（CSS 像素，中間亮的那一點約三成）、多亮（暗的星在城市裡淡一點） */
  // 2026-11-30 使用者說獵戶座太亮：小一點、淡一點（原本 17.5 − 3 × 星等、1.15 − 0.17 × 星等）
  const starPx = (mag: number): number => Math.max(4, 12 - 2 * mag);
  const starAlpha = (mag: number): number => Math.max(0.3, Math.min(0.7, 0.8 - 0.15 * mag));
  /** 天上的東西的高度：0～8 度慢慢變亮（地平線附近被光害、霧擋掉） */
  const rise = (alt: number): number => Math.max(0, Math.min(1, alt / 8));
  /** 天球的北極（世界座標：x 往東、y 往上、-z 往北），月亮的北邊朝這裡 */
  const POLE = new THREE.Vector3(0, Math.sin((O[0] * Math.PI) / 180), -Math.cos((O[0] * Math.PI) / 180));
  /** 不照光的東西（簷下、小法）：晚上跟著變暗（乘上 nightTint） */
  const unlit: Array<{ m: THREE.MeshBasicMaterial | THREE.MeshMatcapMaterial; base: THREE.Color }> = [];
  const nightTint = new THREE.Color(1, 1, 1);
  const unlitMat = (color: number | string, more: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial => {
    const m = new THREE.MeshBasicMaterial({ color, ...more });
    unlit.push({ m, base: m.color.clone() });
    m.color.multiply(nightTint);
    return m;
  };

  const mat =(color: number | string, more: THREE.MeshLambertMaterialParameters = {}): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial({ color, ...more });
  const add = (g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], cast = false): THREE.Mesh => {
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    mesh.castShadow = cast;
    scene.add(mesh);
    return mesh;
  };

  // ---- 汪星的國館外面（v1.812 使用者說汪星除了國館整個做成 3D、走出國館看到荒廢幾萬年的街道）：woof-city3d.ts，在汪星才載入（applyWorld）
  let city: WoofCity | null = null;
  /** 汪星國館外面的作品（2026-12-16 Claude 蓋的，woof-build3d.ts）：跟街道一起載入 */
  let builds: WoofBuilds | null = null;
  /** 建造小幫手（woof-builder3d.ts） */
  let builder: Builder | null = null;
  /**
   * 地球的國館外面（2026-12-21 使用者說把市議會、市政府、101 和附近的路畫出來、可以從國館走過去；其他大樓照 OSM 畫、
   * 2026-12-23 起整個大安區、信義區，12-28 起中山區都走得到）：earth-city3d.ts，在地球才載入（applyWorld）
   */
  let earthCity: EarthCity | null = null;
  let earthLoading = false;
  /** 上次停在地球的國館外面：畫面先暗著，街道載入了再站過去 */
  let earthCover = false;
  /** 公民雷達的市政問題（2026-12-21 使用者說整合進 3D，先做信義區行人遮陽傘；civic3d.ts）：跟地球的街道一起載入 */
  let civic: Civic3D | null = null;
  /** 雷達上的點（2026-12-24 使用者說把大安區、信義區雷達上的點標進 3D，中山區也是；radar-spots3d.ts）：店面前面的招牌、地圖上的圖示 */
  let spots: Spots3D | null = null;
  /**
   * 地球的市政提案（2026-12-22 使用者說小幫手替市政問題想辦法、蓋出來、大家評分、管理員決定；woof-build3d.ts 畫）：跟市政問題一起讀。
   * 同一則問題的提案可以重疊，一次只畫一個（自己換過的、採用的、分數高的、新的）
   */
  let earthBuilds: WoofBuilds | null = null;
  /** 地球的小幫手（市政小幫手，woof-builder3d.ts 的 civic） */
  let earthBuilder: Builder | null = null;
  let proposals: WoofBuild[] = [];
  /** 管理員（token 對的；小幫手問到狀態才知道）：市政小幫手的建議用管理員的 */
  let civicAdmin = false;
  /** 每一則問題換到哪一個提案（沒有是看現況）、現在畫的是哪一個 */
  const shownFor = new Map<number, number>();
  const shownNow = new Map<number, number>();
  /** 這一邊的作品、小幫手（汪星：Claude 蓋的作品；地球：市政提案） */
  const curBuilds = (): WoofBuilds | null => (world === 'woof' ? builds : earthBuilds);
  const curBuilder = (): Builder | null => (world === 'woof' ? builder : earthBuilder);
  /**
   * 照汪星的大小彎（使用者選的）：汪星很小（半徑 WOOF_KM），每個東西照離鏡頭的水平距離 d 往下沉 d²/2R，站著看地平線約 150 公尺外，
   * 遠的房子慢慢沉下去。改的是畫到畫面上的位置（頂點著色器），影子、點擊照原本的位置算（80 公尺內差不到半公尺）；
   * 天空、太陽、月亮、星星不彎。在地球 bendU 是 0（地球的材質不改）
   */
  const bendU = { value: 0 };
  const bent = new WeakSet<THREE.Material>();
  /** 看過、切過的形狀（BEND_EDGE_M） */
  const cut = new WeakSet<THREE.BufferGeometry>();
  const bendMat = (m: THREE.Material): void => {
    if (bent.has(m) || m instanceof THREE.ShaderMaterial || m instanceof THREE.SpriteMaterial) return;
    bent.add(m);
    const prev = m.onBeforeCompile;
    // 同一種材質有沒有彎要分開編譯（原本有改著色器的，例如草，也照原本的分開）
    const key = `${m.customProgramCacheKey()}|bend`;
    m.onBeforeCompile = (sh, r) => {
      prev.call(m, sh, r);
      sh.uniforms.uBend = bendU;
      sh.vertexShader = `uniform float uBend;\n${sh.vertexShader.replace('#include <project_vertex>', BEND_VERTEX)}`;
    };
    m.customProgramCacheKey = () => key;
    m.needsUpdate = true;
  };
  /**
   * 場景裡（天空以外）還沒彎的材質都彎（標記、火箭的煙這些後來才加的也會照到），大三角形切小
   * （userData.noCut 的不切：汪星的街道自己切好了、公園外面那一大片地球的地面在汪星不畫）
   */
  const bendScene = (): void => {
    const visit = (x: THREE.Object3D, noCut: boolean): void => {
      const skip = noCut || !!x.userData.noCut;
      const mm = (x as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (mm) for (const m of Array.isArray(mm) ? mm : [mm]) bendMat(m);
      if (x instanceof THREE.Mesh && !(x instanceof THREE.InstancedMesh) && !skip && !cut.has(x.geometry)) {
        const g = tessellate(x.geometry, BEND_EDGE_M);
        if (g) {
          x.geometry.dispose();
          x.geometry = g;
        }
        cut.add(x.geometry);
      }
      for (const c of x.children) visit(c, skip);
    };
    for (const c of scene.children) if (c !== skyGroup) visit(c, false);
  };

  // ---- 地面：公園外面、公園（廣場，挖掉水面）、草地、步道
  // 公園外面一大圈（挖掉公園，不然會蓋住比地面低的翠湖）
  const outline = ringEN(Z.outline);
  const far = Array.from({ length: 64 }, (_, i): Pt => [Math.cos((i / 64) * Math.PI * 2) * 5000, Math.sin((i / 64) * Math.PI * 2) * 5000]);
  // 地球的公園外面：從高處看像城市（一塊塊深淺不一的街廓、淺色的馬路，一張 400 公尺見方重複鋪）；
  // 汪星的地面鋪滿草地（跟雷達一樣，跟國館的草地同一張圖），上面蓋荒廢的街道（woof-city3d.ts）
  const cityTex = (): THREE.CanvasTexture => {
    const cv = document.createElement('canvas');
    [cv.width, cv.height] = [512, 512];
    const g = cv.getContext('2d')!;
    g.fillStyle = '#d4d0c6';
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 6; j++) {
        const [x, y] = [i * 85 + 8, j * 85 + 8];
        for (let k = 0; k < 6; k++) {
          const v = 150 + Math.floor(hash(i * 61 + j * 17 + k * 5 + 300) * 50);
          g.fillStyle = hash(i * 7 + j * 13 + k + 800) < 0.12 ? `rgb(${v - 40}, ${v - 5}, ${v - 50})` : `rgb(${v}, ${v - 3}, ${v - 8})`;
          g.fillRect(x + (k % 3) * 24 + 1, y + Math.floor(k / 3) * 36 + 1, 22, 34);
        }
      }
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / 400, 1 / 400);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = ANISO;
    return t;
  };
  // 汪星的（草地）等草地的圖畫好再換（下面的 outside）
  const earthGround = cityTex();
  const outsideMat = mat(0xffffff, { map: earthGround });
  const outsideMesh = add(flatGeo([shapeOf(far, [outline])], -0.01), outsideMat);
  outsideMesh.userData.noCut = true;
  // 最先畫（天空之後）：國館外面的地磚、馬路一層層蓋在上面（earth-city3d.ts LAYER）
  outsideMesh.renderOrder = -9.5;
  // 台北 101（2026-11-30 使用者說把國館的 101 畫出來，晚上照使用者給的照片）：只在地球（taipei101.ts），天色照 updateSky
  const t101 = buildTaipei101();
  scene.add(t101.group);
  const T101_MID: Pt = [525, -634];
  const waters = Z.water.map(([outer, ...islands]) => ({ outer: ringEN(outer), islands: islands.map(ringEN) }));
  // 公園的地面（映池前面的廣場就是這個）；標記的「地板」也用這個，鋪出來一模一樣
  const groundMat = mat(0xe2dccf);
  add(flatGeo([shapeOf(outline, waters.map((w) => w.outer))], 0), groundMat);
  // 草地：淡綠色上面一叢叢密密的草（畫在一張 GRASS_TILE 公尺見方、重複鋪的圖上，遠處也看得到草；近的還有立體的草）
  const grassTex = (() => {
    // 滿滿的草：深淺不一的綠底，上面幾千根短短的草葉（亮的、暗的、偏黃的），一塊塊淡淡的明暗（不會一整片一樣）
    const S = 512;
    const cv = document.createElement('canvas');
    [cv.width, cv.height] = [S, S];
    const g = cv.getContext('2d')!;
    // 跟長出來的草（淺草綠）差不多的顏色，遠的、近的接得起來
    g.fillStyle = '#78ab50';
    g.fillRect(0, 0, S, S);
    const wrapDraw = (f: (dx: number, dy: number) => void): void => {
      for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) f(dx, dy);
    };
    for (let k = 0; k < 60; k++) {
      const [x, y, r] = [hash(k * 5 + 1) * S, hash(k * 5 + 2) * S, 30 + hash(k * 5 + 3) * 70];
      g.fillStyle = hash(k * 5 + 4) < 0.5 ? 'rgba(160, 205, 105, 0.18)' : 'rgba(70, 120, 50, 0.14)';
      wrapDraw((dx, dy) => {
        g.beginPath();
        g.arc(x + dx, y + dy, r, 0, Math.PI * 2);
        g.fill();
      });
    }
    g.lineCap = 'round';
    for (let k = 0; k < 9000; k++) {
      const [x, y] = [hash(k * 3 + 11) * S, hash(k * 3 + 12) * S];
      const h = hash(k * 3 + 13);
      const len = 5 + 9 * hash(k + 7000);
      const a = (h - 0.5) * 0.9;
      const tone = hash(k + 9000);
      // 深淺差小一點（中間距離不會一圈特別花），深的少一點
      g.strokeStyle = tone < 0.5 ? `rgba(${140 + Math.floor(h * 25)}, ${188 + Math.floor(h * 18)}, ${90 + Math.floor(h * 18)}, 0.85)` : tone < 0.94 ? `rgba(${112 + Math.floor(h * 25)}, ${162 + Math.floor(h * 20)}, ${72 + Math.floor(h * 18)}, 0.85)` : `rgba(${92 + Math.floor(h * 18)}, ${140 + Math.floor(h * 18)}, ${60 + Math.floor(h * 12)}, 0.85)`;
      g.lineWidth = 1 + hash(k + 8000) * 1.2;
      wrapDraw((dx, dy) => {
        if (x + dx < -20 || x + dx > S + 20 || y + dy < -20 || y + dy > S + 20) return;
        g.beginPath();
        g.moveTo(x + dx, y + dy);
        g.quadraticCurveTo(x + dx + Math.sin(a) * len * 0.3, y + dy - len * 0.6, x + dx + Math.sin(a) * len, y + dy - Math.cos(a) * len);
        g.stroke();
      });
    }
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / GRASS_TILE, 1 / GRASS_TILE);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = ANISO;
    return t;
  })();
  const grass = mat(0xffffff, { map: grassTex });
  const outside: Record<'earth' | 'woof', THREE.Texture> = { earth: earthGround, woof: grassTex };
  outsideMat.map = outside[world];
  // 草地（花台另外畫）
  const bedSet = new Set(Z.flowerBeds);
  // 銅像廣場平台上的草皮另外畫（在平台上面）
  const onPlazaLawn = new Set(Z.plazaLawns);
  add(flatGeo(Z.green.flatMap((r, i) => (bedSet.has(i) || onPlazaLawn.has(i) ? [] : [shapeOf(ringEN(r))])), 0.02), grass);
  const inWater = (p: Pt): boolean => waters.some((w) => inside(p, w.outer) && !w.islands.some((i) => inside(p, i)));
  // 步道：經過水面的那幾段不畫（橋另外蓋）
  const splitWet = (l: WP[]): WP[][] => {
    const out: WP[][] = [];
    let cur: WP[] = [];
    for (let i = 0; i < l.length; i++) {
      if (i > 0 && inWater([(l[i - 1][0] + l[i][0]) / 2, (l[i - 1][1] + l[i][1]) / 2])) {
        if (cur.length > 1) out.push(cur);
        cur = [l[i]];
      } else cur.push(l[i]);
    }
    if (cur.length > 1) out.push(cur);
    return out;
  };
  /** 一條線只留公園外框裡面的部分（穿過外框的地方切開） */
  const clipIn = (l: WP[]): WP[][] => {
    const out: WP[][] = [];
    let cur: WP[] = [];
    for (let i = 1; i < l.length; i++) {
      const [a, b] = [l[i - 1], l[i]];
      // 這一段跟外框的交點（0～1）
      const ts = [0, 1];
      for (let k = 0; k < outline.length; k++) {
        const [c, d] = [outline[k], outline[(k + 1) % outline.length]];
        const [rx, ry, sx, sy] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
        const den = rx * sy - ry * sx;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den;
        const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
        if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
      }
      ts.sort((x, y) => x - y);
      for (let k = 1; k < ts.length; k++) {
        const at = (t: number): WP => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
        const [p, q] = [at(ts[k - 1]), at(ts[k])];
        const mid = at((ts[k - 1] + ts[k]) / 2);
        if (inside([mid[0], mid[1]], outline)) {
          if (!cur.length) cur.push(p);
          cur.push(q);
        } else if (cur.length) {
          if (cur.length > 1) out.push(cur);
          cur = [];
        }
      }
    }
    if (cur.length > 1) out.push(cur);
    return out;
  };
  /** 一條步道照 PATH_STEP 公尺一點加密，每一點帶著配置圖量的寬（zhongshan-widths.ts；對不上就用 PATH_W） */
  const withWidths = (i: number): WP[] => alongWidths(i, Z.paths[i].map(en), PATH_W);
  const flat = (ls: WP[][]): Pt[][] => ls.map((l) => l.map(([x, y]): Pt => [x, y]));
  const pathLines = Z.paths.flatMap((_, i) => (i === Z.sakuraLane ? [] : clipIn(withWidths(i)).flatMap(splitWet)));
  const sakura = flat(clipIn(Z.paths[Z.sakuraLane].map(([a, b]): WP => [...en([a, b]), SAKURA_W])).flatMap(splitWet));
  /** 補的草地（一塊塊四邊形，草也長在上面） */
  const fillQuads: Pt[][] = [];
  // 櫻花步道兩邊旁邊是草地的地方（離路邊 SAKURA_GRASS_M 內有草地），路邊到草地之間補成草地（灰色的路直接接到草地）；
  // 超出公園外框、碰到水的點拉回外框、水邊
  {
    const lawns = Z.green.map(ringEN);
    const onLawn = (p: Pt): boolean => lawns.some((r) => inside(p, r));
    const nearestOn = (p: Pt, r: Pt[]): Pt => {
      let best: Pt = p;
      let bd = Infinity;
      for (let k = 0; k < r.length; k++) {
        const [a, b] = [r[k], r[(k + 1) % r.length]];
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
        const q: Pt = [a[0] + dx * t, a[1] + dy * t];
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (d < bd) [best, bd] = [q, d];
      }
      return best;
    };
    const keepIn = (p: Pt): Pt => {
      if (!inside(p, outline)) p = nearestOn(p, outline);
      const w = waters.find((x) => inside(p, x.outer));
      return w ? nearestOn(p, w.outer) : p;
    };
    const pos: number[] = [];
    /** 一組線（半寬 half）兩邊補草地 */
    const fillBeside = (lines: Pt[][], half: number): void => {
    for (const l of lines)
      for (let i = 1; i < l.length; i++) {
        const [a, b] = [l[i - 1], l[i]];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 0.01) continue;
        const [nx, ny] = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
        // 一段太長就分幾小段看
        const n = Math.ceil(len / 3);
        for (let k = 0; k < n; k++)
          for (const side of [1, -1]) {
            // 前後各多 0.8 公尺（轉彎外側才不會有縫）
            const pad = 0.8 / len;
            const [t0, t1] = [k / n - pad, (k + 1) / n + pad];
            const at = (t: number, off: number): Pt => [a[0] + (b[0] - a[0]) * t + nx * off * side, a[1] + (b[1] - a[1]) * t + ny * off * side];
            // 往外看 SAKURA_GRASS_M 內第一個是草地的地方，補到那裡（再多 0.3 公尺疊上草地）
            const reach = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6].find((m) => m <= SAKURA_GRASS_M && onLawn(at((t0 + t1) / 2, half + m)));
            if (reach === undefined) continue;
            const far = half + reach + 0.3;
            const q = [at(t0, half - 0.05), at(t1, half - 0.05), at(t1, far), at(t0, far)].map(keepIn);
            for (const v of [0, 1, 2, 0, 2, 3]) pos.push(q[v][0], 0.02, -q[v][1]);
            fillQuads.push(q);
          }
      }
    };
    fillBeside(sakura, SAKURA_W / 2);
    // 西南角入口那條沙土路（paths 最後一條，接到櫻花步道）兩邊也一樣
    fillBeside(flat(clipIn(Z.paths[Z.paths.length - 1].map(([a, b]): WP => [...en([a, b]), PATH_W]))), PATH_W / 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    // 草的圖照公園的座標鋪（跟草地一樣）
    g.setAttribute('uv', new THREE.Float32BufferAttribute(pos.flatMap((v, k) => (k % 3 === 0 ? [v] : k % 3 === 2 ? [-v] : [])), 2));
    g.computeVertexNormals();
    add(g, new THREE.MeshLambertMaterial({ color: 0xffffff, map: grassTex, side: THREE.DoubleSide }));
  }
  // 路往旁邊鋪的時候碰到湖面、公園外面就停（不會蓋到湖、超出外框），碰到草地也停（離中線 MIN_HALF 以外，路至少留這麼寬）
  const lawnEN = Z.green.map(ringEN).map((r) => ({ r, box: [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))] }));
  const onLawnEN = (p: Pt): boolean => lawnEN.some(({ r, box }) => p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3] && inside(p, r));
  add(varStripGeo(pathLines, 0.035, (p, m) => inWater(p) || !inside(p, outline) || (m > MIN_HALF && onLawnEN(p))), mat(0xd8cdb8));
  // 櫻花步道：深灰色、比較寬，上面兩條淺色的線（中線往兩邊平移）
  add(stripGeo(sakura, SAKURA_W, 0.04), mat(0x9d9b96));
  /** 一條線往左（正）或往右平移 d 公尺（每一點照前後兩段的方向平均） */
  const shift = (l: Pt[], d: number): Pt[] =>
    l.map((p, i) => {
      const [a, b] = [l[Math.max(0, i - 1)], l[Math.min(l.length - 1, i + 1)]];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const len = Math.hypot(dx, dy) || 1;
      return [p[0] - (dy / len) * d, p[1] + (dx / len) * d];
    });
  add(stripGeo(sakura.flatMap((l) => [shift(l, SAKURA_LINE_OFF), shift(l, -SAKURA_LINE_OFF)]), SAKURA_LINE_W, 0.045), mat(0xf0ede6));
  // 路中間的小草地（像起點那一塊：OSM 的草地，中心在櫻花步道上或旁邊 1 公尺內、不到 150 平方公尺）蓋在路面上面，看得到整塊
  {
    const segs = sakura.flatMap((l) => l.slice(1).map((q, i): [Pt, Pt] => [l[i], q]));
    const dist = (p: Pt, a: Pt, b: Pt): number => {
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
    };
    const islands = Z.green.map(ringEN).filter((r) => {
      const area = Math.abs(r.reduce((s, [x, y], i) => s + x * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * y, 0)) / 2;
      const c: Pt = [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
      return area < 150 && segs.some(([a, b]) => dist(c, a, b) < SAKURA_W / 2 + 1);
    });
    if (islands.length) add(flatGeo(islands.map((r) => shapeOf(r)), 0.05), grass);
  }

  // ---- 水：翠湖（水面低一點、岸是石頭）、映池（水面高一點、一圈可以坐的石頭邊）
  const stone = mat(0xb9b1a2);
  waters.forEach((w, i) => {
    const pool = i === 0;
    const y = pool ? POOL_WATER : LAKE_WATER;
    const inner = pool ? inset(w.outer, RIM_W) : w.outer;
    add(flatGeo([shapeOf(inner, w.islands)], y), drifting(new THREE.MeshLambertMaterial({ color: pool ? 0x4f95c4 : 0x3f84b0 }), 1.5));
    add(wallGeo(w.outer, -BANK_DEPTH, 0.01), mat(0x9d9585, { side: THREE.DoubleSide }));
    // 小島：草地或石頭，岸一樣
    for (const isl of w.islands) {
      add(flatGeo([shapeOf(isl)], 0.005), stone);
      add(wallGeo(isl, -BANK_DEPTH, 0.01), mat(0x9d9585, { side: THREE.DoubleSide }));
    }
    if (pool) add(prismGeo(shapeOf(w.outer, [inner]), -BANK_DEPTH, BANK_DEPTH + RIM_H), mat(0xe6e0d4), true);
  });

  // ---- 橋（照使用者給的照片）：灰色水泥橋面、兩邊淺色的邊，白色方石柱頂上一顆石球（約每 BRIDGE_PANEL 公尺一根、轉角都有），
  // 柱子之間朱紅色的透空欄杆（最上面一道圓橫桿，下面是橫桿、直桿和中間方格「回」字的花紋，畫在圖上、透空的地方看得到水）；轉角底下一個橋墩
  const bridges = Z.bridges.map((l) => l.map(en));
  /** 晚上才亮的東西（橋的燈光，v1.804）：updateSky 照天色調亮度（userData.k 是最亮時的透明度） */
  const nightGlow: THREE.Material[] = [];
  {
    // 欄杆的花紋（一片從柱子到柱子、從橋邊到最上面的圓橫桿底下；u 往右、v 往上都是 0～1）
    const cv = document.createElement('canvas');
    [cv.width, cv.height] = [512, 192];
    const g = cv.getContext('2d')!;
    g.fillStyle = '#c4452c';
    const bar = (u0: number, v0: number, u1: number, v1: number): void => {
      const [x0, x1] = [Math.min(u0, u1) * 512, Math.max(u0, u1) * 512];
      const [y0, y1] = [(1 - Math.max(v0, v1)) * 192, (1 - Math.min(v0, v1)) * 192];
      g.fillRect(x0 - 5, y0 - 5, x1 - x0 + 10, y1 - y0 + 10);
    };
    bar(0, 0.13, 1, 0.13);
    bar(0, 0.8, 1, 0.8);
    bar(0, 0.47, 0.3, 0.47);
    bar(0.7, 0.47, 1, 0.47);
    for (const u of [0.01, 0.12, 0.21, 0.79, 0.88, 0.99]) bar(u, 0.13, u, 1);
    // 中間的「回」：外框、裡面的小方塊、上下左右接起來
    for (const [u0, v0, u1, v1] of [[0.3, 0.22, 0.7, 0.72], [0.43, 0.36, 0.57, 0.58]])
      for (const [a, b, c, d] of [[u0, v0, u1, v0], [u0, v1, u1, v1], [u0, v0, u0, v1], [u1, v0, u1, v1]]) bar(a, b, c, d);
    bar(0.5, 0.13, 0.5, 0.36);
    bar(0.5, 0.58, 0.5, 0.8);
    bar(0.3, 0.47, 0.43, 0.47);
    bar(0.57, 0.47, 0.7, 0.47);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = ANISO;
    const [deckTop, deckSide] = [mat(0xa6a9ab), mat(0xc9c7c1)];
    // 晚上的燈光（v1.804 使用者給照片：橋面兩邊外緣底下一整條暖橘色的燈條，把橋的側面照亮、水面照出一大片暖光和一條亮亮的倒影；
    // 橋面上欄杆腳邊每一格一段暖黃色的燈）：加上去的發光面（不用真的燈光，不會變慢），天黑才亮
    const grad = (stops: Array<[number, string]>): THREE.CanvasTexture => {
      const cv2 = document.createElement('canvas');
      [cv2.width, cv2.height] = [4, 64];
      const g2 = cv2.getContext('2d')!;
      // 貼圖的下面是 v = 0
      const lg = g2.createLinearGradient(0, 64, 0, 0);
      for (const [t, c] of stops) lg.addColorStop(t, c);
      g2.fillStyle = lg;
      g2.fillRect(0, 0, 4, 64);
      const t2 = new THREE.CanvasTexture(cv2);
      t2.colorSpace = THREE.SRGBColorSpace;
      return t2;
    };
    const glow = (k: number, opts: { map?: THREE.Texture; color?: number; additive?: boolean }): THREE.MeshBasicMaterial => {
      const m = new THREE.MeshBasicMaterial({ map: opts.map ?? null, color: opts.color ?? 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0, visible: false, blending: opts.additive === false ? THREE.NormalBlending : THREE.AdditiveBlending });
      m.userData.k = k;
      nightGlow.push(m);
      return m;
    };
    const glowMats = {
      strip: glow(1, { color: 0xffc27a, additive: false }),
      side: glow(1, { map: grad([[0, 'rgba(255,150,70,0.18)'], [0.65, 'rgba(255,170,90,0.45)'], [1, 'rgba(255,196,128,0.75)']]) }),
      water: glow(1, { map: grad([[0, 'rgba(255,150,70,0.62)'], [0.3, 'rgba(255,140,60,0.3)'], [1, 'rgba(255,130,50,0)']]) }),
      shine: glow(0.85, { map: grad([[0, 'rgba(255,214,150,0)'], [0.5, 'rgba(255,214,150,1)'], [1, 'rgba(255,214,150,0)']]) }),
      step: glow(1, { color: 0xffd08a, additive: false }),
      stepPool: glow(0.7, { map: grad([[0, 'rgba(255,200,120,0.45)'], [1, 'rgba(255,190,110,0)']]) }),
    };
    const glowGeos: Record<keyof typeof glowMats, THREE.BufferGeometry[]> = { strip: [], side: [], water: [], shine: [], step: [], stepPool: [] };
    const edgeGeos: THREE.BufferGeometry[] = [];
    const pierGeos: THREE.BufferGeometry[] = [];
    const postGeos: THREE.BufferGeometry[] = [];
    const railGeos: THREE.BufferGeometry[] = [];
    const panelGeos: THREE.BufferGeometry[] = [];
    const ball = new THREE.SphereGeometry(BRIDGE_BALL_R, 12, 8);
    const floor = BRIDGE_TOP + 0.04;
    /** 轉成 p 到 q 的方向、放在 o（高 y）；at 是放在 p、q 中間 */
    const turn = (p: Pt, q: Pt, o: Pt, y: number): THREE.Matrix4 => new THREE.Matrix4().makeRotationY(Math.atan2(q[1] - p[1], q[0] - p[0])).setPosition(o[0], y, -o[1]);
    const at = (p: Pt, q: Pt, y: number): THREE.Matrix4 => turn(p, q, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], y);
    const band = (l: Pt[], d0: number, d1: number): THREE.Shape => shapeOf([...offsetLine(l, d0), ...offsetLine(l, d1).reverse()]);
    for (const l of bridges) {
      const half = BRIDGE_W / 2;
      add(prismGeo(band(l, half, -half), BRIDGE_TOP - BRIDGE_DECK_T, BRIDGE_DECK_T), [deckTop, deckSide], true);
      edgeGeos.push(prismGeo(band(l, half, half - BRIDGE_EDGE), BRIDGE_TOP, 0.04), prismGeo(band(l, -half + BRIDGE_EDGE, -half), BRIDGE_TOP, 0.04));
      // 晚上的燈：兩邊外緣底下的燈條、照亮的側面、水面上的一片暖光和倒影
      for (const side of [1, -1]) {
        const out = (d: number): Pt[] => offsetLine(l, side * (half + d));
        glowGeos.strip.push(bandGeo(out(0.012), out(0.012), BRIDGE_TOP - 0.06, BRIDGE_TOP - 0.025));
        glowGeos.side.push(bandGeo(out(0.008), out(0.008), BRIDGE_TOP - BRIDGE_DECK_T, BRIDGE_TOP - 0.06));
        glowGeos.water.push(bandGeo(out(0), out(2.4), LAKE_WATER + 0.012, LAKE_WATER + 0.012));
        glowGeos.shine.push(bandGeo(out(0.18), out(0.3), LAKE_WATER + 0.014, LAKE_WATER + 0.014));
      }
      // 轉角底下的橋墩
      for (let i = 1; i < l.length - 1; i++)
        pierGeos.push(new THREE.BoxGeometry(0.7, 1, 0.7 * BRIDGE_W).translate(0, -0.5, 0).applyMatrix4(turn(l[i - 1], l[i + 1], l[i], BRIDGE_TOP - BRIDGE_DECK_T)));
      for (const side of [1, -1]) {
        const line = offsetLine(l, side * (half - BRIDGE_POST_IN));
        // 柱子：每一段平均分（轉角也有一根）
        const posts: Array<[Pt, Pt]> = [];
        for (let i = 1; i < line.length; i++) {
          const [a, b] = [line[i - 1], line[i]];
          const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / BRIDGE_PANEL));
          for (let k = 0; k < n; k++) posts.push([[a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n]]);
        }
        const last = posts[posts.length - 1];
        for (const [o, [p, q]] of [...posts.map((x): [Pt, [Pt, Pt]] => [x[0], x]), [last[1], last] as [Pt, [Pt, Pt]]]) {
          postGeos.push(new THREE.BoxGeometry(BRIDGE_POST_W, BRIDGE_POST_H, BRIDGE_POST_W).translate(0, BRIDGE_POST_H / 2, 0).applyMatrix4(turn(p, q, o, floor)));
          postGeos.push(ball.clone().translate(o[0], floor + BRIDGE_POST_H + BRIDGE_BALL_R * 0.85, -o[1]));
        }
        for (const [p, q] of posts) {
          const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
          // 欄杆腳邊的燈：柱子之間、往橋中間一點，一段暖黃色的燈，旁邊的橋面照亮一點
          if (len > BRIDGE_POST_W + 0.3) {
            const [ux, uy] = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
            const [ix, iy] = [side * uy, -side * ux];
            const gap = BRIDGE_POST_W / 2 + 0.12;
            const seg = (d: number): Pt[] => [
              [p[0] + ux * gap + ix * d, p[1] + uy * gap + iy * d],
              [q[0] - ux * gap + ix * d, q[1] - uy * gap + iy * d],
            ];
            glowGeos.step.push(bandGeo(seg(0.14), seg(0.2), floor + 0.006, floor + 0.006));
            glowGeos.stepPool.push(bandGeo(seg(0.2), seg(0.6), floor + 0.005, floor + 0.005));
          }
          railGeos.push(new THREE.BoxGeometry(len, BRIDGE_RAIL_T, BRIDGE_RAIL_T).applyMatrix4(at(p, q, floor + BRIDGE_RAIL_H)));
          const h = BRIDGE_RAIL_H - BRIDGE_RAIL_T / 2;
          panelGeos.push(new THREE.PlaneGeometry(Math.max(0.1, len - BRIDGE_POST_W), h).translate(0, h / 2, 0).applyMatrix4(at(p, q, floor)));
        }
      }
    }
    for (const k of Object.keys(glowGeos) as Array<keyof typeof glowGeos>) {
      if (!glowGeos[k].length) continue;
      const m = new THREE.Mesh(mergeGeometries(glowGeos[k]), glowMats[k]);
      // 水面、橋面之後才畫（疊在上面）；點不到（點地面走路不會點到光）
      m.renderOrder = 3;
      m.raycast = () => {};
      scene.add(m);
    }
    if (edgeGeos.length) {
      add(mergeGeometries(edgeGeos), mat(0xd8d6d0), true);
      if (pierGeos.length) add(mergeGeometries(pierGeos), mat(0x8e8c86));
      add(mergeGeometries(postGeos), mat(0xdedcd5), true);
      add(mergeGeometries(railGeos), mat(0xc4452c), true);
      add(mergeGeometries(panelGeos), new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide }), true);
    }
  }
  const onBridge = (p: Pt): boolean =>
    bridges.some((l) =>
      l.some((q, i) => {
        if (!i) return false;
        const a = l[i - 1];
        const [dx, dy] = [q[0] - a[0], q[1] - a[1]];
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]) <= BRIDGE_W / 2;
      }),
    );

  // ---- 外圍的矮牆、鐵欄杆：外框每一邊扣掉入口（入口投影到邊上、離邊 1.5 公尺內，前後各半個寬，兩邊再多 GATE_CLEAR），剩下的一段段蓋牆
  const gates = Z.gates.map(([lat, lng, w]) => ({ at: en([lat, lng]), w: w + 2 * GATE_CLEAR }));
  const walls: Array<[Pt, Pt]> = [];
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.05) return;
    const [ux, uy] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const at = (t: number): Pt => [a[0] + ux * t, a[1] + uy * t];
    const cuts = gates
      .flatMap(({ at: [gx, gy], w }) => {
        const t = (gx - a[0]) * ux + (gy - a[1]) * uy;
        const off = Math.abs((gx - a[0]) * uy - (gy - a[1]) * ux);
        return off < 1.5 && t > -w / 2 && t < len + w / 2 ? [[t - w / 2, t + w / 2] as Pt] : [];
      })
      .sort((p, q) => p[0] - q[0]);
    let from = 0;
    for (const [c0, c1] of cuts) {
      if (c0 > from + 0.1) walls.push([at(from), at(Math.min(len, c0))]);
      from = Math.max(from, c1);
    }
    if (len > from + 0.1) walls.push([at(from), at(len)]);
  });
  {
    // 欄杆的圖（一片 FENCE_PANEL 公尺寬、FENCE_H 高，透明的地方看得過去）
    const cv = document.createElement('canvas');
    [cv.width, cv.height] = [512, 256];
    const g = cv.getContext('2d')!;
    const Y = (m: number): number => 256 - (m / FENCE_H) * 256;
    g.fillStyle = g.strokeStyle = '#151618';
    for (const [m, h] of [[0.05, 7], [0.34, 6], [0.84, 8]] as const) g.fillRect(0, Y(m) - h / 2, 512, h);
    for (let x = 24; x < 500; x += 22) {
      g.fillRect(x - 2, Y(0.9), 4, Y(0) - Y(0.9));
      g.beginPath();
      g.moveTo(x - 5, Y(0.88));
      g.lineTo(x, Y(0.96));
      g.lineTo(x + 5, Y(0.88));
      g.fill();
    }
    g.lineWidth = 4;
    for (let x = 35; x < 500; x += 44) {
      g.beginPath();
      g.arc(x, Y(0.2), 13, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillRect(0, Y(0.94), 10, Y(0) - Y(0.94));
    g.beginPath();
    g.arc(5, Y(0.95), 7, 0, Math.PI * 2);
    g.fill();
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = ANISO;
    const wallGeos: THREE.BufferGeometry[] = [];
    const capGeos: THREE.BufferGeometry[] = [];
    const fenceGeos: THREE.BufferGeometry[] = [];
    for (const [a, b] of walls) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const m = new THREE.Matrix4().makeRotationY(Math.atan2(b[1] - a[1], b[0] - a[0])).setPosition((a[0] + b[0]) / 2, 0, -(a[1] + b[1]) / 2);
      wallGeos.push(new THREE.BoxGeometry(len + WALL_T, WALL_H, WALL_T).translate(0, WALL_H / 2, 0).applyMatrix4(m));
      capGeos.push(new THREE.BoxGeometry(len + WALL_T + 0.04, 0.05, WALL_T + 0.06).translate(0, WALL_H + 0.025, 0).applyMatrix4(m));
      const f = new THREE.PlaneGeometry(len, FENCE_H).translate(0, WALL_H + 0.05 + FENCE_H / 2, 0);
      const uv = f.getAttribute('uv') as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * (len / FENCE_PANEL));
      fenceGeos.push(f.applyMatrix4(m));
    }
    if (walls.length) {
      add(mergeGeometries(wallGeos), mat(0xbdb8ae), true);
      add(mergeGeometries(capGeos), mat(0xd3cec4), true);
      add(mergeGeometries(fenceGeos), new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide }), true);
    }
  }
  const segDist = (p: Pt, a: Pt, b: Pt): number => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
  };
  /** 撞到外圍的牆 */
  const hitWall = (p: Pt): boolean => walls.some(([a, b]) => segDist(p, a, b) < WALL_T / 2 + 0.25);

  /**
   * 翠亨亭（照使用者給的照片）：整座灰色水泥。墊高的台基，邊上一圈矮牆（可以坐、靠），兩個短邊中間留缺口、外面三階台階；
   * 四根灰色圓柱，上面一圈橫樑、柱頭一塊斗栱；四坡頂：長邊方向一條正脊（兩頭翹起來），屋面往裡凹、四個角往上往外翹，簷下白色。
   * 屋頂外框照 OSM（屋簷），台基、柱子、高度看照片估的（PAV_*）
   */
  const pavilion = (ring: Pt[], color: string): void => {
    const r = rectOf(ring);
    // s 沿著長邊、q 沿著短邊；a、b 是一半長
    const [ax, a, b]: [Pt, number, number] = r.a >= r.b ? [r.ax, r.a, r.b] : [[-r.ax[1], r.ax[0]], r.b, r.a];
    const ay: Pt = [-ax[1], ax[0]];
    const P = (s: number, q: number): Pt => [r.c[0] + s * ax[0] + q * ay[0], r.c[1] + s * ax[1] + q * ay[1]];
    const rot = Math.atan2(ax[1], ax[0]);
    /** 長方塊：沿 s 長 ls、沿 q 長 lq、高 h，底的中間在 (s, q, y) */
    const block = (ls: number, lq: number, h: number, s: number, q: number, y: number): THREE.BufferGeometry => {
      const o = P(s, q);
      return new THREE.BoxGeometry(ls, h, lq).translate(0, h / 2, 0).applyMatrix4(new THREE.Matrix4().makeRotationY(rot).setPosition(o[0], y, -o[1]));
    };
    const concrete: THREE.BufferGeometry[] = [];
    // 台基、矮牆（短邊中間留 PAV_GATE 的缺口）、台階（四階一樣高，最上面一階是台基）
    const [ba, bb] = [a - PAV_BASE_IN, b - PAV_BASE_IN];
    concrete.push(block(2 * ba, 2 * bb, PAV_BASE_H, 0, 0, 0));
    for (const sg of [1, -1]) {
      concrete.push(block(2 * ba, PAV_SEAT_T, PAV_SEAT_H, 0, sg * (bb - PAV_SEAT_T / 2), PAV_BASE_H));
      const piece = bb - PAV_GATE / 2;
      for (const qg of [1, -1]) concrete.push(block(PAV_SEAT_T, piece, PAV_SEAT_H, sg * (ba - PAV_SEAT_T / 2), qg * (bb - piece / 2), PAV_BASE_H));
      const rise = PAV_BASE_H / 4;
      for (let k = 1; k <= 3; k++) concrete.push(block(0.3, PAV_GATE, rise * k, sg * (ba + 0.15 + 0.3 * (3 - k)), 0, 0));
    }
    // 屋面的高度：離最近的屋簷 d（到正脊 d = b），往裡凹（t 的 1.5 次方），四個角往上翹；flare 是四個角往外推多少
    const near = (s: number, q: number): number => Math.min(Math.abs(s) / a, Math.abs(q) / b);
    const roofY = (s: number, q: number): number => {
      const t = Math.max(0, Math.min(1, Math.min(a - Math.abs(s), b - Math.abs(q)) / b));
      return PAV_EAVE + (PAV_RIDGE - PAV_EAVE) * t ** 1.5 + PAV_CORNER_UP * near(s, q) ** 3 * (1 - t) ** 2;
    };
    const flare = (s: number, q: number): Pt => {
      const t = Math.max(0, Math.min(1, Math.min(a - Math.abs(s), b - Math.abs(q)) / b));
      const k = 1 + PAV_FLARE * near(s, q) ** 3 * (1 - t) ** 2;
      return P(s * k, q * k);
    };
    // 柱子、橫樑、柱頭的斗栱（頂到屋面底下）
    const [cs, cq] = [a - PAV_COL_IN, b - PAV_COL_IN];
    const colH = PAV_BEAM_TOP - PAV_BASE_H;
    const cols: THREE.BufferGeometry[] = [];
    for (const sg of [1, -1])
      for (const qg of [1, -1]) {
        const o = P(sg * cs, qg * cq);
        cols.push(new THREE.CylinderGeometry(PAV_COL_R, PAV_COL_R, colH, 14).translate(o[0], PAV_BASE_H + colH / 2, -o[1]));
        concrete.push(block(0.44, 0.44, roofY(sg * cs, qg * cq) - PAV_ROOF_T - PAV_BEAM_TOP + 0.05, sg * cs, qg * cq, PAV_BEAM_TOP));
      }
    for (const sg of [1, -1]) {
      concrete.push(block(2 * cs + 0.3, 0.22, 0.32, 0, sg * cq, PAV_BEAM_TOP - 0.32));
      concrete.push(block(0.22, 2 * cq + 0.3, 0.32, sg * cs, 0, PAV_BEAM_TOP - 0.32));
    }
    // 屋面：四片（兩片梯形在長邊、兩片三角形在短邊），每片 (s, q) 照 u（沿著屋簷）、t（屋簷到屋脊）排成網格；上面屋瓦、下面往下 PAV_ROOF_T 是白色的簷下，屋簷那一圈接起來
    const NU = 16;
    const NT = 10;
    const top: number[] = [];
    const under: number[] = [];
    const rim: number[] = [];
    const quad = (out: number[], p: number[], q: number[], r: number[], w: number[]): void => void out.push(...p, ...q, ...r, ...p, ...r, ...w);
    const faces: Array<(u: number, t: number) => [number, number]> = [];
    for (const sg of [1, -1]) {
      faces.push((u, t) => [(2 * u - 1) * (a - t * b) * sg, sg * (b - t * b)]);
      faces.push((u, t) => [sg * (a - t * b), (1 - 2 * u) * (b - t * b) * sg]);
    }
    for (const f of faces) {
      const v = (u: number, t: number, dy: number): number[] => {
        const [s, q] = f(u, t);
        const o = flare(s, q);
        return [o[0], roofY(s, q) - dy, -o[1]];
      };
      for (let j = 0; j < NT; j++)
        for (let i = 0; i < NU; i++) {
          const [u0, u1, t0, t1] = [i / NU, (i + 1) / NU, j / NT, (j + 1) / NT];
          quad(top, v(u0, t0, 0), v(u1, t0, 0), v(u1, t1, 0), v(u0, t1, 0));
          quad(under, v(u0, t0, PAV_ROOF_T), v(u0, t1, PAV_ROOF_T), v(u1, t1, PAV_ROOF_T), v(u1, t0, PAV_ROOF_T));
        }
      for (let i = 0; i < NU; i++) quad(rim, v(i / NU, 0, PAV_ROOF_T), v((i + 1) / NU, 0, PAV_ROOF_T), v((i + 1) / NU, 0, 0), v(i / NU, 0, 0));
    }
    const geo = (pos: number[]): THREE.BufferGeometry => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      return g;
    };
    add(geo(top), mat(color, { side: THREE.DoubleSide }), true);
    // 簷下：從下面看只照得到草地反射的綠光（HemisphereLight 的地面色），照片上是白的，所以不照光、直接用淺灰白
    add(geo(under), unlitMat(0xd8d6d0, { side: THREE.DoubleSide }));
    add(geo(rim), mat(0x8f8b82, { side: THREE.DoubleSide }), true);
    // 正脊（兩頭一塊往上翹的）、四條垂脊（沿著屋面的斜角到翹起來的角）
    const ridge: THREE.BufferGeometry[] = [block(2 * (a - b) + 0.3, 0.24, 0.22, 0, 0, PAV_RIDGE - 0.04)];
    for (const sg of [1, -1]) {
      const o = P(sg * (a - b + 0.12), 0);
      ridge.push(
        new THREE.BoxGeometry(0.26, 0.32, 0.24)
          .translate(0, 0.16, 0)
          .applyMatrix4(new THREE.Matrix4().makeRotationZ(-sg * 0.25))
          .applyMatrix4(new THREE.Matrix4().makeRotationY(rot).setPosition(o[0], PAV_RIDGE + 0.1, -o[1])),
      );
      for (const qg of [1, -1]) {
        const pts = Array.from({ length: 13 }, (_, k) => {
          const t = 1 - k / 12;
          const [s, q] = [sg * (a - t * b), qg * (b - t * b)];
          const o2 = flare(s, q);
          return new THREE.Vector3(o2[0], roofY(s, q) + 0.06, -o2[1]);
        });
        ridge.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.07, 6).toNonIndexed());
      }
    }
    add(mergeGeometries(ridge.map((g) => (g.index ? g.toNonIndexed() : g))), mat(0x7b766c), true);
    add(mergeGeometries(concrete), mat(0xa5a39c), true);
    add(mergeGeometries(cols), mat(0x9c9a93), true);
  };

  // ---- 建築：紀念館（牆、四面斜的黃色琉璃瓦、中間紅褐色平頂），翠亨亭（pavilion），其他照屋頂顏色的平頂方塊
  const wallMat = mat(0xd9d0c2);
  Z.buildings.forEach((b, i) => {
    const ring = ringEN(b);
    const [color, style] = Z.roofStyle[i] ?? ['#9fa3a4', 'flat'];
    if (style === 'hall') {
      const flat = rectOf(Z.hallFlat.map(en));
      // 牆：跟平頂同一個方向的長方形，比屋頂外框（四個方向各自最裡面的那一圈邊）再往內縮 HALL_WALL_IN
      const ay: Pt = [-flat.ax[1], flat.ax[0]];
      const ss = ring.map(([x, y]) => (x - flat.c[0]) * flat.ax[0] + (y - flat.c[1]) * flat.ax[1]);
      const ts = ring.map(([x, y]) => (x - flat.c[0]) * ay[0] + (y - flat.c[1]) * ay[1]);
      const q = (v: number[], p: number): number => [...v].sort((x, y) => x - y)[Math.round(p * (v.length - 1))];
      const [s0, s1, t0, t1] = [q(ss, 0.2) + HALL_WALL_IN, q(ss, 0.8) - HALL_WALL_IN, q(ts, 0.2) + HALL_WALL_IN, q(ts, 0.8) - HALL_WALL_IN];
      const corner = (s: number, t: number): Pt => [flat.c[0] + s * flat.ax[0] + t * ay[0], flat.c[1] + s * flat.ax[1] + t * ay[1]];
      add(prismGeo(shapeOf([corner(s0, t0), corner(s1, t0), corner(s1, t1), corner(s0, t1)]), 0, HALL_EAVE), wallMat, true);
      add(roofGeo(ring, flat.c, flat.ax, flat.a, flat.b, HALL_EAVE, HALL_TOP), mat(color, { side: THREE.DoubleSide, flatShading: true }), true);
      add(flatGeo([shapeOf([corner(-flat.a, -flat.b), corner(flat.a, -flat.b), corner(flat.a, flat.b), corner(-flat.a, flat.b)])], HALL_TOP + 0.01), mat(0x7d5047));
      return;
    }
    if (style === 'hip') {
      pavilion(ring, color);
      return;
    }
    const box = rectOf(ring.length >= 4 ? ring : [...ring, ring[0]]);
    const h = Math.min(box.a, box.b) * 2 < 2 ? SMALL_H : HOUSE_H;
    add(prismGeo(shapeOf(ring), 0, h), [mat(color), wallMat], true);
  });

  // ---- 旗台、旗桿（兩層石頭台座）、孫中山銅像（石頭台座上坐著的銅像，面向南邊）
  const flagStone = mat(0xd5cec0);
  const flagBaseRing = ringEN(Z.flagBase);
  add(prismGeo(shapeOf(flagBaseRing), 0, FLAG_BASE_H), flagStone, true);
  const fp = en(Z.flagpole);
  const flagGroup = new THREE.Group();
  flagGroup.position.set(fp[0], FLAG_BASE_H, -fp[1]);
  const tierA = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.35, 2.4), flagStone);
  tierA.position.y = 0.175;
  const tierB = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.35, 1.4), flagStone);
  tierB.position.y = 0.525;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.11, FLAG_POLE_H, 12), mat(0xe8e8e8));
  pole.position.y = 0.7 + FLAG_POLE_H / 2;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), mat(0xd4a83a));
  ball.position.y = 0.7 + FLAG_POLE_H + 0.18;
  for (const m of [tierA, tierB, pole, ball]) {
    m.castShadow = m.receiveShadow = true;
    flagGroup.add(m);
  }
  scene.add(flagGroup);
  // ---- 銅像廣場（碑林）：墊高的石頭平台、東邊的石階、花台、西邊的黑色石牆
  const plazaRing = ringEN(Z.statuePlaza);
  const canvasTex = (S: number, draw: (g: CanvasRenderingContext2D) => void, repeat: number): THREE.CanvasTexture => {
    const cv = document.createElement('canvas');
    [cv.width, cv.height] = [S, S];
    draw(cv.getContext('2d')!);
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / repeat, 1 / repeat);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = ANISO;
    return t;
  };
  // 灰色的石板：一塊 0.6 公尺見方，深淺有一點不一樣、細細的縫（一張 2.4 公尺見方）
  const paving = mat(0xffffff, {
    map: canvasTex(
      256,
      (g) => {
        for (let i = 0; i < 4; i++)
          for (let j = 0; j < 4; j++) {
            const v = 172 + Math.floor(hash(i * 7 + j * 13 + 901) * 22);
            g.fillStyle = `rgb(${v}, ${v - 2}, ${v - 6})`;
            g.fillRect(i * 64, j * 64, 64, 64);
          }
        g.strokeStyle = 'rgba(90, 88, 84, 0.55)';
        g.lineWidth = 2;
        for (let k = 0; k <= 4; k++) {
          g.beginPath();
          g.moveTo(k * 64, 0);
          g.lineTo(k * 64, 256);
          g.moveTo(0, k * 64);
          g.lineTo(256, k * 64);
          g.stroke();
        }
      },
      2.4,
    ),
  });
  const plazaSide = mat(0x8f8b84);
  add(prismGeo(shapeOf(plazaRing), 0, PLAZA_H), [paving, plazaSide], true);
  // 東邊的石階：平台邊上 plazaSteps 那一段，一階一階往外（往人行道）
  const [stepA, stepB] = Z.plazaSteps.map(en);
  const stepLen = Math.hypot(stepB[0] - stepA[0], stepB[1] - stepA[1]);
  const along: Pt = [(stepB[0] - stepA[0]) / stepLen, (stepB[1] - stepA[1]) / stepLen];
  const plazaC: Pt = [plazaRing.reduce((t, p) => t + p[0], 0) / plazaRing.length, plazaRing.reduce((t, p) => t + p[1], 0) / plazaRing.length];
  // 往外（離開平台中心）的方向
  let out: Pt = [along[1], -along[0]];
  if ((stepA[0] - plazaC[0]) * out[0] + (stepA[1] - plazaC[1]) * out[1] < 0) out = [-out[0], -out[1]];
  const stepMid: Pt = [(stepA[0] + stepB[0]) / 2, (stepA[1] + stepB[1]) / 2];
  const stepAng = Math.atan2(along[1], along[0]);
  for (let k = 0; k < PLAZA_STEPS; k++) {
    const h = (PLAZA_H * (PLAZA_STEPS - k)) / PLAZA_STEPS;
    const d = (k + 0.5) * STEP_DEPTH;
    const st = add(new THREE.BoxGeometry(stepLen, h, STEP_DEPTH), [plazaSide, plazaSide, paving, plazaSide, plazaSide, plazaSide], true);
    st.position.set(stepMid[0] + out[0] * d, h / 2, -(stepMid[1] + out[1] * d));
    st.rotation.y = stepAng;
  }
  // 南邊一道不鏽鋼扶手（從平台上沿著台階斜下來）
  {
    const steel = mat(0xd3d7da);
    const run = PLAZA_STEPS * STEP_DEPTH;
    const base: Pt = [stepA[0] + along[0] * 0.25, stepA[1] + along[1] * 0.25];
    const top = new THREE.Vector3(base[0] - out[0] * 0.3, PLAZA_H + 0.9, -(base[1] - out[1] * 0.3));
    const bot = new THREE.Vector3(base[0] + out[0] * (run + 0.3), 0.9, -(base[1] + out[1] * (run + 0.3)));
    const rail = add(new THREE.CylinderGeometry(0.025, 0.025, top.distanceTo(bot), 8), steel, true);
    rail.position.copy(top).add(bot).multiplyScalar(0.5);
    rail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), bot.clone().sub(top).normalize());
    for (const t of [0, 0.5, 1]) {
      const at = top.clone().lerp(bot, t);
      const post = add(new THREE.CylinderGeometry(0.02, 0.02, 0.9, 8), steel, true);
      post.position.set(at.x, at.y - 0.45, at.z);
    }
  }
  // 台階兩邊各一排圓圓的矮樹叢（人行道上，台階旁邊到平台的角）：北邊照照片，南邊使用者說要跟北邊一樣
  {
    const bushMat = mat(0x5f9a3c, { flatShading: true });
    const sides: Array<[Pt, Pt, number]> = [
      [stepB, along, 0],
      [stepA, [-along[0], -along[1]], 500],
    ];
    for (const [from, dir, seed] of sides) {
      const corner = plazaRing.reduce((b, p) => ((p[0] - plazaC[0]) * out[0] + (p[1] - plazaC[1]) * out[1] > 0 && (p[0] - from[0]) * dir[0] + (p[1] - from[1]) * dir[1] > 0 ? p : b), from);
      const len = (corner[0] - from[0]) * dir[0] + (corner[1] - from[1]) * dir[1];
      for (let t = 0.8; t < len - 0.4; t += 1.15) {
        const b = add(new THREE.IcosahedronGeometry(0.58, 1), bushMat, true);
        b.position.set(from[0] + dir[0] * t + out[0] * 0.75, 0.45, -(from[1] + dir[1] * t + out[1] * 0.75));
        b.scale.set(1, 0.85, 1);
        b.rotation.y = hash(Math.round(t * 10) + seed) * 3;
      }
    }
  }
  // 花台：石頭邊框、上面種滿紅色粉紅色的花（中間的方塊、四個角的 L 形）
  const flowers = mat(0xffffff, {
    map: canvasTex(
      128,
      (g) => {
        g.fillStyle = '#3d6b33';
        g.fillRect(0, 0, 128, 128);
        for (let k = 0; k < 520; k++) {
          const t = hash(k + 4000);
          g.fillStyle = t < 0.55 ? '#d8344a' : t < 0.85 ? '#f07a98' : t < 0.93 ? '#fbd2dc' : '#2f5a2a';
          g.beginPath();
          g.arc(hash(k * 2 + 4100) * 128, hash(k * 2 + 4101) * 128, 1.6 + hash(k + 4300) * 2.2, 0, Math.PI * 2);
          g.fill();
        }
      },
      1.2,
    ),
  });
  const bedStone = mat(0xa9a59c);
  // 中間的花台是發射口（下面另外做成兩扇門）
  for (const i of Z.flowerBeds.slice(1)) {
    const r = ringEN(Z.green[i]);
    add(prismGeo(shapeOf(r), PLAZA_H, BED_H), [flowers, bedStone], true);
  }
  const bedRings = Z.flowerBeds.map((i) => ringEN(Z.green[i]));
  // 花台中間那一大塊：米色偏粉的大石板（照使用者給的照片；範圍是四個角 L 形花台裡面）
  const centerBed = ringEN(Z.green[Z.flowerBeds[0]]);
  const bedC: Pt = [centerBed.reduce((t, p) => t + p[0], 0) / centerBed.length, centerBed.reduce((t, p) => t + p[1], 0) / centerBed.length];
  {
    const [ux, uy] = [(stepB[0] - stepA[0]) / stepLen, (stepB[1] - stepA[1]) / stepLen];
    const sq = (h: number): Pt[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]): Pt => [bedC[0] + out[0] * a * h + ux * b * h, bedC[1] + out[1] * a * h + uy * b * h]);
    const pink = mat(0xffffff, {
      map: canvasTex(
        256,
        (g) => {
          for (let i = 0; i < 4; i++)
            for (let j = 0; j < 4; j++) {
              const v = hash(i * 5 + j * 11 + 977) * 16;
              g.fillStyle = `rgb(${214 + v}, ${188 + v}, ${172 + v})`;
              g.fillRect(i * 64, j * 64, 64, 64);
            }
          g.strokeStyle = 'rgba(120, 104, 96, 0.5)';
          g.lineWidth = 2;
          for (let k = 0; k <= 4; k++) {
            g.beginPath();
            g.moveTo(k * 64, 0);
            g.lineTo(k * 64, 256);
            g.moveTo(0, k * 64);
            g.lineTo(256, k * 64);
            g.stroke();
          }
        },
        3.2,
      ),
    });
    add(flatGeo([shapeOf(sq(PINK_HALF))], PLAZA_H + 0.004), pink);
  }
  // 平台上的草皮：灰色細點點的石條圍一圈，裡面是草（跟草地一樣的草圖，也長立體的草）
  const plazaLawnRings = Z.plazaLawns.map((i) => ringEN(Z.green[i]));
  add(flatGeo(plazaLawnRings.map((r) => shapeOf(r)), PLAZA_H + 0.008), mat(0x9d9a94));
  const plazaLawnInner = plazaLawnRings.map((r) => inset(r, LAWN_EDGE));
  add(flatGeo(plazaLawnInner.map((r) => shapeOf(r)), PLAZA_H + 0.012), grass);

  // ---- 發射口（中間的花台）和火箭：跟雷達共用同一支（在哪一邊、停著還是收著記在 park.ts 的 rocketNow）
  // 花台分成南北兩扇門：打開時先往下沉、再往兩邊滑進平台底下，底下是黑黑的井
  const bedST = centerBed.map((q): Pt => [(q[0] - bedC[0]) * out[0] + (q[1] - bedC[1]) * out[1], (q[0] - bedC[0]) * along[0] + (q[1] - bedC[1]) * along[1]]);
  const [bedHS, bedHT] = [Math.max(...bedST.map((q) => Math.abs(q[0]))), Math.max(...bedST.map((q) => Math.abs(q[1])))];
  const bedAt = (a: number, b: number): Pt => [bedC[0] + out[0] * a + along[0] * b, bedC[1] + out[1] * a + along[1] * b];
  const doors = [1, -1].map((sign) => {
    const ring: Pt[] = [bedAt(-bedHS, 0), bedAt(bedHS, 0), bedAt(bedHS, sign * bedHT), bedAt(-bedHS, sign * bedHT)];
    const m = new THREE.Mesh(prismGeo(shapeOf(sign > 0 ? ring : [...ring].reverse()), PLAZA_H, BED_H), [flowers, bedStone]);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    return { m, sign };
  });
  scene.add(new THREE.Mesh(flatGeo([shapeOf(inset(centerBed, 0.12))], PLAZA_H + 0.006), new THREE.MeshBasicMaterial({ color: 0x050505 })));
  /** 門開到哪（0 關、1 開）：前一半往下沉，後一半往兩邊滑開 */
  const setDoors = (k: number): void => {
    const sink = Math.min(1, k * 2) * (BED_H + 0.06);
    const slide = Math.max(0, k * 2 - 1) * (bedHT + 0.3);
    for (const d of doors) d.m.position.set(along[0] * slide * d.sign, -sink, -along[1] * slide * d.sign);
  };
  const rk = rocketModel();
  // 圓窗朝東（朝石階、紀念館）
  rk.group.rotation.y = Math.atan2(out[0], -out[1]);
  rk.group.visible = false;
  scene.add(rk.group);
  const ROCKET_TOP = PLAZA_H + BED_H;
  const ROCKET_HIDE = PLAZA_H - ROCKET_H - 0.5;
  const ease = (x: number): number => {
    const t = Math.min(1, Math.max(0, x));
    return t * t * (3 - 2 * t);
  };
  const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
  /** 火箭在 (高度 y) 的樣子；回傳要不要一直重畫 */
  const placeRocket = (y: number, k: number, fire: boolean, now: number): void => {
    rk.group.position.set(bedC[0], y, -bedC[1]);
    rk.group.visible = y > ROCKET_HIDE + 0.01;
    rk.flame.visible = fire;
    if (fire) rk.flame.scale.set(1, 0.85 + 0.3 * Math.abs(Math.sin(now / 37)), 1);
    setDoors(k);
  };
  /** 照 park.ts 的火箭擺好火箭和發射口（叫出來、收回去、從另一邊飛來降進井裡）；回傳要不要一直重畫 */
  function updateRocket(now: number): boolean {
    const r = rocketNow(now);
    if (r.world !== world || r.phase === 'stored' || r.phase === 'away' || r.phase === 'depart') {
      placeRocket(ROCKET_HIDE, 0, false, now);
      return false;
    }
    if (r.phase === 'parked') {
      placeRocket(ROCKET_TOP, 0, false, now);
      return false;
    }
    if (r.phase === 'summon') {
      const u = r.e / SUMMON_MS;
      placeRocket(u < 0.2 ? ROCKET_HIDE : lerp(ROCKET_HIDE, ROCKET_TOP, ease((u - 0.2) / 0.55)), u < 0.2 ? ease(u / 0.2) : u < 0.78 ? 1 : 1 - ease((u - 0.78) / 0.22), false, now);
    } else if (r.phase === 'stow') {
      const u = r.e / STOW_MS;
      placeRocket(u < 0.22 ? ROCKET_TOP : lerp(ROCKET_TOP, ROCKET_HIDE, ease((u - 0.22) / 0.55)), u < 0.22 ? ease(u / 0.22) : u < 0.8 ? 1 : 1 - ease((u - 0.8) / 0.2), false, now);
    } else {
      // 從另一邊飛來：門打開，火箭噴著火從上面降下來、降進井裡，門關上
      const u = r.e / ARRIVE_MS;
      const y = u < 0.6 ? lerp(ROCKET_TOP + 40, ROCKET_TOP, 1 - Math.pow(1 - u / 0.6, 2.2)) : lerp(ROCKET_TOP, ROCKET_HIDE, ease((u - 0.6) / 0.22));
      placeRocket(y, u < 0.15 ? ease(u / 0.15) : u < 0.85 ? 1 : 1 - ease((u - 0.85) / 0.15), u < 0.6, now);
    }
    return true;
  }
  // 碑林：西邊一道長長的黑色石牆（一塊塊黑色的石碑排成一道，上面刻字），站在平台上
  const [wallA, wallB] = Z.steleWall.map(en);
  const wallLen = Math.hypot(wallB[0] - wallA[0], wallB[1] - wallA[1]);
  {
    const wallMid: Pt = [(wallA[0] + wallB[0]) / 2, (wallA[1] + wallB[1]) / 2];
    const ang = Math.atan2(wallB[1] - wallA[1], wallB[0] - wallA[0]);
    const black = mat(0x26282b);
    const body = add(new THREE.BoxGeometry(wallLen, STELE_WALL_H, STELE_WALL_T), black, true);
    body.position.set(wallMid[0], PLAZA_H + STELE_WALL_H / 2, -wallMid[1]);
    body.rotation.y = ang;
    const cap = add(new THREE.BoxGeometry(wallLen + 0.1, 0.08, STELE_WALL_T + 0.1), mat(0x3a3c40), true);
    cap.position.set(wallMid[0], PLAZA_H + STELE_WALL_H + 0.04, -wallMid[1]);
    cap.rotation.y = ang;
    // 朝廣場那一面：一塊塊石碑（1.2 公尺寬）的縫、淡淡的刻字
    const slabs = Math.max(1, Math.round(wallLen / 1.2));
    const face = canvasTex(
      256,
      (g) => {
        g.fillStyle = '#26282b';
        g.fillRect(0, 0, 256, 256);
        g.fillStyle = 'rgba(190, 188, 180, 0.5)';
        for (let c = 0; c < 9; c++)
          for (let r = 0; r < 14; r++) {
            if (hash(c * 31 + r + 7000) < 0.25) continue;
            g.fillRect(40 + c * 20, 30 + r * 14, 10 + hash(c * 17 + r + 7100) * 5, 8);
          }
        g.fillStyle = 'rgba(10, 10, 12, 0.9)';
        g.fillRect(0, 0, 4, 256);
      },
      1,
    );
    face.repeat.set(slabs, 1);
    const toward = (plazaC[0] - wallMid[0]) * Math.cos(ang + Math.PI / 2) + (plazaC[1] - wallMid[1]) * Math.sin(ang + Math.PI / 2) > 0 ? 1 : -1;
    const n: Pt = [Math.cos(ang + Math.PI / 2) * toward, Math.sin(ang + Math.PI / 2) * toward];
    const front = new THREE.Mesh(new THREE.PlaneGeometry(wallLen, STELE_WALL_H - 0.1), mat(0xffffff, { map: face }));
    front.position.set(wallMid[0] + n[0] * (STELE_WALL_T / 2 + 0.005), PLAZA_H + STELE_WALL_H / 2, -(wallMid[1] + n[1] * (STELE_WALL_T / 2 + 0.005)));
    // 平面本來朝 +z（南）：轉到朝 n（公園座標的東、北 → three 的 x、-z）
    front.rotation.y = Math.atan2(n[0], -n[1]);
    front.receiveShadow = true;
    scene.add(front);
  }
  /** 撞到碑林的牆、花台、銅像 */
  const hitPlaza = (p: Pt): boolean => {
    const [dx, dy] = [wallB[0] - wallA[0], wallB[1] - wallA[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - wallA[0]) * dx + (p[1] - wallA[1]) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(wallA[0] + dx * t - p[0], wallA[1] + dy * t - p[1]) < STELE_WALL_T / 2 + 0.3) return true;
    if (bedRings.some((r) => inside(p, r))) return true;
    const s0 = en(Z.statue);
    return Math.hypot(p[0] - s0[0], p[1] - s0[1]) < 1.25;
  };
  /** 平台往外（東西）的範圍：在這中間、平台外面的就是左右兩邊（南北） */
  const plazaU = plazaRing.map((q) => (q[0] - plazaC[0]) * out[0] + (q[1] - plazaC[1]) * out[1]);
  /** 從平台走到左右兩邊（南北的邊，不是前面的石階、後面的石牆那邊）的外面：可以直接跳下去（上不來，上去走前面的石階） */
  const plazaSideDrop = (from: Pt, to: Pt): boolean => {
    if (!inside(from, plazaRing) || inside(to, plazaRing)) return false;
    const u = (to[0] - plazaC[0]) * out[0] + (to[1] - plazaC[1]) * out[1];
    return u > Math.min(...plazaU) + 0.3 && u < Math.max(...plazaU) - 0.3;
  };
  /** 平台、石階的高度（不在上面是 0） */
  const plazaFloor = (p: Pt): number => {
    if (inside(p, plazaRing)) return PLAZA_H;
    const a = (p[0] - stepA[0]) * along[0] + (p[1] - stepA[1]) * along[1];
    const d = (p[0] - stepA[0]) * out[0] + (p[1] - stepA[1]) * out[1];
    if (a < 0 || a > stepLen || d < 0 || d > PLAZA_STEPS * STEP_DEPTH) return 0;
    return (PLAZA_H * (PLAZA_STEPS - Math.floor(d / STEP_DEPTH))) / PLAZA_STEPS;
  };

  // 孫中山銅像（照雷達上的畫法，用一樣的大小）：白色的石頭台座（2 公尺寬、0.3 公尺高）上，坐在高椅背、圓圓扶手的椅子上，
  // 大腿平放、小腿垂下來、手從肩膀垂下來放在膝蓋上，頭朝前（鼻子、耳朵、鬍子），面向東邊的紀念館。在自己的座標裡 +x 是前面、+y 是上面
  const sp = en(Z.statue);
  const statue = new THREE.Group();
  statue.position.set(sp[0], PLAZA_H, -sp[1]);
  statue.rotation.y = Math.atan2(out[1], out[0]);
  {
    const body = mat(0x8a5a24);
    const dark = mat(0x5e3c18);
    const stoneTop = mat(0xd8d2c6);
    const put = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sc?: [number, number, number]): THREE.Mesh => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      if (sc) mesh.scale.set(...sc);
      mesh.castShadow = mesh.receiveShadow = true;
      statue.add(mesh);
      return mesh;
    };
    /** 兩點之間的一節（手腳），半徑 r */
    const limb = (a: [number, number, number], b: [number, number, number], r: number, m: THREE.Material): void => {
      const [va, vb] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
      const mesh = put(new THREE.CapsuleGeometry(r, Math.max(0.01, va.distanceTo(vb)), 4, 10), m, 0, 0, 0);
      mesh.position.copy(va).add(vb).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
    };
    // 雷達上的座標（往前 x、往上是負的 y）→ 這裡（往前 X、高度 H）
    const X = (x: number): number => 0.175 + x;
    const H = (y: number): number => 0.3 - y;
    put(new THREE.BoxGeometry(2, 0.3, 1.6), stoneTop, 0, 0.15, 0);
    // 椅子：椅座、椅背（上面圓圓的）、兩邊圓圓的扶手
    put(new THREE.BoxGeometry(0.72, 0.5, 1.0), dark, (X(-0.5) + X(0.22)) / 2, (H(0) + H(-0.5)) / 2, 0);
    put(new THREE.BoxGeometry(0.18, H(-1.42) - H(-0.45), 1.0), dark, (X(-0.5) + X(-0.32)) / 2, (H(-0.45) + H(-1.42)) / 2, 0);
    limb([X(-0.41), H(-1.44), -0.46], [X(-0.41), H(-1.44), 0.46], 0.09, dark);
    for (const z of [-0.43, 0.43]) limb([X(-0.42), H(-0.72), z], [X(0.16), H(-0.72), z], 0.11, dark);
    // 上身（中山裝）：圓圓有厚度的身體、圓圓的肩膀，立領、前面一排扣子、胸前和下面各兩個口袋蓋
    const seam = mat(0x6a4419);
    put(new THREE.CapsuleGeometry(0.2, 0.48, 8, 18), body, X(-0.12), (H(-0.5) + H(-1.38)) / 2 + 0.02, 0, [0.82, 1, 1.25]);
    for (const z of [-1, 1]) put(new THREE.SphereGeometry(0.085, 12, 8), body, X(-0.14), H(-1.28), z * 0.28);
    put(new THREE.CylinderGeometry(0.075, 0.085, 0.07, 16), body, X(-0.05), H(-1.4), 0);
    const front = X(-0.12) + 0.2 * 0.82;
    for (const h of [-1.3, -1.15, -1.0, -0.85, -0.7]) put(new THREE.SphereGeometry(0.013, 8, 6), seam, front + 0.004, H(h), 0);
    for (const z of [-1, 1]) {
      put(new THREE.BoxGeometry(0.012, 0.035, 0.1), seam, front, H(-1.18), z * 0.12);
      put(new THREE.BoxGeometry(0.012, 0.04, 0.13), seam, front, H(-0.74), z * 0.13);
    }
    // 衣襬蓋在大腿上
    put(new THREE.BoxGeometry(0.26, 0.06, 0.5), body, X(-0.02), H(-0.62), 0);
    // 大腿（平放）、小腿（垂下來、往前一點）、鞋子
    for (const z of [-0.12, 0.12]) {
      limb([X(-0.15), H(-0.64), z], [X(0.4), H(-0.64), z], 0.12, body);
      limb([X(0.36), H(-0.6), z], [X(0.4), H(-0.14), z], 0.085, body);
      // 褲腳、鞋子
      put(new THREE.CylinderGeometry(0.095, 0.095, 0.03, 12), seam, X(0.4), H(-0.15), z);
      put(new THREE.SphereGeometry(1, 12, 8), dark, X(0.46), H(-0.04), z, [0.15, 0.06, 0.07]);
    }
    // 手：從肩膀垂下來到手肘、再往前放在膝蓋上
    for (const z of [-1, 1]) {
      limb([X(-0.14), H(-1.28), z * 0.29], [X(-0.08), H(-0.92), z * 0.31], 0.075, body);
      limb([X(-0.08), H(-0.92), z * 0.31], [X(0.27), H(-0.83), z * 0.21], 0.068, body);
      // 袖口
      const cuff = put(new THREE.CylinderGeometry(0.075, 0.075, 0.03, 12), seam, X(0.27), H(-0.83), z * 0.21);
      cuff.rotation.z = Math.PI / 2 - 0.25;
      put(new THREE.SphereGeometry(0.06, 10, 8), body, X(0.33), H(-0.81), z * 0.19);
    }
    // 右手拿著一捲紙（放在膝蓋上）
    limb([X(0.24), H(-0.79), -0.19], [X(0.4), H(-0.79), -0.19], 0.028, body);
    // 脖子、頭（鼻子朝前、兩邊耳朵、鬍子）
    limb([X(-0.05), H(-1.36), 0], [X(-0.05), H(-1.46), 0], 0.065, dark);
    put(new THREE.SphereGeometry(0.15, 18, 12), body, X(-0.05), H(-1.56), 0, [0.95, 1.08, 0.9]);
    const nose = put(new THREE.ConeGeometry(0.022, 0.05, 8), body, X(0.105), H(-1.545), 0);
    nose.rotation.z = -Math.PI / 2;
    // 眼睛（淺淺的凹下去，深色）、兩邊耳朵、八字鬍（鼻子下面往兩邊斜下來）
    for (const z of [-0.05, 0.05]) put(new THREE.SphereGeometry(0.018, 8, 6), dark, X(0.085), H(-1.59), z);
    for (const z of [-0.14, 0.14]) put(new THREE.SphereGeometry(0.035, 8, 6), body, X(-0.07), H(-1.56), z);
    for (const z of [-1, 1]) limb([X(0.09), H(-1.505), z * 0.008], [X(0.075), H(-1.485), z * 0.06], 0.011, dark);
  }
  scene.add(statue);

  // ---- 樹：樹幹、樹冠（一團低多邊形，照樹冠半徑；高度是估的），全部用 InstancedMesh 一次畫
  // 樹幹不長在步道上：樹的中心（樹幹）離步道中線不到半個步道寬（櫻花步道比較寬）加樹幹、0.3 公尺的，整棵往旁邊推到步道外面
  // （樹冠是航照的範圍，樹幹在哪本來就是照樹冠中心估的；推了還在步道上就再推，最多 4 次；推到水裡、建築裡的不畫）
  const pathSegs = [
    ...pathLines.flatMap((l) => l.slice(1).map((q, i): [Pt, Pt, number] => [[l[i][0], l[i][1]], [q[0], q[1]], (l[i][2] + q[2]) / 4])),
    ...sakura.flatMap((l) => l.slice(1).map((q, i): [Pt, Pt, number] => [l[i], q, SAKURA_W / 2])),
  ];
  const offPath = (at: Pt, r: number): Pt | null => {
    let p = at;
    let moved = false;
    for (let k = 0; k < 4; k++) {
      let best: { d: number; a: Pt; b: Pt; clear: number } | null = null;
      for (const [a, b, half] of pathSegs) {
        if (Math.abs(p[0] - a[0]) > 60 && Math.abs(p[0] - b[0]) > 60) continue;
        const d = segDist(p, a, b);
        const clear = half + trunkR(r) + 0.3;
        if (d < clear && (!best || d - clear < best.d - best.clear)) best = { d, a, b, clear };
      }
      if (!best) return moved && !personOk(ll(p[0], p[1])) ? null : p;
      const { a, b, clear } = best;
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
      const c: Pt = [a[0] + dx * t, a[1] + dy * t];
      let [nx, ny] = [p[0] - c[0], p[1] - c[1]];
      let l = Math.hypot(nx, ny);
      // 剛好在中線上：往步道的左邊推
      if (l < 1e-6) [nx, ny, l] = [-dy, dx, Math.hypot(dx, dy) || 1];
      p = [c[0] + (nx / l) * (clear + 0.05), c[1] + (ny / l) * (clear + 0.05)];
      moved = true;
    }
    return null;
  };
  // 站在鋪面上（不在草地、步道、建築）的樹：TREE_TO_LAWN_M 內有草地的，移到最近的草地上（離邊 0.6 公尺、不在步道上）；
  // 附近沒有草地的（廣場上種的大樹）留著
  const lawnEdges = lawnEN.flatMap(({ r }) => r.map((a, i): [Pt, Pt] => [a, r[(i + 1) % r.length]]));
  const blds = Z.buildings.map(ringEN);
  const onAnyPath = (p: Pt): boolean => pathSegs.some(([a, b, half]) => segDist(p, a, b) < half + 0.3);
  const toLawn = (p: Pt): Pt => {
    if (onLawnEN(p) || blds.some((b) => inside(p, b))) return p;
    let best: { d: number; q: Pt } | null = null;
    for (const [a, b] of lawnEdges) {
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const L = Math.hypot(dx, dy) || 1;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (L * L)));
      const c: Pt = [a[0] + dx * t, a[1] + dy * t];
      const d = Math.hypot(c[0] - p[0], c[1] - p[1]);
      if (d > TREE_TO_LAWN_M || (best && d >= best.d)) continue;
      for (const s of [0.6, -0.6]) {
        const q: Pt = [c[0] - (dy / L) * s, c[1] + (dx / L) * s];
        if (onLawnEN(q) && !onAnyPath(q)) {
          best = { d, q };
          break;
        }
      }
    }
    return best ? best.q : p;
  };
  const trees = Z.trees.flatMap(([lat, lng, r]) => {
    const at = offPath(en([lat, lng]), r);
    const p = at ? toLawn(at) : null;
    // 銅像廣場的平台上沒有樹（旁邊的樹冠蓋過來，樹幹在外面）；src 是航照判讀的原本位置（標記把這棵移走時用來對）
    return p && !inside(p, plazaRing) ? [{ at: p, r, src: en([lat, lng]), srcLL: [lat, lng] as Pt }] : [];
  });
  /** 每一棵樹幹、樹冠原本的擺法（被標記移走的縮成 0，移回來照這個） */
  const treeMats: Array<[THREE.Matrix4, THREE.Matrix4]> = [];
  const trunkGeo = new THREE.CylinderGeometry(0.75, 1, 1, 7);
  trunkGeo.translate(0, 0.5, 0);
  const crownGeo = new THREE.IcosahedronGeometry(1, 1);
  const trunks = new THREE.InstancedMesh(trunkGeo, mat(0x6e5640), trees.length);
  const crowns = new THREE.InstancedMesh(crownGeo, mat(0xffffff, { flatShading: true }), trees.length);
  // 樹影有葉縫透光：樹冠算影子時用一張有很多小洞的圖（白的擋光、黑的透光）
  {
    const S = 128;
    const cv = document.createElement('canvas');
    [cv.width, cv.height] = [S, S];
    const g = cv.getContext('2d')!;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, S, S);
    g.fillStyle = '#000000';
    for (let k = 0; k < 70; k++) {
      g.beginPath();
      g.arc(hash(k * 3 + 501) * S, hash(k * 3 + 502) * S, 2 + hash(k * 3 + 503) * 5, 0, Math.PI * 2);
      g.fill();
    }
    const holes = new THREE.CanvasTexture(cv);
    holes.wrapS = holes.wrapT = THREE.RepeatWrapping;
    crowns.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap: holes, alphaTest: 0.5 });
  }
  const m4 = new THREE.Matrix4();
  const q4 = new THREE.Quaternion();
  const col = new THREE.Color();
  trees.forEach(({ at, r }, i) => {
    const H = treeH(r);
    const half = Math.min(r * 0.8, H * 0.38);
    const cy = H - half;
    const tr = trunkR(r);
    m4.compose(new THREE.Vector3(at[0], 0, -at[1]), q4.identity(), new THREE.Vector3(tr, cy, tr));
    trunks.setMatrixAt(i, m4);
    const trunkM = m4.clone();
    q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash(i) * Math.PI * 2);
    m4.compose(new THREE.Vector3(at[0], cy, -at[1]), q4, new THREE.Vector3(r, half, r));
    crowns.setMatrixAt(i, m4);
    treeMats.push([trunkM, m4.clone()]);
    col.setHSL(0.27 + (hash(i + 7) - 0.5) * 0.06, 0.42 + hash(i + 3) * 0.12, 0.27 + hash(i + 11) * 0.08);
    crowns.setColorAt(i, col);
  });
  for (const m of [trunks, crowns]) {
    m.castShadow = true;
    m.receiveShadow = true;
    m.computeBoundingSphere();
    scene.add(m);
  }
  // ---- 一叢叢的草（只長在你附近，走到別的地方重排）
  const tuftMesh = (() => {
    // 一小片一小片的草叢：兩片交叉的板子（寬 1、高 0.5，照每一叢的大小放大），貼著一張透明底、幾十根草葉的圖（三種），
    // 法線朝上（跟地面一樣受光，不會一片亮一片暗）
    const cardTex = (seed: number): THREE.DataTexture => {
      const [W, H] = [256, 128];
      const cv = document.createElement('canvas');
      [cv.width, cv.height] = [W, H];
      const g = cv.getContext('2d')!;
      g.lineCap = 'round';
      for (let k = 0; k < 45; k++) {
        const r = (n: number): number => hash(seed * 1000 + k * 7 + n);
        const x = 10 + r(1) * (W - 20);
        const len = H * (0.45 + 0.5 * r(2));
        const lean = (r(3) - 0.5) * 0.8;
        const tone = r(4);
        // 跟地面的草差不多的綠（少一點深綠），近的、遠的接得起來
        // 跟地面的草幾乎同色（亮一點點），遠的、近的接得起來
        g.strokeStyle = tone < 0.45 ? '#a3cd6c' : tone < 0.9 ? '#8dbf5c' : '#78ad4d';
        g.lineWidth = 2.5 + r(5) * 2;
        g.beginPath();
        g.moveTo(x, H);
        g.quadraticCurveTo(x + Math.sin(lean) * len * 0.3, H - len * 0.6, x + Math.sin(lean) * len, H - Math.cos(lean) * len);
        g.stroke();
      }
      // 透明的地方也填草綠（只是看不到）：縮小的時候草葉邊緣混到的是綠色，不會混到黑色變暗；上下顛倒放進貼圖（貼圖的第一列在下面）
      const src = g.getImageData(0, 0, W, H).data;
      const out = new Uint8Array(W * H * 4);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const [i, o] = [(y * W + x) * 4, ((H - 1 - y) * W + x) * 4];
          const on = src[i + 3] >= 128;
          out[o] = on ? src[i] : 0x9e;
          out[o + 1] = on ? src[i + 1] : 0xcc;
          out[o + 2] = on ? src[i + 2] : 0x68;
          out[o + 3] = on ? 255 : 0;
        }
      const t = new THREE.DataTexture(out, W, H, THREE.RGBAFormat);
      t.colorSpace = THREE.SRGBColorSpace;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      return t;
    };
    const geo = (() => {
      const pos: number[] = [];
      const uv: number[] = [];
      for (const ang of [0, Math.PI / 2]) {
        const [c, sn] = [Math.cos(ang) * 0.5, Math.sin(ang) * 0.5];
        const q = [[-c, 0, -sn, 0, 0], [c, 0, sn, 1, 0], [c, 0.5, sn, 1, 1], [-c, 0.5, -sn, 0, 1]];
        // 正反兩面各一份（只畫正面）：雙面材質的背面法線會翻過來朝下、變暗，這樣兩面都朝上受光
        for (const k of [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]) {
          pos.push(q[k][0], q[k][1], q[k][2]);
          uv.push(q[k][3], q[k][4]);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      return g;
    })();
    // 每一格照這一叢離鏡頭多遠變矮（GRASS_FADE～GRASS_NEAR 平順地沒入地面，走路時不會一圈圈跳）
    const fadeByDistance = (m: THREE.Material): THREE.Material => {
      m.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec4 grassAt = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
            transformed.y *= 1.0 - smoothstep(${GRASS_FADE.toFixed(1)}, ${GRASS_NEAR.toFixed(1)}, distance(grassAt.xz, cameraPosition.xz));
          #endif`,
        );
      };
      return m;
    };
    return [1, 2, 3].map((seed) => {
      const im = new THREE.InstancedMesh(geo, fadeByDistance(new THREE.MeshLambertMaterial({ map: cardTex(seed), alphaTest: 0.5 })), GRASS_MAX);
      im.count = 0;
      im.receiveShadow = true;
      im.frustumCulled = false;
      scene.add(im);
      return im;
    });
  })();
  const lawnRings = Z.green.flatMap((r, i) => (bedSet.has(i) ? [] : [ringEN(r)])).map((r) => {
    const xs = r.map((p) => p[0]);
    const ys = r.map((p) => p[1]);
    return { r, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
  for (const r of fillQuads) {
    const xs = r.map((p) => p[0]);
    const ys = r.map((p) => p[1]);
    lawnRings.push({ r, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
  }
  const onLawn = (p: Pt): boolean => lawnRings.some(({ r, box }) => p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3] && inside(p, r));
  // 步道（含櫻花步道）5 公尺一格的索引：草不長在路上
  const segGrid = new Map<string, Array<[Pt, Pt, number]>>();
  for (const sg of pathSegs) {
    const [a, b] = sg;
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
    const keys = new Set<string>();
    for (let t = 0; t <= n; t++) keys.add(`${Math.floor((a[0] + ((b[0] - a[0]) * t) / n) / 5)},${Math.floor((a[1] + ((b[1] - a[1]) * t) / n) / 5)}`);
    for (const k of keys) segGrid.set(k, [...(segGrid.get(k) ?? []), sg]);
  }
  const onPath = (p: Pt): boolean => {
    for (let i = Math.floor(p[0] / 5) - 1; i <= Math.floor(p[0] / 5) + 1; i++)
      for (let j = Math.floor(p[1] / 5) - 1; j <= Math.floor(p[1] / 5) + 1; j++)
        for (const [a, b, half] of segGrid.get(`${i},${j}`) ?? []) if (segDist(p, a, b) < half + 0.1) return true;
    return false;
  };
  /** 格子 (i, j) 的第 n 個亂數（0～1，每次都一樣） */
  const cellRnd = (i: number, j: number, n: number): number => {
    let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(n + 1, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  /** 標的草地、灰色石板、地板（公尺座標的四個角）：草地上也長一叢叢的草，灰色石板、地板上不長 */
  let lawnMarks: { grass: Pt[][]; floor: Pt[][] } = { grass: [], floor: [] };
  /** 一塊幾格草 */
  const GRASS_N = Math.round(GRASS_CHUNK / GRASS_CELL);
  const NO_GRASS = [0, 1, 2].map(() => new Float32Array(0));
  const lawnBox = [0, 1, 2, 3].map((k) => (k < 2 ? Math.min : Math.max)(...lawnRings.map((l) => l.box[k])));
  /** 第 (ti, tj) 塊的草（三種，各一串矩陣） */
  function growTile(ti: number, tj: number): Float32Array[] {
    const size = GRASS_N * GRASS_CELL;
    const [x0, y0] = [ti * size, tj * size];
    const near = (b: number[]): boolean => b[0] < x0 + size && b[2] > x0 && b[1] < y0 + size && b[3] > y0;
    const boxOf = (r: Pt[]): number[] => [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))];
    if (!near(lawnBox) && !lawnMarks.grass.some((r) => near(boxOf(r)))) return NO_GRASS;
    const out: number[][] = [[], [], []];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = ti * GRASS_N; i < (ti + 1) * GRASS_N; i++)
      for (let j = tj * GRASS_N; j < (tj + 1) * GRASS_N; j++) {
        if (cellRnd(i, j, 0) < 0.1) continue;
        const p: Pt = [(i + cellRnd(i, j, 1)) * GRASS_CELL, (j + cellRnd(i, j, 2)) * GRASS_CELL];
        const marked = lawnMarks.grass.some((r) => inside(p, r));
        if (!marked && (!onLawn(p) || (inside(p, plazaRing) && !plazaLawnInner.some((r) => inside(p, r))))) continue;
        if (onPath(p) || lawnMarks.floor.some((r) => inside(p, r))) continue;
        // 草叢 0.18～0.26 公尺寬、高一半（9～13 公分）；越遠越矮在畫的時候算（fadeByDistance）
        const size = 0.18 + 0.08 * cellRnd(i, j, 4);
        q.setFromAxisAngle(up, cellRnd(i, j, 5) * Math.PI * 2);
        m.compose(new THREE.Vector3(p[0], plazaFloor(p) + 0.02, -p[1]), q, new THREE.Vector3(size, size * (0.8 + 0.4 * cellRnd(i, j, 6)), size));
        out[Math.floor(cellRnd(i, j, 3) * 3)].push(...m.elements);
      }
    return out.map((a) => new Float32Array(a));
  }
  const turf = new GrassTiles(GRASS_N * GRASS_CELL, GRASS_NEAR, growTile);
  /** 人走到別的一塊就換成附近那幾塊的草 */
  function placeGrass(): void {
    const tiles = turf.step(pos, 3);
    if (!tiles) return;
    tuftMesh.forEach((im, v) => {
      let n = 0;
      for (const t of tiles) {
        if (n + t[v].length > GRASS_MAX * 16) break;
        (im.instanceMatrix.array as Float32Array).set(t[v], n);
        n += t[v].length;
      }
      if (!n && !im.count) return;
      im.count = n / 16;
      im.instanceMatrix.clearUpdateRanges();
      im.instanceMatrix.addUpdateRange(0, n);
      im.instanceMatrix.needsUpdate = true;
    });
  }

  // 樹幹擋路：5 公尺一格的索引
  const trunkGrid = new Map<string, number[]>();
  trees.forEach(({ at }, i) => {
    const k = `${Math.floor(at[0] / 5)},${Math.floor(at[1] / 5)}`;
    trunkGrid.set(k, [...(trunkGrid.get(k) ?? []), i]);
  });
  /** 被標記移走的航照樹（不畫、不擋路）、標的樹（擋路） */
  const hiddenTrees = new Set<number>();
  let markTrees: Array<{ at: Pt; r: number }> = [];
  /** 擋路的標記（椅子、販賣機、石碑、垃圾桶）：中間、沿著長邊、往前的方向、多大（SOLID_MARKS） */
  let markSolids: Array<{ c: Pt; ax: Pt; fwd: Pt; ext: Pt }> = [];
  const inSolid = (s: (typeof markSolids)[number], p: Pt): boolean => {
    const [dx, dy] = [p[0] - s.c[0], p[1] - s.c[1]];
    return Math.abs(dx * s.ax[0] + dy * s.ax[1]) < s.ext[0] + PERSON_R && Math.abs(dx * s.fwd[0] + dy * s.fwd[1]) < s.ext[1] + PERSON_R;
  };
  /** 跳得上去的椅子：中間、沿著長邊、往前的方向、多大、放在多高的地上、頂面多高（SEAT_TOP） */
  let markSeats: Array<{ c: Pt; ax: Pt; fwd: Pt; ext: Pt; base: number; top: (f: number) => number }> = [];
  /** 走進販賣機這些東西裡面（已經在裡面的，例如剛在腳下放了一台，可以走出來） */
  const markBlocks = (from: Pt, to: Pt): boolean => markSolids.some((s) => inSolid(s, to) && !inSolid(s, from));
  const ZERO_M4 = new THREE.Matrix4().makeScale(0, 0, 0);
  /** 移走這幾個位置（航照判讀的原本位置，公尺）的樹 */
  function hideTrees(srcs: Pt[]): void {
    const next = new Set<number>();
    for (const s of srcs) {
      let [best, bd] = [-1, 0.5];
      trees.forEach((t, i) => {
        const d = Math.hypot(t.src[0] - s[0], t.src[1] - s[1]);
        if (d < bd) [best, bd] = [i, d];
      });
      if (best >= 0) next.add(best);
    }
    if (next.size === hiddenTrees.size && [...next].every((i) => hiddenTrees.has(i))) return;
    for (const i of new Set([...next, ...hiddenTrees])) {
      trunks.setMatrixAt(i, next.has(i) ? ZERO_M4 : treeMats[i][0]);
      crowns.setMatrixAt(i, next.has(i) ? ZERO_M4 : treeMats[i][1]);
    }
    hiddenTrees.clear();
    for (const i of next) hiddenTrees.add(i);
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
  }
  const hitTrunk = (p: Pt): boolean => {
    for (let i = Math.floor(p[0] / 5) - 1; i <= Math.floor(p[0] / 5) + 1; i++)
      for (let j = Math.floor(p[1] / 5) - 1; j <= Math.floor(p[1] / 5) + 1; j++)
        for (const k of trunkGrid.get(`${i},${j}`) ?? []) if (!hiddenTrees.has(k) && Math.hypot(p[0] - trees[k].at[0], p[1] - trees[k].at[1]) < trunkR(trees[k].r) + 0.25) return true;
    return markTrees.some((t) => Math.hypot(p[0] - t.at[0], p[1] - t.at[1]) < trunkR(t.r) + 0.25);
  };
  // 汪星的國館外面照 woof-city3d.ts（房子、水、樹幹、路燈、2 公里），國館裡照舊
  const canStand = (p: Pt): boolean =>
    (city && world === 'woof' && !inside(p, outline)
      ? city.canStand(p)
      : earthCity && world === 'earth' && !inside(p, outline)
        ? (earthCity.canStand(p) || personOk(ll(p[0], p[1]))) && !civic?.blocks(p)
        : personOk(ll(p[0], p[1]))) &&
    !hitTrunk(p) &&
    !hitWall(p) &&
    !hitPlaza(p);
  // ---- 國館裡的動物（2026-12-21 使用者說「國館裡面隨機草地放10隻黑冠麻鷺 然後翠湖幫我畫一些魚跟烏龜 烏龜可以走到岸邊 不要太遠」）：
  // 麻鷺在草地上（花台、發射口那塊不算），魚和烏龜在翠湖；地球、汪星都有（park-wildlife.ts、park-wildlife3d.ts）
  const hatchAt = en(HATCH_CENTER);
  const wildLake = waters[1];
  const wild = new Wildlife({
    lawns: Z.green.filter((_, i) => !Z.flowerBeds.includes(i)).map(ringEN).filter((r) => !inside(hatchAt, r)),
    lake: { outer: wildLake.outer, islands: wildLake.islands },
    // 岸上：人站得住的地方，或小島上（亭子裡面不算）
    bankOk: (p) => !inLake(wildLake, p) && (wildLake.islands.some((r) => inside(p, r)) ? !blds.some((r) => inside(p, r)) : canStand(p)),
    blocked: hitTrunk,
  });
  const wild3d = wildlife3d(wild, (p) => floorAt(p), LAKE_WATER, 0x3f84b0);
  scene.add(wild3d.group);
  /** 小法現在在哪（drawDog 記下來；地球上沒有小法） */
  let dogAt: Pt | null = null;
  /** 動物往前走 dt 秒、擺好；附近有在動的回傳 true（要重畫） */
  const stepWild = (dt: number): boolean => {
    // 離國館很遠（開車、走到 101）：看不到，不用算
    if (Math.max(lawnBox[0] - pos[0], pos[0] - lawnBox[2], lawnBox[1] - pos[1], pos[1] - lawnBox[3]) > 60) return false;
    wild.step(dt, pos, [...(dogAt ? [dogAt] : []), ...(pal ? [pal.at] : [])]);
    return wild3d.draw([camera.position.x, -camera.position.z], performance.now() / 1000);
  };
  /** 碑林石階前面（火箭降落的發射口前面） */
  const stairsFront = (): Pt => [stepMid[0] + out[0] * (PLAZA_STEPS * STEP_DEPTH + 4), stepMid[1] + out[1] * (PLAZA_STEPS * STEP_DEPTH + 4)];
  /** 離 p 最近、站得住的地方（40 公尺內一圈圈找；瞬間移動點到房子、水裡的，站在旁邊，v1.819） */
  const nearestStand = (p: Pt): Pt | null => {
    // 汪星的作品：水裡、牆和柱子的位置（上面太高的）不算，地板、台階可以
    const ok = (q: Pt): boolean => {
      const cb = curBuilds();
      const spans = cb && !inside(q, outline) ? cb.spansAt(q) : [];
      // 河、海、房子上的作品地板也可以（restLevel 從地面往上找）
      if (!canStand(q) && !(spans.length && onBuildFloor(q, restLevel(spans, floorAt(q))))) return false;
      if (!spans.length) return true;
      const g = floorAt(q);
      const z = restLevel(spans, g);
      return z - g < 1.5 && !floorSpan(spans, z)?.water;
    };
    if (ok(p)) return p;
    for (let r = 1; r <= 40; r++)
      for (let k = 0; k < 24; k++) {
        const a = ((k + (r % 2) * 0.5) / 24) * Math.PI * 2;
        const q: Pt = [p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r];
        if (ok(q)) return q;
      }
    return null;
  };
  /** 腳下多高：橋上是橋面、旗台上是旗台 */
  const floorAt = (p: Pt): number =>
    onBridge(p) ? BRIDGE_TOP : inside(p, flagBaseRing) ? FLAG_BASE_H : city && world === 'woof' && !inside(p, outline) ? city.heightAt(p) : (earthCity && world === 'earth' && !inside(p, outline) && earthCity.heightAt(p)) || plazaFloor(p);

  // ---- 標記：路燈、長椅、垃圾桶、其他（伺服器上的，加上正在放、正在改的那一個）
  const markGroup = new THREE.Group();
  scene.add(markGroup);
  const markMats = {
    pole: mat(0x4a4f55),
    black: mat(0x1f2124),
    glass: mat(0xfbf6ea, { emissive: 0xffe6b8, emissiveIntensity: 0.45 }),
    granite: mat(0xc9c7c1),
    stele: mat(0x9a978f),
    bin: mat(0x3e6b4c),
    pin: mat(0xd2483b),
    // 標的樹：跟航照判讀的樹一樣的樹幹、樹冠顏色
    trunk: mat(0x6e5640),
    crown: mat(new THREE.Color().setHSL(0.27, 0.48, 0.3).getHex(), { flatShading: true }),
  };
  // 晚上路燈亮：燈箱外面一圈光、地上一圈暖黃色的光（加上去的，不用真的燈光，路燈再多也不會變慢）；白天看不到
  const glowTex = (inner: string, outer: string): THREE.CanvasTexture => {
    const cv = document.createElement('canvas');
    [cv.width, cv.height] = [64, 64];
    const g = cv.getContext('2d')!;
    const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, inner);
    rg.addColorStop(0.35, outer);
    rg.addColorStop(1, 'rgba(255,200,120,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const lampGlow = {
    halo: new THREE.SpriteMaterial({ map: glowTex('rgba(255,236,190,0.9)', 'rgba(255,214,150,0.35)'), blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, visible: false }),
    pool: new THREE.MeshBasicMaterial({ map: glowTex('rgba(255,214,150,0.5)', 'rgba(255,200,130,0.22)'), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, visible: false }),
  };
  // 販賣機的展示窗：畫一張圖（綠色橫條、三層彩色的瓶罐、每層底下一排藍色按鈕燈），自己會亮（不照光）
  const vendWindow = (() => {
    const cv = document.createElement('canvas');
    [cv.width, cv.height] = [384, 384];
    const g = cv.getContext('2d')!;
    g.fillStyle = '#eef5fa';
    g.fillRect(0, 0, 384, 384);
    g.fillStyle = '#2f9a4a';
    g.fillRect(0, 0, 384, 44);
    g.fillStyle = '#5fbf6f';
    g.fillRect(0, 40, 384, 4);
    const rows: Array<{ y: number; h: number; colors: string[] }> = [
      { y: 60, h: 62, colors: ['#6b2f1f', '#6b2f1f', '#e0a020', '#e06a3a', '#efe26a', '#2b2b2b', '#2b2b2b', '#5a3a2a', '#3c8c3c', '#3c8c3c', '#7ab6e6', '#7ab6e6'] },
      { y: 156, h: 80, colors: ['#3a7fd0', '#3a7fd0', '#3a7fd0', '#3a7fd0', '#a8cdee', '#a8cdee', '#a8cdee', '#a8cdee', '#5aaee6', '#5aaee6', '#5aaee6', '#5aaee6'] },
      { y: 270, h: 80, colors: ['#dfe8f0', '#dfe8f0', '#dfe8f0', '#dfe8f0', '#3b8f4f', '#5a9f4f', '#d9a040', '#5a2c20', '#a8d27a', '#8f7fd0', '#e6e27a', '#6a3fa0'] },
    ];
    for (const r of rows) {
      r.colors.forEach((c, i) => {
        const x = 14 + i * 30;
        g.fillStyle = c;
        g.beginPath();
        g.roundRect(x, r.y + (r.h > 70 ? 10 : 0), 24, r.h - (r.h > 70 ? 10 : 0), 5);
        g.fill();
        // 瓶子的瓶口
        if (r.h > 70) g.fillRect(x + 8, r.y, 8, 12);
        g.fillStyle = 'rgba(255,255,255,0.35)';
        g.fillRect(x + 4, r.y + r.h * 0.35, 16, 8);
      });
      // 每層底下的軌道和一排藍色按鈕燈
      g.fillStyle = '#4a4e56';
      g.fillRect(6, r.y + r.h + 4, 372, 14);
      g.fillStyle = '#3d6bff';
      for (let i = 0; i < 12; i++) {
        g.beginPath();
        g.ellipse(26 + i * 30, r.y + r.h + 11, 9, 5, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const vendMats = {
    body: mat(0xe9e9e4),
    base: mat(0x1f2a25),
    ad: mat(0x8c2230),
    dark: mat(0x2a2d31),
    window: new THREE.MeshBasicMaterial({ map: vendWindow }),
    screen: new THREE.MeshBasicMaterial({ color: 0x5aa0e6 }),
    // 晚上前面地上一圈白白的光（跟路燈一樣是加上去的）
    pool: (() => {
      const m = new THREE.MeshBasicMaterial({ map: glowTex('rgba(225,238,255,0.55)', 'rgba(210,228,255,0.22)'), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, visible: false });
      m.userData.k = 0.9;
      nightGlow.push(m);
      return m;
    })(),
  };
  // 長石板凳的石面（2026-12-03 照片）：一圈平滑的邊框、中間粗粗的麻點；照每一面的大小畫（邊框才不會被拉長），同一個大小畫一次
  const framedCache = new Map<string, THREE.MeshLambertMaterial>();
  const framedMat = (wM: number, hM: number): THREE.MeshLambertMaterial => {
    const key = `${wM.toFixed(2)}x${hM.toFixed(2)}`;
    const had = framedCache.get(key);
    if (had) return had;
    const PPM = 200;
    const cv = document.createElement('canvas');
    [cv.width, cv.height] = [Math.max(8, Math.round(wM * PPM)), Math.max(8, Math.round(hM * PPM))];
    const g = cv.getContext('2d')!;
    g.fillStyle = '#d2d0ca';
    g.fillRect(0, 0, cv.width, cv.height);
    const band = Math.round(0.028 * PPM);
    g.fillStyle = '#bdbab3';
    g.fillRect(band, band, cv.width - band * 2, cv.height - band * 2);
    // 麻點：深一點、淺一點的小點（每次畫都一樣）
    let seed = 7;
    const rnd = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const dots = Math.round(((cv.width - band * 2) * (cv.height - band * 2)) / 9);
    for (let i = 0; i < dots; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(120,116,108,0.35)' : 'rgba(235,233,228,0.45)';
      g.fillRect(band + rnd() * (cv.width - band * 2), band + rnd() * (cv.height - band * 2), 1.6, 1.6);
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.MeshLambertMaterial({ map: t });
    framedCache.set(key, m);
    return m;
  };
  const slabLongMats = {
    top: mat(0xd6d4ce),
    // 座面底下的燈條：晚上變亮（跟路燈的燈箱一樣）
    led: mat(0xfff3dc, { emissive: 0xffd9a0, emissiveIntensity: 0.3 }),
    // 晚上底下地面一片暖黃色的光
    glow: (() => {
      const m = new THREE.MeshBasicMaterial({ map: glowTex('rgba(255,222,170,0.6)', 'rgba(255,205,140,0.28)'), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, visible: false });
      m.userData.k = 0.85;
      nightGlow.push(m);
      return m;
    })(),
  };
  const ghostMat = new THREE.MeshLambertMaterial({ color: 0x3aa0ff, transparent: true, opacity: 0.55 });
  /** 一個標記的樣子（原點在地上，往北是 -z；長椅坐的人面向 -z） */
  function markModel(kind: ParkMarkKind, ghost: boolean, w: number | null = null): THREE.Group {
    const g = new THREE.Group();
    const put = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, turn?: { x?: number; y?: number; z?: number }): void => {
      const mesh = new THREE.Mesh(geo, ghost ? ghostMat : m);
      mesh.position.set(x, y, z);
      if (turn) mesh.rotation.set(turn.x ?? 0, turn.y ?? 0, turn.z ?? 0);
      mesh.castShadow = !ghost;
      g.add(mesh);
    };
    /** 方形、上下不一樣寬（四個角朝斜的方向轉 45 度，邊才是正的） */
    const square = (top: number, bottom: number, h: number): THREE.BufferGeometry => new THREE.CylinderGeometry(top, bottom, h, 4).rotateY(Math.PI / 4);
    if (kind === 'lamp') {
      const H = LAMP_POLE_H;
      put(new THREE.CylinderGeometry(0.09, 0.12, 0.6, 12), markMats.black, 0, 0.3, 0);
      put(new THREE.CylinderGeometry(0.045, 0.06, H - 0.6, 10), markMats.black, 0, 0.6 + (H - 0.6) / 2, 0);
      put(new THREE.CylinderGeometry(0.07, 0.07, 0.08, 10), markMats.black, 0, H + 0.04, 0);
      put(square(0.13, 0.07, 0.1), markMats.black, 0, H + 0.13, 0);
      put(square(0.2, 0.14, 0.34), markMats.glass, 0, H + 0.35, 0);
      put(square(0.215, 0.215, 0.04), markMats.black, 0, H + 0.54, 0);
      put(new THREE.ConeGeometry(0.27, 0.2, 4).rotateY(Math.PI / 4), markMats.black, 0, H + 0.66, 0);
      put(new THREE.SphereGeometry(0.035, 10, 8), markMats.black, 0, H + 0.79, 0);
      if (!ghost) {
        const halo = new THREE.Sprite(lampGlow.halo);
        halo.position.set(0, H + 0.35, 0);
        halo.scale.setScalar(1.6);
        const pool = new THREE.Mesh(new THREE.CircleGeometry(4.5, 32).rotateX(-Math.PI / 2), lampGlow.pool);
        pool.position.y = 0.03;
        // 光點不到（標記時點地上那一圈不會選到路燈）
        halo.raycast = pool.raycast = () => {};
        g.add(halo, pool);
      }
    } else if (kind === 'bench') {
      // 一整塊花崗石：側面照 BENCH_PROFILE 圓圓的（曲線），沿著長邊拉長、兩頭邊緣磨圓；坐的人面向 -z
      const side = new THREE.Shape();
      side.moveTo(...BENCH_PROFILE[0]);
      side.splineThru(BENCH_PROFILE.slice(1).map(([u, v]) => new THREE.Vector2(u, v)));
      side.closePath();
      const geo = new THREE.ExtrudeGeometry(side, { depth: BENCH_LEN - 0.06, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.02, bevelSegments: 3, curveSegments: 6 });
      geo.rotateY(-Math.PI / 2);
      geo.translate((BENCH_LEN - 0.06) / 2, 0, 0);
      put(geo, markMats.granite, 0, 0, 0);
    } else if (kind === 'slablong') {
      // 長石板凳（照片）：兩塊方正的腳、很厚的座面（頂面平滑、四周邊框麻點），前緣底下一條燈；坐的人面向 -z
      const L = SLAB_LONG;
      /** 一塊石頭：上面平滑、四周照那一面的大小貼邊框麻點（BoxGeometry 的面：+x、-x、+y、-y、+z、-z） */
      const stone = (w: number, h: number, d: number, x: number, y: number, z: number, top: THREE.Material): void => {
        const side = framedMat(d, h);
        const face = framedMat(w, h);
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), ghost ? ghostMat : [side, side, top, top, face, face]);
        mesh.position.set(x, y, z);
        mesh.castShadow = mesh.receiveShadow = !ghost;
        g.add(mesh);
      };
      const legH = L.seat - L.thick;
      for (const s of [-1, 1]) stone(L.legW, legH, L.depth - 0.04, s * (L.len / 2 - L.legIn - L.legW / 2), L.pad + legH / 2, 0, slabLongMats.top);
      // 座面：整塊厚石板，頂上一片稍微內縮、淺一點的面（看起來像邊緣磨過的倒角）
      stone(L.len, L.thick - 0.02, L.depth, 0, L.pad + legH + (L.thick - 0.02) / 2, 0, slabLongMats.top);
      put(new THREE.BoxGeometry(L.len - 0.03, 0.02, L.depth - 0.03), slabLongMats.top, 0, L.pad + L.seat - 0.01, 0);
      // 前緣底下的燈條，和晚上地上的光（不擋點擊）
      put(new THREE.BoxGeometry(L.len - 2 * L.legIn - 0.1, 0.012, 0.025), slabLongMats.led, 0, L.pad + legH - 0.006, -L.depth / 2 + 0.06);
      if (!ghost) {
        const glow = new THREE.Mesh(new THREE.PlaneGeometry(L.len + 0.6, 1.8).rotateX(-Math.PI / 2), slabLongMats.glow);
        glow.position.set(0, L.pad + 0.02, -0.3);
        glow.raycast = () => {};
        g.add(glow);
      }
    } else if (kind === 'slab') {
      // 石板凳：座面是四個角圓圓的長方形石板（邊緣磨一點），底下兩塊石板腳
      const r = 0.04;
      const [hw, hd] = [SLAB.len / 2, SLAB.depth / 2];
      const top = new THREE.Shape();
      top.moveTo(-hw + r, -hd);
      top.lineTo(hw - r, -hd);
      top.quadraticCurveTo(hw, -hd, hw, -hd + r);
      top.lineTo(hw, hd - r);
      top.quadraticCurveTo(hw, hd, hw - r, hd);
      top.lineTo(-hw + r, hd);
      top.quadraticCurveTo(-hw, hd, -hw, hd - r);
      top.lineTo(-hw, -hd + r);
      top.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
      const edge = 0.012;
      const plate = new THREE.ExtrudeGeometry(top, { depth: SLAB.thick - 2 * edge, bevelEnabled: true, bevelThickness: edge, bevelSize: edge, bevelSegments: 2, curveSegments: 4 });
      // 形狀畫在 x-y 平面、往 +z 拉長：轉成平放（y 朝上）
      plate.rotateX(-Math.PI / 2);
      put(plate, markMats.granite, 0, SLAB.seat - SLAB.thick + edge, 0);
      const legH = SLAB.seat - SLAB.thick;
      for (const s of [-1, 1]) put(new THREE.BoxGeometry(SLAB.legW, legH, SLAB.legDepth), markMats.granite, s * (hw - SLAB.legIn - SLAB.legW / 2), legH / 2, 0);
    } else if (kind === 'vending') {
      // 販賣機：機身、底座，正面（-z）貼展示窗、付款面板、廣告板、出貨口
      const { w, h, d, base } = VEND;
      put(new THREE.BoxGeometry(w, h - base, d), vendMats.body, 0, base + (h - base) / 2, 0);
      put(new THREE.BoxGeometry(w * 0.96, base, d * 0.96), vendMats.base, 0, base / 2, 0);
      const front = -d / 2 - 0.004;
      const face = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number): void => {
        const mesh = new THREE.Mesh(geo.rotateY(Math.PI), ghost ? ghostMat : m);
        mesh.position.set(x, y, front);
        g.add(mesh);
      };
      // 正面朝 -z：從正面看，左邊是 +x（平面轉 180 度後貼上）
      face(new THREE.PlaneGeometry(0.76, 0.76), vendMats.window, 0.1, 1.33);
      face(new THREE.PlaneGeometry(0.1, 0.16), vendMats.screen, -0.38, 1.38);
      face(new THREE.PlaneGeometry(0.3, 0.22), vendMats.ad, 0.24, 0.74);
      face(new THREE.PlaneGeometry(0.06, 0.035), vendMats.screen, -0.05, 0.86);
      face(new THREE.PlaneGeometry(0.56, 0.13), vendMats.dark, 0.06, 0.3);
      if (!ghost) {
        const pool = new THREE.Mesh(new THREE.CircleGeometry(1.5, 32).rotateX(-Math.PI / 2), vendMats.pool);
        pool.position.set(0, 0.03, -d / 2 - 0.9);
        pool.raycast = () => {};
        g.add(pool);
      }
    } else if (kind === 'stele') {
      // 灰色的石碑：方形的底座、高高的碑身（照使用者給的照片，大小估的），刻字的那面朝 -z
      put(new THREE.BoxGeometry(0.95, 0.35, 0.75), markMats.granite, 0, 0.175, 0);
      put(new THREE.BoxGeometry(0.62, 2.3, 0.42), markMats.stele, 0, 0.35 + 1.15, 0);
      put(new THREE.BoxGeometry(0.7, 0.12, 0.5), markMats.granite, 0, 0.35 + 2.3 + 0.06, 0);
    } else if (kind === 'bin') {
      put(new THREE.CylinderGeometry(0.25, 0.22, 0.85, 14), markMats.bin, 0, 0.425, 0);
    } else if (kind === 'tree') {
      // 樹（2026-12-08）：跟航照判讀的樹同一個畫法（樹幹、一團樹冠，多高照樹冠多寬），w 是樹冠多寬
      const r = (w ?? TREE_DEFAULT) / 2;
      const H = treeH(r);
      const half = Math.min(r * 0.8, H * 0.38);
      const cy = H - half;
      const tr = trunkR(r);
      put(new THREE.CylinderGeometry(tr * 0.75, tr, cy, 7), markMats.trunk, 0, cy / 2, 0);
      put(new THREE.IcosahedronGeometry(1, 1).scale(r, half, r), markMats.crown, 0, cy, 0);
    } else {
      put(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 8), markMats.pole, 0, 0.6, 0);
      put(new THREE.SphereGeometry(0.18, 14, 10), markMats.pin, 0, 1.3, 0);
    }
    return g;
  }
  /** 草地、地板這一塊的四個角（公尺座標，照順序繞一圈；第 i 個的對角是第 (i + 2) % 4 個） */
  function areaCorners(m: ParkMarkIn): Pt[] {
    const c = en([m.lat, m.lng]);
    const h = (m.heading * Math.PI) / 180;
    // 長的那邊朝 heading（a），寬的那邊（b）跟它垂直
    const a: Pt = [Math.sin(h), Math.cos(h)];
    const b: Pt = [Math.cos(h), -Math.sin(h)];
    const [hw, hl] = [(m.w ?? AREA_DEFAULT) / 2, (m.l ?? AREA_DEFAULT) / 2];
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]): Pt => [c[0] + b[0] * hw * i + a[0] * hl * j, c[1] + b[1] * hw * i + a[1] * hl * j]);
  }
  const areaGhostMat = new THREE.MeshBasicMaterial({ color: 0x3aa0ff, transparent: true, opacity: 0.4, depthWrite: false });
  /** 草地（跟 OSM 的草地同一張圖、接得起來）、地板（灰色石板，照這一塊的方向鋪） */
  function areaModel(m: ParkMarkIn & { kind: AreaKind }, ghost: boolean): THREE.Group {
    const g = new THREE.Group();
    const geo = flatGeo([shapeOf(areaCorners(m))], AREA_Y[m.kind]);
    if (m.kind === 'floor') {
      const c = en([m.lat, m.lng]);
      const h = (m.heading * Math.PI) / 180;
      const [pos, uv] = [geo.getAttribute('position'), geo.getAttribute('uv')];
      for (let i = 0; i < pos.count; i++) {
        const [e, n] = [pos.getX(i) - c[0], -pos.getZ(i) - c[1]];
        uv.setXY(i, e * Math.cos(h) - n * Math.sin(h), e * Math.sin(h) + n * Math.cos(h));
      }
      uv.needsUpdate = true;
    }
    const mesh = new THREE.Mesh(geo, ghost ? areaGhostMat : m.kind === 'grass' ? grass : m.kind === 'ground' ? groundMat : paving);
    mesh.receiveShadow = true;
    g.add(mesh);
    g.position.y = floorAt(en([m.lat, m.lng]));
    return g;
  }
  function modelOf(m: ParkMarkIn, ghost: boolean): THREE.Group {
    if (isArea(m.kind)) return areaModel(m as ParkMarkIn & { kind: AreaKind }, ghost);
    const g = markModel(m.kind, ghost, m.w ?? null);
    place(g, m);
    return g;
  }
  let marks: ParkMark[] = [];
  /** 正在放（id 沒有）或正在改（有 id）的那一個 */
  let draft: (ParkMarkIn & { id?: number }) | null = null;
  let kind: ParkMarkKind = 'lamp';
  let marking = false;
  let busy = false;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3aa0ff, transparent: true, opacity: 0.8, depthWrite: false }));
  ring.userData.keep = true;
  // 草地、地板的四個角：藍色的小球，拖了拉大小（對角不動）；點的範圍是看不到的大一點的球，離越遠越大
  const handleMat = new THREE.MeshBasicMaterial({ color: 0x3aa0ff, transparent: true, opacity: 0.95, depthTest: false });
  const handles = [0, 1, 2, 3].map((i) => {
    const h = new THREE.Group();
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 10), handleMat);
    knob.renderOrder = 10;
    const hit = new THREE.Mesh(new THREE.SphereGeometry(0.7, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
    h.add(knob, hit);
    h.userData = { keep: true, corner: i, hit };
    return h;
  });
  const draftGroup = new THREE.Group();
  scene.add(draftGroup);
  const clearGroup = (grp: THREE.Group): void => {
    for (const c of [...grp.children]) {
      grp.remove(c);
      if (!c.userData.keep) c.traverse((x) => x instanceof THREE.Mesh && x.geometry.dispose());
    }
  };
  function drawMarks(): void {
    // 小法會走過去聞（汪星的雷達也是同一隻）
    setSniffMarks(marks);
    clearGroup(markGroup);
    for (const m of marks) {
      if (draft?.id === m.id) continue;
      const g = modelOf(m, false);
      g.userData.markId = m.id;
      g.userData.area = isArea(m.kind);
      markGroup.add(g);
    }
    drawDraft();
  }
  /** 只重畫正在放、正在改的那一個（拖角拉大小時每動一下都畫） */
  function drawDraft(): void {
    clearGroup(draftGroup);
    if (draft) {
      const g = modelOf(draft, true);
      draftGroup.add(g);
      if (isArea(draft.kind)) {
        const y = g.position.y + AREA_Y[draft.kind] + 0.2;
        areaCorners(draft).forEach((c, i) => {
          handles[i].position.set(c[0], y, -c[1]);
          (handles[i].userData.hit as THREE.Mesh).scale.setScalar(Math.max(1, Math.hypot(c[0] - pos[0], c[1] - pos[1]) / 12));
          draftGroup.add(handles[i]);
        });
      } else {
        ring.position.set(g.position.x, g.position.y + 0.04, g.position.z);
        draftGroup.add(ring);
      }
    }
    // 樹：移走的航照樹不畫、不擋路；標的樹擋路。草地上長草叢、地板上不長（重排附近的草）
    const shown = marks.filter((m) => draft?.id !== m.id);
    const all: ParkMarkIn[] = draft ? [...shown, draft] : shown;
    hideTrees(all.filter((m) => m.kind === 'tree' && m.src_lat != null && m.src_lng != null).map((m) => en([m.src_lat as number, m.src_lng as number])));
    markTrees = shown.filter((m) => m.kind === 'tree').map((m) => ({ at: en([m.lat, m.lng]), r: (m.w ?? TREE_DEFAULT) / 2 }));
    markSeats = shown.flatMap((m) => {
      const [fp, top] = [SEAT_MARKS[m.kind], SEAT_TOP[m.kind]];
      if (!fp || !top) return [];
      const h = (m.heading * Math.PI) / 180;
      const c = en([m.lat, m.lng]);
      return [{ c, ax: [Math.cos(h), -Math.sin(h)] as Pt, fwd: [Math.sin(h), Math.cos(h)] as Pt, ext: [fp.hx, fp.hz] as Pt, base: floorAt(c), top }];
    });
    markSolids = shown.flatMap((m) => {
      const ext = SOLID_MARKS[m.kind];
      if (!ext) return [];
      const h = (m.heading * Math.PI) / 180;
      return [{ c: en([m.lat, m.lng]), ax: [Math.cos(h), -Math.sin(h)] as Pt, fwd: [Math.sin(h), Math.cos(h)] as Pt, ext }];
    });
    lawnMarks = { grass: shown.filter((m) => m.kind === 'grass').map(areaCorners), floor: shown.filter((m) => m.kind === 'floor' || m.kind === 'ground').map(areaCorners) };
    turf.reset(true);
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
  }
  /** 換種類：草地、地板要有大小，樹要有樹冠寬；其他種類不留大小、不留從哪一棵樹移過來 */
  function fitKind(d: ParkMarkIn): void {
    if (isArea(d.kind)) {
      d.w = d.w && d.w >= AREA_MIN ? Math.min(AREA_MAX, d.w) : AREA_DEFAULT;
      d.l = d.l && d.l >= AREA_MIN ? Math.min(AREA_MAX, d.l) : AREA_DEFAULT;
    } else if (d.kind === 'tree') {
      d.w = d.w ? Math.max(TREE_MIN, Math.min(TREE_MAX, d.w)) : TREE_DEFAULT;
      d.l = null;
    } else d.w = d.l = null;
    if (d.kind !== 'tree') d.src_lat = d.src_lng = null;
  }
  /** 拖草地、地板的一個角到 p（公尺）：對角 fixed 不動、方向不變，算出新的中心、寬、長 */
  function resizeArea(fixed: Pt, p: Pt): void {
    if (!draft) return;
    const h = (draft.heading * Math.PI) / 180;
    const a: Pt = [Math.sin(h), Math.cos(h)];
    const b: Pt = [Math.cos(h), -Math.sin(h)];
    const v: Pt = [p[0] - fixed[0], p[1] - fixed[1]];
    const [along, across] = [v[0] * a[0] + v[1] * a[1], v[0] * b[0] + v[1] * b[1]];
    const l = round1(Math.min(AREA_MAX, Math.max(AREA_MIN, Math.abs(along))));
    const w = round1(Math.min(AREA_MAX, Math.max(AREA_MIN, Math.abs(across))));
    const [sa, sb] = [along < 0 ? -1 : 1, across < 0 ? -1 : 1];
    const c: Pt = [fixed[0] + (a[0] * sa * l) / 2 + (b[0] * sb * w) / 2, fixed[1] + (a[1] * sa * l) / 2 + (b[1] * sb * w) / 2];
    [draft.lat, draft.lng] = ll(c[0], c[1]);
    [draft.w, draft.l] = [w, l];
  }
  function place(g: THREE.Object3D, m: { lat: number; lng: number; heading: number }): void {
    const p = en([m.lat, m.lng]);
    g.position.set(p[0], floorAt(p), -p[1]);
    g.rotation.y = (-m.heading * Math.PI) / 180;
  }
  const status = (): void => {
    const el = $<HTMLElement>('.p3d-status');
    if (draft) {
      const p = en([draft.lat, draft.lng]);
      const d = Math.hypot(p[0] - pos[0], p[1] - pos[1]);
      const extra = isArea(draft.kind)
        ? `・寬 ${draft.w} × 長 ${draft.l} 公尺・方向 ${Math.round(draft.heading)}°`
        : draft.kind === 'tree'
          ? `・樹冠 ${draft.w} 公尺${draft.src_lat != null ? '（航照的樹移過來）' : '（新補的）'}`
          : draft.kind === 'bench' || draft.kind === 'slab' || draft.kind === 'slablong' || draft.kind === 'vending' || draft.kind === 'stele'
            ? `・面向 ${Math.round(draft.heading)}°`
            : '';
      el.textContent = `${draft.id ? `改 #${draft.id} ` : '新的'}${KIND_NAME[draft.kind]}・離你 ${d.toFixed(1)} 公尺・${draft.lat.toFixed(7)}, ${draft.lng.toFixed(7)}${extra}${isArea(draft.kind) ? '；拖藍色的角拉大小、點地面移過去' : ''}`;
    } else
      el.textContent = isArea(kind)
        ? `點地面放一塊${KIND_NAME[kind]}，拖藍色的角拉大小；點已經標的${KIND_NAME[kind]}可以改；已經標了 ${marks.length} 個`
        : kind === 'tree'
          ? `點航照的樹可以移到正確的位置，點空地補一棵；已經標了 ${marks.length} 個`
          : `點地面放一個${KIND_NAME[kind]}，點已經標的可以改；已經標了 ${marks.length} 個`;
  };
  /** 寬、長（樹是樹冠寬）的輸入框：照現在的那一個顯示（正在打的不動） */
  function sizeInputs(): void {
    const sized = !!draft && (isArea(draft.kind) || draft.kind === 'tree');
    $<HTMLElement>('.p3d-size').hidden = !sized;
    if (!draft || !sized) return;
    const tree = draft.kind === 'tree';
    $<HTMLElement>('.p3d-w-name').textContent = tree ? '樹冠寬' : '寬';
    $<HTMLElement>('.p3d-l-box').hidden = tree;
    for (const [cls, v, lo, hi] of [
      ['.p3d-w', draft.w, tree ? TREE_MIN : AREA_MIN, tree ? TREE_MAX : AREA_MAX],
      ['.p3d-l', draft.l, AREA_MIN, AREA_MAX],
    ] as const) {
      const input = $<HTMLInputElement>(cls);
      [input.min, input.max] = [String(lo), String(hi)];
      if (document.activeElement !== input) input.value = v == null ? '' : String(v);
    }
  }
  function panel(): void {
    $<HTMLElement>('.p3d-panel').hidden = !marking;
    $<HTMLElement>('.p3d-cross').hidden = !marking;
    $<HTMLElement>('.p3d-mark-toggle').setAttribute('aria-pressed', String(marking));
    for (const b of root.querySelectorAll<HTMLButtonElement>('.p3d-kinds button')) b.classList.toggle('primary', (draft?.kind ?? kind) === b.dataset.kind);
    $<HTMLElement>('.p3d-edit').hidden = !draft;
    $<HTMLElement>('.p3d-del').hidden = !draft?.id;
    for (const b of root.querySelectorAll<HTMLButtonElement>('.p3d-rot')) b.disabled = !draft;
    sizeInputs();
    status();
  }
  async function loadMarks(): Promise<void> {
    try {
      marks = o.token ? await fetchParkMarks(o.token) : await fetchPublicParkMarks();
      drawMarks();
      panel();
    } catch (e) {
      msg(`讀不到標記：${(e as Error).message}`, 6000);
    }
  }

  // ---- 小法（跟汪星同一隻）：每一格照牠現在在哪、在做什麼擺好每個部位；地上一塊淡淡的影子（不重畫太陽的影子）
  const xiaofa = PARK_DOGS[0];
  const dogRoot = new THREE.Group();
  dogRoot.matrixAutoUpdate = false;
  scene.add(dogRoot);
  const dogBall = new THREE.SphereGeometry(1, 18, 12);
  // 有毛的部位用凹凸的一撮撮毛團（2026-12-18 使用者說要毛茸茸：以前是光滑的橢球，從側面、後面看像一顆顆氣球）：
  // 球面上 70 撮毛各自鼓起來一點，撮跟撮之間凹下去、暗一點（matcap 照凹凸分亮暗）
  const furBall = (() => {
    const g = new THREE.SphereGeometry(1, 40, 28);
    const TUFTS = 70;
    const tufts = Array.from({ length: TUFTS }, (_, i) => {
      const y = 1 - (2 * (i + 0.5)) / TUFTS;
      const r = Math.sqrt(1 - y * y);
      const a = i * 2.39996 + Math.sin(i * 12.9898) * 0.6;
      return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    });
    const pos = g.attributes.position;
    const col = new Float32Array(pos.count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).normalize();
      // 最近兩撮的距離差：在一撮中間鼓起來，兩撮交界凹下去
      let [d1, d2] = [9, 9];
      for (const t of tufts) {
        const d = v.distanceTo(t);
        if (d < d1) [d1, d2] = [d, d1];
        else if (d < d2) d2 = d;
      }
      const edge = Math.min(1, (d2 - d1) / 0.22);
      const bump = Math.sqrt(edge);
      v.multiplyScalar(0.97 + 0.07 * bump);
      pos.setXYZ(i, v.x, v.y, v.z);
      const c = 0.86 + 0.14 * bump;
      col.set([c, c, c], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  })();
  // 點小法的範圍：看不到的一顆球，比小法大一點、離越遠越大（小法 0.38 公尺高，手機上離遠一點只剩幾個像素，點不到就拿不到卡）
  const dogHit = new THREE.Mesh(dogBall, new THREE.MeshBasicMaterial({ visible: false }));
  dogHit.matrixAutoUpdate = false;
  dogRoot.add(dogHit);
  const dogMeshes = new Map<string, THREE.Mesh>();
  // 身體的底、眼睛鼻子：跟雷達上一樣是平平的顏色（亮暗看毛）
  const dogMats = new Map<string, THREE.MeshBasicMaterial>();
  const dogMat = (fill: string): THREE.MeshBasicMaterial => {
    let m = dogMats.get(fill);
    // 晚上跟著變暗（unlitMat）
    if (!m) dogMats.set(fill, (m = unlitMat(fill)));
    return m;
  };
  // 毛底下的身體有明暗（v1.1043：以前整隻一片白，看不出身體、腳、頭的層次）：照畫面上朝哪邊（matcap），跟一根根的毛同一個算法（furShade）
  const furMats = new Map<string, THREE.MeshMatcapMaterial>();
  let furCap: THREE.DataTexture | null = null;
  const furMat = (fill: string): THREE.MeshMatcapMaterial => {
    let m = furMats.get(fill);
    if (m) return m;
    if (!furCap) {
      const N = 64;
      const px = new Uint8Array(N * N * 4);
      for (let i = 0; i < N * N; i++) {
        let [x, y] = [((i % N) / (N - 1)) * 2 - 1, (Math.floor(i / N) / (N - 1)) * 2 - 1];
        const l = Math.hypot(x, y);
        if (l > 1) [x, y] = [x / l, y / l];
        const v = furShade(x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y)));
        px.set([FUR_DARK[0] + (1 - FUR_DARK[0]) * v, FUR_DARK[1] + (1 - FUR_DARK[1]) * v, FUR_DARK[2] + (1 - FUR_DARK[2]) * v, 1].map((q) => Math.round(q * 255)), i * 4);
      }
      furCap = new THREE.DataTexture(px, N, N);
      furCap.magFilter = furCap.minFilter = THREE.LinearFilter;
      furCap.needsUpdate = true;
    }
    m = new THREE.MeshMatcapMaterial({ color: fill, matcap: furCap, vertexColors: true });
    unlit.push({ m, base: m.color.clone() });
    m.color.multiply(nightTint);
    furMats.set(fill, m);
    return m;
  };
  // 地上的影子：小法自己的座標是（往前、往左、往上），圓本來就躺在「前、左」那一面（不用轉；以前轉成直立的，影子立在身體正中間，
  // 站著被毛蓋住看不到，趴下來身體變矮就從背上露出來，像身上一塊黑黑的），前後長、左右窄，離地 3 公釐不跟地面搶
  const dogShadow = new THREE.Mesh(new THREE.CircleGeometry(1, 24), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false }));
  dogShadow.scale.set(0.26, 0.16, 1);
  dogShadow.position.set(0, 0, 0.003);
  dogRoot.add(dogShadow);
  // 一根根的毛（跟雷達上一樣有粗細：每一段是一條朝著鏡頭的窄帶子，每一格重算位置，顏色照亮中暗）
  const HAIR_MAX = Math.ceil(DOG_HAIRS * 1.3);
  const hairPos = new Float32Array(HAIR_MAX * HAIR_SEGS * 4 * 3);
  const hairCol = new Float32Array(hairPos.length);
  const hairIdx = new Uint32Array(HAIR_MAX * HAIR_SEGS * 6);
  for (let q = 0; q < HAIR_MAX * HAIR_SEGS; q++) hairIdx.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4 + 1, q * 4 + 3, q * 4 + 2], q * 6);
  const hairGeo = new THREE.BufferGeometry();
  hairGeo.setIndex(new THREE.BufferAttribute(hairIdx, 1));
  hairGeo.setAttribute('position', new THREE.BufferAttribute(hairPos, 3).setUsage(THREE.DynamicDrawUsage));
  hairGeo.setAttribute('color', new THREE.BufferAttribute(hairCol, 3).setUsage(THREE.DynamicDrawUsage));
  const hairMesh = new THREE.Mesh(hairGeo, unlitMat(0xffffff, { vertexColors: true, side: THREE.DoubleSide }));
  hairMesh.frustumCulled = false;
  dogRoot.add(hairMesh);
  const dogInv = new THREE.Matrix4();
  const toneRGB = new Map<string, [number, number, number]>();
  const rgbOf = (hex: string): [number, number, number] => {
    let c = toneRGB.get(hex);
    if (!c) {
      const k = new THREE.Color(hex);
      toneRGB.set(hex, (c = [k.r, k.g, k.b]));
    }
    return c;
  };
  const v3 = (q: [number, number, number]): THREE.Vector3 => new THREE.Vector3(q[0], q[1], q[2]);
  // ---- 餵了雞肉乾的小法跟著你走（2026-12-17 使用者說的，dog-pal.ts）：可以離開國館；你離開 3D、去地球，牠就回國館（照牠平常的作息）
  let pal: DogPal | null = null;
  let palAt = 0;
  /** 你去了地球：回去說一聲 */
  let palHome = false;
  /** 一小步走不走得過去（跟人一樣：房子、水、樹、作品的牆；一步最多高低 0.36 公尺） */
  const palStep = (a: Pt, b: Pt, z: number): number | null => {
    if (!(canStand(b) || (!Number.isNaN(z) && onBuildFloor(b, z + 0.36))) || markBlocks(a, b)) return null;
    const [g, spans] = [floorAt(b), spansAt(b)];
    if (Number.isNaN(z)) return restLevel(spans, g);
    const f = floorSpan(spans, z);
    if ((f?.water && f.hi > g - 0.5) || blockers(spans, z).length) return null;
    const h = Math.max(g, f?.hi ?? -Infinity);
    return Math.abs(h - z) > 0.36 ? null : h;
  };
  /**
   * 跟著你的小法會想過去聞的東西（2026-12-18 使用者說帶出去要多一點好奇、探險）：國館裡的樹、標的路燈長椅販賣機石碑垃圾桶，
   * 國館外面的汽車、機車、公車、路燈、樹、紅綠燈、公車亭
   */
  const palThings = (at: Pt, r: number): Array<{ at: Pt; kind: SpotKind }> => {
    const near = (p: Pt): boolean => Math.hypot(p[0] - at[0], p[1] - at[1]) <= r;
    const out: Array<{ at: Pt; kind: SpotKind }> = [];
    trees.forEach((t, i) => !hiddenTrees.has(i) && near(t.at) && out.push({ at: t.at, kind: 'tree' }));
    for (const t of markTrees) if (near(t.at)) out.push({ at: t.at, kind: 'tree' });
    for (const m of marks) {
      if (isArea(m.kind)) continue;
      const p = en([m.lat, m.lng]);
      if (near(p)) out.push({ at: p, kind: m.kind === 'lamp' ? 'lamp' : m.kind === 'tree' ? 'tree' : 'other' });
    }
    if (city?.group.visible) out.push(...city.sniffs(at, r));
    return out;
  };
  /** 跟著你的小法看得到的生物（2026-12-18 使用者說看到動物會有興趣，蝴蝶、螢火蟲不用）：作品裡會動的生物、建造小幫手 */
  const palLife = (at: Pt, r: number): PalCritter[] => {
    const out: PalCritter[] = builds?.group.visible ? builds.beasts(at, r).map((b) => ({ id: `w${b.id}`, kind: 'beast', at: b.at, z: b.z, r: b.r, body: b.body })) : [];
    const h = builder?.spot();
    if (h && Math.hypot(h[0] - at[0], h[1] - at[1]) <= r) out.push({ id: 'helper', kind: 'helper', at: [h[0], h[1]], z: floorAt(h) + 0.45, r: 0.33 });
    // 國館裡的黑冠麻鷺、爬上岸的烏龜（水裡的魚、烏龜碰不到）
    wild.herons.forEach((b, i) => {
      if (Math.hypot(b.at[0] - at[0], b.at[1] - at[1]) <= r) out.push({ id: `heron${i}`, kind: 'beast', at: b.at, z: floorAt(b.at) + 0.4, r: 0.15 });
    });
    wild.turtles.forEach((t, i) => {
      if ((t.do === 'walk' || t.do === 'bask') && Math.hypot(t.at[0] - at[0], t.at[1] - at[1]) <= r) out.push({ id: `turtle${i}`, kind: 'beast', at: t.at, z: floorAt(t.at) + 0.08, r: 0.15 });
    });
    return out;
  };
  /** 小法記得逛過的地方（汪星的 3D 座標，8 公尺一格），下次餵了還記得 */
  const LS_PAL_SEEN = 'dr.palSeen';
  const palSeen = (): string[] => {
    try {
      const v = JSON.parse(localStorage.getItem(LS_PAL_SEEN) ?? '[]') as unknown;
      return Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : [];
    } catch {
      return [];
    }
  };
  let palSavedAt = 0;
  const palLog: string[] = [];
  let palLogLast = '';
  const savePalSeen = (): void => {
    if (!pal) return;
    try {
      localStorage.setItem(LS_PAL_SEEN, JSON.stringify(pal.memory()));
    } catch {
      /* 沒有 localStorage 就不記 */
    }
  };
  const palYou = () => ({ at: pos, z: Math.max(floorAt(pos), floorSpan(spansAt(pos), feet())?.hi ?? -Infinity), yaw, vel: seat ? ([0, 0] as Pt) : vel });
  /** 吃的時候咬在嘴巴前面的雞肉乾（越吃越短）、飄上去的小愛心 */
  const treat = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.012), unlitMat(0xa5542c));
  // ---- 抬腳尿尿（2026-12-21 使用者說加）：腳抬好了，一道細細、淡黃、半透明的小水珠從肚子下面落到抬腳那一邊的地上（流動的弧線）；
  // 地上留一小塊淡淡的濕印子，慢慢變大，PEE_WET_MS 內乾掉（最多留 PEE_WETS 塊）；雷達上只畫抬腳
  const PEE_DROPS = 16;
  const PEE_WET_MS = 30_000;
  const PEE_WETS = 4;
  const peeDrops = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 4), new THREE.MeshBasicMaterial({ color: 0xf1e4a2, transparent: true, opacity: 0.5, depthWrite: false }), PEE_DROPS);
  peeDrops.frustumCulled = false;
  peeDrops.visible = false;
  dogRoot.add(peeDrops);
  const wetGeo = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
  const wets: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number; id: string }> = [];
  /** 濕印子：照時間長大（尿的時候）、變淡（乾掉）；離開汪星就全部拿掉 */
  const dryWets = (now: number): void => {
    for (let i = wets.length - 1; i >= 0; i--) {
      const w = wets[i];
      const age = now - w.t;
      if (world !== 'woof' || age > PEE_WET_MS) {
        scene.remove(w.mesh);
        w.mat.dispose();
        wets.splice(i, 1);
        continue;
      }
      const r = 0.05 + 0.08 * Math.min(1, age / 2600);
      w.mesh.scale.set(r, 1, r * 0.8);
      w.mat.opacity = 0.22 * Math.min(1, age / 400) * (1 - Math.max(0, (age - PEE_WET_MS * 0.4) / (PEE_WET_MS * 0.6)));
    }
  };
  const tmpPee = new THREE.Matrix4();
  /** 抬著腳的時候畫水珠，第一次抬好在落點留一塊濕印子 */
  const drawPee = (pose: DogPose, all: ReturnType<typeof dogParts>, id: string, now: number): void => {
    const k = Math.abs(pose.pee);
    peeDrops.visible = k > 0.85;
    if (!peeDrops.visible) return;
    const side = Math.sign(pose.pee);
    const body = all.find((x) => x.key === 'body');
    if (!body) return void (peeDrops.visible = false);
    // 狗自己的座標（往前、往左、往上，地面是 0）：從肚子下面（後半段）往旁邊、往下落
    const from = [body.c[0] - 0.02, side * 0.03, Math.max(0.08, body.c[2] - Math.abs(body.a[2][2]) * 0.75)];
    const to = [from[0] - 0.06, side * 0.28, 0.004];
    for (let i = 0; i < PEE_DROPS; i++) {
      const t = (i / PEE_DROPS + now / 420) % 1;
      const r = 0.0055 + 0.002 * Math.sin(i * 2.1);
      tmpPee.makeScale(r, r, r * 1.6).setPosition(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t * t);
      peeDrops.setMatrixAt(i, tmpPee);
    }
    peeDrops.instanceMatrix.needsUpdate = true;
    if (wets.some((w) => w.id === id)) return;
    const at = new THREE.Vector3(to[0], to[1], 0).applyMatrix4(dogRoot.matrix);
    const mat = new THREE.MeshBasicMaterial({ color: 0x5c5142, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const mesh = new THREE.Mesh(wetGeo, mat);
    mesh.position.set(at.x, at.y + 0.012, at.z);
    mesh.rotation.y = Math.random() * Math.PI;
    scene.add(mesh);
    wets.push({ mesh, mat, t: now, id });
    if (wets.length > PEE_WETS) {
      const old = wets.shift()!;
      scene.remove(old.mesh);
      old.mat.dispose();
    }
  };
  treat.visible = false;
  dogRoot.add(treat);
  const heartMat = new THREE.SpriteMaterial({ map: heartTex(), transparent: true, depthWrite: false });
  const hearts: Array<{ s: THREE.Sprite; t0: number; x: number; y: number }> = [];
  const loveFrom = (now: number): void => {
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Sprite(heartMat.clone());
      s.visible = false;
      dogRoot.add(s);
      hearts.push({ s, t0: now + i * 260, x: 0.1 + 0.06 * ((i * 7) % 3), y: ((i % 2 ? 1 : -1) * (0.06 + 0.04 * i)) / 1.5 });
    }
  };
  /** 小愛心：往上飄、慢慢淡掉；回傳還有沒有 */
  function floatHearts(now: number): boolean {
    for (let i = hearts.length - 1; i >= 0; i--) {
      const h = hearts[i];
      const t = (now - h.t0) / 1500;
      h.s.visible = t > 0;
      if (t <= 0) continue;
      if (t >= 1) {
        dogRoot.remove(h.s);
        h.s.material.dispose();
        hearts.splice(i, 1);
        continue;
      }
      const k = 0.11 * Math.min(1, t * 5);
      h.s.scale.set(k, k, k);
      h.s.position.set(h.x, h.y + 0.02 * Math.sin(t * 9), 0.4 + 0.38 * t);
      h.s.material.opacity = Math.min(1, (1 - t) * 2);
    }
    return hearts.length > 0;
  }
  /** 小法現在在哪、在做什麼：跟著你的照 dog-pal.ts，平常的照牠在國館的作息；b0 → b1 是這一段從面向哪轉到面向哪 */
  const bearing = (dir: Pt): number => (Math.atan2(dir[1] * MX, dir[0] * MY) * 180) / Math.PI;
  function dogNow(now: number): { p: Pt; z: number; s: DogSeg; e: number; b0: number; b1: number } {
    if (pal) {
      const [b0, b1] = pal.turn ?? [pal.heading, pal.heading];
      return { p: pal.at, z: pal.z, s: pal.seg, e: pal.e, b0, b1 };
    }
    const d = xiaofa.now(now);
    const p = en(d.at);
    return { p, z: floorAt(p), s: d.seg, e: d.e, b0: bearing(d.seg.dir0), b1: bearing(d.seg.dir) };
  }
  /** 餵得到牠嗎：汪星、牠沒在跟著你、在你旁邊 */
  const canFeed = (): boolean => {
    if (world !== 'woof' || pal || flight || cityCover || feeding) return false;
    const p = en(xiaofa.now().at);
    return Math.hypot(p[0] - pos[0], p[1] - pos[1]) <= FEED_M;
  };
  let feeding = false;
  const feedBtn = $<HTMLButtonElement>('.p3d-feed');
  let feedShown = '';
  /** 走到小法旁邊、有雞肉乾：出現「餵小法」 */
  function showFeed(): void {
    const n = canFeed() ? jerkyCount() : 0;
    const want = n ? String(n) : '';
    if (want === feedShown) return;
    feedShown = want;
    feedBtn.hidden = !n;
    if (n) feedBtn.innerHTML = `<img src="${ITEM_DEFS.find((d) => d.id === 'jerky')!.img}" alt="" draggable="false">餵小法一根雞肉乾<small>還有 ${n} 根</small>`;
  }
  /** 叫車的按鈕：叫車、上車、下車（旁邊有「爬」的時候先不出現「叫車」） */
  const taxiBtn = $<HTMLButtonElement>('.p3d-taxi');
  let taxiShown = '';
  const destBtn = $<HTMLButtonElement>('.p3d-dest');
  let destShown = '';
  function showTaxi(): void {
    let label = taxiWhat()?.label ?? '';
    if (label === '叫車' && climbShown) label = '';
    const dest = label !== '下車' ? '' : taxi!.auto ? '改目的地' : '選目的地';
    if (dest !== destShown) {
      destShown = dest;
      destBtn.hidden = !dest;
      destBtn.innerHTML = dest && `${dest[0]}<br>目的地`;
      destBtn.title = dest && `在地圖上點要去的地方，車子自動開過去${touch ? '' : '（M）'}`;
    }
    if (label === taxiShown) return;
    taxiShown = label;
    taxiBtn.hidden = !label;
    taxiBtn.innerHTML = label === '叫車' ? '叫車<small>1 枚順幣</small>' : label;
    taxiBtn.title = label ? `${label}${label === '叫車' ? '：1 枚順幣' : ''}${touch ? '' : '（E）'}` : '';
  }
  /** 小遊戲：走到有得玩的那則市政問題 45 公尺內才出現（開車、爬牆的時候不出現） */
  const gameBtn = $<HTMLButtonElement>('.p3d-game');
  gameBtn.title = touch ? '' : '（G）';
  let gameIssue = 0;
  let gameLook = -Infinity;
  function showGame(now: number): void {
    // 市政問題晚一點才讀到，所以每 0.3 秒看一次（不是走動了才看）
    if (!o.game || now - gameLook < 300) return;
    gameLook = now;
    const near = world === 'earth' && !flight && !hold && !aboard() && bigMap.hidden && civic?.issues().find((q) => o.game!.name(q.id) && Math.hypot(q.at[0] - pos[0], q.at[1] - pos[1]) < 45);
    if (near && near.id !== gameIssue) gameBtn.textContent = `玩「${o.game.name(near.id)}」`;
    gameIssue = near ? near.id : 0;
    if (gameBtn.hidden !== !gameIssue) gameBtn.hidden = !gameIssue;
  }
  const playGame = (): void => {
    if (gameIssue) o.game?.play(gameIssue);
  };
  gameBtn.addEventListener('click', playGame);
  /** 爬 101 的按鈕：現在能做什麼就寫什麼（不能就收起來） */
  const climbBtn = $<HTMLButtonElement>('.p3d-climb');
  let climbShown = '';
  const jumpBtn = $<HTMLButtonElement>('.p3d-jump');
  function showClimb(): void {
    const label = climbWhat()?.label ?? '';
    const down = hold && atEdge(hold) ? '跳下去' : '跳';
    if (jumpBtn.textContent !== down) {
      jumpBtn.textContent = down;
      jumpBtn.classList.toggle('off', down !== '跳');
    }
    if (label === climbShown) return;
    climbShown = label;
    climbBtn.hidden = !label;
    climbBtn.textContent = label;
    climbBtn.title = label ? `${label}${touch ? '' : '（E）'}` : '';
  }
  function feedDog(): void {
    if (!canFeed()) return;
    feeding = true;
    feedBtn.hidden = true;
    feedShown = '';
    void feedJerky().then((r) => {
      feeding = false;
      if (!r.ok) return msg(r.message, 4000);
      if (closed || world !== 'woof' || pal) return;
      const now = performance.now();
      const d = dogNow(now);
      const deg = wrap(d.b1 - d.b0);
      pal = new DogPal(d.p, d.z, d.b0 + deg * dogTurned(d.s, d.e), { seg: d.s, e: d.e, deg });
      pal.remember(palSeen());
      palAt = palSavedAt = now;
      walkTry = 0;
      xiaofa.glance = null;
      dirty = true;
    });
  }
  feedBtn.addEventListener('click', feedDog);

  // ---- 牽繩（2026-12-29 使用者說「帶他出去5次 新增牽繩道具 可重複使用 … 使用後 小法只能在在牽繩範圍走動」）：
  // 跟著你的小法跟你一起走出國館算出門一次（每次餵了跟著你算一次），滿 5 次拿到牽繩；扣上、解開走 DogPal.clip，樣子在 leash3d.ts
  let leash: DogLeash | null = null;
  const leashBtn = $<HTMLButtonElement>('.p3d-leash');
  let leashOffer = 0;
  /** 這次出門記了沒（送不出去的 20 秒後再試）；不用記的是 Infinity */
  let walkTry = 0;
  const leashState = (): 'on' | 'off' | null => (world === 'woof' && !flight && !flying() && pal?.clippable && hasLeash() ? (pal.leash || pal.calling ? 'on' : 'off') : null);
  /** 點了小法、吃完了、剛扣上解開：出現「扣上牽繩」「解開牽繩」（10 秒沒按就收起來，道具裡也按得到） */
  function offerLeash(): void {
    const s = leashState();
    window.clearTimeout(leashOffer);
    leashBtn.hidden = !s;
    if (!s) return;
    leashBtn.innerHTML = `<img src="${ITEM_DEFS.find((d) => d.id === 'leash')!.img}" alt="" draggable="false">${s === 'on' ? '解開牽繩' : '扣上牽繩'}`;
    leashOffer = window.setTimeout(() => (leashBtn.hidden = true), 10_000);
  }
  function clipLeash(): void {
    const s = leashState();
    if (!s || !pal) return;
    pal.clip(s === 'off', palYou());
    dirty = true;
    offerLeash();
  }
  leashBtn.title = touch ? '' : '（L）';
  leashBtn.addEventListener('click', () => {
    clipLeash();
    leashBtn.blur();
  });
  function countOuting(now: number): void {
    if (!pal || !pal.clippable || now < walkTry || inside(pal.at, outline) || inside(pos, outline)) return;
    walkTry = Infinity;
    if (hasLeash()) return;
    void countWalk((t) => msg(t, 6000)).then((r) => {
      if (closed) return;
      if (!r) walkTry = performance.now() + 20_000;
      else if (r.got) {
        // 卡片收起來了才出現「扣上牽繩」
        const wait = window.setInterval(() => {
          if (!closed && document.querySelector('.tc-reveal')) return;
          clearInterval(wait);
          if (!closed) offerLeash();
        }, 300);
      }
      else if (r.walks > 0 && r.walks < r.need) msg(`帶小法出門第 ${r.walks} 次`, 4000);
    });
  }
  // ---- 牽著小法搭飛船（2026-12-29 使用者說「如果上小法牽繩搭飛行器 也能一起飛行」）：扣著牽繩按「駕駛」，牠跳上去坐在你旁邊
  // （坐哪裡在 woof-build.ts 的 mateSpot），你坐到駕駛座上看的時候跳到你腿上，你下來牠也跳下來；沒扣牽繩的照舊在地上等
  let mate: { right: boolean; lap: boolean } | null = null;
  const mateMat = new THREE.Matrix4();
  /** 正在跳上去、跳下來：從哪裡（on：照船上的座位算，船在動也跟著）、什麼時候開始 */
  let hop: { from: THREE.Matrix4; on: boolean; since: number } | null = null;
  const hopFrom = (m: THREE.Matrix4): void => {
    hop = { from: mateMat.clone().invert().multiply(m), on: true, since: performance.now() };
  };
  function boardDog(id: number): void {
    leashBtn.hidden = true;
    // 還沒走到飛船旁邊就按了（牠一定在繩子長度內）；離很遠的是剛瞬間移動，不跟
    if (!pal?.leash || Math.hypot(pal.at[0] - pos[0], pal.at[1] - pos[1]) > 5) return;
    mate = builds?.mateAt(id, mateMat, false) ?? null;
    if (!mate) return;
    hopFrom(dogRoot.matrix);
    pal.board();
  }
  /** 在船上的這一格：跟著船 */
  function rideDog(dt: number): void {
    if (!mate || !pal) return;
    const was = mate.lap;
    mate = builds?.mateAt(ship!.id, mateMat, cabin) ?? mate;
    if (mate.lap !== was) {
      const m = new THREE.Matrix4();
      builds!.mateAt(ship!.id, m, was);
      hopFrom(m);
      pal.board();
    }
    const m = mateMat.elements;
    pal.ride(dt, [m[12], -m[14]], m[13], (Math.atan2(m[0], -m[2]) * 180) / Math.PI);
  }
  /** 飛的時候：越快耳朵越往後飄、笑得越開；左看看右看看，轉彎時看要去的那一邊 */
  function windy(pose: DogPose, now: number): DogPose {
    const k = Math.min(1, Math.abs(ship!.f.v) / 16);
    const sit = Math.min(1, pose.sit);
    const around = 34 * Math.tanh(2.4 * Math.sin((2 * Math.PI * now) / 9000)) - 28 * ship!.f.turn;
    return { ...pose, look: pose.look + around * sit, nod: pose.nod - 5 * k * sit, ear: pose.ear + 12 * k, flap: pose.flap + k * (16 + 9 * Math.sin(now / 70)), wide: Math.max(pose.wide, 0.45 * k), smile: pose.smile || (sit > 0.9 && k > 0.12), lips: pose.lips && k < 0.12 };
  }
  const tmpAt = new THREE.Vector3();
  /** 擺好胸背帶、繩子（鏡頭擺好以後，畫之前）：繩子從你的右手到小法背上的圓環 */
  function drawLeash(): void {
    const on = !!pal?.leash && dogRoot.visible && !flight;
    if (leash) leash.harness.visible = leash.rope.visible = on;
    if (!on || !leash) return;
    leash.night(nightNow);
    if (flying()) {
      // 一起在飛船上：繩子收短，從你靠牠那一邊伸出去的手（REIN）拉過去（坐在腿上、正在跳上來的不畫）
      const show = !!mate && !mate.lap && !hop && !!builds?.pilotEye(ship!.id, tmpAt);
      leash.rope.visible = show;
      if (!show) return;
      const h = jointAt({ ...SEATED, rein: mate!.right ? -1 : 1 }, 'hand', mate!.right ? -1 : 1);
      const [c, s] = [Math.cos(ship!.f.h), Math.sin(ship!.f.h)];
      const hand = new THREE.Vector3(tmpAt.x + h[0] * c - h[2] * s, tmpAt.y - PILOT_EYE - 0.45 + h[1], tmpAt.z + h[0] * s + h[2] * c);
      const d = hand.distanceTo(tmpAt.setFromMatrixPosition(mateMat));
      const px = root.clientHeight / (2 * Math.max(0.3, camera.position.distanceTo(hand)) * Math.tan((camera.fov * Math.PI) / 360));
      leash.hang(hand, [mateMat.elements[13], mateMat.elements[13]], dogRoot.matrix, px, Math.min(ROPE_M, d + 0.16));
      return;
    }
    // 離牠很遠（剛瞬間移動）、正在跳下來：先不畫繩子
    const near = Math.hypot(pal!.at[0] - pos[0], pal!.at[1] - pos[1]) < 4 && !aboard() && !hop;
    leash.rope.visible = near;
    if (!near) return;
    const [k, crawl] = lowness();
    const h = jointAt(body.visible && bodyNow ? bodyNow : { kind: poseKind, low: k, crawl, phase: 0, swing: 0, run: 0, bend: 0, air: 0, leap: 0, lead: 1, hold: 1 }, 'hand', -1);
    const foot = body.visible ? body.position.y : eyeFloor + jumper.h;
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    leash.hang(new THREE.Vector3(pos[0] + h[0] * c - h[2] * s, foot + h[1], -pos[1] + h[0] * s + h[2] * c), [eyeFloor, dogZ], dogRoot.matrix, root.clientHeight / (2 * Math.max(0.3, camera.position.distanceTo(tmpAt.set(pos[0], foot + 0.5, -pos[1]))) * Math.tan((camera.fov * Math.PI) / 360)));
  }
  setFeed({ near: canFeed, feed: feedDog, leash: leashState, clip: clipLeash });
  /** 跟著你的小法走一步 */
  function stepPal(now: number): void {
    if (!pal) return void (mate = hop = null);
    const dt = Math.min(0.1, Math.max(0, (now - palAt) / 1000));
    palAt = now;
    // 搭火箭、街道還沒載入：先不動；你在開飛船：一起上來的跟著船，沒有的在地上等
    if (flight || cityCover) return;
    if (flying()) return rideDog(dt);
    if (mate) {
      mate = null;
      pal.alight(palYou(), palStep);
      hop = Math.hypot(pal.at[0] - dogRoot.matrix.elements[12], pal.at[1] + dogRoot.matrix.elements[14]) < 8 ? { from: dogRoot.matrix.clone(), on: false, since: now } : null;
      dogZ = pal.z;
    }
    const was = pal.mode;
    pal.step(dt, palYou(), palStep, palThings, palLife);
    // 本機開發時記下小法每一步的變化（測試看）
    if (import.meta.env.DEV) {
      const k = `${pal.mode} ${pal.playing ?? ''}`;
      if (k !== palLogLast) palLog.push(`${(now / 1000).toFixed(1)} ${(palLogLast = k)} @${pal.at.map((v) => v.toFixed(1))}`);
    }
    if (now - palSavedAt > 10_000) {
      palSavedAt = now;
      savePalSeen();
    }
    if (was === 'eat' && pal.mode !== 'eat') {
      loveFrom(now);
      msg('小法跟著你了，走出國館牠也會跟。你離開，牠才回國館', 6000);
      offerLeash();
    }
    countOuting(now);
  }

  /** 擺好小法（離你太遠就藏起來）；回傳要不要一直重畫 */
  function drawDog(now: number): boolean {
    dryWets(now);
    // 地球的中山公園沒有小法（小法只在汪星）
    if (world !== 'woof') {
      if (pal) {
        savePalSeen();
        [pal, palHome] = [null, true];
      }
      dogRoot.visible = false;
      dogAt = null;
      return false;
    }
    stepPal(now);
    const d = dogNow(now);
    const p = d.p;
    dogAt = p;
    if (Math.hypot(p[0] - pos[0], p[1] - pos[1]) > DOG_FAR_M) {
      dogRoot.visible = false;
      return false;
    }
    dogRoot.visible = true;
    const { s, b0, b1 } = d;
    // 面向哪（度，0 是北、順時針）：從上一段的方向轉到這一段的方向
    const turn = wrap(b1 - b0);
    const headDeg = b0 + turn * dogTurned(s, d.e);
    const B = (headDeg * Math.PI) / 180;
    // 狗自己的座標（往前、往左、往上）→ 公園（x 往東、y 往上、z 往南）
    const fwd = new THREE.Vector3(Math.sin(B), 0, -Math.cos(B));
    const left = new THREE.Vector3(-Math.cos(B), 0, -Math.sin(B));
    dogRoot.matrix.makeBasis(fwd, left, new THREE.Vector3(0, 1, 0)).setPosition(p[0], (dogZ = pal && !mate && Math.abs(d.z - dogZ) < 1 ? dogZ + (d.z - dogZ) * 0.3 : d.z), -p[1]);
    if (mate) dogRoot.matrix.copy(mateMat);
    if (hop) {
      // 跳上去、跳下來：從原本的地方畫一條弧線過去
      const t = Math.min(1, Math.max(0, (now - hop.since) / HOP_MS));
      const w = t * t * (3 - 2 * t);
      const [a, b] = [hop.on ? mateMat.clone().multiply(hop.from) : hop.from, dogRoot.matrix].map((m) => [new THREE.Vector3().setFromMatrixPosition(m), new THREE.Quaternion().setFromRotationMatrix(m)] as const);
      a[0].lerp(b[0], w).y += 0.35 * Math.sin(Math.PI * t);
      dogRoot.matrix.makeRotationFromQuaternion(a[1].slerp(b[1], w)).setPosition(a[0]);
      if (t >= 1) hop = null;
      dirty = true;
    }
    dogRoot.matrixWorldNeedsUpdate = true;
    // 點的範圍：身體中間，半徑 DOG_HIT_M，5 公尺外照距離放大（15 公尺外約 1.35 公尺）
    const hr = DOG_HIT_M * Math.max(1, Math.hypot(p[0] - pos[0], p[1] - pos[1]) / 5);
    dogHit.matrix.makeScale(hr, hr, hr).setPosition(0, 0, DOG_HEAD_Y * 0.6);
    dogHit.matrixWorldNeedsUpdate = true;
    // 點了轉頭看你：頭轉向你站的地方（最多 80 度）、抬頭看你（照你們之間多遠、你的眼睛多高，抬六成五，越近抬越高：3～40 度，坐著少 8 度）；
    // 轉過來面向你坐下的時候，轉好了也抬頭看你
    let pose = pal ? palPose(pal) : dogPose(s, d.e, turn);
    if (mate && flying()) pose = windy(pose, now);
    // 你有雞肉乾、站在牠旁邊（出現「餵小法」）：停著的小法一臉期待地看著你（眼睛睜大、歪頭、耳朵往前）
    const still = s.do === 'stand' || s.do === 'idle' || s.do === 'sit' || s.do === 'lie';
    const hope = !pal && feedShown !== '' && still ? 1 : 0;
    const glancing = xiaofa.glancing(now);
    // 翻肚的時候不轉頭看你（頭歪一邊躺在地上）
    const g = Math.max(glancing, hope, s.pet ? dogTurned(s, d.e) : 0) * (1 - Math.min(1, pose.roll));
    if (g > 0) {
      const toYou = (Math.atan2(pos[0] - p[0], pos[1] - p[1]) * 180) / Math.PI;
      const look = Math.max(-80, Math.min(80, -wrap(toYou - headDeg)));
      const up = (Math.atan2(camera.position.y - (dogZ + DOG_HEAD_Y), Math.hypot(pos[0] - p[0], pos[1] - p[1])) * 180) / Math.PI;
      // 抬六成五就有在看你的感覺（抬太多頭會仰到天上），越近抬越高（站在旁邊 40 度）；坐下時身體已經仰起來，頭少抬 8 度（近的時候一樣抬得比較高）
      const lift = Math.max(3, Math.min(40, up * 0.65) - (s.do === 'sit' ? 8 : 0));
      // 尾巴翹起來開心地搖
      // 搭腳的時候身體已經往上仰（REAR_DEG 約 58 度），頭只要再抬一點
      // 轉頭看你、等雞肉乾的時候好奇地歪頭、睜大眼睛（被摸坐著的照 dogs.ts 的開心表情）
      const curious = Math.max(glancing, hope) * g;
      const side = Math.floor((xiaofa.glance?.start ?? s.start) / 7) % 2 ? 1 : -1;
      const tiltNow = 16 * side * Math.min(1, Math.max(0, Math.sin((2 * Math.PI * now) / 5200) * 1.6 - 0.3));
      pose = { ...pose, wide: Math.max(pose.wide, 0.8 * curious), tilt: pose.tilt * (1 - curious) + tiltNow * curious, ear: pose.ear - 8 * curious, flap: pose.flap + 10 * curious };
      pose = { ...pose, look: pose.look * (1 - g) + look * g, nod: pose.nod * (1 - g) + (pose.rear * 58 - lift) * g, blink: g > 0.9 ? 0 : pose.blink, wag: pose.wag * (1 - g) + happyWag(now) * g, tail: pose.tail * (1 - g) };
    }
    // 剛被摸：開心地張嘴笑（不是好奇的睜大眼、不瞇眼）；站起來搭腳、翻肚的有自己的表情
    const tj = (now - petJoy) / 2800;
    const joy = tj >= 0 && tj < 1 ? Math.min(1, 3 * Math.sin(Math.PI * tj)) * (1 - Math.min(1, 3 * (pose.rear + pose.roll))) : 0;
    if (joy > 0) pose = { ...pose, wide: pose.wide * (1 - joy), tilt: pose.tilt * (1 - 0.5 * joy), smile: pose.smile || joy > 0.3 };
    // 跑過來搭腳：第一人稱的話慢慢低頭看牠（站起來後 1.4 秒內；你已經在往下看就不動）
    lookDown = null;
    if (s.do === 'paws' && camGoal === 0 && camDist < 0.05 && !follow) {
      const t = d.e - (s.turn ? s.turn[0] + s.turn[1] : (s.rise ?? 0));
      const far = Math.hypot(p[0] - pos[0], p[1] - pos[1]);
      const want = Math.atan2(dogZ + 0.32 - camera.position.y, Math.max(0.2, far)) + 0.06;
      if (t > -300 && t < 1400 && far < 1.2 && pitch > want + 0.03) lookDown = want;
    }
    const all = dogParts(xiaofa.look, pose);
    // 扣著牽繩：穿胸背帶（跟著胸口動），織帶壓著的毛不畫
    const worn = pal?.leash ? (leash ??= newLeash()) : null;
    worn?.wear(all);
    // 毛：照面積分 DOG_HAIRS 根（臉附近密一點），每一根從表面往外長、捲成 C 字、往下垂；跟雷達上一樣：
    // 背對你的不畫，照「左上前方」的光（照你看過去的方向，不是太陽）從暗到亮（furShade），粗細照畫面上約 0.6 公分、最細 0.6 像素、最粗 2 像素
    {
      const look = xiaofa.look;
      const furred = all.filter((x) => x.hair > 0);
      const total = furred.reduce((t, x) => t + dogPartArea(x.a) * x.dense, 0) || 1;
      const dotv = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const norm3 = (a: number[]): number[] => {
        const l = Math.hypot(a[0], a[1], a[2]) || 1;
        return [a[0] / l, a[1] / l, a[2] / l];
      };
      const cross3 = (a: number[], b: number[]): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      // 鏡頭在狗自己的座標裡在哪，看過去的方向、畫面的右邊和上面
      dogInv.copy(dogRoot.matrix).invert();
      const cam = camera.position.clone().applyMatrix4(dogInv);
      const toward = norm3([cam.x, cam.y, cam.z - 0.25]);
      const right = norm3(cross3([0, 0, 1], toward));
      const upS = cross3(toward, right);
      const dist = Math.hypot(cam.x, cam.y, cam.z - 0.25);
      const pxPerM = root.clientHeight / (2 * dist * Math.tan((camera.fov * Math.PI) / 360));
      const half = Math.max(0.6, Math.min(2.6, 0.006 * pxPerM)) / pxPerM / 2;
      let k = 0;
      const cap = HAIR_MAX * HAIR_SEGS;
      const bare = all.filter((x) => /^(rim|eye|nose$|mouth)/.test(x.key)).map((x): [number[], number] => [x.c, Math.hypot(...x.a[1]) * (x.key === 'nose' ? 1.2 : /^eye/.test(x.key) ? 1.6 : 1.3)]);
      for (const part of furred) {
        const n = Math.round((DOG_HAIRS * dogPartArea(part.a) * part.dense) / total);
        const hs = dogHairRoots(part.key, n);
        const [a0, a1, a2] = part.a;
        const r2 = [dotv(a0, a0), dotv(a1, a1), dotv(a2, a2)];
        const [light, dark] = [rgbOf(part.tones[0]), rgbOf(part.tones[1]).map((v, j) => v * FUR_DARK[j])];
        const onFace = /^(head|crown|muzzle|cheek|chin)/.test(part.key);
        for (let i = 0; i < n && k < cap - HAIR_SEGS; i++) {
          if (worn?.pressed(part.key, i)) continue;
          const h = hs[i];
          const nr = norm3([0, 1, 2].map((j) => (a0[j] * h.s[0]) / r2[0] + (a1[j] * h.s[1]) / r2[1] + (a2[j] * h.s[2]) / r2[2]));
          if (dotv(nr, toward) < -0.25) continue;
          const root0 = [0, 1, 2].map((j) => part.c[j] + a0[j] * h.s[0] + a1[j] * h.s[1] + a2[j] * h.s[2]);
          // 眼睛、鼻子、嘴巴上不長毛（不會被毛蓋住）
          if (onFace && bare.some(([c, r]) => (root0[0] - c[0]) ** 2 + (root0[1] - c[1]) ** 2 + (root0[2] - c[2]) ** 2 < r * r)) continue;
          // 每一根的深淺差一點點，看得出一束一束的毛
          const v = Math.max(0, Math.min(1, furShade(dotv(nr, right), dotv(nr, upS), dotv(nr, toward)) - 0.03 + (h.len - 0.95) * 0.3));
          const col = light.map((a, j) => dark[j] + (a - dark[j]) * v);
          const len = part.hair * h.len;
          // 旁邊的方向（捲的方向）
          const side = norm3(Math.abs(nr[2]) > 0.95 ? cross3(nr, [1, 0, 0]) : cross3(nr, [0, 0, 1]));
          const A = root0.map((v, j) => v - nr[j] * len * 0.25);
          const Cc = root0.map((v, j) => v + nr[j] * len * (0.6 + 0.3 * part.curl) + side[j] * len * part.curl * 0.9 * h.curl);
          const T = root0.map((v, j) => v + nr[j] * len * (0.65 - 0.25 * part.curl) + (j === 2 ? -len * (0.45 - 0.15 * part.curl) * part.droop : 0));
          let prev = A;
          for (let g = 1; g <= HAIR_SEGS; g++) {
            const t = g / HAIR_SEGS;
            const q = [0, 1, 2].map((j) => (1 - t) * (1 - t) * A[j] + 2 * (1 - t) * t * Cc[j] + t * t * T[j]);
            // 朝著鏡頭的窄帶子：往這一段和看過去的方向都垂直的方向各推半個寬
            const w = norm3(cross3([q[0] - prev[0], q[1] - prev[1], q[2] - prev[2]], toward)).map((v) => v * half);
            hairPos.set([prev[0] - w[0], prev[1] - w[1], prev[2] - w[2], prev[0] + w[0], prev[1] + w[1], prev[2] + w[2], q[0] - w[0], q[1] - w[1], q[2] - w[2], q[0] + w[0], q[1] + w[1], q[2] + w[2]], k * 12);
            // 毛根暗一點、毛尖亮（一根根的毛之間有深淺，看得出毛茸茸）
            const t0 = (g - 1) / HAIR_SEGS;
            const [c0, c1] = [0.84 + 0.16 * t0, 0.84 + 0.16 * t];
            const ca = col.map((v, j) => dark[j] + (v - dark[j]) * c0);
            const cb = col.map((v, j) => dark[j] + (v - dark[j]) * c1);
            hairCol.set([...ca, ...ca, ...cb, ...cb], k * 12);
            prev = q;
            k++;
          }
        }
      }
      hairGeo.setDrawRange(0, k * 6);
      hairGeo.attributes.position.needsUpdate = true;
      hairGeo.attributes.color.needsUpdate = true;
    }
    const puff = (key: string): number => (all.find((x) => x.key === key)?.hair ?? 0) * FUR_PUFF;
    const [headPuff, mouthPuff] = [puff('head'), puff('muzzle')];
    const muzzle = all.find((x) => x.key === 'muzzle');
    const used = new Set<string>();
    for (const part of all) {
      let mesh = dogMeshes.get(part.key);
      const skin = part.hair > 0 ? furMat(part.fill) : dogMat(part.fill);
      if (!mesh) {
        mesh = new THREE.Mesh(part.hair > 0 ? furBall : dogBall, skin);
        mesh.matrixAutoUpdate = false;
        dogMeshes.set(part.key, mesh);
        dogRoot.add(mesh);
      }
      if (mesh.material !== skin) mesh.material = skin;
      used.add(part.key);
      let c = v3(part.c);
      let axes = part.a.map(v3);
      if (part.hair > 0) {
        // 毛底下的身體：每個半軸加長一點點（FUR_BASE 倍的毛長），毛從這裡長出來
        const h = part.hair * FUR_BASE;
        axes = axes.map((a) => a.multiplyScalar(1 + h / (a.length() || 1)));
      } else {
        // 貼在臉上的（眼睛、鼻子、嘴唇）：往外推到毛的外面
        const onMouth = /^(nose|nostril|noseshine|philtrum|lip|mouth|tongue)/.test(part.key);
        const dir = part.facing ? v3(part.facing).normalize() : muzzle ? c.clone().sub(v3(muzzle.c)).normalize() : new THREE.Vector3(1, 0, 0);
        c = c.addScaledVector(dir, (onMouth ? mouthPuff * 0.45 : headPuff) + part.bias + 0.002);
      }
      mesh.matrix.makeBasis(axes[0], axes[1], axes[2]).setPosition(c);
      mesh.visible = true;
    }
    for (const [k, m] of dogMeshes) if (!used.has(k)) m.visible = false;
    drawPee(pose, all, `${pal ? 'pal' : 'park'}${s.start}`, now);
    // 正在吃的雞肉乾
    const eaten = pal?.eaten ?? 1;
    treat.visible = eaten < 0.96;
    if (treat.visible) {
      // 咬在嘴巴前面：照頭朝哪裡，從鼻子下面往前伸出來
      const [h, n] = ['head', 'nose'].map((k) => v3(all.find((x) => x.key === k)!.c));
      const to = n.clone().sub(h).normalize();
      treat.scale.set(1 - eaten, 1, 1);
      treat.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), to);
      treat.position.copy(n).addScaledVector(to, 0.06 * (1 - eaten) - 0.005);
      treat.position.z -= 0.018;
    }
    floatHearts(now);
    return true;
  }
  function newLeash(): DogLeash {
    const l = new DogLeash(xiaofa.look);
    dogRoot.add(l.harness);
    scene.add(l.rope);
    return l;
  }
  /** 點了小法（跟著你的：轉頭看你、開心一下，趴著的可能翻肚，坐著的可能跑過來搭腳；平常的：轉頭看你、轉過來坐下、趴著的可能翻肚、近的可能跑過來搭腳） */
  function petTheDog(): void {
    // 跟著你的小法：轉頭看你、開心一下（趴著的坐起來）
    petJoy = performance.now();
    if (pal) {
      if (pal.mode === 'eat' || pal.mode === 'come' || pal.mode === 'hug') return;
      if (!pal.pet(palYou())) xiaofa.glance = { start: performance.now(), ms: 2600 };
      loveFrom(performance.now());
      o.onPetDog?.(xiaofa.id);
      dirty = true;
      offerTrail();
      offerLeash();
      return;
    }
    // 點小法：轉頭看你，或轉過來面向你坐下（跟雷達上一樣，「你」是你站的地方）
    const at = xiaofa.now().at;
    const you = ll(pos[0], pos[1]);
    petDog(xiaofa.id, [you[0] - at[0], you[1] - at[1]], you);
    o.onPetDog?.(xiaofa.id);
    dirty = true;
    offerTrail();
  }

  // ---- 跟著小法走（2026-12-18 使用者說「在3D裡面也可以點選小法進入跟隨模式」「我是指我跟著他走」，像雷達上點小狗出現「鎖定」）：
  // 點了小法出現「跟著小法」（10 秒沒按就收起來），按了你自己走在牠後面（離牠 TRAIL_M 公尺、轉頭看著牠，離遠了、牠跑起來你也跑）；
  // 自己走、按「不跟了」、牠走到你過不去的地方就停。跟著你的小法（餵了雞肉乾）也可以（2026-12-18 使用者說的）：你跟著牠的時候牠帶路（DogPal.lead）
  const TRAIL_M = 2.4;
  /** 扣著牽繩：在繩子長度內 */
  const trailM = (): number => (pal?.leash ? 1.5 : TRAIL_M);
  const trailBtn = $<HTMLButtonElement>('.p3d-trail');
  let trailing = false;
  let trailOffer = 0;
  /** 離牠還遠卻走不動多久了（秒） */
  let trailStuck = 0;
  function offerTrail(): void {
    if (trailing || world !== 'woof') return;
    trailBtn.textContent = '跟著小法';
    trailBtn.hidden = false;
    window.clearTimeout(trailOffer);
    trailOffer = window.setTimeout(() => {
      if (!trailing) trailBtn.hidden = true;
    }, 10_000);
  }
  function startTrail(): void {
    window.clearTimeout(trailOffer);
    [trailing, trailStuck] = [true, 0];
    trailBtn.textContent = '不跟了';
    trailBtn.classList.add('on');
    toNorth = null;
    stopFollow();
    dirty = true;
  }
  function stopTrail(say = ''): void {
    if (!trailing) return;
    trailing = false;
    if (pal) pal.lead = false;
    trailBtn.hidden = true;
    trailBtn.classList.remove('on');
    if (say) msg(say, 3000);
  }
  trailBtn.addEventListener('click', () => (trailing ? stopTrail() : startTrail()));
  /** 跟著小法：這一格往哪走（前後 f、左右 s，跟搖桿一樣）、要不要跑；走的時候頭轉向牠 */
  function trailStep(dt: number): { f: number; s: number; run: boolean } | null {
    if (world !== 'woof' || flight || cityCover) {
      stopTrail();
      return null;
    }
    // 跟著你的小法：你跟著牠的時候換牠帶路
    if (pal) pal.lead = true;
    const d = dogNow(performance.now());
    const v: Pt = [d.p[0] - pos[0], d.p[1] - pos[1]];
    const dist = Math.hypot(v[0], v[1]);
    // 瞬間移動了、牠回國館了：不跟了
    if (dist > 30) {
      stopTrail();
      return null;
    }
    const keep = trailM();
    const go = dist > keep + 0.4 ? 1 : dist > keep ? (dist - keep) / 0.4 : 0;
    // 走的時候轉頭看著牠、稍微低頭（自己拖曳畫面的時候不轉；停下來可以自己轉頭看）
    if (go > 0.05 && !drag) {
      const full = Math.PI * 2;
      const dy = ((((Math.atan2(v[0], v[1]) - yaw + Math.PI) % full) + full) % full) - Math.PI;
      const k = 1 - Math.exp(-dt * 3);
      yaw += dy * k;
      pitch += (Math.max(-0.45, -Math.atan2(1.2, Math.max(dist, 1))) - pitch) * k;
      dirty = true;
    }
    trailStuck = go > 0.5 && dist > keep + (pal?.leash ? 0.3 : 1) && Math.hypot(vel[0], vel[1]) < 0.15 ? trailStuck + dt : 0;
    if (trailStuck > 3) {
      stopTrail('小法走到你過不去的地方了');
      return null;
    }
    if (!go) return { f: 0, s: 0, run: false };
    // 往牠那邊走（不管現在面向哪）
    const [fx, fy] = [Math.sin(yaw), Math.cos(yaw)];
    const u: Pt = [v[0] / dist, v[1] / dist];
    const run = dist > 6 || d.s.do === 'run' || (d.s.do === 'trot' && dist > 3.5);
    return { f: (fx * u[0] + fy * u[1]) * go, s: (fy * u[0] - fx * u[1]) * go, run };
  }
  let dogZ = 0;
  /** 上次摸小法的時間（performance.now）：摸完 2.8 秒內開心地張嘴笑 */
  let petJoy = -1e9;
  /** 搭腳時要低頭看到哪裡（弧度）；沒有是 null */
  let lookDown: number | null = null;

  // ---- 走路、轉頭
  let pos: Pt = en(START);
  let yaw = (START_HEADING * Math.PI) / 180;
  let pitch = -0.05;
  const lastSpot = loadSpot(world);
  // 上次的位置（國館裡站不住的話找旁邊；國館外面等汪星的街道載入了再看）
  const lastAt = lastSpot ? (inside(en(lastSpot.at), outline) ? nearestStand(en(lastSpot.at)) : canStand(en(lastSpot.at)) ? en(lastSpot.at) : null) : null;
  if (lastSpot && lastAt) [pos, yaw, pitch] = [lastAt, lastSpot.yaw, lastSpot.pitch];
  else if (lastSpot && world === 'woof' && !inside(en(lastSpot.at), outline)) {
    // 汪星的國館外面（v1.822 使用者說點進去會先看到國館才跳過去）：直接站在那裡，畫面先暗著，街道載入了再確認站不站得住、淡入
    [pos, yaw, pitch] = [en(lastSpot.at), lastSpot.yaw, lastSpot.pitch];
  } else if (lastSpot && world === 'earth' && !inside(en(lastSpot.at), outline)) {
    // 地球的國館外面（信義區的街道）：直接站在那裡，畫面先暗著，街道載入了再確認站不站得住、淡入（applyWorld 的 loadEarth）
    [pos, yaw, pitch] = [en(lastSpot.at), lastSpot.yaw, lastSpot.pitch];
    earthCover = true;
  } else if (!lastSpot && world === 'woof') {
    // 汪星上沒有上次的位置（沒進過、剛搭火箭降落）：你在發射口，從碑林石階前面開始（跟在 3D 裡搭火箭到了一樣），面向石階
    const front = stairsFront();
    if (canStand(front)) [pos, yaw, pitch] = [front, Math.atan2(-out[0], -out[1]), 0];
  }
  if (o.near && world === 'earth' && !o.look) {
    // 雷達中間附近的路上（loadEarth 讀到路網才知道是哪一條）
    pos = en([o.near.lat, o.near.lng]);
    earthCover = true;
  }
  if (o.look && world === 'earth') {
    // 「在 3D 看」市政問題：先站在那裡、畫面暗著，街道載入了再找看得到它的地方（loadEarth 的 lookSpot）
    pos = en([o.look.lat, o.look.lng]);
    earthCover = true;
  }
  /** 一開始站的地方（還沒走過：pos 還是這一個） */
  const startPos = pos;
  /** 指北針的指針（面向東時北在左邊：轉 -面向的角度）；畫過的角度（差不到半度不重設） */
  const needle = root.querySelector<SVGGElement>('.p3d-needle');
  let needleDeg = NaN;
  /** 點指北針：從哪個方向、哪時候開始轉回面向北（自己拖曳、按方向鍵就停） */
  let toNorth: { from: number; to: number; t0: number } | null = null;
  const TO_NORTH_MS = 600;
  /**
   * 跟著手機轉（v1.802 使用者說指北針希望跟著手機移動）：手機背面朝哪就看哪、往上舉就往上看（抬頭看得到獵戶座），畫面慢慢跟上（不會抖）；
   * 走路照舊用搖桿。手機上點指北針開關，拖曳畫面、按方向鍵就關掉
   */
  type Follow = { stop: () => void; yaw: number | null; pitch: number };
  let follow: Follow | null = null;
  const stopFollow = (): void => {
    if (!follow) return;
    follow.stop();
    follow = null;
    root.querySelector('.p3d-compass')?.classList.remove('on');
  };
  let saved = '';
  const spotKey = (at: Pt): string => `${world},${at[0].toFixed(2)},${at[1].toFixed(2)},${yaw.toFixed(2)},${pitch.toFixed(2)}`;
  const remember = (): void => {
    // 地球的街道還沒載入好（畫面暗著，不知道站不站得住）：不記，才不會蓋掉上次的位置
    if (earthCover && world === 'earth') return;
    // 在飛船上：留著上去以前站的地方（下次進來飛船在原來的地方）
    if (flying()) return;
    // 在 101 上：記 101 底下那一面牆外面的地上（下次從那裡開始）
    const at = hold ? groundBelow(hold) : pos;
    const key = spotKey(at);
    if (key === saved) return;
    saved = key;
    saveSpot(world, ll(at[0], at[1]), yaw, pitch);
  };
  /** 街道載入失敗、先回國館：上次的位置留著，走動了才記新的 */
  const backToStart = (): void => {
    pos = en(START);
    saved = spotKey(pos);
  };
  let rememberedAt = 0;
  const keys = new Set<string>();
  /** 方向鍵左右按了多久（秒） */
  let turnHeld = 0;
  /** 手機搖桿推到底多久了（秒）：超過 STICK_RUN_S 慢慢加速到快走 */
  let stickHeld = 0;
  const stick = { x: 0, y: 0, id: -1 };
  let dirty = true;
  /** 天黑了多少（0～1，updateSky 照現在的時間算）：汪星的螢火蟲、蝴蝶照這個 */
  let nightNow = 0;
  let shadowAt: [number, number, number] = [Infinity, Infinity, Infinity];
  /** 腳下的高度（眼睛跟著慢慢變：跳下碑林、上下石階不會一下子跳） */
  let eyeFloor = NaN;
  /** 跳（離地多高是 jumper.h） */
  const jumper = new Jumper();
  /**
   * 爬 101（2026-12-22 使用者說「除了跑跳跟蹲下有沒有辦法新增攀爬的技能 可以先從101做」）：貼在牆上、放手滑下去、站在平台上（tower101.ts）；
   * null 是平常在地上。holdFace：面向牆的方向（轉角那裡牆的方向一下子變了，慢慢轉過去）；climbed：爬了多遠（擺手腳用）
   */
  let hold: Hold | null = null;
  /**
   * 叫來的車（2026-12-22 使用者說「在馬路邊可以叫車1順幣 叫完後一台外型像robotaxi(金色那台) 遠處開過來 進去後可以開這台車直到下車為止」）：
   * come 開過來、wait 停在旁邊等你、ride 你在開（out：按了下車，煞車、開門）、go 下車後自己開走。怎麼開在 taxi-road.ts、樣子在 taxi3d.ts。
   * auto：你在地圖上選了目的地（to），車子自動開過去（2026-12-22 使用者說「叫車後 能否指定地圖的位置 自動開過去？」）；推方向就換你開
   */
  let taxi: { car: Taxi3d; mode: 'come' | 'wait' | 'ride' | 'go'; at: Drive; path: TaxiPath; s: number; door: number; side: Side; since: number; out: boolean; from: Pt; auto: { path: TaxiPath; s: number; to: Pt; name: string } | null } | null = null;
  const riding = (): boolean => taxi?.mode === 'ride';
  /**
   * 你開走的飛船（2026-12-29 使用者問小幫手蓋的可不可以自己駕駛，說「請幫我做」）：ride 你在開（land：按了「降落」，自己慢慢下來）、
   * stay 停在別的地方等你、home 你走遠了自己飛回原來的地方。怎麼飛在 woof-fly.ts，畫在 woof-build3d.ts
   */
  let ship: { id: number; mode: 'ride' | 'stay' | 'home'; f: Fly; from: Pt; since: number; cam: [number, number, number]; land: boolean; down: boolean; park: boolean; alt: number; gap: number; tilt: [number, number] } | null = null;
  const flying = (): boolean => ship?.mode === 'ride';
  /** 在車上、飛船上：不能走路、點東西 */
  const aboard = (): boolean => riding() || flying();
  let holdFace = NaN;
  let climbed = 0;
  /** 現在往哪走多快（公尺／秒）：跳起來照這個往前飛 */
  let vel: Pt = [0, 0];
  /** 蹲著的時候最後一次走動是什麼時候：還在走就是用爬的 */
  let crawledAt = -Infinity;
  const crawling = (): boolean => crouching && performance.now() - crawledAt < 350;
  /** 蹲著嗎（2026-12-14 使用者說坐下改成蹲下）、眼睛現在離地多高（蹲下、坐下、站起來慢慢變） */
  let crouching = false;
  let eyeH = EYE;
  /**
   * 坐在椅子、映池邊（2026-12-14 使用者說有椅子可以點選詢問要不要坐、映池旁邊也都可以坐、坐下後視角面對正前方）：
   * at 坐的地方、yaw 面向哪、seat 座面多高（離地）、front 站起來站哪、floor 腳下多高（作品的地板，沒給是地面）
   */
  let seat: { at: Pt; yaw: number; seat: number; front: Pt; floor?: number } | null = null;
  /** 坐下時移過去、轉過去（自己點的，減少動態效果也照樣動） */
  let seatMove: { from: Pt; to: Pt; yaw0: number; yaw1: number; pitch0: number; t0: number } | null = null;
  /** 人的線條現在（或剛剛）是哪個姿勢：站起來的途中照這個慢慢變回站著 */
  let poseKind: 'crouch' | 'chair' = 'crouch';
  const crouchBtn = root.querySelector<HTMLButtonElement>('.p3d-crouch');
  const syncCrouch = (): void => {
    if (!crouchBtn) return;
    const down = crouching || !!seat;
    crouchBtn.setAttribute('aria-pressed', String(down));
    crouchBtn.textContent = down ? '站起來' : '蹲下';
    crouchBtn.title = `${down ? '站起來' : '蹲下'}${touch ? '' : '（C）'}`;
  };
  const airborne = (): boolean => jumper.airborne || jumper.prepping;
  const running = (): boolean => Math.hypot(vel[0], vel[1]) > WALK * 1.2;
  /** 從椅子上站起來：站到座位前面（站不住就站最近站得住的地方） */
  function standUp(): void {
    if (seat) {
      const f = seat.front;
      pos = canStand(f) && !markSolids.some((s) => inSolid(s, f)) ? f : (nearestStand(f) ?? f);
      feetY = seat.floor ?? NaN;
      seat = null;
      seatMove = null;
    }
    crouching = false;
    syncCrouch();
    dirty = true;
  }
  /** 跳：先微蹲再跳起來（跑著也可以跳）；快落地時按的落地再跳；蹲著、坐著按跳是站起來 */
  function jump(): void {
    if (flight || aboard() || (hold && hold.on !== 'ledge')) return;
    if ((crouching || seat) && !airborne()) standUp();
    else if (hold && atEdge(hold) && !airborne()) {
      // 站在 101 平台的外緣：跳下去，照重力自由落體（2026-12-22 使用者說的）
      const f = leapOff(hold, yaw, (p) => earthCity?.roofAt(p) ?? 0, canStand);
      if (!f) return msg('這一邊底下是房子，換一邊再跳', 3000);
      stopFollow();
      hold = f;
      placeHold(0);
    } else if (!crouching) {
      jumper.press(running());
      // 從椅子上站起來之後：姿勢換回一般的
      if (eyeH === EYE) poseKind = 'crouch';
    }
    dirty = true;
  }
  /** 蹲下、站起來（在空中不行；坐著按是站起來） */
  function toggleCrouch(): void {
    if (flight || aboard() || airborne() || (hold && hold.on !== 'ledge')) return;
    if (seat || crouching) return standUp();
    crouching = true;
    poseKind = 'crouch';
    syncCrouch();
    dirty = true;
  }
  /** 坐下：移到座位上、面向正前方、看水平 */
  function sitAt(at: Pt, faceYaw: number, seatH: number, front: Pt, floor?: number): void {
    if (flight || airborne()) return;
    crouching = false;
    toNorth = null;
    stopFollow();
    // 轉最近的那一邊
    const full = Math.PI * 2;
    const yaw1 = yaw + ((((faceYaw - yaw + Math.PI) % full) + full) % full) - Math.PI;
    seatMove = { from: pos, to: at, yaw0: yaw, yaw1, pitch0: pitch, t0: performance.now() };
    seat = { at, yaw: yaw1, seat: seatH, front, floor };
    poseKind = 'chair';
    syncCrouch();
    dirty = true;
  }
  /** 眼睛要多高：坐著是座面加上 SEAT_EYE、蹲著 CROUCH_EYE */
  const eyeGoal = (): number => (seat ? seat.seat + SEAT_EYE : crouching ? (crawling() ? CRAWL_EYE : CROUCH_EYE) : EYE);
  /** 這一格的跳、蹲下、坐下：還在動回傳 true（要重畫） */
  function stepBody(dt: number): boolean {
    let busy = jumper.step(dt, running());
    // 爬到一半停下來：等一下變回蹲著
    if (crawling()) busy = true;
    if (seatMove) {
      const k = Math.min(1, (performance.now() - seatMove.t0) / SEAT_MOVE_MS);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      const m = seatMove;
      pos = [m.from[0] + (m.to[0] - m.from[0]) * e, m.from[1] + (m.to[1] - m.from[1]) * e];
      yaw = m.yaw0 + (m.yaw1 - m.yaw0) * e;
      pitch = m.pitch0 * (1 - e);
      if (k >= 1) seatMove = null;
      busy = true;
    }
    const target = eyeGoal();
    if (eyeH !== target) {
      eyeH = Math.abs(target - eyeH) < 0.004 ? target : eyeH + (target - eyeH) * Math.min(1, dt * SIT_RATE);
      busy = true;
    }
    return busy;
  }
  // ---- 椅子、映池邊：點了問要不要坐
  /** 點到的是可以坐的標記（長椅、石板凳、長石板凳）：坐在點的那一段（離兩頭留一點）；長椅面向前面，石板凳面向你在的那一邊 */
  function seatOnMark(m: ParkMark, hitAt: Pt): { at: Pt; yaw: number; seat: number; front: Pt } | null {
    const fp = SEAT_MARKS[m.kind];
    if (!fp) return null;
    const c = en([m.lat, m.lng]);
    const h = (m.heading * Math.PI) / 180;
    // 標記自己的座標：x 沿著長邊、-z 是前面（坐的人面向的那邊）
    const ax: Pt = [Math.cos(h), -Math.sin(h)];
    const fwd: Pt = [Math.sin(h), Math.cos(h)];
    const along = Math.max(-fp.hx + 0.3, Math.min(fp.hx - 0.3, (hitAt[0] - c[0]) * ax[0] + (hitAt[1] - c[1]) * ax[1]));
    // 沒有椅背的：你在後面那邊就面向後面
    const back = !fp.back && (pos[0] - c[0]) * fwd[0] + (pos[1] - c[1]) * fwd[1] < 0;
    const dir: Pt = back ? [-fwd[0], -fwd[1]] : fwd;
    // 座位中間（往前 seatZ）、站起來站在前面（椅子外面再 0.45 公尺）
    const at: Pt = [c[0] + ax[0] * along + fwd[0] * fp.seatZ, c[1] + ax[1] * along + fwd[1] * fp.seatZ];
    const out = fp.hz + 0.45;
    const front: Pt = [c[0] + ax[0] * along + dir[0] * out, c[1] + ax[1] * along + dir[1] * out];
    return { at, yaw: Math.atan2(dir[0], dir[1]), seat: fp.seat, front };
  }
  /** 映池（第一個水面）那一圈石頭邊 */
  const poolOuter = waters[0]?.outer ?? [];
  const poolInner = poolOuter.length ? inset(poolOuter, RIM_W) : [];
  /** 站在映池那一圈石頭邊上（跳上去的） */
  const onRim = (p: Pt): boolean => poolOuter.length > 0 && inside(p, poolOuter) && !inside(p, poolInner);
  /** 椅子、映池邊的頂面多高（不在上面是 -Infinity） */
  const platformAt = (p: Pt): number => {
    let h = onRim(p) ? RIM_H : -Infinity;
    for (const s of markSeats) {
      const [dx, dy] = [p[0] - s.c[0], p[1] - s.c[1]];
      const f = dx * s.fwd[0] + dy * s.fwd[1];
      if (Math.abs(dx * s.ax[0] + dy * s.ax[1]) < s.ext[0] + PLAT_EDGE && Math.abs(f) < s.ext[1] + PLAT_EDGE) h = Math.max(h, s.base + s.top(f));
    }
    return h;
  };
  // 作品（國館外面的）：地板、台階、橋走得上去，牆、柱子擋路，水走不上去。要知道腳現在多高才分得出在橋上還是橋下
  // 地球的市政提案也是（2026-12-22）
  const spansAt = (p: Pt): Span[] => {
    const cb = curBuilds();
    return cb && !inside(p, outline) ? cb.spansAt(p) : [];
  };
  /** 腳下（z）是作品的地板（橋、平台）：底下是河、海、房子也站得住（2026-12-21 起作品可以蓋在馬路、河湖、海、房子上） */
  const onBuildFloor = (p: Pt, z: number): boolean => {
    const f = floorSpan(spansAt(p), z);
    return !!f && !f.water && f.hi > floorAt(p) - 0.3;
  };
  /** 腳底現在多高（不算跳起來的；NaN：剛到這裡，照站得住的地方重算） */
  let feetY = NaN;
  const feet = (): number => {
    if (hold) return holdAt(hold).z;
    if (!Number.isFinite(eyeFloor) || !Number.isFinite(feetY)) feetY = restLevel(spansAt(pos), Math.max(floorAt(pos), platformAt(pos)));
    return feetY;
  };
  /** 人站在這裡腳底多高：地面、跳上去的椅子、映池邊，或作品的地板（比腳高一步以內的；up：跳起來多高） */
  const standFloor = (p: Pt, up = 0): number => Math.max(floorAt(p), platformAt(p), floorSpan(spansAt(p), feet() + up)?.hi ?? -Infinity);
  /** 走過去會撞到作品的牆、柱子，或踩進作品的水裡（已經卡在裡面的可以走出來） */
  const BODY_R = 0.22;
  const buildBlocks = (from: Pt, to: Pt): boolean => {
    if (!curBuilds()) return false;
    const z = feet() + jumper.h;
    const here = spansAt(to);
    const floor = floorSpan(here, z);
    if (floor?.water && floor.hi > floorAt(to) - 0.5) return true;
    // 身體邊上碰到的放寬一點（斜坡、拱橋再過去一點點就會高上去，不是牆）
    const mid = (p: Pt): Set<number> => new Set(blockers(spansAt(p), z).map((s) => s.id));
    const side = (p: Pt): Set<number> =>
      new Set([[BODY_R, 0], [-BODY_R, 0], [0, BODY_R], [0, -BODY_R]].flatMap(([x, y]) => blockers(spansAt([p[0] + x, p[1] + y]), z + BODY_R).map((s) => s.id)));
    const [m0, m1, s1] = [mid(from), mid(to), side(to)];
    if ([...m1].some((id) => !m0.has(id))) return true;
    if (!s1.size) return false;
    const s0 = side(from);
    return [...s1].some((id) => !s0.has(id) && !m0.has(id));
  };
  /** 人站得住：平常站得住的地方，加上映池的石頭邊 */
  const standOk = (p: Pt): boolean => canStand(p) || onRim(p);
  /** 點到映池的石頭邊：坐在靠外面那一側（離外緣 0.25 公尺），面向外面（腳放在地上那邊） */
  function seatOnRim(p: Pt): { at: Pt; yaw: number; seat: number; front: Pt } | null {
    if (!poolOuter.length || !inside(p, poolOuter) || inside(p, poolInner)) return null;
    let best: { d: number; q: Pt; n: Pt } | null = null;
    for (let i = 0; i < poolOuter.length; i++) {
      const [a, b] = [poolOuter[i], poolOuter[(i + 1) % poolOuter.length]];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const L2 = dx * dx + dy * dy;
      if (L2 < 1e-6) continue;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
      const q: Pt = [a[0] + dx * t, a[1] + dy * t];
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      const L = Math.sqrt(L2);
      if (!best || d < best.d) best = { d, q, n: [dy / L, -dx / L] };
    }
    if (!best) return null;
    // 法線朝外（離開水的那邊）
    let n = best.n;
    if (inside([best.q[0] + n[0] * 0.1, best.q[1] + n[1] * 0.1], poolOuter)) n = [-n[0], -n[1]];
    const at: Pt = [best.q[0] - n[0] * 0.25, best.q[1] - n[1] * 0.25];
    const front: Pt = [best.q[0] + n[0] * 0.45, best.q[1] + n[1] * 0.45];
    return { at, yaw: Math.atan2(n[0], n[1]), seat: RIM_H, front };
  }
  /** 點一下：點到椅子、映池邊（SEAT_REACH 公尺內）問要不要坐；回傳 true 是處理了（不再當作點別的） */
  function tapSeat(r: THREE.Raycaster, otherHit: number): boolean {
    let found: { s: ReturnType<typeof seatOnRim>; d: number; what: string } | null = null;
    const seatable = markGroup.children.filter((c) => {
      const k = marks.find((m) => m.id === c.userData.markId)?.kind;
      return !!k && !!SEAT_MARKS[k];
    });
    const hit = r.intersectObjects(seatable, true)[0];
    if (hit) {
      let g: THREE.Object3D | null = hit.object;
      while (g && !g.userData.markId) g = g.parent;
      const m = marks.find((x) => x.id === g?.userData.markId);
      if (m) found = { s: seatOnMark(m, [hit.point.x, -hit.point.z]), d: hit.distance, what: KIND_NAME[m.kind] };
    }
    // 映池的石頭邊：點到的那條線穿過石頭邊（頂面、側面）的地方
    if (!found && r.ray.direction.y < -1e-3)
      for (const h of [RIM_H, RIM_H * 0.6, RIM_H * 0.2]) {
        const t = (h - r.ray.origin.y) / r.ray.direction.y;
        if (t <= 0) continue;
        const s = seatOnRim([r.ray.origin.x + r.ray.direction.x * t, -(r.ray.origin.z + r.ray.direction.z * t)]);
        if (s) {
          found = { s, d: t, what: '映池邊' };
          break;
        }
      }
    if (!found?.s || found.d > otherHit) return false;
    const s = found.s;
    if (Math.hypot(s.at[0] - pos[0], s.at[1] - pos[1]) > SEAT_REACH) {
      msg(`走近一點再點${found.what}，就可以坐下`, 2500);
      return true;
    }
    if (window.confirm(found.what === '映池邊' ? '要坐在映池邊嗎？' : `要坐在這張${found.what}嗎？`)) sitAt(s.at, s.yaw, s.seat, s.front);
    return true;
  }
  // ---- 拉近拉遠、拉遠時的虛線人（2026-12-14）
  /** 鏡頭退到人後面多遠：camGoal 是要去的（滾輪、兩指改這個），camDist 慢慢跟上；0 是第一人稱 */
  let camGoal = 0;
  let camDist = 0;
  /** 開車時滾輪、兩指累積到哪（rideZoom）、是不是坐在車裡看 */
  let rideV: number = RIDE_CAM[2];
  let cabin = false;
  /** 放大幾倍（第一人稱再拉近）：magGoal 是要去的，mag 慢慢跟上 */
  let mag = 1;
  let magGoal = 1;
  let baseFov = camera.fov;
  const applyFov = (): void => {
    camera.fov = (2 * Math.atan(Math.tan((baseFov * Math.PI) / 360) / mag) * 180) / Math.PI;
    camera.updateProjectionMatrix();
  };
  const zoomBy = (d: number): void => {
    // 開車、開飛船的時候從後面看，拉近拉遠；拉到最近再拉就坐進去
    if (aboard()) {
      const z = flying() ? flyZoom(ship!.cam, rideV, d * 2.5) : rideZoom(rideV, d * 2.5);
      [rideV, camGoal] = [z.v, z.cam];
      dirty = true;
      return;
    }
    // 第一人稱再拉近就放大；放大了往外先縮回來，縮回一倍才退到人後面
    if (camGoal === 0 && camDist < 0.05 && (d < 0 || magGoal > 1)) {
      let m = Math.min(MAG_MAX, Math.max(1, magGoal * Math.exp(-d * MAG_RATE)));
      if (m < 1.04) m = 1;
      if (m !== magGoal) {
        magGoal = m;
        dirty = true;
        return;
      }
      if (d < 0) return;
    }
    let g = Math.min(CAM_MAX, Math.max(0, camGoal + d));
    // 拉得很近就直接回到第一人稱
    if (g < CAM_MIN) g = d < 0 ? 0 : CAM_MIN;
    if (g === camGoal) return;
    camGoal = g;
    dirty = true;
  };
  /**
   * 平面的虛線人（姿勢在 body-motion.ts）。試過虛線畫的立體人形、Q 版（v1.1022～v1.1026），
   * 2026-12-15 使用者說 3D 看起來很怪，改回原本的樣子
   */
  // 虛線、橘色（白天草地、晚上都看得到），粗細照螢幕像素
  const bodyMat = new LineMaterial({ color: 0xea611d, linewidth: 2.5, dashed: true, dashSize: 0.07, gapSize: 0.05 });
  const bodyGeo = new LineSegmentsGeometry();
  const body = new LineSegments2(bodyGeo, bodyMat);
  body.visible = false;
  body.frustumCulled = false;
  body.userData.noCut = true;
  // 被椅背、樹這些擋住的地方淡淡的透出來（同一個形狀，不看前後、畫在最後）
  const bodyBehindMat = new LineMaterial({ color: 0xea611d, linewidth: 2, dashed: true, dashSize: 0.07, gapSize: 0.05, transparent: true, opacity: 0.35, depthTest: false, depthWrite: false });
  const bodyBehind = new LineSegments2(bodyGeo, bodyBehindMat);
  bodyBehind.frustumCulled = false;
  bodyBehind.renderOrder = 10;
  body.add(bodyBehind);
  scene.add(body);
  let bodyKey = '';
  let walkPhase = 0;
  let walkSwing = 0;
  /** 跑得多快（0 走、1 快走）、在空中（0～1，慢慢變）、起跳時是不是跑著的、哪一腳在前 */
  let runK = 0;
  let airK = 0;
  let leap = 0;
  let lead: 1 | -1 = 1;
  /** 爬牆的姿勢（0～1） */
  let climbK = 0;
  const toward0 = (v: number, to: number, dt: number, rate: number): number => (Math.abs(to - v) < 0.01 ? to : v + (to - v) * Math.min(1, dt * rate));
  let lastBodyAt: Pt = [NaN, NaN];
  /** 蹲下、坐下到哪裡（0 站著～1 到底）、從蹲著變成爬多少 */
  const lowness = (): [number, number] => {
    const low = poseKind === 'chair' ? (seat?.seat ?? 0.45) + SEAT_EYE : CROUCH_EYE;
    return [Math.max(0, Math.min(1, (EYE - eyeH) / (EYE - low))), poseKind === 'crouch' ? Math.max(0, Math.min(1, (CROUCH_EYE - eyeH) / (CROUCH_EYE - CRAWL_EYE))) : 0];
  };
  /** 虛線人現在的姿勢（牽繩要知道手在哪） */
  let bodyNow: Motion | null = null;
  /** 人跟著站的地方、面向、蹲下坐下跳起來、走路擺手腳；回傳還在擺（要重畫） */
  function updateBody(dt: number): boolean {
    if (flying()) return sitInShip(), false;
    const show = camDist >= CAM_MIN * 0.9 && !flight && !aboard();
    body.visible = show;
    if (!show) {
      lastBodyAt = [NaN, NaN];
      return false;
    }
    const moved = Number.isFinite(lastBodyAt[0]) ? Math.hypot(pos[0] - lastBodyAt[0], pos[1] - lastBodyAt[1]) : 0;
    lastBodyAt = [pos[0], pos[1]];
    // 姿勢：眼睛從站著的高度降到那個姿勢的高度走了多少；蹲著再低下去是爬
    const [k, crawl] = lowness();
    // 走路：照走了多遠擺；停下來慢慢收回來（在空中、移到座位上不擺）
    const speed = Math.hypot(vel[0], vel[1]);
    // 貼在 101 的牆上：照爬了多遠擺手腳、面向牆
    const falling = hold?.on === 'fall';
    const onWall = !!hold && hold.on !== 'ledge' && !falling;
    climbK = toward0(climbK, onWall ? 1 : 0, dt, 10);
    if (onWall && climbed > 0) walkPhase += (climbed / 0.55) * Math.PI;
    climbed = 0;
    const walking = !onWall && !falling && moved > 0.0005 && !jumper.airborne && !seat && moved < 2;
    const toward = (v: number, to: number, rate: number): number => (Math.abs(to - v) < 0.01 ? to : v + (to - v) * Math.min(1, dt * rate));
    runK = toward(runK, walking ? Math.max(0, Math.min(1, (speed / WALK - 1) / (FAST - 1))) : jumper.airborne ? runK : 0, 8);
    if (walking) walkPhase += (moved / (STRIDE_M * (1 + 0.7 * runK) + (CRAWL_STRIDE_M - STRIDE_M) * crawl)) * Math.PI;
    walkSwing = toward(walkSwing, walking ? 1 : 0, 8);
    if ((jumper.airborne || falling) && airK === 0) {
      leap = Math.max(0, Math.min(1, speed / WALK - 0.6));
      lead = Math.sin(walkPhase) > 0 ? -1 : 1;
    }
    airK = toward(airK, falling ? 1 : jumper.airborne ? Math.min(1, jumper.h / 0.12) : 0, 16);
    const m: Motion = { kind: poseKind, low: k, crawl, phase: walkPhase, swing: walkSwing, run: runK, bend: Math.min(1, jumper.dip / READY_DIP), air: airK, leap, lead, climb: climbK, hold: pal?.leash ? 1 : 0 };
    bodyNow = m;
    const key = `${poseKind}|${lead}|${m.hold}|${[k, crawl, (walkSwing || climbK) && walkPhase, walkSwing, runK, m.bend, airK, leap, climbK].map((v) => v.toFixed(3)).join()}`;
    if (key !== bodyKey) {
      bodyKey = key;
      bodyGeo.setPositions(bodySegments(m));
      body.computeLineDistances();
    }
    // 坐在椅子上：人畫在座位那裡（照座面高度往上挪，姿勢是照 0.45 公尺的座面畫的）
    const lift = poseKind === 'chair' && seat ? (seat.seat - 0.45) * k : 0;
    body.position.set(pos[0], (Number.isFinite(eyeFloor) ? eyeFloor : standFloor(pos)) + jumper.h + lift, -pos[1]);
    body.rotation.set(0, -(climbK > 0.5 && Number.isFinite(holdFace) ? holdFace : yaw), 0);
    return walkSwing > 0 || runK > 0 || airK > 0 || (climbK > 0 && climbK < 1);
  }
  /** 開飛船拉遠看：虛線人坐在駕駛座上 */
  const seatEye = new THREE.Vector3();
  function sitInShip(): void {
    body.visible = !cabin && !!builds?.pilotEye(ship!.id, seatEye);
    lastBodyAt = [NaN, NaN];
    if (!body.visible) return;
    // 牽著小法、牠坐在旁邊：那一邊的手伸出去拿著繩子
    const rein = pal?.leash && mate && !mate.lap ? (mate.right ? -1 : 1) : undefined;
    if (bodyKey !== `ship${rein ?? ''}`) {
      bodyKey = `ship${rein ?? ''}`;
      bodyGeo.setPositions(bodySegments({ ...SEATED, rein }));
      body.computeLineDistances();
    }
    // 姿勢是照 0.45 公尺的座面畫的
    body.position.copy(seatEye);
    body.position.y -= PILOT_EYE + 0.45;
    body.rotation.set(0, -ship!.f.h, 0);
  }
  function updateCamera(dt = 1): boolean {
    // 坐著的時候腳在地上（座位的高度算在眼睛裡）；站在椅子、映池邊上照頂面
    const floor = flying() ? shipLow() : hold ? holdAt(hold).z : seat ? (seat.floor ?? floorAt(pos)) : standFloor(pos);
    eyeFloor = !flying() && hold?.on !== 'fall' && Number.isFinite(eyeFloor) && Math.abs(floor - eyeFloor) > 0.005 ? eyeFloor + (floor - eyeFloor) * Math.min(1, dt * 9) : floor;
    // 膝蓋彎下去眼睛跟著低（蹲著、爬的時候少一點）
    const eyeUp = eyeH + jumper.h - jumper.dip * (crouching ? 0.35 : 1);
    camera.position.set(pos[0], eyeFloor + eyeUp, -pos[1]);
    camera.rotation.set(pitch, -yaw, 0);
    // 拉遠：鏡頭從眼睛上面一點往後退（跟著轉頭繞著人轉），不鑽到地面下
    camDist = Math.abs(camGoal - camDist) < 0.01 ? camGoal : camDist + (camGoal - camDist) * Math.min(1, dt * 10);
    // 開車拉到最近：鏡頭靠到車尾就換到車裡，往外拉就從車尾退出來
    const wasIn = cabin;
    const near = flying() ? ship!.cam[0] : CABIN_NEAR;
    cabin = aboard() && camGoal === 0 && (cabin || camDist < near);
    if (cabin) camDist = 0;
    else if (wasIn && aboard()) camDist = near;
    if (cabin !== wasIn && aboard()) {
      pitch += (CABIN_PITCH - RIDE_PITCH) * (cabin ? 1 : -1);
      // 坐進去就面向車頭
      const h = flying() ? ship!.f.h : taxi!.at.h;
      if (cabin) [yaw, rideYaw, lookedAt] = [h, h, -Infinity];
    }
    if (flying()) shipCamera();
    else if (cabin) {
      // 坐在左邊的位子，跟著車子走、跟著車子轉（driveMove）
      const { at, h } = taxi!.at;
      const [x, y, z] = camera.aspect < 0.8 ? CABIN_EYE_TALL : CABIN_EYE;
      const [ground, tilt] = carSlope(taxi!.at);
      camera.position.set(at[0] + x * Math.cos(h) - z * Math.sin(h), ground + y - z * Math.sin(tilt), -(at[1] - x * Math.sin(h) - z * Math.cos(h)));
      camera.rotation.set(pitch + tilt * Math.cos(yaw - h), -yaw, 0);
      const a = taxi!.auto;
      const left = a ? Math.max(0, Math.round((a.path.len - a.s) / 10) * 10) : 0;
      taxi!.car.screen(Math.round(Math.abs(taxi!.at.v) * 3.6), a ? a.name || '目的地' : '', a ? (left >= 1000 ? `${(left / 1000).toFixed(1)} km` : `${left} m`) : '', kmh);
    } else if (camDist > 0.01) {
      const [cp, sp, cy, sy] = [Math.cos(pitch), Math.sin(pitch), Math.cos(yaw), Math.sin(yaw)];
      const base = eyeFloor + eyeH + jumper.h + CAM_LIFT * Math.min(1, camDist / CAM_MIN);
      const at = (d: number): [number, number, number] => [pos[0] - cp * sy * d, base - sp * d, -pos[1] + cp * cy * d];
      // 後面是紀念館的牆：鏡頭停在牆前面
      let d = camDist;
      let c = at(d);
      while (d > 0.3 && (hitWall([c[0], -c[2]]) || (riding() && d > 3 && earthCity?.inBuilding([c[0], -c[2]])) || spansAt([c[0], -c[2]]).some((s) => s.lo < c[1] + 0.2 && s.hi > c[1] - 0.2))) c = at((d -= 0.25));
      camera.position.set(c[0], Math.max(c[1], standFloor([c[0], -c[2]]) + 0.25), c[2]);
    }
    root.dataset.cam = camDist.toFixed(2);
    root.dataset.floor = eyeFloor.toFixed(2);
    // 放大：慢慢變過去
    const magWas = mag;
    mag = Math.abs(magGoal - mag) < 0.004 ? magGoal : mag + (magGoal - mag) * Math.min(1, dt * 10);
    if (mag !== magWas) applyFov();
    root.dataset.mag = mag.toFixed(2);
    const swinging = updateBody(dt);
    const deg = (yaw * 180) / Math.PI;
    if (needle && !(Math.abs(deg - needleDeg) < 0.5)) {
      needleDeg = deg;
      needle.setAttribute('transform', `rotate(${(-deg).toFixed(1)})`);
    }
    // 現在站哪、面向哪（測試看得到）
    const [lat, lng] = ll(pos[0], pos[1]);
    root.dataset.at = `${lat.toFixed(7)},${lng.toFixed(7)},${(((((yaw * 180) / Math.PI) % 360) + 360) % 360).toFixed(1)}`;
    // 眼睛離地多高（跳、坐下；測試看得到）
    root.dataset.eye = eyeUp.toFixed(2);
    root.dataset.foot = jumper.h.toFixed(2);
    // 影子的範圍跟著人（每 20 公尺挪一次，影子才不會一直閃）
    const snap: [number, number, number] = [Math.round(pos[0] / 20) * 20, Math.round(pos[1] / 20) * 20, Math.round(floor / 20) * 20];
    if (snap.some((v, k) => v !== shadowAt[k])) {
      shadowAt = snap;
      // 對齊影子圖的格子：挪的時候影子的邊不會抖
      const t = sun.target.position.set(snap[0], snap[2], -snap[1]);
      const right = new THREE.Vector3(0, 1, 0).cross(lightDir).normalize();
      const px = (2 * SH) / SHADOW_PX;
      for (const ax of [right, lightDir.clone().cross(right)]) {
        const d = t.dot(ax);
        t.addScaledVector(ax, Math.round(d / px) * px - d);
      }
      sun.position.copy(t).addScaledVector(lightDir, 600);
      sun.target.updateMatrixWorld();
      renderer.shadowMap.needsUpdate = true;
    }
    // 天空跟著鏡頭
    skyGroup.position.copy(camera.position);
    // 台北 101：大安區那頭離它四公里，超過看得到的最遠距離就朝鏡頭縮小、拉近（看起來一樣大、一樣的位置，還是在房子後面）
    const far101 = Math.hypot(camera.position.x - T101_MID[0], camera.position.z + T101_MID[1]);
    const k101 = Math.min(1, (camera.far * 0.86) / far101);
    t101.group.scale.setScalar(k101);
    t101.group.position.copy(camera.position).multiplyScalar(1 - k101);
    return eyeFloor !== floor || camDist !== camGoal || mag !== magGoal || swinging;
  }
  /** 天色、太陽、月亮、光線照現在的時間（每分鐘重算一次） */
  let skyCheckedAt = -Infinity;
  const toWorld = (d: Enu): THREE.Vector3 => new THREE.Vector3(d[0], d[2], -d[1]);
  /** 光從哪個方向照下來：太低的話影子拉得太長、會閃，最低當作 LIGHT_MIN_ALT 度（太陽、月亮畫在真的位置） */
  const LIGHT_MIN_ALT = 12;
  const lightFrom = (d: Enu): THREE.Vector3 => {
    const up = Math.max(d[2], Math.sin((LIGHT_MIN_ALT * Math.PI) / 180));
    const k = Math.sqrt(1 - up * up) / (Math.hypot(d[0], d[1]) || 1);
    return new THREE.Vector3(d[0] * k, up, -d[1] * k);
  };
  /** 拍照給建造小幫手看的時候用別的時間的天色；平常是現在 */
  let skyTime: Date | null = null;
  function updateSky(): void {
    const at = skyTime ?? new Date();
    // 汪星的天上是骨頭月（台北的月亮只在地球）
    const [sd, md] = [sunEnu(at, O[0], O[1]), world === 'woof' ? boneMoonEnu(at, O[0], O[1]) : moonEnu(at, O[0], O[1])];
    const [sAlt, mAlt, lit] = [altOf(sd), altOf(md), moonLit(sd, md)];
    const look = skyLook(sAlt);
    nightNow = look.night;
    const [sw, mw] = [toWorld(sd), toWorld(md)];
    domeU.zenith.value.setHex(look.zenith);
    domeU.horizon.value.setHex(look.horizon);
    domeU.glow.value.setHex(look.glow);
    domeU.sunDir.value.copy(sw);
    // 太陽旁邊的光暈：日出日落最明顯，白天淡一點（太陽的圓才看得出來），天黑透就沒有
    domeU.glowAmt.value = Math.max(0, Math.min(1, (sAlt + 10) / 10)) * (1 - 0.5 * Math.max(0, Math.min(1, (sAlt - 4) / 8)));
    scene.background = domeU.horizon.value.clone();
    fog.color.copy(domeU.horizon.value);
    SKY.copy(domeU.horizon.value);
    t101.update(look.night, domeU.horizon.value);
    // 太陽：沉到地平線下面就不畫；低的時候偏橘
    sunDisc.visible = sAlt > -1;
    sunDisc.position.copy(sw).multiplyScalar(SKY_D);
    sunDisc.material.color.setHex(look.sunColor);
    // 月亮：北邊朝天球的北極、亮的一邊朝太陽
    moonBall.visible = mAlt > -1;
    moonBall.position.copy(mw).multiplyScalar(SKY_D);
    moonBall.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), moonBall.position, POLE));
    const moonU = (moonBall.material as THREE.ShaderMaterial).uniforms;
    moonU.map.value = world === 'woof' && boneReady ? boneMap : moonMap;
    moonU.sunDir.value.copy(sw);
    moonU.day.value = 1 - look.night;
    moonU.ashen.value = 0.12 * (1 - lit) ** 3 * look.night;
    hemi.color.setHex(look.hemiSky);
    hemi.groundColor.setHex(look.hemiGround);
    hemi.intensity = look.hemiI;
    // 太陽下山了、月亮在天上：月光（淡淡的藍白，照月相）
    const moonI = 0.4 * lit * Math.max(0, Math.min(1, mAlt / 8)) * look.night;
    const byMoon = moonI > look.sunI;
    sun.intensity = byMoon ? moonI : look.sunI;
    sun.color.setHex(byMoon ? 0xc4d2ff : look.sunColor);
    sun.shadow.intensity = byMoon ? 0.45 : 0.72;
    lightDir.copy(lightFrom(byMoon ? md : sd));
    // 影子重畫
    shadowAt = [Infinity, Infinity, Infinity];
    // 晚上：不照光的東西變暗、路燈亮
    nightTint.setRGB(1, 1, 1).lerp(new THREE.Color(0.36, 0.41, 0.58), look.night);
    for (const u of unlit) u.m.color.copy(u.base).multiply(nightTint);
    markMats.glass.emissiveIntensity = 0.45 + 1.3 * look.night;
    slabLongMats.led.emissiveIntensity = 0.3 + 1.6 * look.night;
    for (const m of [lampGlow.halo, lampGlow.pool]) {
      m.opacity = look.night;
      m.visible = look.night > 0.02;
    }
    for (const m of nightGlow) {
      m.opacity = look.night * (m.userData.k as number);
      m.visible = look.night > 0.02;
    }
    // 星座：天黑透才看得到（太陽在地平線下 2 度以下慢慢出來）；汪星是別的星球，看不到地球的星座（2026-12-18 使用者說的）
    const dark = world === 'woof' ? 0 : Math.max(0, Math.min(1, (look.night - 0.2) / 0.6));
    starDots.visible = dark > 0.01;
    starList.forEach(({ s: star, soft, alpha, px }, i) => {
      const d = starEnu(at, star.ra, star.dec, O[0], O[1]);
      const w = toWorld(d);
      starPos.setXYZ(i, w.x * STAR_D, w.y * STAR_D, w.z * STAR_D);
      starLook.setXYZ(i, px ?? starPx(star.mag), dark * rise(altOf(d)) * (alpha ?? starAlpha(star.mag)), soft);
    });
    starPos.needsUpdate = starLook.needsUpdate = true;
    // 測試用：星座在天上的高度、方位（獵戶座是腰帶中間的參宿二、金牛座是畢宿五、大犬座是天狼星、小犬座是南河三）
    CONSTELLATIONS.forEach((c, i) => {
      const anchor = c.stars[c.anchor];
      const ad = starEnu(at, anchor.ra, anchor.dec, O[0], O[1]);
      root.dataset[(['orion', 'taurus', 'canisMajor', 'canisMinor'] as const)[i]] = `${altOf(ad).toFixed(1)},${azOf(ad).toFixed(1)}`;
    });
    root.dataset.sky = `${sAlt.toFixed(1)},${azOf(sd).toFixed(1)};${mAlt.toFixed(1)},${azOf(md).toFixed(1)},${lit.toFixed(2)};${look.night.toFixed(2)}`;
    dirty = true;
  }
  function move(dt: number): boolean {
    let f = 0;
    let s = 0;
    if (keys.has('w') || keys.has('arrowup')) f += 1;
    if (keys.has('s') || keys.has('arrowdown')) f -= 1;
    if (keys.has('d')) s += 1;
    if (keys.has('a')) s -= 1;
    // 方向鍵左右轉頭（按下去慢慢加速）
    const turn = (keys.has('arrowright') ? 1 : 0) - (keys.has('arrowleft') ? 1 : 0);
    turnHeld = turn ? turnHeld + dt : 0;
    if (turn && !aboard()) {
      toNorth = null;
      stopFollow();
      yaw += (turn * dt * TURN_KEY * Math.min(1, 0.25 + turnHeld / TURN_RAMP_S)) / mag;
    }
    if (stick.id >= 0) {
      f += -stick.y;
      s += stick.x;
    }
    // 跟著小法走：自己走就不跟了
    if (trailing && Math.hypot(f, s) >= 0.05) stopTrail();
    const tr = trailing ? trailStep(dt) : null;
    if (tr) [f, s] = [tr.f, tr.s];
    const l = Math.hypot(f, s);
    // 手機：搖桿推到底超過 STICK_RUN_S 秒，再 0.6 秒慢慢加速到快走（跟電腦按 Shift 一樣快），圓鈕變橘色
    const full = stick.id >= 0 && Math.hypot(stick.x, stick.y) > 0.92;
    // 用爬的、在空中不會越來越快
    stickHeld = full && !crouching ? stickHeld + (jumper.airborne ? 0 : dt) : 0;
    const boost = 1 + (FAST - 1) * Math.min(1, Math.max(0, (stickHeld - STICK_RUN_S) / 0.6));
    knob.classList.toggle('run', boost > 1.05);
    // 開車的時候推到底就是調好的速度（按住 Shift 才暫時開到最快）
    if (riding()) return knob.classList.remove('run'), driveMove(dt, f, s + turn, keys.has('shift'));
    if (flying()) return knob.classList.remove('run'), flyMove(dt, f, s + turn, keys.has('shift'));
    if (hold) return climbMove(dt, f, s, keys.has('shift') || boost > 1.05) || !!turn;
    const go = l >= 0.05;
    if (go) {
      if (seatMove) return true;
      // 坐著走路：先站到椅子前面（眼睛慢慢升高，邊站邊走）；蹲著走是用爬的（2026-12-17 使用者說的，按「站起來」或跳才站起來）
      if (seat) standUp();
      if (crouching) crawledAt = performance.now();
    }
    const v = go ? (Math.min(1, l) / l) * (crouching ? CRAWL : WALK * (keys.has('shift') || tr?.run ? FAST : boost)) : 0;
    const [fx, fy] = [Math.sin(yaw), Math.cos(yaw)];
    const want: Pt = [(fx * f + fy * s) * v, (fy * f - fx * s) * v];
    // 在空中照起跳的速度往前飛，只能慢慢改方向
    const a = jumper.airborne ? 1 - Math.exp(-dt * (go ? AIR_TURN : AIR_DRAG)) : 1;
    vel = [vel[0] + (want[0] - vel[0]) * a, vel[1] + (want[1] - vel[1]) * a];
    if (seat || Math.hypot(vel[0], vel[1]) < 0.02) return !!turn;
    const d: Pt = [vel[0] * dt, vel[1] * dt];
    // 撞到了就沿著牆滑過去
    for (const step of [d, [d[0], 0] as Pt, [0, d[1]] as Pt]) {
      const next: Pt = [pos[0] + step[0], pos[1] + step[1]];
      // 一下子高低差太多（平台的邊、不是石階的地方）上不去、下不來；碑林左右兩邊可以直接跳下去
      const [f0, f1] = [standFloor(pos), standFloor(next, jumper.h)];
      const dh = f1 - f0;
      if (!(standOk(next) || onBuildFloor(next, feet() + jumper.h)) || markBlocks(pos, next) || buildBlocks(pos, next)) continue;
      // 作品的台階剛好一步高（STEP_UP）的也走得上去；國館的旗台 0.3 公尺照舊要跳
      // 地球的山坡：走得快、畫面慢的時候一步比較長，照走多遠放寬
      const step1 = world === 'woof' && !inside(next, outline) ? STEP_UP + 1e-6 : world === 'earth' && !inside(next, outline) ? Math.max(0.3, Math.hypot(...step) * 1.6) : 0.3;
      if (Math.abs(dh) < step1 || (dh < 0 && plazaSideDrop(pos, next))) {
        pos = next;
        feetY = f1;
        return true;
      }
      // 跳起來的時候：比跳的高度矮的台子跳得上去（眼睛的高度不變，離地變少）
      if (dh >= 0.3 && jumper.h > dh) {
        pos = next;
        feetY = f1;
        jumper.h -= dh;
        if (Number.isFinite(eyeFloor)) eyeFloor += dh;
        return true;
      }
      // 從椅子、映池邊走出去：掉下來（眼睛的高度先不變，再照重力落地）；升旗台這種 0.3 公尺的矮台也走得下來
      // （2026-12-21 使用者說跳上升旗台就卡住了：上去要跳，下來原本也不行）
      if (dh <= -0.3 && (f0 > floorAt(pos) + 0.01 || -dh <= FLAG_BASE_H + 0.01)) {
        pos = next;
        feetY = f1;
        jumper.h -= dh;
        if (Number.isFinite(eyeFloor)) eyeFloor += dh;
        return true;
      }
    }
    // 汪星走到海邊（市界外面是海）：提示一下（隔幾秒才再提示）
    if (city && world === 'woof' && city.isSea([pos[0] + d[0], pos[1] + d[1]]) && performance.now() - edgeMsgAt > 5000) {
      edgeMsgAt = performance.now();
      msg('前面是海，走不過去');
    }
    // 地球的國館外面走到範圍的邊（大安區、信義區、中山區）
    const ahead: Pt = [pos[0] + d[0] * 20, pos[1] + d[1] * 20];
    if (earthCity && world === 'earth' && !inside(pos, outline) && !earthCity.inReach(ahead) && performance.now() - edgeMsgAt > 8000) {
      edgeMsgAt = performance.now();
      msg('街道先做到這裡（大安區、信義區、中山區）');
    }
    return true;
  }
  let edgeMsgAt = -Infinity;

  // ---- 叫車（2026-12-22）
  let taxiRoads: TaxiRoads | null = null;
  const roadsOf = (): TaxiRoads | null => (taxiRoads ??= earthCity ? new TaxiRoads(earthCity.roads) : null);
  const offRoad = (p: Pt): number => roadsOf()?.off(p) ?? Infinity;
  const noCar = (p: Pt): boolean => earthCity?.noCar(p) ?? true;
  /** 付順幣的時候 */
  let calling = false;
  /** 上車前鏡頭多遠、上車後鏡頭轉到哪裡（不一樣就是你自己轉的，等一下才跟著車子轉） */
  let camBefore = 0;
  let rideYaw = NaN;
  let lookedAt = -Infinity;
  /** 按鈕（E）現在會做什麼 */
  function taxiWhat(): { label: string; go: () => void } | null {
    if (world === 'woof') return shipWhat();
    if (world !== 'earth' || flight || !earthCity || calling) return null;
    if (taxi?.mode === 'ride') return taxi.out ? null : { label: '下車', go: () => (taxi!.out = true) };
    if (hold || seatMove || airborne()) return null;
    if (taxi?.mode === 'wait' && Math.hypot(pos[0] - taxi.at.at[0], pos[1] - taxi.at.at[1]) < BOARD_M) return { label: '上車', go: board };
    if (taxi && taxi.mode !== 'go') return null;
    return !seat && roadsOf()!.canHail(pos) ? { label: '叫車', go: hail } : null;
  }
  /** 選目的地：開車的時候打開大地圖（再按一次收起來） */
  function pickDest(): void {
    if (!riding() || taxi!.out) return;
    if (!bigMap.hidden) bigMap.hidden = true;
    else openBigMap();
  }
  function taxiPress(): void {
    taxiWhat()?.go();
    dirty = true;
  }
  /** 叫車：先找好車子開過來的路，找得到才扣順幣 */
  function hail(): void {
    const path = roadsOf()!.hail(pos, (q) => badness(q, offRoad, noCar) < 0.5);
    if (!path) return msg('這裡叫不到車，走到大一點的馬路邊再叫', 4000);
    if (!window.confirm('花 1 枚順幣叫一台車過來？開到你下車為止')) return;
    calling = true;
    void spendTaxiCoin().then((r) => {
      calling = false;
      if (!r.ok) return msg(r.message, 5000);
      if (closed || world !== 'earth' || flight) return;
      dropTaxi();
      const at = poseOn(path, 0);
      taxi = { car: buildTaxi(), mode: 'come', at: { ...at, v: 9, steer: 0 }, path, s: 0, door: 0, side: 1, since: performance.now(), out: false, from: pos, auto: null };
      scene.add(taxi.car.group);
      renderer.compile(taxi.car.group, camera, scene);
      msg('車子來了，停下來就可以上車', 5000);
      dirty = true;
    });
  }
  function board(): void {
    if (!taxi) return;
    if (seat || crouching) standUp();
    stopFollow();
    toNorth = null;
    if (trailing) stopTrail();
    vel = [0, 0];
    camBefore = camGoal;
    rideV = camGoal = RIDE_CAM[2];
    mag = magGoal = 1;
    applyFov();
    Object.assign(taxi, { mode: 'ride', from: pos, since: performance.now(), out: false });
    taxi.at.v = 0;
    rideYaw = yaw;
    lookedAt = -Infinity;
    root.classList.add('p3d-riding');
    if (!rodeBefore) msg('往前推就開；按「選目的地」在地圖上點一個地方，車子自動開過去', 6000);
    rodeBefore = true;
  }
  let rodeBefore = false;
  /** 自動開到 p 附近的馬路邊（在大地圖上點的）；name：點的是哪個地標 */
  function driveTo(p: Pt, name = ''): void {
    const t = taxi;
    if (!t || t.mode !== 'ride' || t.out || !earthCity) return;
    if (!inside(p, outline) && !earthCity.inReach(p)) return msg('那裡還沒做好，換近一點的地方');
    const path = roadsOf()!.route(t.at, p, (q) => !noCar(q), (q) => badness(q, offRoad, noCar) < 0.5);
    if (!path) return msg('車子開不到那裡，換一個地方');
    bigMap.hidden = true;
    if (path === 'here') return msg(`${name || '那裡'}就在旁邊了，按「下車」走過去`);
    t.auto = { path, s: 0, to: p, name };
    const m = path.len;
    msg(`自動開${name ? `到${name}` : '過去'}，大約 ${m >= 1000 ? `${(m / 1000).toFixed(1)} 公里` : `${Math.round(m / 10) * 10} 公尺`}；想自己開就推方向`, 5000);
    drawMaps(true);
    dirty = true;
  }
  /** 沿著 path 走這一格（s 是走到幾公尺了）：位置、面向、前輪；回傳走到幾公尺 */
  function alongPath(at: Drive, path: TaxiPath, s0: number, step: number, dt: number): number {
    const s = Math.min(path.len, s0 + step);
    const h = at.h;
    Object.assign(at, poseOn(path, s));
    const bend = s - s0 > 1e-4 ? angDiff(at.h, h) / (s - s0) : 0;
    at.steer += (Math.max(-0.6, Math.min(0.6, Math.atan(bend * 2.75))) - at.steer) * Math.min(1, dt * 8);
    return s;
  }
  /** 自動開的這一格（按了下車就沿著路煞車） */
  function autoDrive(dt: number): void {
    const t = taxi!;
    const a = t.auto!;
    const at = { ...t.at };
    at.v = t.out ? Math.max(0, at.v - 8 * dt) : autoSpeed(a.path, a.s, Math.max(0, at.v), dt, true, topSpeed());
    a.s = alongPath(at, a.path, a.s, (t.out ? at.v : Math.max(at.v, 0.15)) * dt, dt);
    t.at = at;
    if (t.out ? at.v > 0 : a.s < a.path.len - 0.02) return;
    at.v = 0;
    t.auto = null;
    if (!t.out) {
      const m = Math.hypot(a.to[0] - at.at[0], a.to[1] - at.at[1]);
      const here = a.name ? `到${a.name}了` : '到了';
      msg(m > 35 ? `${here}，下車走過去大約 ${Math.round(m / 10) * 10} 公尺` : here, 5000);
    }
    drawMaps(true);
  }
  /** 開哪一邊的門（2026-12-24 使用者說「靠哪邊停車就開那邊的門」）：靠路邊那一邊；下車的時候那一邊站不了人（牆），就開站得了的那一邊 */
  function doorSide(t: NonNullable<typeof taxi>): Side {
    if (t.mode === 'wait') return curbSide(t.at, offRoad, sideOf(t.at, pos));
    const side = curbSide(t.at, offRoad);
    const p = exitSpot(t.at, offRoad, (q) => standOk(q), side);
    return p ? sideOf(t.at, p) : side;
  }
  /** 車子停好、門開了：從開門那一邊站到人行道，車子等一下自己開走 */
  function getOff(): void {
    const t = taxi!;
    const p = exitSpot(t.at, offRoad, (q) => standOk(q), t.side);
    t.out = false;
    if (!p) return msg('這裡下不了車，再往前開一點', 4000);
    leaveCar();
    pos = p;
    feetY = eyeFloor = NaN;
    Object.assign(t, { mode: 'go', path: roadsOf()!.leave(t.at), s: 0, since: performance.now() });
    remember();
  }
  /** 調好的速度（公里／小時）：下次叫車、下次來也記得 */
  const LS_KMH = 'dr.taxiKmh';
  let kmh: number = TAXI_KMH_0;
  try {
    kmh = stepKmh(Number(localStorage.getItem(LS_KMH)), 0);
  } catch {
    /* 沒有 localStorage 就從平常的開始 */
  }
  const topSpeed = (): number => kmh / 3.6;
  /** 飛船調好的速度（跟車子分開記） */
  const LS_FLY_KMH = 'dr.flyKmh';
  let flyKmh: number = TAXI_KMH_0;
  try {
    flyKmh = stepKmh(Number(localStorage.getItem(LS_FLY_KMH)), 0);
  } catch {
    /* 沒有 localStorage 就從平常的開始 */
  }
  function showSpeed(): void {
    const v = flying() ? flyKmh : kmh;
    $('.p3d-limit span').textContent = String(v);
    $<HTMLButtonElement>('.p3d-slower').disabled = v === TAXI_KMH[0];
    $<HTMLButtonElement>('.p3d-faster').disabled = v === TAXI_KMH[TAXI_KMH.length - 1];
  }
  /** 右下角的目前速度（2026-12-24 使用者說「也顯示目前速度」）：數字有變才改；倒車也寫多快 */
  let nowKmh = 0;
  function showNow(v: number): void {
    const k = Math.round(Math.abs(v) * 3.6);
    if (k === nowKmh) return;
    nowKmh = k;
    $('.p3d-now strong').textContent = String(k);
  }
  function setSpeed(d: number): void {
    const v = stepKmh(flying() ? flyKmh : kmh, d);
    if (flying()) flyKmh = v;
    else kmh = v;
    try {
      localStorage.setItem(flying() ? LS_FLY_KMH : LS_KMH, String(v));
    } catch {
      /* 沒有 localStorage 就不記 */
    }
    showSpeed();
    dirty = true;
  }
  function leaveCar(): void {
    camGoal = camBefore;
    root.classList.remove('p3d-riding');
  }
  /** 車子不見（瞬間移動、換星球、搭火箭、離開 3D、開走了） */
  function dropTaxi(): void {
    if (!taxi) return;
    if (riding()) leaveCar();
    taxi.car.dispose();
    taxi = null;
    lane = [];
    dirty = true;
  }
  /**
   * 鏡頭慢慢轉到車頭（h，上一格是 was）的方向；自己轉頭看的話等一下再轉回來（keep：一直看著，不轉回來）。
   * 坐在車裡：車子轉你就跟著轉。回傳現在有沒有在轉回來
   */
  function followHead(h: number, was: number, moving: boolean, dt: number, keep = false): boolean {
    const now = performance.now();
    if (yaw !== rideYaw && Number.isFinite(rideYaw)) lookedAt = now;
    if (cabin) yaw += angDiff(h, was);
    const back = (keep ? lookedAt === -Infinity : now - lookedAt > 1500) && moving;
    if (back) yaw += angDiff(h, yaw) * (1 - Math.exp(-dt * 2.8));
    rideYaw = yaw;
    return back;
  }
  /** 你在開的這一格：f 往前（往後是煞車、倒車）、s 方向盤；鏡頭慢慢轉到車子後面（自己轉頭看的話等一下再轉回來） */
  function driveMove(dt: number, f: number, s: number, fast: boolean): boolean {
    const t = taxi!;
    const now = performance.now();
    const shut = t.door < 0.1;
    const was = t.at;
    // 自動開的時候推方向：換你開
    if (t.auto && !t.out && (Math.abs(f) > 0.2 || Math.abs(s) > 0.2)) {
      t.auto = null;
      msg('換你開了', 2500);
      drawMaps(true);
    }
    if (t.auto) {
      if (shut) autoDrive(dt);
    } else if (t.out) t.at = driveStep(t.at, t.at.v > 0 ? -1 : 0, 0, dt, topSpeed(), offRoad, noCar);
    else if (shut) t.at = driveStep(t.at, Math.max(-1, Math.min(1, f)), Math.max(-1, Math.min(1, s)), dt, fast ? Math.max(DRIVE_FAST, topSpeed()) : topSpeed(), offRoad, noCar);
    if (t.out && Math.abs(t.at.v) < 0.4) t.at.v = 0;
    const k = Math.min(1, (now - t.since) / 500);
    const e = k * k * (3 - 2 * k);
    pos = [t.from[0] + (t.at.at[0] - t.from[0]) * e, t.from[1] + (t.at.at[1] - t.from[1]) * e];
    // 自動開的時候可以一直看窗外，不轉回來
    if (followHead(t.at.h, was.h, Math.abs(t.at.v) > 0.6 || now - t.since < 1500, dt, cabin && !!t.auto)) pitch += ((cabin ? CABIN_PITCH : RIDE_PITCH) - pitch) * (1 - Math.exp(-dt * 2.8));
    // 開到這一塊的邊
    const nose: Pt = [t.at.at[0] + Math.sin(t.at.h) * 4, t.at.at[1] + Math.cos(t.at.h) * 4];
    if (f > 0 && t.at.v < 0.5 && !earthCity!.inReach(nose) && now - edgeMsgAt > 8000) {
      edgeMsgAt = now;
      msg('街道先做到這裡（大安區、信義區、中山區）');
    }
    return k < 1 || !!t.auto || t.at.v !== 0 || t.at.steer !== was.steer || Math.abs(angDiff(t.at.h, yaw)) > 0.005;
  }
  /** 車子在坡上：離平地多高、車頭往上多少（前後輪的地面） */
  function carSlope(at: { at: Pt; h: number }): [number, number] {
    if (!earthCity) return [0, 0];
    const d: Pt = [Math.sin(at.h) * 1.4, Math.cos(at.h) * 1.4];
    const [f, b] = [earthCity.heightAt([at.at[0] + d[0], at.at[1] + d[1]]), earthCity.heightAt([at.at[0] - d[0], at.at[1] - d[1]])];
    return [(f + b) / 2, Math.atan2(f - b, 2.8)];
  }
  /** 車子的這一格：自己開過來、開走，門，畫在哪裡；回傳要不要重畫 */
  function stepTaxi(dt: number, now: number): boolean {
    const t = taxi;
    lane = [];
    if (!t) return false;
    let rolled = t.at.v * dt;
    if (t.mode === 'come' || (t.mode === 'go' && t.door < 0.05)) {
      t.at.v = autoSpeed(t.path, t.s, t.at.v, dt, t.mode === 'come');
      const s = alongPath(t.at, t.path, t.s, Math.max(t.at.v, 0.15) * dt, dt);
      rolled = s - t.s;
      t.s = s;
      if (s >= t.path.len - 0.02) {
        if (t.mode === 'go') {
          dropTaxi();
          return true;
        }
        t.mode = 'wait';
        t.at.v = 0;
        if (Math.hypot(pos[0] - t.at.at[0], pos[1] - t.at.at[1]) > BOARD_M) msg('車子停好了，走過去上車（地圖上金色的點）', 5000);
      }
    }
    const near = Math.hypot(pos[0] - t.at.at[0], pos[1] - t.at.at[1]) < BOARD_M + 1;
    const open = t.mode === 'wait' ? near : t.mode === 'ride' ? t.out && t.at.v === 0 : t.mode === 'go' && now - t.since < 900;
    if (open && t.door === 0) t.side = doorSide(t);
    const door = Math.max(0, Math.min(1, t.door + (open ? dt : -dt) * 1.7));
    const moving = door !== t.door || t.mode === 'come' || t.mode === 'go' || t.at.v !== 0;
    t.door = door;
    if (t.mode === 'ride' && t.out && door >= 1) getOff();
    // 開走的最後 30 公尺慢慢不見
    if (t.mode === 'go') t.car.fade(Math.min(1, (t.path.len - t.s) / 30));
    const [y, tilt] = carSlope(t.at);
    t.car.pose(t.at.at, t.at.h, t.at.steer, rolled, door * t.side, nightNow, y, tilt);
    if (t.mode === 'ride') showNow(t.at.v);
    if (t.mode !== 'wait') lane = t.mode === 'ride' ? sweep(t.at, t.auto?.path, t.auto?.s) : sweep(t.at, t.path, t.s);
    return moving;
  }
  // ---- 開飛船（2026-12-29）：建造小幫手蓋的、有駕駛座的作品
  /** 走到多近按得到「駕駛」、走多遠它自己飛回去、離它多遠就直接回去（公尺） */
  const SHIP_NEAR_M = 2.6;
  const SHIP_WAIT_M = 40;
  const SHIP_GONE_M = 420;
  const sky: Sky = {
    ground: (p) => Math.max(floorAt(p), city?.seaY ?? -Infinity),
    solids: (p) => {
      const roof = city?.roofAt(p) ?? null;
      const out = (builds?.spansAt(p) ?? []).map((q): [number, number] => [q.lo, q.hi]);
      if (roof !== null) out.push([-Infinity, roof]);
      return out;
    },
    park: (p) => inside(p, outline),
    inside: (p) => !!city && p[0] > city.bounds[0] - 300 && p[0] < city.bounds[2] + 300 && p[1] > city.bounds[1] - 300 && p[1] < city.bounds[3] + 300,
  };
  const shipLow = (): number => ship!.f.z + (builds?.craft(ship!.id)?.c.lo ?? 0);
  /** 現在按著往上、往下 */
  let lifting = 0;
  /** 按鈕（E）現在會做什麼：走到飛船旁邊是「駕駛」，在天上是「降落」，停好了是「下來」 */
  function shipWhat(): { label: string; go: () => void } | null {
    if (flight || cityCover || !builds) return null;
    if (flying()) return ship!.down ? { label: '下來', go: shipOff } : { label: '降落', go: shipLand };
    if (seatMove || airborne() || trailing) return null;
    const k = builds.craftNear(pos, feet(), SHIP_NEAR_M);
    return k && { label: '駕駛', go: () => shipOn(k.id) };
  }
  /** 地上的影子（飛的時候看得出離地多高） */
  const shade = (() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const g = cv.getContext('2d')!;
    const rg = g.createRadialGradient(32, 32, 4, 32, 32, 32);
    rg.addColorStop(0, 'rgba(0,0,0,0.75)');
    rg.addColorStop(0.6, 'rgba(0,0,0,0.45)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, 64, 64);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    m.name = 'ship-shade';
    m.visible = false;
    m.renderOrder = 1;
    scene.add(m);
    return m;
  })();
  let flewBefore = false;
  function shipOn(id: number): void {
    const k = builds?.craft(id);
    if (!k) return;
    if (seat || crouching) standUp();
    // 另一台還停在外面：直接回原來的地方
    if (ship && ship.id !== id) dropShip();
    stopFollow();
    toNorth = null;
    if (trailing) stopTrail();
    vel = [0, 0];
    camBefore = camGoal;
    const cam = flyCam(k.c);
    rideV = camGoal = cam[2];
    cabin = false;
    mag = magGoal = 1;
    applyFov();
    ship = { id, mode: 'ride', f: { ...k.at, v: 0, up: 0, turn: 0 }, from: pos, since: performance.now(), cam, land: false, down: true, park: false, alt: 0, gap: 0, tilt: [0, 0] };
    lifting = 0;
    rideYaw = yaw;
    lookedAt = -Infinity;
    builds!.poseCraft(id, ship.f, [0, 0], true);
    boardDog(id);
    renderer.shadowMap.needsUpdate = true;
    root.classList.add('p3d-riding', 'p3d-aloft');
    showSpeed();
    showNow(0);
    if (!flewBefore) msg(touch ? '往前推就起飛，按住「上升」「下降」調高度；兩指拉近可以坐到座位上看' : '往前推（W）就起飛，空白鍵上升、C 下降；滾輪拉近可以坐到座位上看', 7000);
    flewBefore = true;
    dirty = true;
  }
  function shipLand(): void {
    if (ship!.park || sky.park(ship!.f.at)) return msg('國館裡面不能降落，飛到外面再下來', 4000);
    ship!.land = true;
  }
  /** 這裡站得住的話，腳在多高 */
  const standAt = (p: Pt): number | null => {
    const spans = spansAt(p);
    const z = restLevel(spans, floorAt(p));
    const on = floorSpan(spans, z);
    if (on?.water && on.hi > floorAt(p) - 0.5) return null;
    return canStand(p) || (on && on.hi > floorAt(p) + 0.05) ? z : null;
  };
  /** 停好了下來：站在旁邊的平地；飛船在那裡等你，走遠了自己飛回去 */
  function shipOff(): void {
    const s = ship!;
    const k = builds?.craft(s.id);
    if (!k) return dropShip();
    const p = getOffSpot(s.f, k.c, standAt);
    if (!p) return msg('這裡下不去（屋頂、水上都不行），換一塊平地', 4000);
    leaveShip();
    const z = standAt(p)!;
    [pos, feetY, eyeFloor] = [p, z, z];
    // 就停在原來的地方：放好
    if (Math.hypot(k.home.at[0] - s.f.at[0], k.home.at[1] - s.f.at[1]) < 0.6 && Math.abs(k.home.z - s.f.z) < 0.4 && Math.abs(wrapAngle(k.home.h - s.f.h)) < 0.35) dropShip();
    else {
      s.mode = 'stay';
      s.f = { ...s.f, v: 0, up: 0, turn: 0 };
      builds!.poseCraft(s.id, s.f);
      msg('它在這裡等你；你走遠了，它就自己飛回原來的地方', 5000);
    }
    renderer.shadowMap.needsUpdate = true;
    shade.visible = false;
    dirty = true;
    remember();
  }
  function leaveShip(): void {
    camGoal = camBefore;
    cabin = false;
    lifting = 0;
    root.classList.remove('p3d-riding', 'p3d-aloft');
  }
  /** 飛船馬上回原來的地方（瞬間移動、換星球、搭火箭、離開 3D、作品被拆掉） */
  function dropShip(): void {
    if (!ship) return;
    if (flying()) {
      // 還在天上：站到底下附近的平地（海上、屋頂密密麻麻找不到的話回上去以前站的地方）
      leaveShip();
      [pos, feetY, eyeFloor] = [nearestStand(ship.f.at) ?? ship.from, NaN, NaN];
    }
    builds?.poseCraft(ship.id, null);
    ship = null;
    shade.visible = false;
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
  }
  /** 你在開的這一格：f 往前（往後是煞車、倒退）、s 轉彎，上升下降看按鈕、空白鍵和 C */
  function flyMove(dt: number, f: number, s: number, fast: boolean): boolean {
    const t = ship!;
    const k = builds?.craft(t.id);
    // 作品不見了（被拆掉、收回）
    if (!k) return dropShip(), true;
    const now = performance.now();
    let lift = Math.max(-1, Math.min(1, lifting + (keys.has(' ') ? 1 : 0) - (keys.has('c') ? 1 : 0)));
    if (lift > 0 || f > 0.2) t.land = false;
    if (t.land) lift = -1;
    const max = (fast ? Math.max(FLY_FAST, flyKmh / 3.6) : flyKmh / 3.6);
    const was = t.f.h;
    const q = flyStep(t.f, k.c, { gas: t.land ? 0 : Math.max(-1, Math.min(1, f)), turn: Math.max(-1, Math.min(1, s)), lift }, dt, max, sky);
    t.f = { at: q.at, z: q.z, h: q.h, v: q.v, up: q.up, turn: q.turn };
    Object.assign(t, { down: q.down, park: q.park, alt: q.alt, gap: q.gap });
    if (q.down) t.land = false;
    if (now - edgeMsgAt > 6000) {
      const why = q.hit === 'park' ? '國館上空要飛高一點才能過去，按「上升」' : q.hit === 'edge' ? '汪星的台北市到這裡，前面都是海' : q.park && lift < 0 ? '國館裡面不能降落，飛到外面再下來' : '';
      if (why) {
        edgeMsgAt = now;
        msg(why, 4000);
        t.land = false;
      }
    }
    // 轉彎往裡面歪、加速低頭、往上仰頭（一點點）
    const lean = (v: number, to: number): number => v + (to - v) * (1 - Math.exp(-dt * 3));
    const z = q.down ? 0 : 1;
    t.tilt = [lean(t.tilt[0], z * q.turn * Math.min(1, Math.abs(q.v) / 12) * 0.2), lean(t.tilt[1], z * ((q.up / CLIMB) * 0.07 - (f > 0 && q.v < max * 0.9 ? 0.04 : 0)))];
    builds!.poseCraft(t.id, t.f, t.tilt, true);
    const e = Math.min(1, (now - t.since) / 500);
    const w = e * e * (3 - 2 * e);
    pos = [t.from[0] + (q.at[0] - t.from[0]) * w, t.from[1] + (q.at[1] - t.from[1]) * w];
    feetY = q.z + k.c.lo;
    // 抬頭、低頭看照你自己的，不轉回來
    const back = followHead(q.h, was, Math.abs(q.v) > 0.6 || q.turn !== 0 || now - t.since < 1500, dt);
    if (now - t.since < 1500 && back) pitch += (RIDE_PITCH - pitch) * (1 - Math.exp(-dt * 2.8));
    showNow(q.v);
    showAlt(q.alt);
    drawShade(k.c);
    return true;
  }
  let altShown = -1;
  function showAlt(v: number): void {
    const n = v < 10 ? Math.round(Math.max(0, v)) : Math.round(v / 5) * 5;
    if (n === altShown) return;
    altShown = n;
    $('.p3d-alt strong').textContent = String(n);
  }
  /** 飛船底下地上的影子：越高越淡，離地 80 公尺以上就沒有 */
  function drawShade(c: Craft): void {
    const { f, gap } = ship!;
    const a = Math.max(0, 1 - gap / 80);
    shade.visible = a > 0.02;
    if (!shade.visible) return;
    shade.position.set(f.at[0], f.z + c.lo - gap + 0.12, -f.at[1]);
    shade.rotation.y = -(f.h - (c.turn * Math.PI) / 180);
    const wide = 1 + gap / 60;
    shade.scale.set((c.box[2] - c.box[0]) * 1.15 * wide, 1, (c.box[3] - c.box[1]) * 1.15 * wide);
    (shade.material as THREE.MeshBasicMaterial).opacity = a * 0.55;
  }
  /** 開飛船的鏡頭：在後面看，或坐在駕駛座上看 */
  function shipCamera(): void {
    const t = ship!;
    const k = builds?.craft(t.id);
    if (!k) return;
    if (cabin && builds!.pilotEye(t.id, camera.position)) {
      camera.rotation.set(pitch + t.tilt[1] * Math.cos(yaw - t.f.h), -yaw, 0);
      return;
    }
    const [cp, sp, cy, sy] = [Math.cos(pitch), Math.sin(pitch), Math.cos(yaw), Math.sin(yaw)];
    // 看著船身中間偏上一點
    const mid = craftPoint(k.c, t.f, k.c.c);
    const e = Math.min(1, (performance.now() - t.since) / 500);
    const c: Pt = [pos[0] + (mid[0] - t.f.at[0]) * e, pos[1] + (mid[1] - t.f.at[1]) * e];
    // 直的畫面：看低一點，船在上面一點，右下的速度才不會蓋到
    const base = t.f.z + k.c.lo + (k.c.hi - k.c.lo) * 0.55 + 0.5 - (camera.aspect < 0.8 ? camDist * 0.16 : 0);
    const at = (d: number): [number, number, number] => [c[0] - cp * sy * d, base - sp * d, -c[1] + cp * cy * d];
    const hits = ([x, y, z]: [number, number, number]): boolean => sky.solids([x, -z]).some(([lo, hi]) => lo < y + 0.3 && hi > y - 0.3);
    let d = camDist;
    let q = at(d);
    while (d > t.cam[0] * 0.6 && hits(q)) q = at((d -= 0.5));
    camera.position.set(q[0], Math.max(q[1], sky.ground([q[0], -q[2]]) + 0.4), q[2]);
  }
  /** 停在外面的飛船這一格：你走遠了就自己飛回去；回傳要不要重畫 */
  function stepShip(dt: number): boolean {
    const t = ship;
    if (!t || t.mode === 'ride' || !builds) return false;
    const k = builds.craft(t.id);
    if (!k) return dropShip(), true;
    const away = Math.hypot(pos[0] - t.f.at[0], pos[1] - t.f.at[1]);
    if (t.mode === 'stay') {
      if (away < SHIP_WAIT_M + k.c.r) return false;
      t.mode = 'home';
      builds.poseCraft(t.id, t.f, [0, 0], true);
      renderer.shadowMap.needsUpdate = true;
    }
    const youHome = Math.hypot(pos[0] - k.home.at[0], pos[1] - k.home.at[1]);
    if (away > SHIP_GONE_M && youHome > SHIP_GONE_M) return dropShip(), true;
    // 你站在它要停的地方：先在上面等
    if (youHome < k.c.r + 1.5 && t.f.z - k.home.z < 7 && Math.hypot(t.f.at[0] - k.home.at[0], t.f.at[1] - k.home.at[1]) < 0.6) return false;
    const next = homeStep(t.f, k.home, k.c, dt, (p) => Math.max(sky.ground(p), city?.roofAt(p) ?? -Infinity));
    if (!next) return dropShip(), true;
    t.f = next;
    builds.poseCraft(t.id, next, [0, 0], true);
    return away < 1000;
  }
  /** 車子接下來會開過的地方（沒有車、停著是空的）；你、小幫手快被撞到就往旁邊退開一點（2026-12-24 使用者說的） */
  let lane: Pose[] = [];
  const meAside = new Aside();
  const himAside = new Aside();
  /** 你的這一格：was、feetWas 是走這一格以前站的地方。車子正要過去就先等一下，不會走進去；站在車子前面就退開 */
  function stepAside(was: Pt, feetWas: number, dt: number): boolean {
    // 在車上、坐著、爬 101、站在高的地方（作品上）：不用退
    if (!taxi || riding() || seat || seatMove || hold || flight || feet() - floorAt(pos) > 1.2) return meAside.stop(), false;
    if (lane.length && pos !== was && !airborne()) {
      const g = laneGap(lane, pos);
      if (g < DODGE_M - 0.1 && g < laneGap(lane, was)) {
        [pos, feetY] = [was, feetWas];
        vel = [0, 0];
      }
    }
    const z = feet();
    const ok = (q: Pt): boolean => standOk(q) && Math.abs(standFloor(q) - z) < 0.5 && !markBlocks(pos, q) && !buildBlocks(pos, q);
    const to = meAside.step(pos, dt, lane, taxi.at.v, offRoad, ok);
    if (!to) return false;
    feetY = standFloor(to);
    pos = to;
    return true;
  }
  /** 地圖上自動開的路線：還沒走的那一段橘色的線，最後一個圓點 */
  function drawRoute(g: CanvasRenderingContext2D, c: Pt, mpp: number, S: number, dpr: number): void {
    const a = taxi?.auto;
    if (!a || world !== 'earth') return;
    const at = (p: Pt): Pt => [S / 2 + (p[0] - c[0]) / mpp, S / 2 - (p[1] - c[1]) / mpp];
    const { pts } = a.path;
    g.beginPath();
    g.moveTo(...at(taxi!.at.at));
    for (let i = Math.ceil(a.s); i < pts.length; i += 3) g.lineTo(...at(pts[i]));
    const end = at(pts[pts.length - 1]);
    g.lineTo(...end);
    g.lineJoin = g.lineCap = 'round';
    g.lineWidth = 6.5 * dpr;
    g.strokeStyle = '#ffffff';
    g.stroke();
    g.lineWidth = 3.5 * dpr;
    g.strokeStyle = '#ea611d';
    g.stroke();
    g.beginPath();
    g.arc(...end, 6 * dpr, 0, Math.PI * 2);
    g.fillStyle = '#ea611d';
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2.5 * dpr;
    g.fill();
    g.stroke();
  }
  /** 地圖上的車：金色的小圓點（你在車上就不用畫） */
  function drawTaxiSpot(g: CanvasRenderingContext2D, c: Pt, mpp: number, S: number, dpr: number): void {
    if (!taxi || world !== 'earth' || riding()) return;
    const [x, y] = [S / 2 + (taxi.at.at[0] - c[0]) / mpp, S / 2 - (taxi.at.at[1] - c[1]) / mpp];
    g.beginPath();
    g.arc(x, y, 4.5 * dpr, 0, Math.PI * 2);
    g.fillStyle = '#d8b165';
    g.strokeStyle = '#15171c';
    g.lineWidth = 1.5 * dpr;
    g.fill();
    g.stroke();
  }

  // ---- 爬 101（2026-12-22）
  const angDiff = (a: number, b: number): number => ((((a - b + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
  /** 越高霧越遠、看得越遠（跟搭火箭一樣；下來了換回原本的） */
  let fogZ = 0;
  function altFog(z: number): void {
    if (Math.abs(z - fogZ) < 2 && !(z === 0 && fogZ !== 0)) return;
    fogZ = z;
    fog.near = fogBase[0] + z * 1.5;
    fog.far = fogBase[1] + z * 4;
    camera.far = (world === 'woof' ? 2500 : 1500) + z * 3;
    camera.updateProjectionMatrix();
  }
  /** 走上山（象山、拇指山）也看得遠一點；平地、國館照舊 */
  function hillFog(): void {
    if (world !== 'earth' || hold || flight || !earthCity) return;
    const z = Math.max(0, floorAt(pos) - 6);
    altFog(z < 2 ? 0 : z);
  }
  /** 人照 hold 站好：位置、腳的高度；貼在牆上的話面向牆（轉角那裡慢慢轉，看的方向跟著轉一樣多） */
  function placeHold(dt: number): void {
    if (!hold) return;
    const pl = holdAt(hold);
    pos = pl.at;
    feetY = pl.z;
    if (pl.face !== null) {
      if (!Number.isFinite(holdFace)) holdFace = pl.face;
      const d = angDiff(pl.face, holdFace);
      const turnBy = dt > 0 ? d * Math.min(1, dt * 8) : d;
      holdFace += turnBy;
      yaw += turnBy;
    } else holdFace = NaN;
    altFog(pl.z);
    root.classList.toggle('p3d-climbing', hold.on !== 'ledge');
  }
  /** 下來了（到地面、瞬間移動、換星球、搭火箭） */
  function dropHold(): void {
    if (!hold) return;
    hold = null;
    holdFace = NaN;
    root.classList.remove('p3d-climbing');
    altFog(0);
  }
  /** 開始爬：面向牆，不蹲、不跟著小法、不跟著手機轉 */
  function startClimb(h: Hold): void {
    if (seat) standUp();
    crouching = false;
    syncCrouch();
    stopFollow();
    toNorth = null;
    if (trailing) stopTrail();
    vel = [0, 0];
    hold = h;
    holdFace = NaN;
    const pl = holdAt(h);
    if (pl.face !== null) yaw = holdFace = pl.face;
    placeHold(0);
    dirty = true;
  }
  /** 按「爬」（E）會做什麼：牆上是放手、滑下去是抓住，地上、平台上靠著 101 的牆是爬、在平台外緣是往下爬；不能爬是 null */
  function climbWhat(): { label: string; go: () => void } | null {
    if (world !== 'earth' || flight || !earthCity) return null;
    const h = hold;
    if (h?.on === 'fall') return null;
    if (h && h.on !== 'ledge')
      return h.on === 'wall' ? { label: '放手', go: () => (hold = { ...h, on: 'slide' }) } : { label: '抓住', go: () => (hold = { ...h, on: 'wall' }) };
    if (seat || airborne() || riding()) return null;
    const g = grab(pos, h ? holdAt(h).z : feet(), h?.on === 'ledge' ? h.i : null);
    return g ? { label: g.dir === 'up' ? '爬' : '往下爬', go: () => startClimb(g.hold) } : null;
  }
  function climbPress(): void {
    const a = climbWhat();
    if (!a) return;
    a.go();
    dirty = true;
  }
  /**
   * 在 101 上的這一格：f 往上下（牆上）／往前後（平台上）、s 往左右，fast 快一點。
   * 牆上往左右是照畫面的左右沿著牆走（看著牆的時候往右就是往右）；平台上跟平常一樣走，不會走出外緣、不會穿過牆
   */
  function climbMove(dt: number, f: number, s: number, fast: boolean): boolean {
    const h = hold!;
    if (h.on === 'fall') {
      const r = fallStep(h, dt);
      hold = r.fall;
      placeHold(0);
      vel = [0, 0];
      if (!r.done) return true;
      // 落地：站在平台上，或站在街上；膝蓋彎一下
      const { at, z } = holdAt(r.fall);
      if (h.land >= 0) {
        hold = { on: 'ledge', i: h.land, p: toLocal(at) };
        placeHold(0);
      } else {
        dropHold();
        pos = at;
        feetY = NaN;
      }
      eyeFloor = z;
      jumper.thud();
      msg(`${h.land >= 0 ? `落在${LEDGES[h.land].name}` : '落地'}！掉了 ${Math.round(r.done.drop)} 公尺、${r.done.s.toFixed(1)} 秒，落地時速 ${Math.round(r.done.kmh)} 公里`, 6000);
      dirty = true;
      return true;
    }
    if (h.on === 'ledge') {
      const l = Math.hypot(f, s);
      if (l < 0.05) {
        vel = [0, 0];
        return false;
      }
      const v = (Math.min(1, l) / l) * (crouching ? CRAWL : WALK * (fast ? FAST : 1));
      const [fx, fy] = [Math.sin(yaw), Math.cos(yaw)];
      vel = [(fx * f + fy * s) * v, (fy * f - fx * s) * v];
      hold = walkLedge(h, [vel[0] * dt, vel[1] * dt]);
      placeHold(dt);
      return true;
    }
    let side = 0;
    if (Math.abs(s) >= 0.05) {
      const { t } = tangent(h.th, h.z);
      const dot = Math.cos(yaw) * t[0] - Math.sin(yaw) * t[1];
      side = s * (Math.abs(dot) < 0.3 ? 1 : Math.sign(dot));
    }
    const up = Math.abs(f) >= 0.05 ? f : 0;
    if (h.on === 'wall' && !up && !side) return false;
    const before = holdAt(h);
    const r = climbStep(h, up, side, dt, fast);
    if (!r.hold) {
      // 下到地面：站在牆外面（站不住就站旁邊）
      dropHold();
      const g = r.ground!;
      pos = canStand(g) ? g : (nearestStand(g) ?? g);
      feetY = NaN;
      dirty = true;
      return true;
    }
    hold = r.hold;
    placeHold(dt);
    const after = holdAt(hold);
    climbed += Math.abs(after.z - before.z) + Math.hypot(after.at[0] - before.at[0], after.at[1] - before.at[1]);
    if (r.landed !== undefined) {
      const l = LEDGES[r.landed];
      msg(l.inner ? `站上${l.name}（${Math.round(l.z)} 公尺）` : `爬到${l.name}了！${Math.round(l.z)} 公尺`, 4000);
      if (!l.inner) o.onTop101?.();
    }
    return true;
  }

  // ---- 點一下：標記模式下點地面放、點標記改
  const ray = new THREE.Raycaster();
  /** 不是在標記：點銅像叫出、收回火箭，點停著的火箭問要不要飛到另一邊 */
  function tapScene(cx: number, cy: number): void {
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), camera);
    const targets: THREE.Object3D[] = [statue];
    if (rk.group.visible) targets.push(rk.group);
    if (dogRoot.visible) targets.push(dogRoot);
    const any = ray.intersectObjects(targets, true).find((h) => !(h.object instanceof THREE.LineSegments));
    const hit = any && any.distance <= 80 ? any : undefined;
    // 椅子、映池邊（比銅像、火箭、小法近的才算）：問要不要坐
    const cb = curBuilds();
    const work = cb?.group.visible ? cb.pick(ray, pos) : null;
    const bd = curBuilder();
    const him = bd?.pick(ray) ?? null;
    // 地球：點到市政問題（頭上的圖示、遮陽傘、施工圍籬）打開卡片；前面擋著提案的點提案
    const issue = world === 'earth' && civic?.group.visible ? civic.pick(ray) : null;
    // 雷達上的點：點到招牌打開卡片
    const shop = world === 'earth' && spots?.group.visible ? spots.pick(ray) : null;
    if (shop && shop.distance < Math.min(issue?.distance ?? Infinity, hit?.distance ?? Infinity, work?.distance ?? Infinity, him ?? Infinity)) return shop.open();
    if (issue && (issue.top || issue.distance < Math.min(250, hit?.distance ?? Infinity, work?.distance ?? Infinity))) return issue.open();
    if (bd && him !== null && him < Math.min(80, hit?.distance ?? Infinity, work?.distance ?? Infinity)) return bd.open();
    if (tapSeat(ray, Math.min(hit?.distance ?? Infinity, work?.distance ?? Infinity))) return;
    // 汪星的作品：坐得下的問要不要坐，其他的地方寫作品叫什麼、為什麼蓋
    if (work && work.distance < Math.min(80, hit?.distance ?? Infinity)) {
      const s = work.seat;
      // 點到生物：開心一下
      if (work.alive) cb?.pet(work.build.id);
      // 管理者、請他蓋的人：打開面板（請他改、拆掉、公開）；市政提案大家都打開（評分、換著看）
      if (!s && bd?.owns(work.build)) return bd.open(work.build);
      if (!s) return msg(`${work.build.name}${work.build.public ? '' : '（還沒公開）'}${work.build.note ? `：${work.build.note}` : ''}`, 8000);
      if (Math.hypot(s.at[0] - pos[0], s.at[1] - pos[1]) > SEAT_REACH) return msg('走近一點再點，就可以坐下', 2500);
      if (window.confirm('要坐在這裡嗎？')) sitAt(s.at, s.yaw, s.seat, s.front, s.floor);
      return;
    }
    if (!hit) return;
    let g: THREE.Object3D | null = hit.object;
    while (g && g !== statue && g !== rk.group && g !== dogRoot) g = g.parent;
    if (g === dogRoot) return petTheDog();
    if (g === statue) {
      const now = rocketNow();
      if (now.world !== world) return msg(`火箭現在在${now.world === 'woof' ? '汪星' : '地球'}`);
      if (summonRocket(world)) msg('發射口打開了，火箭升上來');
      else if (stowRocket(world)) msg('火箭收回發射口');
      dirty = true;
    } else if (g === rk.group && rocketNow().phase === 'parked' && window.confirm(world === 'earth' ? '是否要到汪星球？' : '是否要回地球？')) startFlight();
  }

  // ---- 搭火箭：鏡頭在火箭裡、從圓窗看出去——點火、往上飛（公園越來越小、穿過雲）、太空（回頭看著出發的那一顆變小、轉向另一顆越來越大）、
  // 降到另一邊的中山公園（穿過雲、看著公園越來越近），快到的時候走出火箭、站在石階前面看火箭降進井裡；整趟不能走、不能點
  type World = 'earth' | 'woof';
  interface Flight {
    t0: number;
    to: World;
    space: SpaceTrip;
    clouds: THREE.Group;
    departed: boolean;
    switched: boolean;
  }
  let flight: Flight | null = null;
  const F_BOARD = 700;
  const F_UP = 6000;
  const F_SPACE = 8000;
  const F_DOWN = 6000;
  const F_TOP = 1500;
  const flightCam = new THREE.PerspectiveCamera(55, 1, 0.5, 9000);
  const SKY = new THREE.Color(0xbcd6ea);
  const DARK = new THREE.Color(0x0b1a33);
  const fog = scene.fog as THREE.Fog;
  /** 霧從多遠開始、多遠看不見：汪星的地平線很近、低的東西自己會沉下去，霧推遠一點（高樓遠遠的才看得到） */
  let fogBase: [number, number] = [140, 700];
  const attrib = $<HTMLElement>('.p3d-attrib');
  /** 上次走到國館外面（或瞬間移動到汪星國館外面）：等街道載入了才知道站不站得住，還沒動（pos 還是 pendingFrom）就移過去 */
  let pendingSpot = lastSpot && !inside(en(lastSpot.at), outline) ? lastSpot : null;
  let pendingFrom = startPos;
  let cityLoading = false;
  /** 汪星的街道載入中、畫面暗著 */
  let cityCover = false;
  /** 作品還沒讀到：暗著的畫面最多等到什麼時候 */
  const BUILDS_WAIT_MS = 3000;
  let buildsWaitTo = 0;
  /** 作品照你在哪做出來（街道後面畫）；有變就重畫影子 */
  const updateBuilds = (): boolean => {
    const cb = curBuilds();
    if (!cb?.group.visible || !cb.update(pos, nightNow)) return false;
    renderer.shadowMap.needsUpdate = true;
    return true;
  };
  const uncoverCity = (): void => {
    if (!cityCover) return;
    cityCover = false;
    msg('');
    fadeIn = performance.now();
    dirty = true;
  };
  /** 畫面暗著等汪星的街道（v1.825 整顆汪星：要等身邊那幾塊載入）：載入了就站過去（站不住的站旁邊）、身邊的先蓋好再淡入 */
  const coverCity = (): void => {
    cityCover = true;
    cover('black', 1);
    msg('汪星的街道載入中…', 0);
  };
  function checkCity(): void {
    if (!cityCover || !city || world !== 'woof') return;
    const target = pendingSpot && pos === pendingFrom ? en(pendingSpot.at) : pos;
    city.load(target);
    if (!city.ready(target, 300) || performance.now() < buildsWaitTo) return;
    if (pendingSpot && pos === pendingFrom) {
      const q = nearestStand(target);
      if (q) [pos, yaw, pitch] = [q, pendingSpot.yaw, pendingSpot.pitch];
      pendingFrom = pos;
    }
    pendingSpot = null;
    eyeFloor = NaN;
    city.prebuild(pos, 350, 150);
    uncoverCity();
  }
  /** 汪星上瞬間移動到 p（3D 的大地圖點的）：那裡還沒載入的話畫面先暗著，載入了再站過去 */
  function arriveAt(p: Pt): void {
    if (!city) return;
    dropShip();
    pendingSpot = { at: ll(p[0], p[1]), yaw, pitch };
    pos = p;
    pendingFrom = pos;
    eyeFloor = NaN;
    bigMap.hidden = true;
    coverCity();
    checkCity();
    dirty = true;
    remember();
  }

  // ---- 汪星的小地圖（v1.818 使用者說 3D 裡可以打開小地圖；北朝上、箭頭跟著轉，點了放大看整個 2 公里，不標小法，都是使用者選的）
  const LS_MAP = 'dr.p3dMap';
  /** 小地圖畫你身邊多遠（半徑，公尺） */
  const MINI_M = 150;
  const mapBtn = $<HTMLButtonElement>('.p3d-map-toggle');
  const miniMap = $<HTMLCanvasElement>('.p3d-minimap');
  const bigMap = $<HTMLElement>('.p3d-bigmap');
  const bigCv = bigMap.querySelector('canvas')!;
  const places = bigMap.querySelector<HTMLElement>('.p3d-places')!;
  let mapOn = ((): boolean => {
    try {
      return localStorage.getItem(LS_MAP) === '1';
    } catch {
      return false;
    }
  })();
  let miniAt = '';
  let miniDrawnAt = 0;
  /** 你：白邊的藍色箭頭，尖端朝你面向的方向（北朝上的地圖，順時針轉 yaw） */
  const drawYouArrow = (g: CanvasRenderingContext2D, x: number, y: number, s: number): void => {
    g.save();
    g.translate(x, y);
    g.rotate(yaw);
    g.beginPath();
    g.moveTo(0, -1.25 * s);
    g.lineTo(0.85 * s, 0.9 * s);
    g.lineTo(0, 0.45 * s);
    g.lineTo(-0.85 * s, 0.9 * s);
    g.closePath();
    g.lineJoin = 'round';
    g.lineWidth = 0.45 * s;
    g.strokeStyle = '#ffffff';
    g.stroke();
    g.fillStyle = '#1a73e8';
    g.fill();
    g.restore();
  };
  // 地圖上不標作品（2026-12-21 使用者說「3D地圖 不需要標記產生的東西」；原本是橘色小點、大地圖寫名字）
  /** 地圖上標建造小幫手：黃色小點（帽子的顏色）；round：圓的小地圖，太遠的貼在邊上指方向 */
  function drawBuilderSpot(g: CanvasRenderingContext2D, c: Pt, mpp: number, S: number, dpr: number, round: boolean): void {
    const at = curBuilder()?.spot();
    if (!at) return;
    let [x, y] = [(at[0] - c[0]) / mpp, -(at[1] - c[1]) / mpp];
    const edge = S / 2 - 7 * dpr;
    const d = Math.hypot(x, y);
    if (round && d > edge) [x, y] = [(x / d) * edge, (y / d) * edge];
    g.beginPath();
    g.arc(S / 2 + x, S / 2 + y, 4 * dpr, 0, Math.PI * 2);
    g.fillStyle = '#f7c948';
    g.strokeStyle = '#15171c';
    g.lineWidth = 1.5 * dpr;
    g.fill();
    g.stroke();
  }
  /** 小地圖、大地圖照你現在站的地方、面向重畫（走路時一秒最多十次；force：馬上畫） */
  /** 這一邊的地圖：汪星的街道、地球的國館外面（2026-12-21 使用者說「3D也提供小地圖 也提供瞬間移動的功能」）；還沒載入是 null */
  const mapOf = (): { drawMap(g: CanvasRenderingContext2D, c: Pt, mpp: number, w: number, h: number): void } | null => (world === 'woof' ? city : earthCity);
  /**
   * 地圖上的市政問題：類型顏色的圓圈＋圖示（位置照 issue-marks.ts）。小地圖上範圍外的貼在圓的邊上、往外一個小箭頭、寫多遠
   * （2026-12-22 使用者說小地圖要標市政問題：從國館進來遮陽傘在 500 公尺外，原本小地圖看不到）
   */
  /** 小地圖上每一則市政問題畫在哪（CSS 像素） */
  const ringMarks = (c: Pt, css: number): Array<IssueMark<CivicSpot>> => ringIssues(civic?.spots() ?? [], c, (2 * MINI_M) / css, css);
  /** 大地圖上每一則畫在哪、名稱寫在圖示下面（只寫還沒結案的，寫在一起會疊住的不寫） */
  function bigIssues(css: number): Array<{ spot: CivicSpot; x: number; y: number; tag: { text: string; x: number; y: number; w: number } | null }> {
    const tags: Box[] = [];
    return (civic?.spots() ?? [])
      .map((spot) => ({ spot, x: css / 2 + (spot.at[0] - bigView.c[0]) / bigView.mpp, y: css / 2 - (spot.at[1] - bigView.c[1]) / bigView.mpp }))
      .filter(({ x, y }) => x > -60 && y > -40 && x < css + 60 && y < css + 20)
      .map(({ spot, x, y }) => {
        const text = issueName(spot.title);
        const w = [...text].reduce((n, ch) => n + (ch.charCodeAt(0) < 256 ? 7 : 12), 12);
        const tag = { text, x, y: y + BIG_ICON / 2 + 13, w };
        const b: Box = [x - w / 2, tag.y - 9, x + w / 2, tag.y + 9];
        const ok = !spot.closed && !tags.some((k) => b[0] < k[2] && b[2] > k[0] && b[1] < k[3] && b[3] > k[1]);
        if (ok) tags.push(b);
        return { spot, x, y, tag: ok ? tag : null };
      });
  }
  /** 白底黑框的小牌子（距離、名稱） */
  function drawTag(g: CanvasRenderingContext2D, t: { text: string; x: number; y: number; w: number }, h: number, px: number): void {
    g.beginPath();
    g.roundRect(t.x - t.w / 2, t.y - h / 2, t.w, h, h / 2);
    g.fillStyle = '#ffffff';
    g.fill();
    g.lineWidth = 1.2;
    g.strokeStyle = '#15171c';
    g.stroke();
    g.font = `800 ${px}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#15171c';
    g.fillText(t.text, t.x, t.y + 0.5);
  }
  /**
   * 市政問題的圖示：淡淡的光圈、黑框、類型的顏色和圖示（2026-12-29 使用者說「有看到了 但有點不清楚」，放大加光圈、距離寫在牌子上）；
   * 小地圖上範圍外的貼在邊上、往外一個小箭頭。結案的是小灰點
   */
  function drawIssueSpots(g: CanvasRenderingContext2D, marks: ReadonlyArray<{ spot: CivicSpot; x: number; y: number; out?: Pt | null; tag: { text: string; x: number; y: number; w: number } | null }>, size: number, dpr: number): void {
    if (world !== 'earth') return;
    const dot = (x: number, y: number, r: number, fill: string): void => {
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fillStyle = fill;
      g.fill();
    };
    g.save();
    g.scale(dpr, dpr);
    for (const { spot, x, y, out, tag } of marks) {
      if (spot.closed) {
        dot(x, y, 4.2, '#ffffff');
        dot(x, y, 3, spot.color);
        continue;
      }
      const r = size / 2;
      g.globalAlpha = 0.3;
      dot(x, y, r + 5, spot.color);
      g.globalAlpha = 1;
      if (out) {
        const [ux, uy] = out;
        const p = (d: number, side: number): Pt => [x + ux * d - uy * side, y + uy * d + ux * side];
        g.beginPath();
        g.moveTo(...p(r + 7.5, 0));
        g.lineTo(...p(r - 1, 6));
        g.lineTo(...p(r - 1, -6));
        g.closePath();
        g.fillStyle = '#15171c';
        g.fill();
      }
      dot(x, y, r + 1, '#15171c');
      if (spot.icon) g.drawImage(spot.icon, x - r, y - r, size, size);
      else {
        dot(x, y, r - 0.5, '#ffffff');
        dot(x, y, r - 2.5, spot.color);
      }
    }
    // 牌子最後畫：不被別的圖示蓋住
    for (const { tag } of marks) if (tag) drawTag(g, tag, size === BIG_ICON ? 18 : TAG_H, size === BIG_ICON ? 12 : 10.5);
    g.restore();
  }
  /** 大地圖上畫出來的點（CSS 像素）：點得到 */
  let spotHits: Array<{ x: number; y: number; r: number; spot: RadarSpot }> = [];
  /**
   * 地圖上標雷達上的點：小地圖畫圓圈裡的小圖示；大地圖拉遠是小圓點、拉近是圖示、再拉近寫名字（不疊在一起）。休息中的淡一點，跟雷達一樣
   */
  function drawSpots(g: CanvasRenderingContext2D, c: Pt, mpp: number, S: number, dpr: number, ring = false): void {
    if (!ring) spotHits = [];
    if (world !== 'earth' || !spots) return;
    const css = mpp * dpr;
    const size = (ring ? 13 : css > 5 ? 6 : css > 2.2 ? 13 : 18) * dpr;
    const shown: Array<{ m: SpotMark; x: number; y: number }> = [];
    for (const m of spots.marks()) {
      const [x, y] = [S / 2 + (m.at[0] - c[0]) / mpp, S / 2 - (m.at[1] - c[1]) / mpp];
      if (ring ? Math.hypot(x - S / 2, y - S / 2) > S / 2 - 8 * dpr : x < -size || y < -size || x > S + size || y > S + size) continue;
      shown.push({ m, x, y });
    }
    // 開著的畫在上面
    shown.sort((a, b) => Number(b.m.pale) - Number(a.m.pale));
    g.save();
    for (const { m, x, y } of shown) {
      g.globalAlpha = m.pale ? 0.5 : 1;
      if (size > 8 * dpr) g.drawImage(m.icon, x - size / 2, y - size / 2, size, size);
      else {
        g.beginPath();
        g.arc(x, y, size / 2, 0, Math.PI * 2);
        g.fillStyle = m.color;
        g.fill();
      }
      if (!ring) spotHits.push({ x: x / dpr, y: y / dpr, r: Math.max(9, size / dpr / 2 + 3), spot: m.spot });
    }
    g.globalAlpha = 1;
    if (!ring && css < 1) {
      g.font = `700 ${11 * dpr}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      const busy: Box[] = shown.map(({ x, y }) => [x - size / 2, y - size / 2, x + size / 2, y + size / 2]);
      for (const { m, x, y } of [...shown].reverse()) {
        const text = clip(m.spot.ev.title, 9);
        const w = g.measureText(text).width / 2 + 2 * dpr;
        const ty = y + size / 2 + 8 * dpr;
        const b: Box = [x - w, ty - 6 * dpr, x + w, ty + 6 * dpr];
        if (busy.some((k) => b[0] < k[2] && b[2] > k[0] && b[1] < k[3] && b[3] > k[1])) continue;
        busy.push(b);
        g.lineWidth = 3 * dpr;
        g.strokeStyle = 'rgba(255,255,255,0.92)';
        g.strokeText(text, x, ty);
        g.fillStyle = m.pale ? '#7c766b' : '#2b2722';
        g.fillText(text, x, ty);
      }
    }
    g.restore();
  }
  /** 點到大地圖上雷達的點：瞬間移動到店門口、開車開到店前面 */
  function spotAt(x: number, y: number): EarthPlace | null {
    let best: { d: number; spot: RadarSpot } | null = null;
    for (const h of spotHits) {
      const d = Math.hypot(h.x - x, h.y - y);
      if (d <= h.r && (!best || d <= best.d)) best = { d, spot: h.spot };
    }
    if (!best || !spots) return null;
    const { go, stand, face } = spots.way(best.spot);
    return { name: best.spot.ev.title, at: best.spot.home, go, stand, face, kind: 'shop', rank: 3 };
  }
  /** 小地圖的底圖（地球）：哪一份地圖、中間在哪裡 */
  const miniBase = { cv: document.createElement('canvas'), c: [0, 0] as Pt, of: null as unknown };
  function drawMaps(force = false): void {
    const mp = mapOf();
    const show = !!mp && mapOn;
    mapBtn.setAttribute('aria-pressed', String(mapOn));
    miniMap.hidden = !show;
    if (!mp) return;
    const key = `${pos[0].toFixed(1)},${pos[1].toFixed(1)},${yaw.toFixed(2)},${taxi && !riding() ? taxi.s.toFixed(0) : ''}`;
    const now = performance.now();
    if (!force && (key === miniAt || now - miniDrawnAt < 100)) return;
    miniAt = key;
    miniDrawnAt = now;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (show) {
      const css = miniMap.clientWidth || 132;
      const S = Math.round(css * dpr);
      if (miniMap.width !== S) [miniMap.width, miniMap.height] = [S, S];
      const g = miniMap.getContext('2d')!;
      const mpp = (2 * MINI_M) / S;
      if (world === 'earth') {
        // 地球的底圖不會變：畫大一點留著，移動的時候整張挪（每 0.1 秒重畫幾百條路、房子，手機開車會頓），快到邊了才重畫
        const B = Math.round(S * 1.6);
        const far = ((B - S) / 2 - 1) * mpp;
        if (miniBase.of !== mp || miniBase.cv.width !== B || Math.max(Math.abs(pos[0] - miniBase.c[0]), Math.abs(pos[1] - miniBase.c[1])) > far) {
          Object.assign(miniBase, { of: mp, c: [pos[0], pos[1]] });
          miniBase.cv.width = miniBase.cv.height = B;
          mp.drawMap(miniBase.cv.getContext('2d')!, miniBase.c, mpp, B, B);
        }
        g.drawImage(miniBase.cv, (S - B) / 2 + (miniBase.c[0] - pos[0]) / mpp, (S - B) / 2 - (miniBase.c[1] - pos[1]) / mpp);
      } else mp.drawMap(g, pos, mpp, S, S);
      if (world === 'woof') drawBuilderSpot(g, pos, (2 * MINI_M) / S, S, dpr, true);
      drawRoute(g, pos, (2 * MINI_M) / S, S, dpr);
      drawSpots(g, pos, (2 * MINI_M) / S, S, dpr, true);
      const issues = world === 'earth' ? ringMarks(pos, css) : [];
      if (world === 'earth') drawPlaceMarks(g, layoutMap(pos, (2 * MINI_M) / css, css, css, true, [[css / 2 - 9, css / 2 - 9, css / 2 + 9, css / 2 + 9], ...ringBoxes(issues, ringIcon(css))]).places, dpr);
      drawIssueSpots(g, issues, ringIcon(css), dpr);
      drawTaxiSpot(g, pos, (2 * MINI_M) / S, S, dpr);
      drawYouArrow(g, S / 2, S / 2, 7 * dpr);
    }
    if (!bigMap.hidden) drawBig();
  }
  /**
   * 大地圖（v1.825 整顆汪星）：可以拖、縮放（滾輪、兩指），中間 bigView.c、每個 CSS 像素 bigView.mpp 公尺；點一個點瞬間移動。
   * 打開時以你為中間、看得到 2 公里左右
   */
  const bigView = { c: [0, 0] as Pt, mpp: 6 };
  let bigCss = 0;
  /** 大地圖上排好的地標（點得到） */
  let bigMarks: PlaceMark[] = [];
  /** 大地圖多大（CSS 像素）：選目的地的時候旁邊（直的畫面是下面）要放「常去的地方」 */
  const bigSize = (): number => {
    const [w, h] = [root.clientWidth, root.clientHeight];
    return Math.round(!riding() ? Math.min(640, w * 0.92, h * 0.78) : w > h ? Math.min(640, w * 0.92 - (h < 460 ? 330 : 180), h * 0.78) : Math.min(640, w * 0.92, h * 0.58));
  };
  /**
   * 地球大地圖的底圖（上萬條路、幾萬棟房子，每一格重畫會頓）：畫大一圈留著，拖曳的時候整張挪；
   * 縮放中先把留著的那張放大縮小，停下來 0.15 秒再畫清楚的
   */
  const bigBase = { cv: document.createElement('canvas'), c: [0, 0] as Pt, mpp: 0, of: null as unknown };
  let bigSharp = 0;
  function drawBigBase(g: CanvasRenderingContext2D, mp: NonNullable<ReturnType<typeof mapOf>>, mpp: number, S: number): void {
    const B = Math.round(S * 1.4);
    const { cv, c } = bigBase;
    const k = bigBase.mpp / mpp;
    const half = (cv.width / 2) * bigBase.mpp - (S / 2) * mpp;
    const covers = Math.abs(bigView.c[0] - c[0]) <= half && Math.abs(bigView.c[1] - c[1]) <= half;
    const same = Math.abs(k - 1) < 1e-6;
    const paint = (): void => {
      Object.assign(bigBase, { of: mp, c: [...bigView.c], mpp });
      if (cv.width !== B) cv.width = cv.height = B;
      mp.drawMap(cv.getContext('2d')!, bigBase.c, mpp, B, B);
    };
    clearTimeout(bigSharp);
    if (bigBase.of !== mp || !cv.width || (same && !covers)) paint();
    else if (!same)
      bigSharp = window.setTimeout(() => {
        bigBase.of = null;
        if (!bigMap.hidden) drawBig();
      }, 150);
    const q = bigBase.mpp / mpp;
    const W = cv.width * q;
    g.fillStyle = '#eeebe4';
    g.fillRect(0, 0, S, S);
    g.drawImage(cv, S / 2 - W / 2 + (bigBase.c[0] - bigView.c[0]) / mpp, S / 2 - W / 2 - (bigBase.c[1] - bigView.c[1]) / mpp, W, W);
  }
  function drawBig(): void {
    const mp = mapOf();
    if (!mp) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const css = bigSize();
    const S = Math.round(css * dpr);
    if (bigCv.width !== S) {
      [bigCv.width, bigCv.height] = [S, S];
      bigCv.style.width = bigCv.style.height = `${css}px`;
    }
    bigCss = css;
    const mpp = bigView.mpp / dpr;
    const g = bigCv.getContext('2d')!;
    if (world === 'earth') drawBigBase(g, mp, mpp, S);
    else mp.drawMap(g, bigView.c, mpp, S, S);
    if (world === 'woof') drawBuilderSpot(g, bigView.c, mpp, S, dpr, false);
    const issues = world === 'earth' ? bigIssues(css) : [];
    if (world === 'earth') {
      // 地標、路名避開市政問題的圖示和名稱
      const busy = issues.flatMap(({ x, y, tag }): Box[] => {
        const h = BIG_ICON / 2 + 1;
        return [[x - h, y - h, x + h, y + h], ...(tag ? [[tag.x - tag.w / 2, tag.y - 9, tag.x + tag.w / 2, tag.y + 9] as Box] : [])];
      });
      const lay = layoutMap(bigView.c, bigView.mpp, css, css, false, busy);
      drawRoadMarks(g, lay.roads, dpr);
      drawRoute(g, bigView.c, mpp, S, dpr);
      drawSpots(g, bigView.c, mpp, S, dpr);
      drawPlaceMarks(g, (bigMarks = lay.places), dpr);
    }
    drawIssueSpots(g, issues, BIG_ICON, dpr);
    drawTaxiSpot(g, bigView.c, mpp, S, dpr);
    drawYouArrow(g, S / 2 + (pos[0] - bigView.c[0]) / mpp, S / 2 - (pos[1] - bigView.c[1]) / mpp, 8 * dpr);
  }
  /** 大地圖上一點（CSS 像素，相對畫布左上）→ 汪星上的公尺座標 */
  const bigAt = (x: number, y: number): Pt => [bigView.c[0] + (x - bigCss / 2) * bigView.mpp, bigView.c[1] - (y - bigCss / 2) * bigView.mpp];
  let bigQueued = false;
  const redrawBig = (): void => {
    if (bigQueued) return;
    bigQueued = true;
    requestAnimationFrame(() => {
      bigQueued = false;
      if (!bigMap.hidden) drawBig();
    });
  };
  mapBtn.addEventListener('click', () => {
    mapOn = !mapOn;
    try {
      localStorage.setItem(LS_MAP, mapOn ? '1' : '0');
    } catch {
      /* 記不住就算了 */
    }
    if (!mapOn) bigMap.hidden = true;
    drawMaps(true);
  });
  miniMap.addEventListener('click', () => void openBigMap());
  // 大地圖：點地圖上的點瞬間移動過去（v1.819，花 TELEPORT_COST 枚順幣），點旁邊收起來
  let teleporting = false;
  // 道具（v1.820 使用者說 3D 裡也放道具，才能用順幣）：跟選單的「道具」一樣，點順幣許願、瞬間移動
  $('.p3d-items').addEventListener('click', () => {
    keys.clear();
    openItems();
  });
  /**
   * 在 3D 裡用順幣瞬間移動到另一邊（main.ts 扣好順幣、白光蓋著畫面時叫）：3D 直接換過去；汪星站在你在汪星的位置
   * （國館外面的等街道載入了再站過去），沒有的話在發射口前面；地球站在上次在地球 3D 的地方，沒有的話從入口
   */
  function setWorld(to: World): void {
    if (flight || world === to) return;
    world = to;
    applyWorld();
    if (to === 'woof') moveDogs();
    const sp = loadSpot(to);
    let at: Pt = to === 'woof' ? stairsFront() : en(START);
    let face: [number, number] = to === 'woof' ? [Math.atan2(-out[0], -out[1]), 0] : [(START_HEADING * Math.PI) / 180, -0.05];
    pendingSpot = null;
    let out3d = false;
    if (sp) {
      const p = en(sp.at);
      const q = inside(p, outline) || (to === 'woof' && city) ? nearestStand(p) : null;
      if (q && inside(p, outline)) [at, face] = [q, [sp.yaw, sp.pitch]];
      else if (to === 'woof') {
        // 國館外面：先站在那裡（畫面暗著），那幾塊載入了再確認站不站得住
        [at, face] = [p, [sp.yaw, sp.pitch]];
        pendingSpot = sp;
      } else {
        // 地球的國館外面：一樣先站在那裡、畫面暗著，等那附近的街道（2026-12-24；原本會變成國館的入口）
        [at, face] = [p, [sp.yaw, sp.pitch]];
        out3d = true;
      }
    }
    pos = at;
    pendingFrom = pos;
    if (pendingSpot && city) coverCity();
    if (out3d) coverEarth();
    [yaw, pitch] = face;
    eyeFloor = NaN;
    turf.reset();
    bigMap.hidden = true;
    dirty = true;
    remember();
    msg(to === 'woof' ? '瞬間移動到汪星了' : '瞬間移動回地球了');
  }
  /** 這一邊的大地圖打得開：汪星的街道、地球的國館外面載入了，沒在搭火箭 */
  function canMap(): boolean {
    return !!mapOf() && !flight;
  }
  /** 大地圖（在 3D 裡選「地圖上選一點」、點小地圖）：汪星的街道、地球的國館外面載入了才打得開 */
  function openBigMap(): boolean {
    if (!canMap()) return false;
    const picking = riding() && !!earthCity;
    places.hidden = !picking;
    bigView.c = [pos[0], pos[1]];
    bigView.mpp = world === 'woof' ? 4 : 2;
    if (picking) {
      // 選目的地：打開就看得到整個開得到的範圍（2026-12-22 使用者說「地圖沒有地標顯示 例如101 很難選地點」，101 本來在畫面外）
      const w = earthCity!.bounds;
      bigView.c = [(w[0] + w[2]) / 2, (w[1] + w[3]) / 2];
      bigView.mpp = (Math.max(w[2] - w[0], w[3] - w[1]) * 0.98) / bigSize();
    }
    bigMap.hidden = false;
    // 開車的時候點地圖是選目的地；待在 3D 的（從 taipeiopen.com 連進來）不能瞬間移動，走路的時候地圖只看
    const tap = picking ? '點地圖或「常去的地方」，車子自動開過去；' : `點一個點瞬間移動過去（${TELEPORT_COST} 枚順幣）；`;
    bigMap.querySelector('small')!.textContent = `${tap}拖曳移動、滾輪或兩指縮放，點旁邊收起來`;
    drawMaps(true);
    return true;
  }
  // 點旁邊收起來
  bigMap.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-place]');
    if (b) {
      const p = EARTH_PLACES[Number(b.dataset.place)];
      return driveTo(p.go, p.name);
    }
    if (e.target !== bigCv && !(e.target as Element).closest('.p3d-places')) bigMap.hidden = true;
  });
  // 拖曳移動、滾輪／兩指縮放、點一下瞬間移動
  const bigPtrs = new Map<number, { x: number; y: number }>();
  let bigDrag: { x: number; y: number; c: Pt; moved: boolean } | null = null;
  let bigPinch: { d: number; mpp: number } | null = null;
  const zoomBig = (k: number, x: number, y: number): void => {
    const before = bigAt(x, y);
    bigView.mpp = Math.max(0.4, Math.min(80, bigView.mpp * k));
    const after = bigAt(x, y);
    bigView.c = [bigView.c[0] + before[0] - after[0], bigView.c[1] + before[1] - after[1]];
    redrawBig();
  };
  /** 螢幕上一點 → 畫布裡的 CSS 像素（扣掉 2 像素的外框，不然縮放的中心偏一點、越縮越跑掉） */
  const cvAt = (cx: number, cy: number): [number, number] => {
    const r = bigCv.getBoundingClientRect();
    return [cx - r.left - bigCv.clientLeft, cy - r.top - bigCv.clientTop];
  };
  const cvXY = (e: PointerEvent | WheelEvent): [number, number] => cvAt(e.clientX, e.clientY);
  bigCv.addEventListener('pointerdown', (e) => {
    try {
      bigCv.setPointerCapture(e.pointerId);
    } catch {
      /* 抓不到就算了 */
    }
    bigPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (bigPtrs.size === 1) bigDrag = { x: e.clientX, y: e.clientY, c: [...bigView.c] as Pt, moved: false };
    else if (bigPtrs.size === 2) {
      const [a, b] = [...bigPtrs.values()];
      bigPinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mpp: bigView.mpp };
      if (bigDrag) bigDrag.moved = true;
    }
  });
  bigCv.addEventListener('pointermove', (e) => {
    if (!bigPtrs.has(e.pointerId)) return;
    bigPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (bigPinch && bigPtrs.size === 2) {
      const [a, b] = [...bigPtrs.values()];
      zoomBig((bigPinch.mpp * bigPinch.d) / (Math.hypot(a.x - b.x, a.y - b.y) || 1) / bigView.mpp, ...cvAt((a.x + b.x) / 2, (a.y + b.y) / 2));
      return;
    }
    if (!bigDrag) return;
    const [dx, dy] = [e.clientX - bigDrag.x, e.clientY - bigDrag.y];
    if (!bigDrag.moved && Math.hypot(dx, dy) < 6) return;
    bigDrag.moved = true;
    bigView.c = [bigDrag.c[0] - dx * bigView.mpp, bigDrag.c[1] + dy * bigView.mpp];
    redrawBig();
  });
  const bigUp = (e: PointerEvent): void => {
    if (!bigPtrs.delete(e.pointerId)) return;
    const d = bigDrag;
    // 兩指縮放放開一指：剩下那一指從現在的位置、現在的地圖接著拖（2026-12-18 使用者說縮放後位置會跑掉：以前接著用縮放前按下去的位置和中心，地圖跳回去）
    if (bigPinch && bigPtrs.size === 1) {
      const [rest] = [...bigPtrs.values()];
      bigDrag = { x: rest.x, y: rest.y, c: [...bigView.c] as Pt, moved: true };
    }
    if (bigPtrs.size < 2) bigPinch = null;
    if (bigPtrs.size === 0) bigDrag = null;
    if (e.type === 'pointerup' && d && !d.moved && bigPtrs.size === 0) tapBig(...cvXY(e));
  };
  bigCv.addEventListener('pointerup', bigUp);
  bigCv.addEventListener('pointercancel', bigUp);
  bigCv.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoomBig(Math.exp(e.deltaY * 0.0015), ...cvXY(e));
    },
    { passive: false },
  );
  /** 點大地圖上一點：瞬間移動過去（v1.819，花 TELEPORT_COST 枚順幣；v1.825 起整顆汪星的陸地都可以） */
  function tapBig(x: number, y: number): void {
    if (teleporting || flight) return;
    const p = bigAt(x, y);
    if (world === 'earth') return tapEarth(p, placeAt(bigMarks, x, y) ?? spotAt(x, y));
    if (!city) return;
    if (city.isSea(p)) return msg('那裡是海，換一個地方');
    if (!window.confirm(`花 ${TELEPORT_COST} 枚順幣瞬間移動到這裡？`)) return;
    teleporting = true;
    void spendTeleportCoin('woof').then((res) => {
      teleporting = false;
      if (!res.ok) return msg(res.message, 5000);
      teleportFlash();
      window.setTimeout(() => arriveAt(p), 380);
    });
  }
  /** 地球：站到 p（瞬間移動、看市政提案） */
  function earthArrive(p: Pt): void {
    if (closed || world !== 'earth') return;
    dropHold();
    dropTaxi();
    pos = p;
    pendingFrom = pos;
    eyeFloor = NaN;
    turf.reset();
    bigMap.hidden = true;
    // 那裡的街道還沒讀到：畫面先暗著，讀到了再找站得住的地方
    if (earthCity && !earthCity.ready(pos, EARTH_NEAR_M)) return coverEarth();
    earthCity?.prebuild(pos, 450, 300);
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
    remember();
  }
  /**
   * 地球的大地圖點一個點（2026-12-21 使用者說地球的 3D 也可以瞬間移動）：國館、大安區、信義區、中山區裡面，花 TELEPORT_COST 枚順幣；
   * 點到房子、水裡的站在旁邊。從 taipeiopen.com 連進來的（待在 3D）不能瞬間移動
   */
  function tapEarth(tap: Pt, place: EarthPlace | null): void {
    if (!earthCity) return;
    if (riding()) return driveTo(place?.go ?? tap, place?.name);
    // 點到地標：站到門口（公園、廣場站到裡面）
    const p = place ? (place.stand ?? place.go) : tap;
    if (!inside(p, outline) && !earthCity.inReach(p)) return msg('那裡還沒做好，換近一點的地方');
    // 還沒讀到那裡：先過去，讀到了再找旁邊站得住的地方（checkEarth）
    const to = canStand(p) || !earthCity.ready(p, 45) ? p : nearestStand(p);
    if (!to) return msg('那裡站不住，換一個地方');
    if (!window.confirm(`花 ${TELEPORT_COST} 枚順幣瞬間移動到${place?.name ?? '這裡'}？`)) return;
    teleporting = true;
    void spendTeleportCoin('earth').then((res) => {
      teleporting = false;
      if (!res.ok) return msg(res.message, 5000);
      teleportFlash();
      window.setTimeout(() => {
        // 過去看一家店：面向它的招牌
        if (place?.face) [yaw, pitch] = [Math.atan2(place.face[0] - to[0], place.face[1] - to[1]), 0.12];
        earthArrive(to);
      }, 380);
    });
  }
  /** 換到哪一邊（一開始、搭火箭到了）：汪星有荒廢的街道（第一次才載入）、整個畫面彎、霧比較遠、草地；地球照舊 */
  function applyWorld(): void {
    dropHold();
    dropTaxi();
    dropShip();
    const woof = world === 'woof';
    bendU.value = woof ? 1 / (2 * WOOF_KM * 1000) : 0;
    if (city) city.group.visible = woof;
    if (builds) builds.group.visible = woof;
    if (earthBuilds) earthBuilds.group.visible = !woof;
    if (earthCity) earthCity.group.visible = !woof;
    t101.group.visible = !woof;
    fogBase = woof && city ? [300, 1600] : [140, 700];
    [fog.near, fog.far] = fogBase;
    camera.far = woof ? 2500 : 1500;
    camera.updateProjectionMatrix();
    outsideMat.map = outside[world];
    // 汪星的街道載入了：地面換成街道那邊跟著你的草地（這一大片太大，彎了會整片斜下去）
    outsideMesh.visible = !(woof && city);
    attrib.hidden = !woof && !earthCity;
    // 小地圖：汪星的街道、地球的國館外面載入了才有
    mapBtn.hidden = !mapOf();
    bigMap.hidden = true;
    if (civic) civic.group.visible = !woof;
    if (spots) spots.group.visible = !woof;
    if (woof) spots?.close();
    drawMaps(true);
    // 標題都叫「3D」（汪星 v1.815、地球 2026-12-21 使用者說的；2026-12-22 起不顯示，styles.css .p3d-title）
    $<HTMLElement>('.p3d-title').textContent = '3D';
    // 天上換成這一邊的月亮（汪星是骨頭月）
    skyCheckedAt = -Infinity;
    dirty = true;
    if (!woof) {
      loadEarth();
      return;
    }
    if (city || cityLoading) return;
    // 汪星的街道載入、身邊的房子蓋好之前畫面先暗著（不會先看到國館、空地再跳過去）
    cityCover = true;
    cover('black', 1);
    msg('汪星的街道載入中…', 0);
    cityLoading = true;
    const base = import.meta.env.BASE_URL;
    // 國館外面的作品：跟街道一起讀，最多等 BUILDS_WAIT_MS（讀不到、太慢就先進去，讀到了再蓋上去）
    buildsWaitTo = performance.now() + BUILDS_WAIT_MS;
    const buildList = fetchWoofBuilds(o.token);
    void Promise.all([import('./woof-city3d'), fetch(`${base}woof3d/index.json`).then((r) => (r.ok ? (r.json() as Promise<WoofWorld>) : Promise.reject(new Error(String(r.status))))), import('./woof-build3d')])
      .then(([m, worldData, bm]) => {
        if (closed) return;
        city = m.buildWoofCity({
          outline,
          lakes: waters.map((w) => w.outer),
          world: worldData,
          cellUrl: (key) => `${base}woof3d/c/${key}.json`,
          grass,
          radiusM: WOOF_KM * 1000,
          anisotropy: ANISO,
          parkMap: parkMapData(),
        });
        city.group.userData.noCut = true;
        scene.add(city.group);
        const c = city;
        builds = bm.createBuilds({ heightAt: c.heightAt, anisotropy: ANISO });
        scene.add(builds.group);
        const showBuilds = (list: WoofBuild[]): void => {
          if (closed || !builds) return;
          asked = list.filter((b) => b.asked && !b.public);
          c.setClear(builds.set(list));
          buildsWaitTo = 0;
          feetY = NaN;
          drawMaps(true);
          dirty = true;
        };
        void buildList.then(showBuilds);
        void startBuilder(c, showBuilds);
        applyWorld();
        // 身邊的塊載入了（checkCity，每一格畫面看一次）才站過去、淡入
        city.load(pendingSpot ? en(pendingSpot.at) : pos);
      })
      .catch(() => {
        uncoverCity();
        msg('汪星的街道載入失敗，重新進來再試一次', 5000);
      })
      .finally(() => (cityLoading = false));
  }
  /** 地圖上畫的國館（汪星、地球的小地圖、大地圖） */
  function parkMapData(): ParkMap {
    return { lawns: Z.green.map(ringEN), water: waters, paths: Z.paths.map((l) => l.map(en)), buildings: Z.buildings.map(ringEN), trees: Z.trees.map(([la, ln, r]): [number, number, number] => [...en([la, ln]), r]) };
  }
  /** 畫面暗著等的時候，身邊多近的街道讀到了才淡入；等多久還沒有就回國館 */
  const EARTH_NEAR_M = 220;
  const EARTH_WAIT_MS = 25_000;
  let earthWaitTo = 0;
  /** 讀到了站哪裡：'look' 看得到市政問題的地方、'road' 最近的路上、'spot' 就站這裡（站不住的站旁邊） */
  let earthAim: 'look' | 'road' | 'spot' = o.look ? 'look' : o.near ? 'road' : 'spot';
  let issueView: typeof import('./civic3d').issueView | null = null;
  /** 畫面先暗著，等 pos 附近的街道 */
  function coverEarth(): void {
    earthCover = true;
    earthWaitTo = performance.now() + EARTH_WAIT_MS;
    cover('black', 1);
    msg('街道載入中…', 0);
    earthCity?.load(pos);
    dirty = true;
  }
  /** 離 p 最近的一條路的路邊（開得到的馬路，巷子也可以）、面向路的方向 */
  function roadSpot(p: Pt): [Pt, number] | null {
    let best: { d: number; at: Pt; yaw: number } | null = null;
    for (const rd of earthCity?.roads ?? []) {
      if (rd.cls === 'v') continue;
      for (let i = 0; i + 1 < rd.pts.length; i++) {
        const [a, b] = [rd.pts[i], rd.pts[i + 1]];
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        const L = Math.hypot(dx, dy);
        if (L < 0.5) continue;
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (L * L)));
        const c: Pt = [a[0] + dx * t, a[1] + dy * t];
        const d = Math.hypot(p[0] - c[0], p[1] - c[1]) - rd.w / 2;
        if (d > 300 || (best && d >= best.d)) continue;
        const side = (p[0] - c[0]) * dy - (p[1] - c[1]) * dx > 0 ? 1 : -1;
        const w = Math.max(0.5, rd.w / 2 - 0.6);
        best = { d, at: [c[0] + (dy / L) * side * w, c[1] - (dx / L) * side * w], yaw: Math.atan2(dx, dy) };
      }
    }
    return best && [best.at, best.yaw];
  }
  /** 畫面暗著的時候每一格看一次：身邊的街道讀到了就站好、淡入 */
  function checkEarth(now: number): void {
    if (!earthCover || !earthCity || world !== 'earth') return;
    if (now > earthWaitTo) {
      earthCover = false;
      backToStart();
      eyeFloor = NaN;
      fadeIn = performance.now();
      msg('國館外面的街道載入失敗，先回到國館', 5000);
      return;
    }
    if (earthAim === 'road') {
      // 先找到路，再等那附近的街道
      const v = inside(pos, outline) ? null : roadSpot(pos);
      if (v) [pos, yaw, pitch] = [v[0], v[1], -0.05];
      earthAim = 'spot';
    }
    earthCity.load(pos);
    if (!earthCity.ready(pos, EARTH_NEAR_M)) return;
    // 「在 3D 看」市政問題：站到看得到它的地方、面向它（擋不擋得到要房子先蓋好）
    if (earthAim === 'look' && o.look && issueView) {
      earthCity.prebuild(pos, 60, 400);
      const v = lookSpot(issueView(o.look.id, o.look.lat, o.look.lng));
      if (v) [pos, yaw, pitch] = v;
    }
    earthAim = 'spot';
    // 站不住（房子、範圍外）：站旁邊，再不行就到最近的路上，都沒有就回國館的起點
    if (!canStand(pos)) {
      const q = nearestStand(pos) ?? (roadSpot(pos) && nearestStand(roadSpot(pos)![0]));
      pos = q ?? en(START);
    }
    pendingFrom = pos;
    earthCity.prebuild(pos, 300, 250);
    eyeFloor = NaN;
    earthCover = false;
    msg('');
    fadeIn = performance.now();
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
    remember();
  }
  /** 又讀到街道的時間：0.4 秒內讀到的一起重畫地圖 */
  let mapStale = 0;
  /** 地球的國館外面（大安區、信義區、中山區的街道，earth-city3d.ts）：第一次在地球才讀路網，街道走近才一格一格讀 */
  function loadEarth(): void {
    if (earthCity || earthLoading) return;
    earthLoading = true;
    if (earthCover) {
      cover('black', 1);
      msg('國館外面的街道載入中…', 0);
    }
    const base = import.meta.env.BASE_URL;
    const get = <T,>(path: string): Promise<T> => fetch(`${base}earth3d/${path}`).then((r) => (r.ok ? (r.json() as Promise<T>) : Promise.reject(new Error(String(r.status)))));
    void Promise.all([import('./earth-city3d'), get<EarthIndex>('index.json'), import('./civic3d'), import('./radar-spots3d')])
      .then(([m, data, cm, sm]) => {
        if (closed) return;
        earthCity = m.buildEarthCity({
          data,
          cell: (key) => get<EarthCell>(`c/${key}.json?v=${data.v}`),
          onCell: () => (mapStale ||= performance.now()),
          outline,
          grass,
          anisotropy: ANISO,
          parkMap: parkMapData(),
          lookouts: EARTH_PLACES.flatMap((q) => (q.kind === 'peak' ? [q.stand ?? q.at] : [])),
        });
        earthCity.group.visible = world === 'earth';
        scene.add(earthCity.group);
        issueView = cm.issueView;
        loadCivic(cm);
        loadSpots(sm);
        void startProposals();
        attrib.hidden = world !== 'woof' && !earthCity;
        mapBtn.hidden = !mapOf();
        drawMaps(true);
        earthWaitTo = performance.now() + EARTH_WAIT_MS;
        earthCity.load(pos);
        checkEarth(performance.now());
        dirty = true;
      })
      .catch((e: unknown) => {
        console.warn('earth city', e);
        // 在國館裡就不打擾（走不出去而已）；上次停在外面的回國館的起點
        if (!earthCover) return;
        earthCover = false;
        backToStart();
        fadeIn = performance.now();
        msg('國館外面的街道載入失敗，先回到國館', 5000);
      })
      .finally(() => (earthLoading = false));
  }
  /**
   * 「在 3D 看」市政問題（o.look）站哪裡：離它 16～34 公尺、站得住、中間沒有房子和樹擋著（眼睛到 t.y 高的那一點）的地方，
   * 先找從國館那邊走過去的方向；都擋著就挑第一個站得住的。回傳 [位置, 面向, 抬頭多少]
   */
  function lookSpot(t: { at: Pt; y: number }): [Pt, number, number] | null {
    if (!earthCity) return null;
    earthCity.group.updateMatrixWorld(true);
    const from = en(START);
    const pref = Math.atan2(from[0] - t.at[0], from[1] - t.at[1]);
    const rc = new THREE.Raycaster();
    let first: [Pt, number, number] | null = null;
    // 每個方向射一次線（整塊合起來的房子，最多 40 次，不讓打開卡住）
    let tries = 40;
    for (const r of [22, 16, 28, 34])
      for (let k = 0; k < 24; k++) {
        const a = pref + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12);
        const p: Pt = [t.at[0] + Math.sin(a) * r, t.at[1] + Math.cos(a) * r];
        if (!earthCity.inReach(p) || !canStand(p)) continue;
        // 高低照離平地算（山坡上）
        const [ground, up] = [floorAt(p), earthCity.heightAt(t.at)];
        const face: [Pt, number, number] = [p, Math.atan2(t.at[0] - p[0], t.at[1] - p[1]), Math.atan2(up + t.y - EYE - ground, r)];
        first ??= face;
        if (tries-- <= 0) return first;
        const eye = new THREE.Vector3(p[0], ground + EYE, -p[1]);
        const dir = new THREE.Vector3(t.at[0], up + t.y, -t.at[1]).sub(eye);
        rc.set(eye, dir.clone().normalize());
        rc.far = dir.length() - 4;
        if (!rc.intersectObject(earthCity.group, true).some((h) => h.object instanceof THREE.Mesh)) return face;
      }
    return first;
  }
  /**
   * 公民雷達的市政問題（civic3d.ts）：讀國館外面那一塊附近的（跟雷達同一份），走得到的範圍裡的放上去；讀不到就算了（街道照樣走）。
   * 圍籬擋路：剛好站在圍籬裡的（上次停在那裡）往外站
   */
  function loadCivic(cm: typeof import('./civic3d')): void {
    const c = cm.createCivic3d({
      root,
      anisotropy: ANISO,
      floor: (p) => earthCity?.heightAt(p) ?? 0,
      game: o.game,
      onOpen: () => {
        keys.clear();
        spots?.close();
      },
      // 市政提案：卡片列出這一則的提案、點「看」換成畫那一個並打開小幫手的面板（評分）、「請小幫手想辦法」
      proposals: {
        here: (at) => inBox(at, HELPER_BOX),
        of: (issue) => proposalsOf(issue),
        shown: (issue) => shownNow.get(issue) ?? null,
        current: (issue) => showCurrent(issue),
        view: (b) => {
          focusProposal(b.id);
          faceProposal(b.id);
          if (earthBuilder) earthBuilder.open(b);
        },
        ask: (issue, m, t) => (earthBuilder ? earthBuilder.open(undefined, issue, m, t) : msg('小幫手還沒準備好，等一下再試', 3000)),
        // 市政小幫手的建議（2026-12-22）：卡片列出大家問過的、評分；「問小幫手」打開面板問，蓋得出來的「照這個蓋」（沒寫地點的不蓋）
        advice: (box, ev, close) => {
          const go = (m: 'ask' | 'build', t?: string): void => {
            close();
            if (earthBuilder) earthBuilder.open(undefined, ev.id, m, t);
            else msg('小幫手還沒準備好，等一下再試', 3000);
          };
          mountAdvice(box, {
            issue: ev.id,
            token: civicAdmin ? o.token : undefined,
            closed: typeof ev.extra?.closed_at === 'number',
            onAsk: () => go('ask'),
            onBuild: (t: string) => go('build', t),
            msg: (t) => msg(t, 5000),
          });
        },
      },
    });
    c.group.visible = world === 'earth';
    scene.add(c.group);
    civic = c;
    const w = earthCity!.bounds;
    const mid = ll((w[0] + w[2]) / 2, (w[1] + w[3]) / 2);
    void fetchEvents({ lat: mid[0], lng: mid[1] }, Math.hypot(w[2] - w[0], w[3] - w[1]) / 2000, [], 'party')
      .then((list) => {
        if (closed) return;
        // 沒寫地點、放在市政府裡面的先不畫：之後開放進市政府再說（2026-12-22 使用者說「市政府裡面的問題 之後開放進去再來提供解決方案 現在先不用顯示」）
        c.set(
          list.filter((ev) => ev.extra?.no_place !== true),
          (p) => earthCity?.inReach(p) ?? false,
        );
        if (world === 'earth' && !earthCover && !inside(pos, outline) && !canStand(pos)) pos = nearestStand(pos) ?? pos;
        renderer.shadowMap.needsUpdate = true;
        drawMaps(true);
        dirty = true;
      })
      .catch((e: unknown) => console.warn('civic issues', e));
  }
  /** 雷達上的點（radar-spots3d.ts）：每個雷達抓一次（跟雷達同一份），大安區、信義區、中山區和國館裡的標上去；哪個雷達讀不到就少那幾個 */
  function loadSpots(sm: typeof import('./radar-spots3d')): void {
    const ec = earthCity!;
    const s = sm.createSpots3d({
      root,
      land: {
        roads: ec.roads,
        ready: (p, m) => ec.ready(p, m),
        inBuilding: (p) => ec.inBuilding(p),
        sees: (a, b) => ec.sees(a, b),
        floor: (p) => floorAt(p),
        free: (p) => (canStand(p) ? p : (nearestStand(p) ?? p)),
      },
      onOpen: () => {
        keys.clear();
        civic?.close();
      },
      onChange: () => {
        dirty = true;
        drawMaps(true);
      },
    });
    s.group.visible = world === 'earth';
    scene.add(s.group);
    spots = s;
    const w = ec.bounds;
    const mid = ll((w[0] + w[2]) / 2, (w[1] + w[3]) / 2);
    const km = Math.hypot(w[2] - w[0], w[3] - w[1]) / 2000;
    void Promise.all(SPOT_MODULES.map(async (m) => [m, await fetchEvents({ lat: mid[0], lng: mid[1] }, km, [], m).catch(() => [])] as const)).then((lists) => {
      if (closed) return;
      s.set(mergeSpots(lists, Date.now() / 1000, (p) => inside(p, outline) || ec.inReach(p)));
      drawMaps(true);
      dirty = true;
    });
  }
  /** 別人請小幫手蓋的、還沒公開的（管理者才有） */
  let asked: WoofBuild[] = [];
  /** 建造小幫手（2026-12-16 使用者說在 3D 裡請他蓋；12-17 起大家都看得到，用順幣）：管理 token 過期的照一般人；讀不到狀態就不出現 */
  async function startBuilder(c: WoofCity, showBuilds: (list: WoofBuild[]) => void): Promise<void> {
    let api = woofBuilderApi(o.token);
    let first = await api.state().catch(() => null);
    if (!first && o.token) first = await (api = woofBuilderApi()).state().catch(() => null);
    if (!first || closed) return;
    const m = await import('./woof-builder3d');
    if (closed) return;
    const outOk = (p: Pt): boolean => {
      if (inside(p, outline) || !c.canStand(p)) return false;
      const spans = spansAt(p);
      if (!spans.length) return true;
      const z = restLevel(spans, floorAt(p));
      return z - floorAt(p) < 0.7 && !floorSpan(spans, z)?.water;
    };
    builder = m.createBuilder({
      root,
      scene,
      api,
      first,
      coins: setCoins,
      waiting: () => asked,
      goTo: (id) => {
        const f = builds?.frame(id);
        if (!f || teleporting || flight) return;
        // 站在作品前面、看著它（管理者看作品不用順幣）
        const a = (f.build.heading * Math.PI) / 180;
        const d = Math.max(6, f.far + 5);
        teleportFlash();
        window.setTimeout(() => {
          [yaw, pitch] = [a + Math.PI, 0];
          arriveAt([f.c[0] + Math.sin(a) * d, f.c[1] + Math.cos(a) * d]);
        }, 380);
      },
      active: () => world === 'woof' && !flight && !cityCover && c.group.visible,
      you: () => ({ p: pos, yaw }),
      inHall: (p) => inside(p, outline),
      ok: outOk,
      floor: (p) => restLevel(spansAt(p), floorAt(p)),
      outsideNear: (p) => searchOut(p, outOk),
      ll: (p) => ll(p[0], p[1]),
      frame: (id) => builds?.frame(id) ?? null,
      reload: async () => showBuilds(await fetchWoofBuilds(api.admin ? o.token : undefined)),
      ready: (p) => c.ready(p, 60),
      ...builderCommon(),
    });
    dirty = true;
  }
  /** 小幫手站哪：離 p 最近、ok 的地方（一圈圈往外找） */
  function searchOut(p: Pt, ok: (q: Pt) => boolean): Pt | null {
    for (let r = 4; r <= 400; r += r < 60 ? 4 : 12)
      for (let k = 0; k < 32; k++) {
        const a = (k / 32) * Math.PI * 2;
        const q: Pt = [p[0] + Math.sin(a) * r, p[1] + Math.cos(a) * r];
        if (ok(q)) return q;
      }
    return null;
  }
  /** 汪星、地球的小幫手都一樣的 */
  function builderCommon(): Pick<BuilderHost, 'shoot' | 'msg' | 'release' | 'redraw' | 'redrawMaps' | 'riding'> {
    return {
      shoot,
      msg,
      riding: aboard,
      release: () => {
        keys.clear();
        [stick.x, stick.y, stick.id] = [0, 0, -1];
        stopFollow();
      },
      redraw: () => (dirty = true),
      redrawMaps: () => drawMaps(true),
    };
  }

  // ---- 地球的市政提案（2026-12-22）
  /** 這一則問題看得到的提案（照提的順序）；不採用的只有請他提的人、管理員看得到（伺服器就只給這些） */
  const proposalsOf = (issue: number): WoofBuild[] => proposals.filter((b) => b.issue === issue);
  /**
   * 每一則問題畫哪一個：換到的提案；沒換過是現況（3D 照真的進度畫的，提案是想像的，不自己換上去）。
   * 提案一律取代那裡現在的東西（2026-12-22 使用者說「提案不能畫在旁邊 要直接取代原本的東西」）：看提案時遮陽傘、圍籬拿掉
   */
  function drawProposals(): void {
    if (!earthBuilds || closed) return;
    shownNow.clear();
    const list: WoofBuild[] = [];
    for (const issue of new Set(proposals.map((b) => b.issue!))) {
      const b = proposalsOf(issue).find((x) => x.id === shownFor.get(issue));
      if (!b) continue;
      shownNow.set(issue, b.id);
      list.push(b);
    }
    earthBuilds.set(list);
    civic?.replace(new Set(list.map((b) => b.issue!)));
    civic?.refresh();
    swKey = '';
    showSwitch();
    feetY = NaN;
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
  }
  /** 換回現況 */
  function showCurrent(issue: number): void {
    if (!shownFor.delete(issue) && !shownNow.has(issue)) return;
    drawProposals();
  }
  // ---- 現況／提案切換列（2026-12-22 使用者說「建議在圖上顯示切換提案」）
  /** 離問題的圖示、提案多近出現切換列（公尺） */
  const SWITCH_M = 70;
  const sw = $<HTMLElement>('.p3d-switch');
  let swIssue: number | null = null;
  let swKey = '';
  let swAt = -Infinity;
  /** 走到有提案的市政問題附近：上面出現「‹ 現況 ›」，換著看現況和每一個提案（now 有給的話隔一下才看一次） */
  function showSwitch(now?: number): void {
    if (now !== undefined) {
      if (now - swAt < 400) return;
      swAt = now;
    }
    let best: { id: number; title: string; d: number } | null = null;
    if (world === 'earth' && !flight && civic && earthBuilds)
      for (const x of civic.issues()) {
        const list = proposalsOf(x.id);
        if (!list.length) continue;
        const d = Math.min(...[x.at, ...list.map((b) => en([b.lat, b.lng]))].map((p) => Math.hypot(p[0] - pos[0], p[1] - pos[1])));
        if (d < SWITCH_M && (!best || d < best.d)) best = { id: x.id, title: x.title, d };
      }
    if (!best) {
      sw.hidden = true;
      [swIssue, swKey] = [null, ''];
      return;
    }
    const list = proposalsOf(best.id);
    const cur = shownNow.get(best.id) ?? null;
    const key = `${best.id}|${cur}|${list.map((b) => `${b.id}:${b.name}:${b.stars}:${b.votes}:${b.decision}:${b.public}`).join(',')}`;
    sw.hidden = false;
    if (key === swKey) return;
    [swIssue, swKey] = [best.id, key];
    const k = cur === null ? 0 : list.findIndex((b) => b.id === cur) + 1;
    const b = k ? list[k - 1] : null;
    const tag = !b ? '' : b.decision === 'adopted' ? '・已採用' : b.decision === 'rejected' ? '・不採用' : !b.public ? '・草稿' : b.votes ? `・★${b.stars}` : '';
    sw.querySelector('small')!.textContent = best.title;
    sw.querySelector('b')!.textContent = b ? `提案 ${k}／${list.length}：${b.name}${tag}` : `現況（${list.length} 個提案，按 › 換著看）`;
    sw.querySelector<HTMLElement>('.p3d-sw-now')!.title = b ? '看說明、評分' : '看這則市政問題';
  }
  sw.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-sw]');
    if (!t || swIssue === null) return;
    const issue = swIssue;
    const list = proposalsOf(issue);
    const cur = shownNow.get(issue) ?? null;
    const k = cur === null ? 0 : list.findIndex((b) => b.id === cur) + 1;
    const d = Number(t.dataset.sw);
    if (!d) {
      // 中間：看提案的打開小幫手的面板（說明、評分、管理員採用），看現況的打開這則問題的卡片
      const b = k ? list[k - 1] : null;
      if (b && earthBuilder) earthBuilder.open(b);
      else civic?.open(issue);
      return;
    }
    const n = (k + d + list.length + 1) % (list.length + 1);
    if (n) focusProposal(list[n - 1].id);
    else showCurrent(issue);
  });
  /** 改成畫這個提案（同一則問題的換掉） */
  function focusProposal(id: number): void {
    const b = proposals.find((x) => x.id === id);
    if (!b?.issue || shownNow.get(b.issue) === id) return;
    shownFor.set(b.issue, id);
    drawProposals();
  }
  /**
   * 換著看提案的時候看著它（自己按的）：站在它裡面、太遠的換到 16～34 公尺外看得清楚的地方（跟「在 3D 看」一樣，lookSpot），
   * 其他的原地轉頭
   */
  function faceProposal(id: number): void {
    const f = earthBuilds?.frame(id);
    if (!f || teleporting || flight) return;
    const d = Math.hypot(f.c[0] - pos[0], f.c[1] - pos[1]);
    const y = f.base + Math.max(1.5, f.hi * 0.45);
    if (d < f.far + 5 || d > 60) {
      const v = lookSpot({ at: f.c, y });
      if (!v) return;
      teleportFlash();
      window.setTimeout(() => {
        [yaw, pitch] = [v[1], v[2]];
        earthArrive(v[0]);
      }, 380);
      return;
    }
    [yaw, pitch] = [Math.atan2(f.c[0] - pos[0], f.c[1] - pos[1]), Math.max(-0.35, Math.min(0.35, Math.atan2(y - (feet() + EYE), d)))];
    dirty = true;
  }
  async function reloadProposals(admin: boolean): Promise<void> {
    proposals = await fetchCivicProposals(admin ? o.token : undefined);
    drawProposals();
  }
  /** 地球的街道載入了：讀提案、畫出來，小幫手出來（讀不到就算了） */
  async function startProposals(): Promise<void> {
    const bm = await import('./woof-build3d');
    if (closed) return;
    earthBuilds = bm.createBuilds({ heightAt: () => 0, anisotropy: ANISO });
    earthBuilds.group.visible = world === 'earth';
    scene.add(earthBuilds.group);
    let api: WoofBuilderApi = woofBuilderApi(o.token);
    let first = await api.state().catch(() => null);
    if (!first && o.token) first = await (api = woofBuilderApi()).state().catch(() => null);
    await reloadProposals(!!first && api.admin).catch((e: unknown) => console.warn('civic proposals', e));
    if (!first || closed || !earthCity) return;
    const m = await import('./woof-builder3d');
    const ec = earthCity;
    if (closed) return;
    const outOk = (p: Pt): boolean => {
      if (inside(p, outline) || !ec.canStand(p) || civic?.blocks(p) || (taxi && carGap(taxi.at, p) < 0.3)) return false;
      const spans = spansAt(p);
      if (!spans.length) return true;
      const z = restLevel(spans, floorAt(p));
      return z - floorAt(p) < 0.7 && !floorSpan(spans, z)?.water;
    };
    const admin = api.admin;
    civicAdmin = admin;
    const helped = () => (civic?.issues() ?? []).filter((x) => inBox(x.at, HELPER_BOX));
    earthBuilder = m.createBuilder({
      root,
      scene,
      api,
      first,
      coins: setCoins,
      // 管理員：還沒決定的提案、別人請他提還沒公開的
      waiting: () => (admin ? proposals.filter((b) => (b.public && !b.decision) || (b.asked && !b.public)) : []),
      goTo: (id) => {
        focusProposal(id);
        const f = earthBuilds?.frame(id);
        if (!f || teleporting || flight) return;
        const a = (f.build.heading * Math.PI) / 180;
        const d = Math.max(8, f.far + 6);
        teleportFlash();
        window.setTimeout(() => {
          const by: Pt = [f.c[0] + Math.sin(a) * d, f.c[1] + Math.cos(a) * d];
          const at = ec.ready(by, 45) ? (searchOut(by, (q) => !inside(q, outline) && ec.canStand(q)) ?? f.c) : by;
          [yaw, pitch] = [Math.atan2(f.c[0] - at[0], f.c[1] - at[1]), 0];
          earthArrive(at);
        }, 380);
      },
      active: () => world === 'earth' && !flight && !earthCover && ec.group.visible,
      you: () => ({ p: pos, yaw }),
      inHall: (p) => inside(p, outline),
      ok: outOk,
      floor: (p) => restLevel(spansAt(p), floorAt(p)),
      aside: (p, dt) => (taxi ? himAside.step(p, dt, lane, taxi.at.v, offRoad, (q) => outOk(q) && Math.abs(floorAt(q) - floorAt(p)) < 0.5) : (himAside.stop(), null)),
      outsideNear: (p) => searchOut(p, outOk),
      ll: (p) => ll(p[0], p[1]),
      frame: (id) => earthBuilds?.frame(id) ?? null,
      reload: () => reloadProposals(admin),
      ready: (p) => ec.inReach(p) && ec.ready(p, 60),
      focus: focusProposal,
      civic: {
        near: () => {
          let best: { id: number; d: number } | null = null;
          for (const x of helped()) {
            const d = Math.hypot(x.at[0] - pos[0], x.at[1] - pos[1]);
            if (!best || d < best.d) best = { id: x.id, d };
          }
          return best?.id ?? null;
        },
        away: () => Math.min(Infinity, ...helped().filter((x) => !x.closed).map((x) => Math.hypot(x.at[0] - pos[0], x.at[1] - pos[1]))),
        title: (id) => civic?.issues().find((x) => x.id === id)?.title ?? '市政問題',
        siblings: (b) => proposalsOf(b.issue!),
        show: (b) => (focusProposal(b.id), faceProposal(b.id)),
        rate: async (id, n) => void (await rateCivicProposal(id, n)),
        decide: (id, d) => (admin && o.token ? decideCivicProposal(o.token, id, d) : Promise.reject(new Error('只有管理者可以'))),
        advise: async (issue, q) => {
          const a = await askCivicAdvice(issue, q, admin ? o.token : undefined);
          civic?.refresh();
          return a;
        },
      },
      ...builderCommon(),
    });
    // 雷達卡片的「到 3D 問小幫手」：小幫手出來就打開問建議（只問一次）
    if (o.look?.ask && world === 'earth') earthBuilder.open(undefined, o.look.id, 'ask');
    dirty = true;
  }
  /**
   * 拍照給建造小幫手看（JPEG，768×512）：另外一台鏡頭、照指定的時間換天色，畫在同一張畫布的角落馬上抄走，再換回你看到的樣子
   * （在同一個工作裡做完，畫面不會閃）。虛線的人、小幫手不入鏡
   */
  function shoot(shots?: Shot[]): string[] {
    const [W, H] = [768, 512];
    const out: string[] = [];
    const cv = document.createElement('canvas');
    [cv.width, cv.height] = [W, H];
    const g = cv.getContext('2d')!;
    const cam = new THREE.PerspectiveCamera(50, W / H, 0.1, camera.far);
    cam.rotation.order = 'YXZ';
    const el = renderer.domElement;
    const px = renderer.getPixelRatio();
    const [cw, ch] = [el.width / px, el.height / px];
    const w = Math.min(cw, (ch * W) / H, W);
    const h2 = (w * H) / W;
    // 小幫手（汪星、地球各一個）不入鏡
    const hide = [...scene.children.filter((x) => x.name === 'woof-builder'), body, bodyBehind].filter((x): x is THREE.Object3D => !!x).map((x) => ({ x, was: x.visible }));
    for (const { x } of hide) x.visible = false;
    if (ship && shots) builds?.poseCraft(ship.id, null);
    /** 台北今天 hour 點 */
    const hourAt = (hour: number): Date => {
      const now = Date.now() + 8 * 3600_000;
      return new Date(now - (now % 86_400_000) + (hour - 8) * 3600_000);
    };
    // 你現在看到的樣子：晚上照白天拍，才看得清楚附近有什麼
    const list: Shot[] = shots ?? [{ from: [0, 0, 0], to: [0, 0, 0], hour: nightNow > 0.3 ? 10 : undefined }];
    try {
      for (const s of list) {
        if (shots) {
          cam.position.set(s.from[0], s.from[2], -s.from[1]);
          const [e, n, z] = [s.to[0] - s.from[0], s.to[1] - s.from[1], s.to[2] - s.from[2]];
          cam.rotation.set(Math.atan2(z, Math.hypot(e, n)), -Math.atan2(e, n), 0);
        } else {
          cam.position.copy(camera.position);
          cam.rotation.copy(camera.rotation);
          cam.fov = 60;
          cam.updateProjectionMatrix();
        }
        cam.updateMatrixWorld();
        skyTime = s.hour === undefined ? null : hourAt(s.hour);
        updateSky();
        const mid: Pt = shots ? [s.to[0], s.to[1]] : pos;
        const cb = curBuilds();
        cb?.update(mid, nightNow);
        if (shots) cb?.animate({ ms: Date.now(), dt: 0, you: mid, eye: s.from[2], night: nightNow, still: s.asleep ? 'sleep' : 'stand' });
        if (world === 'woof') city?.update(cam.position, pos, performance.now(), nightNow);
        // 地球：拍的地方附近的房子先蓋好
        else if (shots) earthCity?.prebuild(mid, 150, 250);
        sun.target.position.set(mid[0], floorAt(mid), -mid[1]);
        sun.position.copy(sun.target.position).addScaledVector(lightDir, 150);
        sun.target.updateMatrixWorld();
        renderer.shadowMap.needsUpdate = true;
        skyGroup.position.copy(cam.position);
        if (bendU.value) bendScene();
        renderer.setScissorTest(true);
        renderer.setScissor(0, 0, w, h2);
        renderer.setViewport(0, 0, w, h2);
        renderer.render(scene, cam);
        // WebGL 的 (0, 0) 在左下角
        g.drawImage(el, 0, el.height - h2 * px, w * px, h2 * px, 0, 0, W, H);
        out.push(cv.toDataURL('image/jpeg', 0.82));
      }
    } finally {
      skyTime = null;
      for (const { x, was } of hide) x.visible = was;
      if (ship && shots) builds?.poseCraft(ship.id, ship.f, ship.tilt, ship.mode !== 'stay');
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, cw, ch);
      updateSky();
      updateBuilds();
      dirty = true;
    }
    return out;
  }
  const cockpit = $<HTMLElement>('.p3d-cockpit');
  const gauge = $<HTMLElement>('.p3d-gauge');
  const flash = $<HTMLElement>('.p3d-flash');
  /** 畫面蓋一層白的（穿過雲、大氣）或黑的（走進、走出火箭） */
  const cover = (color: 'white' | 'black', a: number): void => {
    flash.style.background = color === 'white' ? '#ffffff' : '#000000';
    flash.style.opacity = String(Math.max(0, Math.min(1, a)));
  };
  // 點火時底下冒出來的白煙
  const smokeTex = puffTexture();
  const smoke = Array.from({ length: 18 }, () => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, color: 0xeeeeee, transparent: true, depthWrite: false }));
    sp.visible = false;
    scene.add(sp);
    return sp;
  });
  const showSmoke = (t: number, base: THREE.Vector3): void =>
    smoke.forEach((sp, k) => {
      const age = (t - k * 90) / 1800;
      sp.visible = age > 0 && age < 1;
      if (!sp.visible) return;
      const a = k * 2.4;
      const r = 1.5 + age * 6;
      sp.position.set(base.x + Math.cos(a) * r, base.y + 0.5 + age * 3, base.z + Math.sin(a) * r);
      sp.scale.setScalar(2 + age * 7);
      (sp.material as THREE.SpriteMaterial).opacity = 0.85 * (1 - age);
    });
  const parkAt = (w: World): [number, number] => (w === 'woof' ? toWoof(HATCH_CENTER) : HATCH_CENTER);
  function startFlight(): void {
    dropHold();
    dropTaxi();
    dropShip();
    const to: World = world === 'earth' ? 'woof' : 'earth';
    flight = { t0: performance.now(), to, space: spaceScene(world, parkAt(world), parkAt(to)), clouds: cloudLayer(bedC[0], -bedC[1], 850, 1250), departed: false, switched: false };
    scene.add(flight.clouds);
    // 飛的時候天色照高度變（skyAt），天空球先收起來
    skyGroup.visible = false;
    keys.clear();
    [stick.x, stick.y, stick.id] = [0, 0, -1];
    if (marking) {
      marking = false;
      draft = null;
      drawMarks();
      panel();
    }
    root.classList.add('p3d-flying');
  }
  /** 鏡頭在火箭裡（離地 alt 公尺）從圓窗（朝東）看出去，看著底下的公園（越高看得越正下方、越遠），震動 amp 公尺 */
  const inRocket = (alt: number, amp: number, now: number): void => {
    const win = new THREE.Vector3(out[0], 0, -out[1]);
    flightCam.position.set(bedC[0], ROCKET_TOP + alt + ROCKET_WINDOW_Y, -bedC[1]).addScaledVector(win, 0.3);
    flightCam.position.x += Math.sin(now / 23) * amp;
    flightCam.position.y += Math.sin(now / 31) * amp;
    flightCam.up.set(0, 1, 0);
    const reach = Math.min(170, 30 + alt * 0.12);
    flightCam.lookAt(new THREE.Vector3(bedC[0], PLAZA_H, -bedC[1]).addScaledVector(win, reach));
  };
  /** 天空、霧照高度變暗、變遠 */
  const skyAt = (alt: number): void => {
    const a = Math.min(1, alt / F_TOP);
    (scene.background as THREE.Color).copy(SKY).lerp(DARK, a);
    fog.color.copy(scene.background as THREE.Color);
    fog.near = fogBase[0] + alt * 1.5;
    fog.far = fogBase[1] + alt * 4;
  };
  const altText = (alt: number): string => `高度 ${Math.round(alt).toLocaleString('zh-TW')} 公尺`;
  /** 搭火箭的這一格：鏡頭擺好，回傳要畫哪一個場景 */
  function flightStep(now: number): THREE.Scene {
    const f = flight!;
    const dest = f.to === 'woof' ? '汪星' : '地球';
    let t = now - f.t0;
    if (t < F_BOARD) {
      // 走進火箭：畫面慢慢變黑
      cover('black', t / F_BOARD);
      return scene;
    }
    if (!f.departed) {
      f.departed = true;
      departRocket(now);
      if (f.to === 'woof') moveDogs();
      rk.group.visible = false;
      cockpit.hidden = false;
    }
    t -= F_BOARD;
    const base = new THREE.Vector3(bedC[0], ROCKET_TOP, -bedC[1]);
    if (t < DEPART_MS) {
      // 點火：震動、底下冒白煙
      cover('black', 1 - t / 400);
      showSmoke(t, base);
      inRocket(0, 0.04 * (t / DEPART_MS), now);
      skyAt(0);
      gauge.textContent = `點火・前往${dest}`;
      return scene;
    }
    t -= DEPART_MS;
    if (t < F_UP) {
      const u = t / F_UP;
      const alt = F_TOP * Math.pow(u, 2.4);
      showSmoke(t + DEPART_MS, base);
      inRocket(alt, 0.04 * (1 - u), now);
      skyAt(alt);
      cover('white', (u - 0.9) / 0.1);
      gauge.textContent = `${altText(alt)}・前往${dest}`;
      return scene;
    }
    t -= F_UP;
    if (t < F_SPACE) {
      f.space.at(t / F_SPACE, flightCam);
      cover('white', 1 - t / 700);
      gauge.textContent = `太空・前往${dest}`;
      return f.space.scene;
    }
    t -= F_SPACE;
    if (!f.switched) {
      // 到了另一邊的上空（汪星的中山公園有小法）
      f.switched = true;
      world = f.to;
      applyWorld();
      for (const sp of smoke) sp.visible = false;
    }
    if (t < F_DOWN) {
      const u = t / F_DOWN;
      const alt = 40 + (F_TOP - 40) * Math.pow(1 - u, 2.5);
      inRocket(alt, 0.015, now);
      skyAt(alt);
      cover('white', 1 - t / 700);
      gauge.textContent = `${altText(alt)}・降落${dest}`;
      return scene;
    }
    land(now);
    return scene;
  }
  /** 到了：走出火箭、站在石階前面看火箭降進井裡，雷達那邊也換到這一邊 */
  let fadeIn = 0;
  function land(now: number): void {
    const f = flight!;
    flight = null;
    scene.remove(f.clouds);
    arriveRocket(world, now);
    o.onWorld?.(world);
    skyAt(0);
    skyGroup.visible = true;
    skyCheckedAt = -Infinity;
    cockpit.hidden = true;
    root.classList.remove('p3d-flying');
    const run = PLAZA_STEPS * STEP_DEPTH + 4;
    const front: Pt = [stepMid[0] + out[0] * run, stepMid[1] + out[1] * run];
    if (canStand(front)) pos = front;
    yaw = Math.atan2(-out[0], -out[1]);
    pitch = 0.32;
    turf.reset();
    fadeIn = now;
    dirty = true;
    remember();
  }

  /** 從畫面上這一點往前射一條線 */
  const aim = (cx: number, cy: number): THREE.Raycaster => {
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), camera);
    return ray;
  };
  function tap(cx: number, cy: number): void {
    if (flight || aboard()) return;
    if (!marking) return tapScene(cx, cy);
    if (busy) return;
    aim(cx, cy);
    // 草地、地板一大塊：選草地、地板的時候才點得到（不然放路燈、長椅時會一直點到底下的草地）
    const hit = ray.intersectObjects(markGroup.children.filter((c) => c.userData.markId && (isArea(kind) || !c.userData.area)), true)[0];
    if (hit) {
      let g: THREE.Object3D | null = hit.object;
      while (g && !g.userData.markId) g = g.parent;
      const m = marks.find((x) => x.id === g?.userData.markId);
      if (m) {
        draft = { id: m.id, kind: m.kind, lat: m.lat, lng: m.lng, heading: m.heading, note: m.note, w: m.w ?? null, l: m.l ?? null, src_lat: m.src_lat ?? null, src_lng: m.src_lng ?? null };
        $<HTMLInputElement>('.p3d-note').value = m.note ?? '';
        drawMarks();
        panel();
        return;
      }
    }
    // 選了樹、還沒在放：點到航照判讀的樹就是要把它移到正確的位置（再點地面移過去）
    if (!draft && kind === 'tree') {
      const th = ray.intersectObjects([crowns, trunks], false)[0];
      const i = th?.instanceId;
      if (i !== undefined && !hiddenTrees.has(i)) {
        const t = trees[i];
        const [lat, lng] = ll(t.at[0], t.at[1]);
        draft = { kind: 'tree', lat, lng, heading: 0, note: null, w: round1(Math.max(TREE_MIN, Math.min(TREE_MAX, t.r * 2))), l: null, src_lat: t.srcLL[0], src_lng: t.srcLL[1] };
        $<HTMLInputElement>('.p3d-note').value = '';
        drawMarks();
        panel();
        return;
      }
    }
    const g = groundAt();
    if (!g) return;
    if (g.t > TAP_MAX_M) return msg('太遠了，走近一點再放');
    const [lat, lng] = ll(g.p[0], g.p[1]);
    if (draft) Object.assign(draft, { lat, lng });
    else {
      // 新的長椅：坐的人面向你；草地、地板：長的那邊朝你看的方向
      const look = ((((yaw * 180) / Math.PI) % 360) + 360) % 360;
      draft = { kind, lat, lng, heading: isArea(kind) ? look : (look + 180) % 360, note: null, w: null, l: null, src_lat: null, src_lng: null };
      fitKind(draft);
      $<HTMLInputElement>('.p3d-note').value = '';
    }
    drawMarks();
    panel();
  }
  /** 剛剛射的那條線碰到地面的哪裡（公尺）、多遠；往上看碰不到是 null */
  function groundAt(): { p: Pt; t: number } | null {
    // 地面（y = 0 那一面；橋上照橋面高）
    const d = ray.ray.direction;
    const oy = ray.ray.origin.y;
    if (d.y >= -1e-4) return null;
    let t = (0 - oy) / d.y;
    let p: Pt = [ray.ray.origin.x + d.x * t, -(ray.ray.origin.z + d.z * t)];
    if (onBridge(p)) {
      t = (BRIDGE_TOP - oy) / d.y;
      p = [ray.ray.origin.x + d.x * t, -(ray.ray.origin.z + d.z * t)];
    }
    // 銅像廣場的平台上：照平台的高度再算一次
    for (let k = 0; k < 2; k++) {
      const h = floorAt(p);
      if (!h) break;
      t = (h - oy) / d.y;
      p = [ray.ray.origin.x + d.x * t, -(ray.ray.origin.z + d.z * t)];
    }
    return { p, t };
  }
  async function save(): Promise<void> {
    if (!draft || busy) return;
    busy = true;
    const d: ParkMarkIn = {
      kind: draft.kind,
      lat: draft.lat,
      lng: draft.lng,
      heading: draft.heading,
      note: $<HTMLInputElement>('.p3d-note').value.trim() || null,
      w: draft.w ?? null,
      l: draft.l ?? null,
      src_lat: draft.src_lat ?? null,
      src_lng: draft.src_lng ?? null,
    };
    try {
      const saved = await saveParkMark(o.token ?? '', d, draft.id);
      marks = draft.id ? marks.map((m) => (m.id === saved.id ? saved : m)) : [...marks, saved];
      draft = null;
      msg(`存好了：${KIND_NAME[saved.kind]} #${saved.id}`);
    } catch (e) {
      msg(`存不起來：${(e as Error).message}`, 6000);
    }
    busy = false;
    drawMarks();
    panel();
  }
  async function remove(): Promise<void> {
    if (!draft?.id || busy || !confirm(`刪除這個${KIND_NAME[draft.kind]}（#${draft.id}）？`)) return;
    busy = true;
    try {
      await deleteParkMark(o.token ?? '', draft.id);
      marks = marks.filter((m) => m.id !== draft?.id);
      msg('刪掉了');
      draft = null;
    } catch (e) {
      msg(`刪不掉：${(e as Error).message}`, 6000);
    }
    busy = false;
    drawMarks();
    panel();
  }

  // ---- 輸入
  const canvas = renderer.domElement;
  /** resize：正在拖草地、地板的一個角（對角的位置，公尺） */
  let drag: { id: number; x: number; y: number; moved: boolean; resize?: Pt } | null = null;
  /** 兩指拉近拉遠（2026-12-14）：畫面上的手指、上一次兩指多遠 */
  const fingers = new Map<number, Pt>();
  let pinch: number | null = null;
  const fingerGap = (): number => {
    const [a, b] = [...fingers.values()];
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  };
  const onDown = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') {
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size === 2 && !flight) {
        pinch = fingerGap();
        // 兩指的時候不轉頭、放開不算點一下
        if (drag) drag.moved = true;
        canvas.setPointerCapture(e.pointerId);
        return;
      }
    }
    if (drag) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    if (marking && !busy && !flight && draft && isArea(draft.kind)) {
      const hit = aim(e.clientX, e.clientY).intersectObjects(handles, true)[0];
      let h: THREE.Object3D | null = hit?.object ?? null;
      while (h && h.userData.corner === undefined) h = h.parent;
      if (h) {
        drag.resize = areaCorners(draft)[(h.userData.corner + 2) % 4];
        drag.moved = true;
      }
    }
    canvas.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent): void => {
    if (fingers.has(e.pointerId)) {
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch !== null && fingers.size >= 2) {
        const gap = fingerGap();
        // 兩指張開拉近、捏起來拉遠
        zoomBy((pinch - gap) * CAM_PINCH);
        pinch = gap;
        return;
      }
    }
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.resize) {
      aim(e.clientX, e.clientY);
      const g = groundAt();
      if (g && g.t <= TAP_MAX_M) {
        resizeArea(drag.resize, g.p);
        drawDraft();
        sizeInputs();
        status();
      }
      return;
    }
    const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    toNorth = null;
    stopFollow();
    yaw -= (dx * TURN_DRAG) / mag;
    // 可以抬頭看到快正上方（太陽、月亮在頭頂附近也看得到）
    pitch = Math.max(-1.3, Math.min(1.45, pitch - (dy * LOOK_DRAG) / mag));
    [drag.x, drag.y] = [e.clientX, e.clientY];
    dirty = true;
  };
  const onUp = (e: PointerEvent): void => {
    fingers.delete(e.pointerId);
    if (fingers.size < 2) pinch = null;
    if (!drag || e.pointerId !== drag.id) return;
    // 只有左鍵（手機是手指）點一下才算點地面；右鍵拖曳一樣轉頭。
    // 沒拖動就算點一下，不看按了多久：3D 畫得慢的電腦、手機，放開的事件會晚一秒多才處理，限時間的話點小法常常沒反應
    if (!drag.moved && e.button === 0) tap(e.clientX, e.clientY);
    drag = null;
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', (e) => {
    fingers.delete(e.pointerId);
    if (fingers.size < 2) pinch = null;
    if (drag?.id === e.pointerId) drag = null;
  });
  // 滾輪拉近拉遠（觸控板兩指捏也是滾輪，不讓整頁放大）
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (flight) return;
      zoomBy(e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1) * CAM_WHEEL);
    },
    { passive: false },
  );
  // 右鍵不跳出瀏覽器的選單（畫布會有「另存圖片」）；備註欄照常可以按右鍵貼上
  root.addEventListener('contextmenu', (e) => {
    if (!typing(e)) e.preventDefault();
  });
  // 搖桿（手機）
  const stickEl = $<HTMLElement>('.p3d-stick');
  const knob = $<HTMLElement>('.p3d-knob');
  stickEl.hidden = !touch;
  const stickAt = (e: PointerEvent): void => {
    const r = stickEl.getBoundingClientRect();
    const R = r.width / 2;
    let [x, y] = [(e.clientX - r.left - R) / R, (e.clientY - r.top - R) / R];
    const l = Math.hypot(x, y);
    if (l > 1) [x, y] = [x / l, y / l];
    [stick.x, stick.y] = [x, y];
    knob.style.transform = `translate(${(x * R * 0.6).toFixed(1)}px, ${(y * R * 0.6).toFixed(1)}px)`;
  };
  stickEl.addEventListener('pointerdown', (e) => {
    stick.id = e.pointerId;
    stickEl.setPointerCapture(e.pointerId);
    stickAt(e);
  });
  stickEl.addEventListener('pointermove', (e) => e.pointerId === stick.id && stickAt(e));
  const stickUp = (e: PointerEvent): void => {
    if (e.pointerId !== stick.id) return;
    stick.id = -1;
    [stick.x, stick.y] = [0, 0];
    knob.style.transform = '';
  };
  stickEl.addEventListener('pointerup', stickUp);
  stickEl.addEventListener('pointercancel', stickUp);
  // 鍵盤：3D 打開時按鍵都不交給雷達（打備註時也不會走路）
  const typing = (e: Event): boolean => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
  const onKey = (e: KeyboardEvent): void => {
    e.stopPropagation();
    if (typing(e)) {
      // 注音、拼音選字按的 Enter 不算送出
      if (e.type !== 'keydown' || e.isComposing) return;
      if (e.target instanceof HTMLTextAreaElement) {
        if (e.key === 'Escape') curBuilder()?.close();
        else if (e.key === 'Enter' && !e.shiftKey && !touch) {
          e.preventDefault();
          curBuilder()?.send();
        }
      } else if (e.key === 'Enter') void save();
      return;
    }
    const k = e.key.toLowerCase();
    if (e.type === 'keydown') {
      if (k === 'escape' && !bigMap.hidden) bigMap.hidden = true;
      else if (k === 'escape' && curBuilder()?.close()) return;
      else if (k === 'escape' && draft) {
        draft = null;
        drawMarks();
        panel();
      }
      if (['w', 'a', 's', 'd', 'shift', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        keys.add(k);
        e.preventDefault();
      }
      // E 爬 101、放手、抓住（2026-12-22）
      if (k === 'e') {
        e.preventDefault();
        if (!e.repeat) (climbWhat() ? climbPress : taxiPress)();
      }
      // G 玩小遊戲（走到那則市政問題附近才有，2026-12-28）
      if (k === 'g' && gameIssue && !e.repeat) {
        e.preventDefault();
        return playGame();
      }
      // L 扣上、解開牽繩（2026-12-29）
      if (k === 'l' && !e.repeat && leashState()) {
        e.preventDefault();
        clipLeash();
      }
      if (k === 'm' && riding()) {
        e.preventDefault();
        if (!e.repeat) pickDest();
      }
      if ('+=-_'.includes(k) && aboard()) {
        e.preventDefault();
        setSpeed(k === '+' || k === '=' ? 1 : -1);
      }
      // 空白鍵跳、C 蹲下／站起來（2026-12-14）
      if (k === ' ' || k === 'c') {
        e.preventDefault();
        // 開飛船：按著往上、往下
        if (flying()) keys.add(k);
        else if (!e.repeat) (k === ' ' ? jump : toggleCrouch)();
      }
    } else {
      keys.delete(k);
      // 空白鍵放開時不要按到畫面上剛點過的按鈕
      if (k === ' ') e.preventDefault();
    }
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKey, true);
  const onBlur = (): void => keys.clear();
  window.addEventListener('blur', onBlur);
  // 直接關掉分頁也記住站哪
  const onHide = (): void => remember();
  window.addEventListener('pagehide', onHide);

  $('.p3d-exit').addEventListener('click', () => close());
  // 跳、蹲下的按鈕：點了把焦點拿掉，空白鍵才不會又按到按鈕
  for (const [cls, act] of [
    ['.p3d-jump', jump],
    ['.p3d-crouch', toggleCrouch],
    ['.p3d-climb', climbPress],
    ['.p3d-taxi', taxiPress],
    ['.p3d-dest', pickDest],
    ['.p3d-slower', () => setSpeed(-1)],
    ['.p3d-faster', () => setSpeed(1)],
  ] as const)
  {
    const b = $<HTMLButtonElement>(cls);
    // 手指一碰到就算：一隻手指推著搖桿時，第二隻手指點的瀏覽器不會給 click（手機才能邊跑邊跳，2026-12-17 使用者說的）
    let done = false;
    b.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      done = true;
      act();
    });
    // 鍵盤、報讀軟體按的
    b.addEventListener('click', (e) => {
      if (!done || e.detail === 0) act();
      done = false;
      b.blur();
    });
  }
  // 上升、下降：按著才動
  for (const [cls, d] of [['.p3d-rise', 1], ['.p3d-sink', -1]] as const) {
    const b = $<HTMLButtonElement>(cls);
    if (!touch) b.title = d > 0 ? '上升（空白鍵）' : '下降（C）';
    const up = (): void => {
      if (lifting === d) lifting = 0;
      b.blur();
    };
    b.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      b.setPointerCapture(e.pointerId);
      lifting = d;
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) b.addEventListener(ev, up);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  syncCrouch();
  showSpeed();
  // 指北針：手機上點一下開關「跟著手機轉」（v1.802）；電腦沒有方向感測器，點一下轉回面向北（轉最近的那一邊）
  const compassEl = $<HTMLButtonElement>('.p3d-compass');
  const canFollow = touch && compassSupported();
  if (canFollow) {
    compassEl.title = '指北針：點一下畫面跟著手機轉，再點一下關掉';
    compassEl.setAttribute('aria-label', '指北針，點一下畫面跟著手機轉');
  }
  compassEl.addEventListener('click', () => {
    if (!canFollow) {
      const full = Math.PI * 2;
      toNorth = { from: yaw, to: Math.round(yaw / full) * full, t0: performance.now() };
      return;
    }
    if (follow) {
      stopFollow();
      msg('不跟著手機轉了，拖曳畫面轉頭', 2500);
      return;
    }
    toNorth = null;
    const f: Follow = { stop: () => undefined, yaw: null, pitch };
    follow = f;
    compassEl.classList.add('on');
    void startOrientation((heading, beta) => {
      if (follow !== f) return;
      f.yaw = (heading * Math.PI) / 180;
      // 直立（beta 90）看正前方，往後仰抬頭、往前低頭；跟拖曳一樣的上下限
      f.pitch = Math.max(-1.3, Math.min(1.45, ((beta - 90) * Math.PI) / 180));
    }).then((stop) => {
      if (follow !== f) return stop?.();
      if (!stop) {
        stopFollow();
        msg('沒有取得方向感測權限，照舊拖曳畫面轉頭', 3000);
        return;
      }
      f.stop = stop;
      msg('拿著手機轉身、往上舉，畫面跟著轉（再點指北針關掉）', 3500);
      // 一陣子都沒有感測器的資料（有的手機、瀏覽器沒有）：關掉
      setTimeout(() => {
        if (follow === f && f.yaw === null) {
          stopFollow();
          msg('這支手機讀不到方向，照舊拖曳畫面轉頭', 3000);
        }
      }, 2000);
    });
  });
  // 沒有管理 token：只看得到標好的，不能標
  $<HTMLElement>('.p3d-mark-toggle').hidden = !o.token;
  $('.p3d-mark-toggle').addEventListener('click', () => {
    marking = !marking;
    if (!marking && draft) {
      draft = null;
      drawMarks();
    }
    panel();
  });
  for (const b of root.querySelectorAll<HTMLButtonElement>('.p3d-kinds button'))
    b.addEventListener('click', () => {
      kind = b.dataset.kind as ParkMarkKind;
      if (draft) {
        draft.kind = kind;
        fitKind(draft);
        drawMarks();
      }
      panel();
    });
  for (const b of root.querySelectorAll<HTMLButtonElement>('.p3d-rot'))
    b.addEventListener('click', () => {
      if (!draft) return;
      draft.heading = (((draft.heading + Number(b.dataset.rot)) % 360) + 360) % 360;
      drawMarks();
      panel();
    });
  // 寬、長（樹是樹冠寬）：打數字改
  for (const [cls, key] of [
    ['.p3d-w', 'w'],
    ['.p3d-l', 'l'],
  ] as const)
    $<HTMLInputElement>(cls).addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      if (!draft || !Number.isFinite(v) || v <= 0) return;
      const [lo, hi] = draft.kind === 'tree' ? [TREE_MIN, TREE_MAX] : [AREA_MIN, AREA_MAX];
      draft[key] = round1(Math.min(hi, Math.max(lo, v)));
      drawDraft();
      status();
    });
  $('.p3d-save').addEventListener('click', () => void save());
  $('.p3d-cancel').addEventListener('click', () => {
    draft = null;
    drawMarks();
    panel();
  });
  $('.p3d-del').addEventListener('click', () => void remove());
  const hint = $<HTMLElement>('.p3d-hint');
  hint.textContent = touch
    ? '左下搖桿走路（推到底一下下變快走）、拖曳畫面轉頭、兩指拉近拉遠，右下可以跳、蹲下，點椅子、映池邊可以坐'
    : '拖曳轉頭、WASD 走路（方向鍵也可以）、Shift 快走、空白鍵跳、C 蹲下、滾輪拉近拉遠，點椅子、映池邊可以坐';
  const hintTimer = setTimeout(() => (hint.hidden = true), 7000);

  // ---- 畫
  const resize = (): void => {
    const [w, h] = [root.clientWidth, root.clientHeight];
    renderer.setSize(w, h);
    camera.aspect = w / h;
    // 直的手機畫面：左右至少看得到約 70 度（照左右算上下的視角，最多 95 度）
    baseFov = Math.min(95, Math.max(65, (2 * Math.atan(Math.tan((70 / 2) * (Math.PI / 180)) / camera.aspect) * 180) / Math.PI));
    applyFov();
    flightCam.aspect = w / h;
    flightCam.updateProjectionMatrix();
    // 虛線人的線條粗細照螢幕像素算
    bodyMat.resolution.set(w, h);
    bodyBehindMat.resolution.set(w, h);
    dirty = true;
  };
  const ro = new ResizeObserver(resize);
  ro.observe(root);
  resize();
  /** 看得到附近的湖、映池嗎（水會動，要一直畫；在汪星本來就一直畫） */
  const waterBoxes = waters.map((w) => new THREE.Box3().setFromPoints(w.outer.map((p) => new THREE.Vector3(p[0], 0, -p[1]))));
  const waterView = new THREE.Frustum();
  const waterM4 = new THREE.Matrix4();
  const waterInView = (): boolean => {
    waterView.setFromProjectionMatrix(waterM4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    return waterBoxes.some((b) => b.distanceToPoint(camera.position) < 90 && waterView.intersectsBox(b));
  };
  let drawnAt = 0;
  let warmed = false;
  let taxiReady = false;
  /** 畫過看得到的畫面了（onReady） */
  let ready = false;
  let last = performance.now();
  const openedAt = last;
  let frame = 0;
  const loop = (now: number): void => {
    frame = requestAnimationFrame(loop);
    const dt = Math.min(0.1, (now - last) / 1000);
    const frameWas = last;
    last = now;
    setWaterTime(now);
    if (flight) {
      const sc = flightStep(now);
      if (flight) {
        drawDog(now);
        if (city?.group.visible) city.update(flightCam.position, pos, now, nightNow);
        updateBuilds();
        if (bendU.value) bendScene();
        renderer.render(sc, flightCam);
        return;
      }
    }
    // 天色每分鐘照現在的時間重算（太陽一分鐘只走 0.25 度）
    if (now - skyCheckedAt > 60_000) {
      skyCheckedAt = now;
      updateSky();
    }
    // 走出火箭：畫面從黑慢慢亮起來
    if (fadeIn) {
      const a = 1 - (now - fadeIn) / 600;
      cover('black', a);
      if (a <= 0) fadeIn = 0;
      dirty = true;
    }
    if (updateRocket(now)) dirty = true;
    // 點了指北針：頭尾慢、轉到面向北（自己操作的，減少動態效果也照樣轉）
    // 跟著手機轉：每一格往手機的方向靠近一點（轉最近的那一邊）
    if (follow && follow.yaw !== null) {
      const k = 1 - Math.exp(-dt * 10);
      const full = Math.PI * 2;
      const dy = ((((follow.yaw - yaw + Math.PI) % full) + full) % full) - Math.PI;
      if (Math.abs(dy) > 1e-4 || Math.abs(follow.pitch - pitch) > 1e-4) {
        yaw += dy * k;
        pitch += (follow.pitch - pitch) * k;
        dirty = true;
      }
    }
    if (toNorth) {
      const k = Math.min(1, (now - toNorth.t0) / TO_NORTH_MS);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      yaw = toNorth.from + (toNorth.to - toNorth.from) * e;
      if (k >= 1) toNorth = null;
      dirty = true;
    }
    const [posWas, feetWas] = [pos, feetY];
    if (move(dt)) {
      dirty = true;
      if (draft) status();
    }
    if (stepBody(dt)) dirty = true;
    // 小法在附近就每一格都畫（會動）
    if (drawDog(now)) dirty = true;
    if (stepWild(dt)) dirty = true;
    if (lookDown !== null) pitch += (lookDown - pitch) * (1 - Math.exp(-dt * 4));
    if (palHome) {
      palHome = false;
      msg('回到地球了，小法回國館了');
    }
    showFeed();
    if (stepTaxi(dt, now)) dirty = true;
    if (stepShip(dt)) dirty = true;
    if (stepAside(posWas, feetWas, dt)) dirty = true;
    showClimb();
    showTaxi();
    showGame(now);
    showSwitch(now);
    if (now - rememberedAt > 2000) {
      rememberedAt = now;
      remember();
    }
    // 汪星的街道：走近的蓋起來、看得到的才畫，蝴蝶、螢火蟲飛
    if (city?.group.visible && city.update(camera.position, pos, now, nightNow)) dirty = true;
    // 地球的國館外面：還沒蓋的格子近的先蓋、晚上窗戶亮
    if (earthCity?.group.visible) {
      hillFog();
      const did = earthCity.update(pos, nightNow, Math.max(0, hold ? feet() : fogZ));
      if (did.draw) dirty = true;
      // 影子只畫四周一塊：遠的格子蓋好不用重算
      if (did.near) renderer.shadowMap.needsUpdate = true;
      checkEarth(now);
    }
    // 街道都蓋好了：每一種材質先準備好，第一次看到（開車轉個彎）的時候才不會停下來等
    if (!warmed && world === 'earth' && earthCity?.pending() === 0) {
      warmed = true;
      renderer.compile(scene, camera);
    } else if (warmed && !taxiReady) taxiReady = prepareTaxi(3);
    if (civic?.update(nightNow, camera.position, earthCity?.sees)) dirty = true;
    if (world === 'earth' && !flight && !earthCover && spots?.update(now, camera, [root.clientWidth, root.clientHeight])) dirty = true;
    if (updateBuilds()) dirty = true;
    const cb = curBuilds();
    if (cb?.group.visible && cb.animate({ ms: Date.now(), dt, you: pos, eye: camera.position.y, camera, night: nightNow, pal: pal ? [pal.at[0], pal.at[1], pal.z + 0.32] : null })) dirty = true;
    if (builder?.update(now, dt)) dirty = true;
    if (earthBuilder?.update(now, dt)) dirty = true;
    checkCity();
    if (mapStale && now - mapStale > 400) {
      mapStale = 0;
      miniBase.of = bigBase.of = null;
      drawMaps(true);
    }
    // 只有水在動的時候一秒 25 格就好
    if (!dirty && now - drawnAt > 38 && waterInView()) dirty = true;
    if (!dirty) return pace.rest();
    // 上一格也有畫才比（中間停著、剛進來街道還在蓋的不算）
    const settled = world === 'earth' ? taxiReady : now - openedAt > 10_000;
    if (settled && drawnAt === frameWas ? pace.frame(now - frameWas) : (pace.rest(), false)) setFine();
    drawnAt = now;
    // 眼睛的高度還在跟上：下一格再畫
    dirty = updateCamera(dt);
    if (import.meta.env.DEV && devCam) {
      camera.position.set(devCam[0], devCam[2], -devCam[1]);
      camera.rotation.set(devCam[4], -devCam[3], 0);
      skyGroup.position.copy(camera.position);
    }
    drawLeash();
    placeGrass();
    skipTiny();
    if (bendU.value) bendScene();
    renderer.render(scene, camera);
    drawMaps();
    if (!ready && !earthCover && !cityCover) {
      ready = true;
      // 外面的「載入中」淡出，不用再從黑的亮起來
      if (o.onReady && fadeIn) {
        fadeIn = 0;
        cover('black', 0);
      }
      o.onReady?.();
    }
  };
  /**
   * 國館裡小東西（燈、椅子、欄杆…）離鏡頭遠到畫出來不到 2 個像素就不畫：開車到信義路那頭，國館還有一百多樣一直在畫。
   * 用 layers（鏡頭只看第 0 層），不動 visible（別的地方會開開關關）；鏡頭每走 15 公尺看一次
   */
  const tinyAt = new THREE.Vector3(Infinity, 0, 0);
  const tinyBall = new THREE.Sphere();
  function skipTiny(): void {
    if (tinyAt.distanceToSquared(camera.position) < 225) return;
    tinyAt.copy(camera.position);
    const px = (root.clientHeight * renderer.getPixelRatio()) / Math.tan((camera.fov * Math.PI) / 360);
    const live = new Set<THREE.Object3D>([skyGroup, dogRoot, ...(leash ? [leash.rope] : []), body, sun, sun.target, ...(taxi ? [taxi.car.group] : [])]);
    for (const top of scene.children) {
      // 有名字的（街道、101、作品、市政問題…）自己管
      if (top.name || live.has(top) || !top.visible) continue;
      top.traverseVisible((x) => {
        if (!(x instanceof THREE.Mesh) || x instanceof THREE.InstancedMesh || !x.frustumCulled) return;
        if (!x.geometry.boundingSphere) x.geometry.computeBoundingSphere();
        tinyBall.copy(x.geometry.boundingSphere!).applyMatrix4(x.matrixWorld);
        x.layers.set(tinyBall.radius * px < 2 * tinyBall.center.distanceTo(camera.position) ? 1 : 0);
      });
    }
  }
  // 本機開發時看作品用（正式網站沒有）：鏡頭放在哪裡 [東, 北, 高, 面向, 仰角]（弧度）、站到某個高度
  let devCam: [number, number, number, number, number] | null = null;
  const onScreen = (p: Pt | null, up: number): Pt | null => {
    if (!p) return null;
    const v = new THREE.Vector3(p[0], floorAt(p) + up, -p[1]).project(camera);
    return [((v.x + 1) / 2) * root.clientWidth, ((1 - v.y) / 2) * root.clientHeight];
  };
  if (import.meta.env.DEV)
    Object.assign(window, {
      p3dDev: {
        big: () => ({ c: [...bigView.c], mpp: bigView.mpp, css: bigCss, open: !bigMap.hidden, ptrs: bigPtrs.size, drag: bigDrag && { ...bigDrag }, pinch: !!bigPinch, at: (x: number, y: number) => bigAt(x, y) }),
        cam: (c: typeof devCam) => ((devCam = c), (dirty = true)),
        info: () => ({ ...renderer.info.render, works: builds?.group.visible }),
        gl: () => renderer,
        pace: () => ({ level: pace.level, px: renderer.getPixelRatio() }),
        tiny: () => {
          let [n, all] = [0, 0];
          scene.traverse((x) => x instanceof THREE.Mesh && (all++, x.layers.mask === 2 && n++));
          return { n, all };
        },
        scene: () => scene,
        camera: () => camera,
        ground: (p: Pt) => floorAt(p),
        city: () => earthCity,
        // 附近 m 公尺內讀到的街道馬上蓋完（截圖不用等），回傳還有幾格
        fill: (m = 850) => (earthCity?.load(pos), earthCity?.prebuild(pos, m, 1e6), (dirty = true), earthCity?.ready(pos, m) ? (earthCity.pending() ?? 0) : -1),
        earth: () => (earthCity ? { pending: earthCity.pending(), bounds: earthCity.bounds, up: fogZ, cover: earthCover, pos: [...pos] } : null),
        can: (p: Pt) => canStand(p),
        step: palStep,
        wild: () => wild,
        pal: () => (pal ? { leash: pal.leash, calling: pal.calling, at: pal.at, z: pal.z, mode: pal.mode, do: pal.seg.do, heading: pal.heading, you: pos, yaw, playing: pal.playing, excite: pal.excite, life: palLife(pal.at, 20) } : null),
        // 點小法、固定跟著你的小法的亂數（測試翻肚、搭腳、去聞東西）
        pet: () => petTheDog(),
        palLog: () => palLog.splice(0),
        palRand: (v: number) => pal && (pal.rand = () => v),
        palObj: () => pal,
        // 國館的小法現在這一段改成抬腳尿尿（看姿勢、水珠、濕印子；side 1 抬左腳）
        pee: (side = 1, ms = 6000) => {
          const now = performance.now();
          const d = xiaofa.now(now);
          xiaofa.seg = { ...d.seg, do: 'pee', from: d.at, to: d.at, start: now, ms, dir0: d.seg.dir, turn: undefined, pee: side, rise: 300, goal: undefined, via: undefined, face: undefined };
          return (dirty = true);
        },
        // 國館的小法在哪、在做什麼；你是不是在跟著牠（測試「跟著小法」）
        dog: () => ({ ...dogNow(performance.now()), you: [...pos], trailing, vel: [...vel] }),
        works: (on: boolean) => (builds && (builds.group.visible = on), (dirty = true)),
        // 小幫手、第一個作品在畫面上的哪裡（像素）
        him: () => onScreen(curBuilder()?.spot() ?? null, 0.4),
        build: () => onScreen(curBuilds()?.spots()[0]?.c ?? null, 3.4),
        // 地球的市政提案：讀到哪些、每一則畫哪一個；打開小幫手的面板（看某一個提案、替某一則想辦法）
        proposals: () => ({ ids: proposals.map((b) => b.id), shown: Object.fromEntries(shownNow), replaced: [...shownNow.keys()] }),
        openHelper: (id?: number, issue?: number, mode?: 'ask' | 'build') => curBuilder()?.open(proposals.find((b) => b.id === id), issue, mode),
        himAt: () => curBuilder()?.spot() ?? null,
        climb: () => (hold ? { ...hold, ...holdAt(hold), label: climbShown } : { label: climbShown }),
        climbPress: () => climbPress(),
        taxi: () => (taxi ? { mode: taxi.mode, ...taxi.at, s: taxi.s, len: taxi.path.len, door: taxi.door, side: taxi.side, you: sideOf(taxi.at, pos), off: taxiRoads?.off(taxi.at.at), label: taxiShown, auto: taxi.auto && { s: taxi.auto.s, len: taxi.auto.path.len, end: taxi.auto.path.pts[taxi.auto.path.pts.length - 1] } } : { label: taxiShown }),
        taxiPress: () => taxiPress(),
        ship: () => ({ ...(ship ?? {}), label: taxiShown, cabin, cam: camDist, eye: camera.position.toArray() }),
        shipTo: (at: Pt, z: number, h = 0) => ship && ((ship.f = { ...ship.f, at, z, h, v: 0, up: 0, turn: 0 }), (dirty = true)),
        woofCity: () => city,
        stands: (p: Pt) => standAt(p),
        // 站到那裡（車子留著）、叫的車停下來以前 m 公尺在哪裡
        you: () => [...pos],
        setWorld: (w: World) => setWorld(w),
        walkTo: (p: Pt, y: number) => ((pos = p), (feetY = eyeFloor = NaN), (yaw = y), (dirty = true)),
        taxiEnd: (m: number) => taxi && poseOn(taxi.path, taxi.path.len - m),
        kmh: () => kmh,
        issuePins: () => civic?.group.children.filter((c) => c instanceof THREE.Sprite).map((c) => c.visible),
        taxiSkip: (m: number) => taxi && (taxi.auto ? (taxi.auto.s = Math.max(0, taxi.auto.path.len - m)) : (taxi.s = Math.max(0, taxi.path.len - m))),
        jump: () => jump(),
        climbTo: (th: number, z: number) => startClimb({ on: 'wall', th, z }),
        ledgeTo: (i: number, p: Pt) => startClimb({ on: 'ledge', i, p }),
        face: (y: number, pt: number) => ((yaw = y), (pitch = pt), (dirty = true)),
        spots: () => ({ marks: spots?.marks().map((m) => ({ key: m.spot.key, at: m.at, pale: m.pale, radars: m.spot.radars, ...spots!.way(m.spot) })) ?? [], shown: spots?.group.children.filter((c) => c.visible).map((c) => c.renderOrder) ?? [] }),
        spotCard: (key: string) => spots?.open(key) ?? false,
        issueCard: (id: number) => civic?.open(id) ?? false,
        stand: (p: Pt, z: number, y: number, pt = 0) => (dropHold(), dropTaxi(), dropShip(), (pos = p), (feetY = eyeFloor = z), (yaw = y), (pitch = pt), (dirty = true)),
      },
    });
  applyWorld();
  frame = requestAnimationFrame(loop);
  panel();
  void loadMarks();

  let closed = false;
  active3D = { setWorld, openBigMap, canMap, world: () => world, close };
  function close(): void {
    if (closed) return;
    closed = true;
    active3D = null;
    setFeed(null);
    savePalSeen();
    if (pal) o.onDogHome?.();
    builder?.dispose();
    earthBuilder?.dispose();
    spots?.dispose();
    dropTaxi();
    dropShip();
    cancelAnimationFrame(frame);
    clearTimeout(hintTimer);
    stopFollow();
    ro.disconnect();
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('keyup', onKey, true);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('pagehide', onHide);
    remember();
    scene.traverse((x) => {
      if (x instanceof THREE.Mesh) {
        x.geometry.dispose();
        for (const m of Array.isArray(x.material) ? x.material : [x.material]) m.dispose();
      }
    });
    renderer.dispose();
    root.remove();
    o.onExit(ll(pos[0], pos[1]), world);
  }
  return close;
}
