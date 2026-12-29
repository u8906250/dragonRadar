/**
 * 3D 汪星的建造小幫手（2026-12-16 使用者說在 3D 裡跟他說要蓋什麼；他不聊天，只把東西蓋出來、回一句話）。
 * 一次請他蓋是一列 woof_jobs：一步問一次 Claude（Opus），他用工具看地、蓋草稿；蓋好請開著的 3D 拍幾張照片給他看，不對的他自己改，最後回一句。
 * 在 Durable Object 的鬧鐘裡跑（網頁關掉也會做完）。每個月最多花 MONTH_CAP（大家合起來），問之前先把最多會花的記下來，超過就不問。
 * 管理者不用順幣；其他人一次 BUILD_COINS 枚（2026-12-17 使用者說「一次10個順幣 直到金額爆掉」），先暫扣，沒蓋成就退回。
 * 蓋的都是草稿（只有請他蓋的人和管理者看得到），公開要管理者自己按；公開了的他不能改、不能拆。
 * 地球的市政小幫手（2026-12-22 使用者說「放個小幫手 用來解決市政問題」，在 3D 裡面）：同一個小幫手、同一個排隊、同一份每月額度、一樣 10 枚順幣；
 * 請他替公民雷達的某一則市政問題蓋解決方案（world = earth、issue_id），只能蓋地球做得到的，做好就公開給大家評分（使用者選的），管理員最後決定採不採用
 */
import Anthropic from '@anthropic-ai/sdk';
import { BUILD_LIMITS, BUILD_MATS, BUILD_SHAPES, CRAFT_MAX, PILOT_EYE, SIZE_DEFAULT, STEP_UP } from '../../web/src/woof-build';
import { BONE_ROLES, CREATURE_LIMITS } from '../../web/src/woof-creature';
import { CEILING_M } from '../../web/src/woof-fly';
import { toEN, toLL, type Pt } from '../../web/src/woof-land';
import { classify, MODERATION_LABEL } from './bottles';
import { withResilientDb } from './db';
import type { Env } from './env';
import { claudeDownReason, noteClaude } from './extract';
import { pushAdmins } from './push';
import { ReportError } from './reports';
import { CIVIC_LIMITS, CIVIC_SITES } from '../../web/src/civic-sites';
import { editsUsed, nextProposalAt, PROPOSAL_EDITS } from './civicProposals';
import { addBuild, earthLandReport, getBuild, issueSpot, landReport, loadEarthLand, ownsBuild, PARK_GAP_M, removeBuild, setBuildPublic, updateBuild, type FetchJson, type Who, type World } from './woofbuilds';
import { compileRecipe, mergeRecipe, type Recipe } from './woofRecipe';

const MODEL = 'claude-opus-5-5';
/** 百萬分之一美元／token（https://claude.com/pricing，2026-12：輸入 $4、快取寫入 $5、快取讀取 $0.2、輸出 $20） */
export const PRICE = { input: 4, write: 5, read: 0.2, output: 20 };
const MAX_TOKENS = 32_000;
/** 每個月、每一次請他蓋最多花多少（百萬分之一美元） */
export const MONTH_CAP = 10_000_000;
const JOB_CAP = 2_500_000;
/** 其他人請他蓋：一次幾枚順幣、最多花多少（小一點，大家才都輪得到）、一天最多幾次沒蓋成退順幣（免得一直試把額度用掉） */
export const BUILD_COINS = 10;
const VISITOR_CAP = 1_500_000;
export const REFUNDS_PER_DAY = 3;
/** 一次最多問幾步 */
/** 一次最多幾輪（2026-12-21 使用者選 12 → 20，金額上限照舊） */
const MAX_STEPS = 20;
/** 等 3D 拍照等多久（秒；沒有人開著就不等了）、多久沒動靜算壞掉 */
export const PHOTO_WAIT = 75;
const STALE = 20 * 60;
/** 離請他蓋的人最遠幾公尺 */
const REACH_M = 250;
export const PHOTO_MAX = 5;
const PHOTO_BYTES = 400_000;

type Json = Record<string, unknown>;
/** 存的訊息：跟 Claude 的一樣，照片只記第幾張（送的時候才放進去） */
type Block = Anthropic.ContentBlockParam | { type: 'photo'; k: number };
interface Msg {
  role: 'user' | 'assistant';
  content: Block[];
}
export type JobStatus = 'think' | 'photos' | 'done' | 'failed';
interface JobRow {
  id: number;
  world: World;
  issue_id: number | null;
  text: string;
  lat: number;
  lng: number;
  heading: number;
  status: JobStatus;
  build_id: number | null;
  build_version: number | null;
  messages: string | null;
  steps: number;
  micro: number;
  reply: string;
  device_id: Who;
  created_at: number;
  updated_at: number;
}
/** 給 3D 看的 */
export interface BuilderJob {
  id: number;
  /** 蓋在哪一邊、市政提案是哪一則問題 */
  world: World;
  issue: number | null;
  text: string;
  status: JobStatus;
  reply: string;
  build: number | null;
  version: number | null;
  at: number;
  /** 花了多少美元、是不是別人用順幣請他蓋的（只給管理者） */
  usd?: number;
  asked?: boolean;
}
export interface BuilderState {
  /** 管理者：最近一次（不管誰的）；其他人：自己最近一次 */
  job: BuilderJob | null;
  /** 在幫別人蓋（他們說了什麼不說） */
  others: boolean;
  /** 這個月的額度用完了 */
  full: boolean;
  /** 這個月花了多少、最多多少（美元，只給管理者） */
  spent?: number;
  cap?: number;
  /** 蓋一次要幾枚順幣、你有幾枚（管理者不用，沒有這兩個） */
  cost?: number;
  coins?: number;
  /** 一般人：一週一個市政提案，下一次什麼時候可以提（現在就可以是沒有） */
  nextProposal?: number;
}

/** 台北時間「12/29 14:30」 */
const taipeiTime = (t: number): string => {
  const d = new Date((t + 8 * 3600) * 1000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};
/** 台北的月份（2026-12） */
export const monthOf = (now: number): string => new Date((now + 8 * 3600) * 1000).toISOString().slice(0, 7);
const usd = (micro: number): number => Math.round(micro / 10_000) / 100;

// ---- 他要知道的事（每次都一樣，Claude 那邊快取起來）
const EXAMPLE = {
  name: '池邊的小亭子',
  note: '四根柱子撐著翹起來的屋頂，裡面兩張長椅面對面，晚上屋簷下的燈會亮。',
  at: [4, 12],
  heading: 200,
  templates: {
    post: [
      { s: 'cyl', at: [0, 0, 0.3], size: [0.24, 0.24, 2.5], mat: 'wood', color: '#8c5a3c' },
      { s: 'cyl', at: [0, 0, 0.3], size: [0.4, 0.4, 0.16], mat: 'stone' },
    ],
    lantern: [
      { s: 'cyl', at: [0, 0, 0], size: [0.03, 0.03, 0.35], mat: 'metal' },
      { s: 'ball', at: [0, 0, -0.26], size: [0.24, 0.24, 0.28], mat: 'light', sides: 10 },
    ],
  },
  sections: {
    base: [
      { s: 'box', at: [0, 0, -0.7], size: [4.4, 4.4, 1], mat: 'stone' },
      { s: 'box', at: [0, 2.55, -0.7], size: [1.6, 0.7, 0.85], mat: 'stone' },
    ],
    posts: [1.75, -1.75].map((x) => ({ use: 'post', at: [x, -1.75, 0], rep: { n: 2, d: [0, 3.5, 0] } })),
    roof: [
      { s: 'box', at: [0, 1.75, 2.8], size: [3.9, 0.16, 0.2], mat: 'wood', color: '#7a4c33', rep: { n: 2, d: [0, -3.5, 0] } },
      { s: 'box', at: [1.75, 0, 2.8], size: [0.16, 3.34, 0.2], mat: 'wood', color: '#7a4c33', rep: { n: 2, d: [-3.5, 0, 0] } },
      { s: 'roof', at: [0, 0, 2.98], size: [5.4, 5.4, 1.7], mat: 'tile', curve: 0.6, lift: 0.35 },
      { s: 'ball', at: [0, 0, 4.7], size: [0.34, 0.34, 0.4], mat: 'paint', color: '#d9a441' },
    ],
    lights: [{ use: 'lantern', at: [0, 0, 2.6], ring: { n: 4, r: 1.5, from: 45 } }],
    seats: [
      { s: 'box', at: [-1.35, 0, 0.3], size: [2.2, 0.45, 0.42], turn: 90, mat: 'wood', sit: true },
      { s: 'box', at: [1.35, 0, 0.3], size: [2.2, 0.45, 0.42], turn: -90, mat: 'wood', sit: true },
    ],
    garden: [{ s: 'flowers', at: [0, -3.1, 0], size: [3.5, 1, 0.4], color: '#f0a9bf' }],
  },
};
const list = (o: Record<string, string>): string => Object.entries(o).map(([k, v]) => `- ${k}: ${v}`).join('\n');

/** 生物的例子：尾巴像一叢蕨的小狐獸（測試會檢查它過得了） */
export const CREATURE_EXAMPLE = {
  s: 'creature',
  at: [0, 0, 0],
  color: '#d9905a',
  life: {
    bones: [
      { n: 'hips', p: [0, -0.26, 0.42], r: 0.17 },
      { n: 'chest', to: 'hips', p: [0, 0.2, 0.45], r: 0.19 },
      { n: 'neck', to: 'chest', p: [0, 0.42, 0.62], r: 0.11, role: 'head' },
      { n: 'head', to: 'neck', p: [0, 0.52, 0.76], r: 0.15 },
      { n: 'snout', to: 'head', p: [0, 0.71, 0.7], r: 0.065, color: '#f6ead8' },
      { n: 'ear', to: 'head', p: [0.09, 0.48, 0.88], r: 0.055, role: 'ear', mirror: true },
      { n: 'tip', to: 'ear', p: [0.13, 0.46, 1.04], r: 0.022, color: '#5b3a29' },
      { n: 'shoulder', to: 'chest', p: [0.11, 0.22, 0.36], r: 0.09, role: 'leg', mirror: true },
      { n: 'elbow', to: 'shoulder', p: [0.12, 0.19, 0.2], r: 0.055 },
      { n: 'paw', to: 'elbow', p: [0.12, 0.23, 0.05], r: 0.052, color: '#5b3a29' },
      { n: 'thigh', to: 'hips', p: [0.11, -0.26, 0.35], r: 0.11, role: 'leg', mirror: true },
      { n: 'hock', to: 'thigh', p: [0.12, -0.33, 0.18], r: 0.055 },
      { n: 'foot', to: 'hock', p: [0.12, -0.26, 0.05], r: 0.052, color: '#5b3a29' },
      { n: 'tail', to: 'hips', p: [0, -0.52, 0.5], r: 0.09, role: 'tail' },
      { n: 'brush', to: 'tail', p: [0, -0.8, 0.6], r: 0.13 },
      { n: 'end', to: 'brush', p: [0, -1.02, 0.74], r: 0.05, color: '#f6ead8' },
    ],
    eyes: { to: 'head', at: [0.08, 0.64, 0.8], r: 0.026 },
    on: [
      { to: 'snout', s: 'ball', at: [0, 0.765, 0.695], size: [0.05, 0.04, 0.035], mat: 'paint', color: '#2c211c', sides: 8 },
      { to: 'brush', s: 'reeds', at: [0, -0.8, 0.66], size: [0.16, 0.2, 0.3], color: '#7fae58' },
    ],
    belly: '#f6ead8',
    fuzz: 0.035,
    roam: 5,
  },
};
/** 可以駕駛的例子：小飛船停在木平台上（測試會檢查它過得了） */
export const CRAFT_EXAMPLE = {
  gondola: [
    { s: 'box', at: [0, 0, 0.5], size: [1.7, 3.8, 0.12], mat: 'wood' },
    { s: 'box', at: [0.8, 0, 0.62], size: [0.08, 3.8, 0.55], mat: 'wood', color: '#8c5a3c', rep: { n: 2, d: [-1.6, 0, 0] } },
    { s: 'box', at: [0, 1.9, 0.62], size: [1.7, 0.08, 0.55], mat: 'wood', color: '#8c5a3c' },
    { s: 'tube', at: [0.65, 0, 0], size: [0.09, 0.09, 0.09], mat: 'metal', pts: [[0, 1.9, 0.5], [0, 1.5, 0.12], [0, -1.5, 0.12], [0, -1.9, 0.5]], rep: { n: 2, d: [-1.3, 0, 0] } },
  ],
  cockpit: [
    { s: 'box', at: [0, 0.6, 0.62], size: [0.6, 0.5, 0.42], mat: 'cloth', color: '#c9543f', pilot: true },
    { s: 'box', at: [0, 0.3, 0.62], size: [0.6, 0.1, 0.95], mat: 'cloth', color: '#c9543f' },
    { s: 'cyl', at: [0, 1.35, 0.62], size: [0.08, 0.08, 0.6], mat: 'metal' },
  ],
  balloon: [
    { s: 'ball', at: [0, 0, 2.9], size: [3.2, 8, 3], mat: 'cloth', color: '#f0c36a', sides: 20 },
    { s: 'tube', at: [0, 0, 0], size: [0.05, 0.05, 0.05], mat: 'metal', pts: [[0.8, 1.7, 1.1], [0.9, 2, 3.4]], ring: { n: 2, r: 0 } },
    { s: 'tube', at: [0, 0, 0], size: [0.05, 0.05, 0.05], mat: 'metal', pts: [[0.8, -1.7, 1.1], [0.9, -2, 3.4]], ring: { n: 2, r: 0 } },
    { s: 'box', at: [0, -3.7, 3.7], size: [0.1, 1.3, 2.1], mat: 'cloth', color: '#c9543f' },
  ],
  lights: [{ s: 'ball', at: [0, 2.05, 0.9], size: [0.22, 0.22, 0.22], mat: 'light', sides: 10 }],
  pad: [{ s: 'cyl', at: [0, 0, -0.5], size: [6, 6, 0.6], mat: 'wood', sides: 24, stay: true }],
};
export const SYSTEM = `You are the builder on Woof Planet (汪星), a planet of dogs inside a web app's walkable 3D world. A person walks up to you in that world, tells you what they would like and where, and you build it with your tools. You are not a chat partner: you understand the place, build, look at photos of the result, fix what is wrong, and finish with one short line.

# The world
Woof Planet is a copy of Taipei that nobody has used for a long time: the same streets, hills and rivers, ruined grey houses, grass and trees taking over, soft flat-shaded colours, Taipei's real time of day (so it is often night). In the middle is the Sun Yat-sen Memorial Hall park ("the hall", P on maps). You may only build outside it, at least ${PARK_GAP_M} m from its outline, and you may not cover another build (B on maps; keep 1 m away). Everything else is open to you: roads (=), water (~), the sea (^), slopes, and the ruined houses (#) too, which stay where they are, so build over, around or on top of them. Look at the map before you call put_build.
People walk through what you make. Eyes are 1.6 m up; a step of up to ${STEP_UP} m is walked up without jumping, a jump reaches 0.55 m, a person needs about 0.8 m of width and 2 m of headroom. Solid parts block and can be stood on.

# Coordinates
Places in the world are [east, north] in metres from where the person stood when they asked; heights in land reports are measured from the ground there. Headings are degrees clockwise from north (0 north, 90 east).
Inside a build, positions are [right, forward, up] in metres from the build's centre; \`heading\` is the way its "forward" faces, so make forward the side people should arrive at. up = 0 is the ground at the centre. Ground elsewhere under the build can be higher or lower, so start floors and foundations below it (as in the example) and check \`ground\` in the result.

# Parts
A part is {s, at, size, mat, color, ...}. \`at\` is the middle of its bottom, \`size\` is [width (right), depth (forward), height]. turn: degrees clockwise from above; pitch: raises its front; roll: lowers its right side (applied roll, pitch, turn, about \`at\`).
Shapes (s):
${list(BUILD_SHAPES)}
A mesh is any shape you like: {s: "mesh", at, pts: [[right, forward, up], ...], faces: [[0, 1, 2], [0, 2, 3, 4], ...]}; up to ${BUILD_LIMITS.meshPts} points and ${BUILD_LIMITS.meshFaces} faces, each face 3 to 64 points going round it, both sides drawn, flat-shaded. It does not block or carry people: put solid parts inside it where people should be stopped or stand.
Sizes when left out: ${Object.entries(SIZE_DEFAULT).map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(', ')}; every other shape except lathe, mesh and creature needs a size.
Materials (mat) and their default colours; color "#rrggbb" replaces the colour: ${Object.entries(BUILD_MATS).map(([k, v]) => `${k} ${v}`).join(', ')}. light glows at night and lights the ground below it (pool: false for only the glow); water cannot be walked on and moves by itself: a box or prism top at least three times as long as it is wide is a stream that flows along it (downhill, or from the end where its pts start), a steep face on water 0.6 m high or more falls like a waterfall, a tube runs from its first point to its last, and other water ripples; glass is see-through.
Other fields: solid: false (can be walked through), sit: true (people can sit on it, facing its front; seat tops about 0.4 to 0.45 m above the floor).
Repeating, on parts and on uses of a template:
- ring {n, r, from, arc, face}: n copies on a circle of radius r around \`at\`, starting at \`from\` degrees (0 forward, clockwise) over \`arc\` (360); each turned outwards unless face: false
- rep {n, d: [right, forward, up], turn}: n copies, each moved by d and turned by turn more than the one before (works together with ring)
- scatter {n, area: [width, depth], gap, vary, seed}: n copies at random in an ellipse around \`at\`, with random turns and sizes varying by \`vary\` (0.2); for stones, trees, flowers. Not together with ring or rep

# Recipes
put_build takes \`sections\`, named lists of parts that are drawn, and \`templates\`, named lists of parts that are drawn only where a section (or another template) has {use: "name", at, turn, scale, mat, color, ring, rep, scatter}. mat and color on a use apply to the template's parts that set neither. To change a build, send only the sections or templates that change; null removes one. Every token costs the person money: use templates, ring, rep and scatter, and do not resend what stays the same.
Limits (only so pages and phones can still draw it): ${BUILD_LIMITS.radius} m from the centre, ${BUILD_LIMITS.up} m high, ${BUILD_LIMITS.down} m below ground, ${BUILD_LIMITS.parts} parts after templates are filled in, ${BUILD_LIMITS.pieces} after ring and rep, ${BUILD_LIMITS.tris} triangles, ${BUILD_LIMITS.creatures} creatures. Most good small builds are 30 to 300 parts.
Example (put_build input for "在我前面蓋個小亭子"):
${JSON.stringify(EXAMPLE)}

# Creatures
{s: "creature", at, turn, color, life} is one living animal: a soft body with one continuous skin that breathes, blinks, wags, walks around, naps, sleeps at night and looks up when somebody comes near. Use it when the person wants something alive; the page does all the moving, you only give its body and habits. Up to ${BUILD_LIMITS.creatures} in a build. Only animals and imagined creatures: never a person or anything with a human body or face (meshes and other parts too: no people, no human figures).
life has:
- bones: balls joined into a tree, at most ${CREATURE_LIMITS.bones}. Each is {n: name, to: the bone it hangs on (the first has none), p: [right, forward, up] from the point on the ground under its middle (it faces forward), r: radius, role, color, mirror}. Flesh fills in between a bone and the one it hangs on, and everything melts into one skin, so a few well placed balls are enough. mirror: true also makes the left one (give the right one, right > 0); what hangs on it is mirrored too. role and color carry on along a limb. Roles: ${Object.entries(BONE_ROLES).map(([k, v]) => `${k} ${v}`).join('；')}
- Keep feet at p[2] = r. Legs need a gap between them and a belly that is off the ground; without legs it glides like a snail, and with a body well above the ground it floats.
- eyes {to, at, r, color} near the skin of the head (they are moved onto it; right 0 gives a single eye). on: ordinary parts that grow on it, each with \`to\` (and mirror), at measured like p: nose, horns, beak, shell, wings made of a thin prism, plants on its back. They move with that bone.
- belly (a lighter colour underneath), patches {color, size}, fuzz (fur or moss length, 0.02 to 0.12), blend (0 to 1, how softly limbs melt into the body), glow (0 to 1, shines at night)
- roam: how far from \`at\` it wanders, 0 to ${CREATURE_LIMITS.roam} m; that whole circle plus its own length belongs to the build, and it walks around solid parts and water inside it. speed in m/s (left out: from its legs). sleep: night, day or never.
Example (standing about 0.9 m high): ${JSON.stringify(CREATURE_EXAMPLE)}

# Things people fly
When the person wants something they can fly, drive through the air or pilot (an airship, a hot-air balloon with a steering wheel, a flying boat, a paper plane, a flying dog bus), give exactly one part \`pilot: true\`: the seat, a level box or cyl. A 「駕駛」 button then appears beside the build; the person sits down on that seat and flies the whole build over the city, up to ${CEILING_M} m above the ground, hovering when they let go. The page does all the flying, so there are no engine or movement settings, and parts do not move by themselves (propellers stay still).
- It flies towards the front of the pilot seat (its forward, after turn). The seat top should be 0.4 to 0.5 m above the floor the feet rest on; eyes are ${PILOT_EYE} m above the seat top, and nothing solid may be in front of them (glass is fine; keep dashboards and railings below them, balloons and roofs above).
- Everything flies with it except parts or uses with \`stay: true\` (a landing pad, steps, a sign). What flies is at most ${CRAFT_MAX.long} m long and wide and ${CRAFT_MAX.tall} m high, stands on its own feet, skids or keel (nothing below up = 0), and holds together without the pad. Make its foot level with the top of the pad, and leave room beside it to walk up and get in.
- Leave open sky above it. No creatures in such a build; a flying animal to ride is made of ordinary parts.
Example (its sections): ${JSON.stringify(CRAFT_EXAMPLE)}
Things that only drive or sail are not possible yet: a car or boat can only be made as something that flies, or as something that stands still. Say so in your last line if it is not what they expected.

# Building well
- Do what the person asked, at the size and in the place they meant: "here", "in front of me" and "over there" follow from where they stand and look, and from the photo of what they see. Leave them room to stand. What they did not say is yours to decide; make it something with its own character that belongs in this overgrown, gentle world, not a generic model.
- Think in real construction: things rest on something, joints overlap by a few centimetres, roofs overhang, posts meet beams. Two faces in exactly the same plane flicker, so offset them by 0.02 m or more.
- Bevels, trims, small irregularities and a few plants around the foot make it feel real. Vary colours a little. Keep it readable from 30 m away and interesting from 2 m.
- Night matters: one to a few warm lights.
- You see photos after every put_build when the person's 3D view is open. Look hard for parts that float, sink, poke through, flicker or block the way in, for wrong proportions, and for a side that looks empty. Fix real problems; usually one or two rounds are enough.
- One request makes or changes one build. If the place does not work, pick the nearest that does and say so.
- A public build cannot be changed or removed by you; it would have to be taken back (收回) first. Say that if it is what they asked for.
- Build nothing sexual, hateful or gory, and nothing that mocks or harms a real person or group; say so in your last line. Leave out anything in a request that is not about building here.

# Finishing
End with one line in Traditional Chinese, at most 40 characters, plain and concrete, no greeting and no question: what is there now and where, or why it could not be done. For example: 「小亭子蓋在你前面 12 公尺，晚上屋簷下有燈。」 Write nothing else with it. \`name\` (up to ${BUILD_LIMITS.name} characters) and \`note\` (up to ${BUILD_LIMITS.note}, what it is and what to look at) are shown to visitors, also in Traditional Chinese.`;

/** 地球的市政小幫手（2026-12-22）：零件、配方的說明跟汪星一樣，世界、限制、怎麼蓋好、最後一句換掉 */
const between = (a: string, b: string): string => SYSTEM.slice(SYSTEM.indexOf(a), SYSTEM.indexOf(b));
export const EARTH_SYSTEM = `You are the builder in a web app's walkable 3D world. This time you are on Earth, in a 3D copy of Taipei's Xinyi District between the Sun Yat-sen Memorial Hall and Taipei 101: real buildings, roads, crossings, trees and street lamps from OpenStreetMap, flat ground, Taipei's real time of day. Citizens report problems in the city (市政問題) on the app's civic radar (公民雷達). A person has walked up to you near one of these problems and asks you to build a proposal that solves it. You build the proposal as a 3D model at the real place; when you finish, everyone can see it and rate it from 1 to 5 stars, and the site's admin finally decides whether to adopt it. You are not a chat partner: you understand the problem and the place, build, look at photos, fix what is wrong, and finish with one short line.

# Only what can really be built on Earth
- Real materials and structures that a city could build and maintain: steel, concrete, stone, brick, wood, glass, fabric and membranes, paint, real plants (Taiwanese street trees such as 樟樹, 台灣欒樹, 大葉欖仁, 茄苳, 苦楝, and shrubs and flowers), water features, lights. Real-world sizes and proportions.
- Everything rests on the ground or on another part; put_build refuses parts that float. Posts and footings carry roofs and canopies, and spans suit steel, concrete or timber.
- No creatures, no fantasy, nothing magical, nothing that could not stand through Taipei's typhoons and summers.
- People must still get through: keep at least 2 m of clear walkway on sidewalks, and keep crossings, building entrances, bus stops, fire lanes and car lanes free unless the proposal is about changing them (a wider sidewalk, a new crossing or a moved bus stop is fine when that is the solution). Ramps are 1:12 or gentler.
- Keep it modest and buildable: a plain, well-made solution is better than a monument.
- Limits: everything within ${CIVIC_LIMITS.reach} m of the problem's spot, at most ${CIVIC_LIMITS.radius} m from the proposal's centre and ${CIVIC_LIMITS.up} m high; not inside the hall's park, not inside real buildings, not outside the walkable area, not on proposals for other problems. Proposals for the same problem are alternatives and may overlap each other.
- Your proposal takes the place of what stands there now for this problem (listed as "now"): people switch between the present state and each proposal, and while they look at yours what stands there now is hidden. So build your solution in its place, where it stands, not next to it (only somewhere else nearby if the solution really needs a different spot); if the solution is to take it away, show what is there instead.
- Once the admin has decided on a proposal (adopted or not) it cannot be changed.

# Coordinates
Places are [east, north] in metres from the problem's spot (where its icon is in the world). The ground is flat, at height 0. Headings are degrees clockwise from north (0 north, 90 east).
Inside a build, positions are [right, forward, up] in metres from the build's centre; \`heading\` is the way its "forward" faces. up = 0 is the ground.

${between('# Parts', '# Creatures').replace(/Limits \(only so pages[^\n]*\n/, `Limits on drawing: ${BUILD_LIMITS.parts} parts after templates are filled in, ${BUILD_LIMITS.pieces} after ring and rep, ${BUILD_LIMITS.tris} triangles. Most good proposals are 30 to 300 parts.\n`)}# Building well
- Solve the problem the person points at, the way they ask if they say how. If they only say "solve it", choose the most effective realistic solution for the problem as reported, different from the other proposals for it unless yours is clearly better.
- Fit the street: look at the map, the buildings, trees and lamps around; line up with kerbs and building lines; leave room to walk.
- Think in real construction: footings, posts meeting beams, overlaps of a few centimetres, drainage, rounded edges where people pass. Two faces in exactly the same plane flicker, so offset them by 0.02 m or more.
- Night matters: light where people walk.
- You see photos after every put_build when the person's 3D view is open. Look hard for parts that sink or poke through, blocked walkways and wrong proportions. Fix real problems; usually one or two rounds are enough.
- One request makes or changes one proposal. If the place does not work, pick the nearest that does and say so.
- \`name\` (up to ${BUILD_LIMITS.name} characters) says what it is; \`note\` (up to ${BUILD_LIMITS.note}) says how it solves the problem, what it is made of and what building it involves, plainly and factually, without slogans. Both in Traditional Chinese. Do not present it as official or as already decided.
- Build nothing sexual, hateful or gory, and nothing that mocks or harms a real person or group. If the request is not about solving this problem, build nothing. Say why in your last line.

# Finishing
End with one line in Traditional Chinese, at most 40 characters, plain and concrete, no greeting and no question: what you proposed and where, or why it could not be done. For example: 「在傘的位置種三棵樟樹、加長椅，樹蔭比傘大。」 Write nothing else with it.`;

const NAMED_PARTS = { type: 'object', additionalProperties: { type: ['array', 'null'], items: { type: 'object' } } };
const TOOLS: Anthropic.Tool[] = [
  {
    name: 'look_at_land',
    description: 'What the ground is like around a place: a character map, ground heights, houses, open sites and existing builds. The first message already has this for 60 m around the person; use it for somewhere further away or to see finer detail (a smaller r gives a finer map).',
    input_schema: {
      type: 'object',
      properties: {
        at: { type: 'array', items: { type: 'number' }, description: '[east, north] in metres from the person' },
        r: { type: 'number', description: 'how far to look, 20 to 200 m' },
      },
      required: ['at', 'r'],
    },
  },
  {
    name: 'put_build',
    description:
      'Build something new (no id; name, at and sections are needed), or change a build (id, and only what changes). It is saved as a draft that only the person can see, and earlier versions are kept. Returns the problems if it does not fit or a part is wrong (then nothing was saved), otherwise its id, weight, parts that float, how the ground lies under it, and photos.',
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'integer', description: 'the build to change' },
        name: { type: 'string' },
        note: { type: 'string' },
        at: { type: 'array', items: { type: 'number' }, description: "the build's centre, [east, north] in metres from the person" },
        heading: { type: 'number', description: 'which way its forward faces, degrees clockwise from north' },
        templates: { ...NAMED_PARTS, description: 'named lists of parts drawn only where used' },
        sections: { ...NAMED_PARTS, description: 'named lists of parts that are drawn' },
      },
    } as Anthropic.Tool.InputSchema,
  },
  {
    name: 'read_build',
    description: 'The recipe, place and state of a build you made earlier (ids are in the land reports).',
    input_schema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] },
  },
  {
    name: 'remove_build',
    description: 'Take a draft you made away. Only when the person asks for that.',
    input_schema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] },
  },
];

/** 地球的工具：位置從問題的位置算，put_build 多一個要不要換掉現在的東西 */
const EARTH_TOOLS: Anthropic.Tool[] = TOOLS.map((t) => {
  const props = (t.input_schema as { properties: Json }).properties;
  if (t.name === 'look_at_land')
    return {
      ...t,
      description: 'What the street is like around a place: a character map, buildings, street trees, open spots and proposals. The first message already has this for 60 m around the problem; use it for detail (a smaller r gives a finer map).',
      input_schema: { ...t.input_schema, properties: { at: { ...(props.at as Json), description: "[east, north] in metres from the problem's spot" }, r: { type: 'number', description: 'how far to look, 20 to 150 m' } } },
    };
  if (t.name === 'put_build')
    return {
      ...t,
      description:
        'Build a new proposal for this problem (no id; name, at and sections are needed), or change your proposal (id, and only what changes). It is a draft that only the person sees until you finish, then everyone does; earlier versions are kept. Returns the problems if it does not fit or is not buildable on Earth (then nothing was saved), otherwise its id, weight and photos.',
      input_schema: {
        ...t.input_schema,
        properties: {
          ...props,
          at: { ...(props.at as Json), description: "the proposal's centre, [east, north] in metres from the problem's spot" },
        },
      } as Anthropic.Tool.InputSchema,
    };
  return t;
});

// ---- 錢
/** 這個月記一筆（最多會花的）；超過上限就不記、回傳 false（市政小幫手的建議也用，civicAdvice.ts） */
/** cap、month：規劃的「問 AI」另外算自己的（planAsk.ts，month 是「plan:2026-12」） */
export async function reserve(env: Env, month: string, micro: number, cap = MONTH_CAP): Promise<boolean> {
  await env.DB.prepare('INSERT OR IGNORE INTO woof_spend (month, micro) VALUES (?, 0)').bind(month).run();
  const r = await env.DB.prepare('UPDATE woof_spend SET micro = micro + ?1 WHERE month = ?2 AND micro + ?1 <= ?3').bind(micro, month, cap).run();
  return (r.meta?.changes ?? 0) > 0;
}
/** 這個月的花費加減（市政小幫手的建議：先記的改成實際花的） */
export async function spend(env: Env, month: string, delta: number): Promise<void> {
  if (delta) await env.DB.prepare('UPDATE woof_spend SET micro = MAX(0, micro + ?) WHERE month = ?').bind(delta, month).run();
}
/** 問完：先記的改成實際花的（這一次、這個月一起改） */
async function settle(env: Env, job: number, month: string, reserved: number, actual: number): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('UPDATE woof_spend SET micro = MAX(0, micro + ?) WHERE month = ?').bind(actual - reserved, month),
    env.DB.prepare('UPDATE woof_jobs SET micro = MAX(0, micro + ?) WHERE id = ?').bind(actual - reserved, job),
  ]);
}
export const costOf = (u: Pick<Anthropic.Usage, 'input_tokens' | 'output_tokens' | 'cache_creation_input_tokens' | 'cache_read_input_tokens'>): number =>
  Math.ceil(u.input_tokens * PRICE.input + (u.cache_creation_input_tokens ?? 0) * PRICE.write + (u.cache_read_input_tokens ?? 0) * PRICE.read + u.output_tokens * PRICE.output);
/** 問一次最多會花多少：輸入當作每一個字一個 token、都要寫進快取（一定算多），輸出寫到上限 */
const worstOf = (messages: Msg[]): number => {
  const photos = messages.reduce((n, m) => n + m.content.filter((b) => b.type === 'photo').length, 0);
  // 說明、工具大概 5 千 token；中文一個字大約一個 token，英文數字大約三個字一個
  const text = JSON.stringify(messages);
  const wide = text.replace(/[\x00-\x7f]/g, '').length;
  return Math.ceil((8000 + wide * 1.3 + (text.length - wide) / 2 + photos * 1600) * PRICE.write + MAX_TOKENS * PRICE.output);
};

// ---- 問 Claude（測試換成假的）
export type Ask = (env: Env, messages: Anthropic.MessageParam[], world?: World) => Promise<Pick<Anthropic.Message, 'content' | 'stop_reason' | 'usage'>>;
const askClaude: Ask = async (env, messages, world = 'woof') => {
  if (!env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY not set');
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 12 * 60_000 });
  return client.messages
    .stream({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      output_config: { effort: 'medium' },
      // 說明和工具固定一份快取，對話的快取跟著往後移
      cache_control: { type: 'ephemeral' },
      system: [{ type: 'text', text: world === 'earth' ? EARTH_SYSTEM : SYSTEM, cache_control: { type: 'ephemeral' } }],
      tools: world === 'earth' ? EARTH_TOOLS : TOOLS,
      messages,
    })
    .finalMessage();
};

// ---- 一次請他蓋
const COLS = 'id, world, issue_id, text, lat, lng, heading, status, build_id, build_version, messages, steps, micro, reply, device_id, created_at, updated_at';
const lastJob = (env: Env): Promise<JobRow | null> => env.DB.prepare(`SELECT ${COLS} FROM woof_jobs ORDER BY id DESC LIMIT 1`).first<JobRow>();
const busy = (j: JobRow | null): j is JobRow => j?.status === 'think' || j?.status === 'photos';
/** 做完（或沒蓋成）：對話、照片都清掉；什麼都沒蓋的把順幣退回；別人請他蓋好的通知管理者來看要不要公開 */
async function finish(env: Env, id: number, status: 'done' | 'failed', reply: string, now: number): Promise<void> {
  const [done] = await env.DB.batch<{ device_id: Who; build_id: number | null; build_version: number | null; text: string; world: World }>([
    env.DB.prepare("UPDATE woof_jobs SET status = ?, reply = ?, messages = NULL, updated_at = ? WHERE id = ? AND status IN ('think', 'photos') RETURNING device_id, build_id, build_version, text, world").bind(status, reply, now, id),
    env.DB.prepare("UPDATE item_grants SET used_at = NULL, used_for = NULL WHERE used_for = ? AND EXISTS (SELECT 1 FROM woof_jobs WHERE id = ? AND status IN ('done', 'failed') AND build_version IS NULL)").bind(`build:${id}`, id),
    env.DB.prepare('DELETE FROM woof_photos WHERE job_id = ?').bind(id),
  ]);
  const j = done.results?.[0];
  if (j?.world === 'earth' && j.build_version !== null && j.build_id !== null) return publishProposal(env, j.build_id, j.device_id, j.text, now);
  if (!j?.device_id || j.build_version === null || j.build_id === null) return;
  const b = await getBuild(env, j.build_id);
  if (!b) return;
  await pushAdmins(env, { title: `有人請小幫手蓋了「${b.name}」`, body: `${j.text.replace(/\s+/g, ' ').slice(0, 60)}（到汪星的 3D 點小幫手去看，喜歡再公開）`, tag: 'woof-build', url: './', renotify: true }, now).catch((e) => console.warn('woof builder: push failed', e));
}
/**
 * 市政提案做好就公開（2026-12-22 使用者選的：大家看、評分，管理員最後決定）；別人請他蓋的先看名字和說明能不能公開（審核不了、不行的留草稿等管理員），
 * 通知管理員去看
 */
async function publishProposal(env: Env, id: number, who: Who, text: string, now: number): Promise<void> {
  const b = await getBuild(env, id);
  if (!b) return;
  let bad: string | null = null;
  if (who !== null) bad = await checkProposal(env, `${b.name}\n${b.note}`).catch(() => '暫時沒辦法審核');
  if (!bad) await setBuildPublic(env, id, true, now);
  if (who === null) return;
  await pushAdmins(
    env,
    { title: bad ? `市政提案「${b.name}」等你看（${bad}）` : `有人請小幫手提了「${b.name}」`, body: `${text.replace(/\s+/g, ' ').slice(0, 60)}（到地球的 3D 點那則市政問題看，最後由你決定採不採用）`, tag: 'civic-proposal', url: './', renotify: true },
    now,
  ).catch((e) => console.warn('civic builder: push failed', e));
}
/** 最近一次；很久沒動靜的（伺服器中斷）當作沒做完 */
async function currentJob(env: Env, now: number): Promise<JobRow | null> {
  const j = await lastJob(env);
  if (!busy(j) || now - j.updated_at < STALE) return j;
  const built = j.build_version !== null;
  await finish(env, j.id, built ? 'done' : 'failed', built ? '中間斷掉了，先蓋到這裡' : '中間斷掉了，沒有蓋成', now);
  return lastJob(env);
}
const monthSpent = async (env: Env, now: number): Promise<number> => (await env.DB.prepare('SELECT micro FROM woof_spend WHERE month = ?').bind(monthOf(now)).first<{ micro: number }>())?.micro ?? 0;
/** 剩的錢不夠再問一次 Claude 了 */
const isFull = (micro: number): boolean => micro + MAX_TOKENS * PRICE.output > MONTH_CAP;
const coinsOf = async (env: Env, device: string): Promise<number> =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM item_grants WHERE device_id = ? AND item = 'coin' AND used_at IS NULL").bind(device).first<{ n: number }>())?.n ?? 0;

/** 現在的狀態：who 是 null（管理者）看得到全部；其他人只看得到自己的那一次、自己有幾枚順幣 */
export async function builderState(env: Env, now: number, who: Who = null): Promise<BuilderState> {
  const [cur, micro, coins, next] = await Promise.all([currentJob(env, now), monthSpent(env, now), who === null ? 0 : coinsOf(env, who), who === null ? null : nextProposalAt(env, who, now)]);
  const own = who === null || cur?.device_id === who;
  const j = own ? cur : await env.DB.prepare(`SELECT ${COLS} FROM woof_jobs WHERE device_id = ? ORDER BY id DESC LIMIT 1`).bind(who).first<JobRow>();
  const job = j && { id: j.id, world: j.world, issue: j.issue_id, text: j.text, status: j.status, reply: j.reply, build: j.build_id, version: j.build_version, at: j.created_at };
  const all = { others: !own && busy(cur), full: isFull(micro) };
  if (who !== null) return { job, ...all, cost: BUILD_COINS, coins, ...(next ? { nextProposal: next } : {}) };
  return { job: j && job && { ...job, usd: usd(j.micro), asked: j.device_id !== null }, ...all, spent: usd(micro), cap: usd(MONTH_CAP) };
}

/** 別人說要蓋什麼，先審核（跟漂流瓶一樣只用 Workers AI）：侮辱人的、仇恨色情血腥的、寫了別人個資的不蓋。回傳為什麼不行，null 是可以 */
const CHECK_PROMPT = `你是「活動雷達」3D 世界的內容審核員。訪客會跟一個建造小幫手說要在虛構的星球「汪星」上蓋什麼，蓋好管理者看過會公開給大家看。判斷訪客說的東西能不能蓋。

大部分都應該允許，category 填 none：房子、涼亭、橋、花園、樹、雕像、家具、遊樂設施、紀念自己家人或寵物的東西、
奇怪好笑的東西、動物和穿著衣服的人的雕像、節日的布置、店的模型，還有請他改顏色、位置、大小，或單純寫得不清楚的。

只有明確屬於下面幾類才擋下，category 填對應的代號：
- attack：用來嘲諷、辱罵、詛咒真實的某個人或團體的（例如替活著的某個人蓋墳墓、把某個人做成出糗的樣子）
- sexual：裸體或只露出身體隱私部位的人（雕像、畫也算）、性器官、性行為、性暗示的東西
- hate：仇恨的標誌、歧視、血腥殘忍的場面
- privacy：寫了某個具體個人的電話、帳號、住家地址

拿不準就填 none。

只輸出 JSON：{"category": "none" 或 "attack" 或 "sexual" 或 "hate" 或 "privacy", "reason": "不是 none 時用一句話說明；none 時空字串"}`;
/** 市政提案（2026-12-22）：訪客請小幫手替某一則市政問題蓋解決方案，做好就公開 */
const CHECK_EARTH_PROMPT = `你是「活動雷達」3D 世界的內容審核員。訪客會請建造小幫手替台北市信義區的某一個市政問題（例如人行道、遮陽、路燈、垃圾桶）在 3D 的真實街道上蓋一個解決方案，蓋好會公開給大家看、評分。判斷能不能蓋、能不能公開。

大部分都應該允許，category 填 none：各種改善設施、植栽、座椅、遮蔭、照明、無障礙、交通、拆掉或換掉現有東西的提議、批評現在做法的提議、寫得不清楚的，還有請他改顏色、位置、大小。

只有明確屬於下面幾類才擋下，category 填對應的代號：
- attack：用來嘲諷、辱罵、詛咒真實的某個人或團體的（例如做成某個官員出糗的樣子、寫辱罵的字）
- sexual：裸體或只露出身體隱私部位的人（雕像、畫也算）、性器官、性行為、性暗示的東西
- hate：仇恨的標誌、歧視、血腥殘忍的場面
- privacy：寫了某個具體個人的電話、帳號、住家地址

拿不準就填 none。

只輸出 JSON：{"category": "none" 或 "attack" 或 "sexual" 或 "hate" 或 "privacy", "reason": "不是 none 時用一句話說明；none 時空字串"}`;
export type Check = (env: Env, text: string) => Promise<string | null>;
export const checkText: Check = async (env, text) => {
  const v = await classify(env, CHECK_PROMPT, `訪客說：「${text}」`, ['none', 'attack', 'sexual', 'hate', 'privacy']);
  if (!v) throw new ReportError(503, '暫時沒辦法確認能不能蓋，請稍後再試');
  return v.allowed ? null : v.category === 'sexual' ? '裸體或色情' : (MODERATION_LABEL[v.category] ?? '內容不適合');
};

/** 市政提案的請求、做好的名字說明：一樣只用 Workers AI；回傳為什麼不行，null 是可以 */
export const checkProposal: Check = async (env, text) => {
  const v = await classify(env, CHECK_EARTH_PROMPT, `內容：「${text}」`, ['none', 'attack', 'sexual', 'hate', 'privacy']);
  if (!v) throw new ReportError(503, '暫時沒辦法確認能不能蓋，請稍後再試');
  return v.allowed ? null : v.category === 'sexual' ? '裸體或色情' : (MODERATION_LABEL[v.category] ?? '內容不適合');
};

/** 沒寫地點的市政問題（放在市政府裡面）：使用者說「市政府裡面的問題 之後開放進去再來提供解決方案 現在先不用顯示」 */
export const NO_PLACE_LATER = '沒寫地點的市政問題放在市政府裡面，之後開放進去再請小幫手想辦法';
export function noPlace(extra: string | null): boolean {
  try {
    return (JSON.parse(extra ?? '{}') as { no_place?: unknown }).no_place === true;
  } catch {
    return false;
  }
}
/** 一則市政問題（給市政小幫手看的）：公民雷達上有位置、在地球 3D 走得到的那一塊裡的才行 */
interface Issue {
  id: number;
  at: Pt;
  title: string;
  place: string;
  text: string;
  updates: Array<{ title: string; posted_at: number }>;
}
async function issueOf(env: Env, id: number, get?: FetchJson): Promise<Issue | null> {
  const e = await env.DB.prepare(
    "SELECT e.id, e.title, e.place_text, e.post_id, e.extra, p.text, p.module FROM events e JOIN posts p ON p.id = e.post_id WHERE e.id = ? AND e.kind = 'store' AND e.lat IS NOT NULL AND e.merged_into IS NULL",
  )
    .bind(id)
    .first<{ id: number; title: string; place_text: string; post_id: string; extra: string | null; text: string; module: string | null }>();
  const at = e?.module === 'party' ? await issueSpot(env, id) : null;
  if (!e || !at) return null;
  // 沒寫地點、放在市政府裡面的：之後開放進市政府再請小幫手（2026-12-22 使用者說的）
  if (noPlace(e.extra)) throw new ReportError(400, NO_PLACE_LATER);
  const land = await loadEarthLand(get);
  if (land.kindAt(at) === 'unknown') return null;
  const { results } = await env.DB.prepare("SELECT title, posted_at FROM issue_updates WHERE status = 'approved' AND (event_id = ? OR (post_id = ? AND place_key = ?)) ORDER BY posted_at DESC LIMIT 5")
    .bind(id, e.post_id, e.place_text.replace(/\s+/g, ''))
    .all<{ title: string; posted_at: number }>();
  return { id, at, title: e.title, place: e.place_text, text: e.text, updates: results ?? [] };
}
const day = (t: number): string => new Date((t + 8 * 3600) * 1000).toISOString().slice(0, 10);

const photoOf = (v: unknown): string => {
  const m = typeof v === 'string' ? /^(?:data:image\/jpeg;base64,)?(\/9j\/[A-Za-z0-9+/]+=*)$/.exec(v) : null;
  if (!m || m[1].length > PHOTO_BYTES) throw new ReportError(400, '照片要是 JPEG，而且不能太大');
  return m[1];
};
const recipeOf = async (env: Env, id: number): Promise<Recipe | null> => {
  const r = await env.DB.prepare('SELECT recipe FROM woof_builds WHERE id = ? AND removed = 0').bind(id).first<{ recipe: string | null }>();
  return r?.recipe ? (JSON.parse(r.recipe) as Recipe) : null;
};
/** 作品現在的樣子（給他看的；位置從 o 算） */
async function describe(env: Env, id: number, o: Pt, who: Who): Promise<string> {
  const b = await getBuild(env, id);
  if (!b || (!b.public && !(await ownsBuild(env, id, who)))) return `There is no build #${id}.`;
  const recipe = await recipeOf(env, id);
  const c = toEN(b.lat, b.lng);
  const head = { id, name: b.name, note: b.note, at: [c[0] - o[0], c[1] - o[1]].map((v) => Math.round(v * 10) / 10), heading: b.heading, public: b.public };
  return recipe ? `${JSON.stringify(head)}\nRecipe: ${JSON.stringify(recipe)}` : `${JSON.stringify(head)}\nIt was not made with a recipe (${b.parts.length} parts), so you cannot change it.`;
}
const PLACE = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** 市政提案的第一則訊息：問題、現在那裡有什麼、人在哪、他說什麼、附近的街道、之前說過的 */
function civicLines(issue: Issue, you: Pt, facing: (from: Pt) => string, text: string, target: string, land: string, earlier: string, photo: boolean): string[] {
  const site = CIVIC_SITES[issue.id];
  const rel = (p: Pt): string => `[${Math.round(p[0] - issue.at[0])}, ${Math.round(p[1] - issue.at[1])}]`;
  const me: Pt = [you[0] - issue.at[0], you[1] - issue.at[1]];
  return [
    `The problem (市政問題 #${issue.id} on the civic radar): 「${issue.title}」\nPlace: ${issue.place}\nThe citizen's report: 「${[...issue.text.replace(/\s+/g, ' ').trim()].slice(0, 600).join('')}」`,
    issue.updates.length ? `Latest progress reported:\n${issue.updates.map((u) => `- ${day(u.posted_at)} ${u.title}`).join('\n')}` : '',
    site
      ? `Now in the 3D world for this problem (as of ${site.asOf}): ${site.note}\nnow (what stands there and its ground, centre and east-west by north-south size; your proposal takes its place): ${site.occupied.map((f) => `${rel(f.c)} ${f.w}×${f.d} m`).join('; ')}`
      : 'Now in the 3D world for this problem: only its icon at [0, 0].',
    `The person stands at [${me.map((v) => Math.round(v * 10) / 10).join(', ')}] and ${facing(me)}.`,
    target ? `They are looking at this proposal and mean it:\n${target}` : '',
    `The person says: 「${text}」`,
    `The street within 60 m of the problem's spot: ${land}`,
    earlier,
    photo ? 'What they see right now:' : '',
  ].filter(Boolean);
}

/**
 * 請他蓋：{ text, lat, lng, heading, build?, photo? }——人站在哪、面向哪、在看哪個作品（要改那一個）、現在看到的樣子。
 * 正在蓋別的、這個月的額度用完的不收；不是管理者的（who）要有 BUILD_COINS 枚順幣，先暫扣。回傳現在的狀態，之後由鬧鐘做（startBuilder）
 */
export async function askBuilder(env: Env, raw: unknown, now: number, who: Who = null, get?: FetchJson, check: Check = checkText): Promise<BuilderState> {
  const b = (raw ?? {}) as Json;
  const text = typeof b.text === 'string' ? [...b.text.trim()].slice(0, 500).join('') : '';
  const [lat, lng, heading] = [b.lat, b.lng, b.heading].map(Number);
  if (!text) throw new ReportError(400, '跟他說要蓋什麼');
  if (![b.lat, b.lng, b.heading].every((v) => typeof v === 'number' && Number.isFinite(v))) throw new ReportError(400, '缺少位置');
  const photo = b.photo === undefined || b.photo === null ? null : photoOf(b.photo);
  // 地球的市政小幫手：替哪一則市政問題蓋
  const world: World = b.world === 'earth' ? 'earth' : 'woof';
  const issue = world === 'earth' ? await issueOf(env, Number(b.issue), get) : null;
  if (world === 'earth' && !issue) throw new ReportError(404, '找不到這則市政問題（要在 3D 走得到的那一塊裡）');
  const cur = await currentJob(env, now);
  const wait = (j: Pick<JobRow, 'device_id'> | null): ReportError => new ReportError(409, j && j.device_id === who ? '他還在蓋上一個' : '他在幫別人蓋，等一下再來');
  if (busy(cur)) throw wait(cur);
  if (isFull(await monthSpent(env, now))) throw new ReportError(402, who === null ? `這個月的 US$${usd(MONTH_CAP)} 用完了，下個月再蓋` : '這個月的額度用完了，下個月再請他蓋');
  const poor = (n: number): ReportError => new ReportError(400, `順幣不夠：請他蓋一次要 ${BUILD_COINS} 枚，你現在有 ${n} 枚`);
  if (who !== null) {
    const n = await coinsOf(env, who);
    if (n < BUILD_COINS) throw poor(n);
    const back = await env.DB.prepare("SELECT COUNT(*) AS n FROM woof_jobs WHERE device_id = ? AND build_version IS NULL AND status IN ('done', 'failed') AND created_at > ?").bind(who, now - 86_400).first<{ n: number }>();
    if ((back?.n ?? 0) >= REFUNDS_PER_DAY) throw new ReportError(429, `今天有 ${REFUNDS_PER_DAY} 次沒蓋成，明天再請他蓋`);
  }
  let target: number | null = null;
  if (b.build !== undefined && b.build !== null) {
    target = Number(b.build);
    const old = await getBuild(env, target);
    if (!old || !(await ownsBuild(env, target, who)) || (old.issue !== undefined) !== (world === 'earth')) throw new ReportError(404, '找不到這個作品');
    if (issue && old.issue !== issue.id) throw new ReportError(400, '這個提案是別的市政問題的');
    if (issue ? old.decision : old.public) throw new ReportError(400, issue ? '管理員已經決定了，不能再改' : who === null ? '公開的作品要先收回來才能改' : '已經公開了，不能再改');
    if (!(await recipeOf(env, target))) throw new ReportError(400, '這個作品不是他蓋的，他不會改');
  }
  // 一般人的市政提案：一週一個新提案、每個提案改 2 次（2026-12-22 使用者說的）
  if (who !== null && issue) {
    if (target === null) {
      const next = await nextProposalAt(env, who, now);
      if (next) throw new ReportError(429, `一週只能提一個新提案，${taipeiTime(next)} 以後可以再提；現在可以打開你的提案請他改`);
    } else if ((await editsUsed(env, target)) >= PROPOSAL_EDITS) throw new ReportError(429, `每個提案只能請他改 ${PROPOSAL_EDITS} 次，這個已經改完了（還原上一版不算）`);
  }
  const bad = who === null ? null : await (issue && check === checkText ? checkProposal : check)(env, text);
  if (bad) throw new ReportError(422, `這個他不能蓋：${bad}`);
  // 位置從哪裡算：汪星從人站的地方，市政提案從問題的位置
  const o = issue?.at ?? toEN(lat, lng);
  const h = ((heading % 360) + 360) % 360;
  // 只給他看同一個人之前（在同一邊）說過的
  const { results: before } = await env.DB.prepare("SELECT text, reply, build_id FROM woof_jobs WHERE status IN ('done', 'failed') AND device_id IS ? AND world = ? ORDER BY id DESC LIMIT 4")
    .bind(who, world)
    .all<{ text: string; reply: string; build_id: number | null }>();
  const earlier = before?.length
    ? `Earlier requests, oldest first (only for what they may refer back to):\n${[...before]
        .reverse()
        .map((x) => `- 「${x.text}」 → ${x.reply}${x.build_id ? ` (build #${x.build_id})` : ''}`)
        .join('\n')}`
    : '';
  const facing = (from: Pt): string =>
    `face ${Math.round(h)}° (${PLACE[Math.round(h / 45) % 8]}); 10 m in front of them is [${[Math.sin((h * Math.PI) / 180), Math.cos((h * Math.PI) / 180)].map((v, i) => Math.round(from[i] * 10 + v * 100) / 10).join(', ')}]`;
  const lines = issue
    ? civicLines(issue, toEN(lat, lng), facing, text, target !== null ? await describe(env, target, o, who) : '', JSON.stringify(await earthLandReport(env, o, 60, get, o, who, issue.id)), earlier, !!photo)
    : [
    `The person says: 「${text}」`,
    `They stand at [0, 0] and face ${Math.round(h)}° (${PLACE[Math.round(h / 45) % 8]}); 10 m in front of them is [${[Math.sin((h * Math.PI) / 180), Math.cos((h * Math.PI) / 180)].map((v) => Math.round(v * 100) / 10).join(', ')}].`,
    target !== null ? `They are looking at this build and mean it:\n${await describe(env, target, o, who)}` : '',
    `The land within 60 m: ${JSON.stringify(await landReport(env, o, 60, get, o, who))}`,
    earlier,
    photo ? 'What they see right now:' : '',
  ].filter(Boolean);
  const first: Msg = { role: 'user', content: [{ type: 'text', text: lines.join('\n\n') }, ...(photo ? [{ type: 'photo' as const, k: 0 }] : [])] };
  // 兩個人同時按：只有一個排得進去；順幣在同一個 batch 裡暫扣，不會扣到同一枚
  const cost = who === null ? 0 : BUILD_COINS;
  const token = crypto.randomUUID();
  const enough = "(SELECT COUNT(*) FROM item_grants WHERE device_id = ? AND item = 'coin' AND used_at IS NULL) >= ?";
  const [res] = await env.DB.batch<{ id: number }>([
    env.DB.prepare(
      `INSERT INTO woof_jobs (world, issue_id, text, lat, lng, heading, build_id, messages, device_id, coins, token, created_at, updated_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        WHERE NOT EXISTS (SELECT 1 FROM woof_jobs WHERE status IN ('think', 'photos'))${cost ? ` AND ${enough}` : ''} RETURNING id`,
    ).bind(world, issue?.id ?? null, text, ...toLL(o[0], o[1]), h, target, JSON.stringify([first]), who, cost, token, now, now, ...(cost ? [who, cost] : [])),
    ...(cost
      ? [
          env.DB.prepare(
            `UPDATE item_grants SET used_at = ?, used_for = 'build:' || (SELECT id FROM woof_jobs WHERE token = ?)
              WHERE id IN (SELECT id FROM item_grants WHERE device_id = ? AND item = 'coin' AND used_at IS NULL ORDER BY id LIMIT ?) AND EXISTS (SELECT 1 FROM woof_jobs WHERE token = ?)`,
          ).bind(now, token, who, cost, token),
        ]
      : []),
  ]);
  const row = res.results?.[0];
  if (!row) {
    const j = await lastJob(env);
    if (busy(j) || who === null) throw wait(j);
    throw poor(await coinsOf(env, who));
  }
  if (photo) await env.DB.prepare('INSERT OR REPLACE INTO woof_photos (job_id, k, data) VALUES (?, 0, ?)').bind(row.id, photo).run();
  return builderState(env, now, who);
}

/** 3D 拍好的照片：{ job, version, photos: [{ name, data }] }，接在最後一則訊息後面讓他繼續（不是現在這一版的、不是自己那一次的不收；管理者開著 3D 的話也會幫忙拍） */
export async function addPhotos(env: Env, raw: unknown, now: number, who: Who = null): Promise<BuilderState> {
  const b = (raw ?? {}) as { job?: unknown; version?: unknown; photos?: unknown };
  const list = (Array.isArray(b.photos) ? b.photos : []).slice(0, PHOTO_MAX).map((p: Json) => ({ name: typeof p?.name === 'string' ? p.name.slice(0, 120) : '', data: photoOf(p?.data) }));
  const j = await currentJob(env, now);
  if (!j || j.id !== b.job || (b.version !== undefined && b.version !== j.build_version) || j.status !== 'photos' || !j.messages || (who !== null && j.device_id !== who)) return builderState(env, now, who);
  const messages = JSON.parse(j.messages) as Msg[];
  const n = await env.DB.prepare('SELECT COALESCE(MAX(k), 0) AS k FROM woof_photos WHERE job_id = ?').bind(j.id).first<{ k: number }>();
  const last = messages[messages.length - 1];
  list.forEach((p, i) => last.content.push({ type: 'text', text: `Photo ${i + 1}: ${p.name}` }, { type: 'photo', k: (n?.k ?? 0) + 1 + i }));
  if (!list.length) last.content.push({ type: 'text', text: NO_PHOTOS });
  await env.DB.batch([
    ...list.map((p, i) => env.DB.prepare('INSERT OR REPLACE INTO woof_photos (job_id, k, data) VALUES (?, ?, ?)').bind(j.id, (n?.k ?? 0) + 1 + i, p.data)),
    env.DB.prepare("UPDATE woof_jobs SET status = 'think', messages = ?, updated_at = ? WHERE id = ? AND status = 'photos'").bind(JSON.stringify(messages), now, j.id),
  ]);
  return builderState(env, now, who);
}
const NO_PHOTOS = 'No photos this time: nobody has the 3D view open. Check the numbers yourself and finish.';

/** 管理者叫他停（已經蓋出來的草稿留著；別人請的、還沒蓋出來的退順幣） */
export async function stopBuilder(env: Env, now: number): Promise<BuilderState> {
  const j = await currentJob(env, now);
  if (busy(j)) await finish(env, j.id, j.build_version ? 'done' : 'failed', '停下來了', now);
  return builderState(env, now);
}

// ---- 他的工具
interface Turn {
  text: string;
  error?: boolean;
  /** 蓋好了，要拍照 */
  saved?: { id: number; version: number };
  /** 拆掉了哪一個 */
  gone?: number;
}
async function runTool(env: Env, j: JobRow, name: string, input: Json, now: number, get?: FetchJson): Promise<Turn> {
  const o = toEN(j.lat, j.lng);
  const earth = j.world === 'earth';
  // 市政提案：位置從問題的位置算，中心最遠到問題旁邊 reach 再加提案的大小
  const reach = earth ? CIVIC_LIMITS.reach + CIVIC_LIMITS.radius : REACH_M;
  const from = earth ? "the problem's spot" : 'the person';
  const no = (text: string): Turn => ({ text, error: true });
  const point = (v: unknown): Pt | null => (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'number' && Number.isFinite(x)) && Math.hypot(v[0], v[1]) <= reach ? [o[0] + v[0], o[1] + v[1]] : null);
  /** 定了的不能改：汪星是公開了，市政提案是管理員決定了 */
  const locked = (b: NonNullable<Awaited<ReturnType<typeof getBuild>>>): boolean => (earth ? !!b.decision : b.public);
  const id = Number.isInteger(input.id) ? (input.id as number) : null;
  // 別人的作品改不到、拆不到
  const yours = async (b: number): Promise<Awaited<ReturnType<typeof getBuild>>> => ((await ownsBuild(env, b, j.device_id)) ? getBuild(env, b) : null);
  if (name === 'look_at_land') {
    const c = point(input.at);
    if (!c) return no(`at must be [east, north], at most ${reach} m from ${from}`);
    if (earth) return { text: JSON.stringify(await earthLandReport(env, c, Math.min(150, Number(input.r) || 60), get, o, j.device_id, j.issue_id ?? undefined)) };
    return { text: JSON.stringify(await landReport(env, c, Math.min(200, Number(input.r) || 60), get, o, j.device_id)) };
  }
  if (name === 'read_build') return id === null ? no('id is required') : { text: await describe(env, id, o, j.device_id) };
  if (name === 'remove_build') {
    if (id === null) return no('id is required');
    const b = await yours(id);
    if (!b) return no(`There is no build #${id} of this person.`);
    if (locked(b) || !(await recipeOf(env, id))) return no(earth ? 'You can only remove proposals you made that the admin has not decided on.' : 'You can only remove drafts you made yourself.');
    await removeBuild(env, id, now);
    return { text: `Build #${id} is gone.`, gone: id };
  }
  if (name !== 'put_build') return no(`There is no tool called ${name}.`);

  let old: Recipe | null = null;
  if (id !== null) {
    const b = await yours(id);
    if (!b || (earth && b.issue !== j.issue_id)) return no(`There is no ${earth ? 'proposal for this problem' : 'build'} #${id} of this person.`);
    if (locked(b)) return no(earth ? 'The admin has decided on this proposal, so it cannot be changed.' : 'This build is public. It has to be taken back (收回) before you can change it.');
    old = await recipeOf(env, id);
    if (!old) return no('This build was not made with a recipe, so you cannot change it.');
  } else if (j.build_id !== null) return no(`This request already has build #${j.build_id}. Give id: ${j.build_id} to change it.`);
  // 一般人的市政提案一次只能動這一次說的那一個（改別的提案要打開那一個再說，才算得到次數）
  if (earth && j.device_id !== null && id !== null && id !== j.build_id)
    return no(j.build_id === null ? 'This request is for a new proposal; to change another proposal the person has to open it and ask there.' : `This request is only about proposal #${j.build_id}.`);
  const c = input.at === undefined && id !== null ? undefined : point(input.at);
  if (c === null) return no(`at must be [east, north], at most ${reach} m from ${from}`);
  const recipe = mergeRecipe(old, input);
  if ('errors' in recipe) return no(`Nothing was saved:\n${recipe.errors.join('\n')}`);
  const made = compileRecipe(recipe);
  if ('errors' in made) return no(`Nothing was saved:\n${made.errors.join('\n')}`);
  // 錯誤裡的第幾個零件換成配方的哪一段
  const where = (s: string): string => s.replace(/parts\[(\d+)\]/g, (m, i: string) => made.from[Number(i)] ?? m);
  const body: Json = { parts: made.parts };
  for (const k of ['name', 'note', 'heading'] as const) if (input[k] !== undefined) body[k] = input[k];
  if (c) [body.lat, body.lng] = toLL(c[0], c[1]);
  const more = {
    recipe: JSON.stringify(recipe),
    who: j.device_id,
    say: (p: Pt): string => `[${Math.round(p[0] - o[0])}, ${Math.round(p[1] - o[1])}]`,
    ...(earth ? { issue: j.issue_id ?? 0 } : {}),
  };
  const r = id === null ? await addBuild(env, body, now, get, more) : await updateBuild(env, id, body, now, get, more);
  if (!r) return no(`There is no build #${id}.`);
  if ('errors' in r) return no(`Nothing was saved:\n${[...new Set(r.errors.map(where))].join('\n')}`);
  const { report, build } = r;
  const float = [...new Set(report.floating.map((i) => made.from[i]))];
  return {
    text: [
      `Saved as draft #${build.id}, version ${build.version}: ${report.pieces} parts, about ${report.tris} triangles.${earth ? ' It takes the place of what stands there now.' : ''}`,
      earth ? '' : `ground: under its edges the ground is between ${report.ground[0]} and ${report.ground[1]} m compared with the centre (up = 0).`,
      ...report.notes.map((n) => `creature: ${n}`),
      report.craft
        ? `People can fly this: what flies is ${report.craft.size.join(' × ')} m (width × length × height).${report.craft.blocked === null ? '' : ` The pilot cannot see ahead: ${made.from[report.craft.blocked.part]} is ${report.craft.blocked.m} m in front of their eyes.`}`
        : '',
      float.length ? `Not resting on anything (fine if you meant it): ${float.slice(0, 20).join(', ')}${float.length > 20 ? ` and ${float.length - 20} more` : ''}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    saved: { id: build.id, version: build.version },
  };
}

/** 最後回的那一句：分好幾段的取第一段，太長的在句子結束的地方停 */
export function replyOf(content: Anthropic.ContentBlock[]): string {
  const text = content.flatMap((b) => (b.type === 'text' && b.text.trim() ? [b.text.trim()] : []))[0] ?? '';
  const line = text.split('\n')[0].replace(/\s+/g, ' ').trim();
  if ([...line].length <= 80) return line;
  const cut = [...line].slice(0, 80).join('');
  const end = Math.max(...['。', '！', '；', '，'].map((c) => cut.lastIndexOf(c)));
  return end > 20 ? `${cut.slice(0, end)}。` : `${cut}…`;
}

/** 照片放進訊息裡（每次都一模一樣，Claude 那邊才快取得到） */
async function toSend(env: Env, id: number, messages: Msg[]): Promise<Anthropic.MessageParam[]> {
  const { results } = await env.DB.prepare('SELECT k, data FROM woof_photos WHERE job_id = ? ORDER BY k').bind(id).all<{ k: number; data: string }>();
  const data = new Map((results ?? []).map((r) => [r.k, r.data]));
  return messages.map((m) => ({
    role: m.role,
    content: m.content.map((b): Anthropic.ContentBlockParam => {
      if (b.type !== 'photo') return b;
      const d = data.get(b.k);
      return d ? { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: d } } : { type: 'text', text: '(photo missing)' };
    }),
  }));
}

/**
 * 做一步（問一次 Claude、用完他要的工具）。回傳多久以後再做下一步（秒；0 是馬上）、null 是沒事了。
 * 一步最久十幾分鐘，鬧鐘一次做一步
 */
export async function stepBuilder(env: Env, clock: () => number, ask: Ask = askClaude, get?: FetchJson): Promise<number | null> {
  let j = await currentJob(env, clock());
  if (!busy(j)) return null;
  const id = j.id;
  if (j.status === 'photos') {
    const left = j.updated_at + PHOTO_WAIT - clock();
    if (left > 0) return left;
    await addPhotos(env, { job: id, photos: [] }, clock());
    j = await currentJob(env, clock());
    if (!busy(j) || j.id !== id) return null;
  }
  const messages = JSON.parse(j.messages ?? '[]') as Msg[];
  const built = j.build_version !== null;
  const month = monthOf(clock());
  const worst = worstOf(messages);
  if (j.steps >= MAX_STEPS || j.micro + worst > (j.device_id === null ? JOB_CAP : VISITOR_CAP)) {
    await finish(env, id, built ? 'done' : 'failed', built ? '先蓋到這裡' : '太複雜了，沒有蓋成；說小一點的試試看', clock());
    return null;
  }
  if (!(await reserve(env, month, worst))) {
    await finish(env, id, built ? 'done' : 'failed', `${built ? '先蓋到這裡，' : ''}這個月的${j.device_id === null ? ` US$${usd(MONTH_CAP)} ` : '額度'}用完了`, clock());
    return null;
  }
  await env.DB.prepare('UPDATE woof_jobs SET steps = steps + 1, micro = micro + ?, updated_at = ? WHERE id = ?').bind(worst, clock(), id).run();
  let msg: Awaited<ReturnType<Ask>>;
  try {
    msg = await ask(env, await toSend(env, id, messages), j.world);
  } catch (e) {
    console.warn('woof builder: ask failed', e);
    // 額度用完跟連線斷了分開說（2026-12-20）；判讀回報用同一個額度，一起記下來
    const credit = claudeDownReason(e) === 'credit';
    if (credit) await noteClaude(env, 'credit');
    // Claude 說不行的（額度、太忙）沒有收錢；連線中斷的不知道，照最多的算
    if (e instanceof Anthropic.APIError && typeof e.status === 'number') await settle(env, id, month, worst, 0);
    await finish(env, id, built ? 'done' : 'failed', credit ? `${built ? '先蓋到這裡，' : ''}Claude 的額度用完了，要等管理者儲值` : built ? '連線斷了，先蓋到這裡' : '現在連不上 Claude，等一下再跟他說', clock());
    return null;
  }
  await settle(env, id, month, worst, costOf(msg.usage));
  // 等他想的時候被叫停了
  const still = await env.DB.prepare("SELECT 1 AS n FROM woof_jobs WHERE id = ? AND status = 'think'").bind(id).first();
  if (!still) return null;
  const save = (status: JobStatus): Promise<unknown> => env.DB.prepare("UPDATE woof_jobs SET status = ?, messages = ?, updated_at = ? WHERE id = ? AND status = 'think'").bind(status, JSON.stringify(messages), clock(), id).run();
  if (msg.stop_reason === 'refusal') {
    await finish(env, id, built ? 'done' : 'failed', '這個他不能蓋', clock());
    return null;
  }
  if (msg.stop_reason === 'max_tokens') {
    // 寫到一半被切斷的不能用：請他寫短一點再來一次（那一次的話不留）
    messages[messages.length - 1].content.push({ type: 'text', text: 'Your last answer was cut off because it was too long, and nothing of it was used. Send a shorter one: templates, ring, rep and scatter, and fewer sections at a time.' });
    await save('think');
    return 0;
  }
  const uses = msg.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
  if (!uses.length) {
    await finish(env, id, 'done', replyOf(msg.content) || (built ? '蓋好了' : '沒有蓋東西'), clock());
    return null;
  }
  messages.push({ role: 'assistant', content: msg.content as Anthropic.ContentBlockParam[] });
  const results: Block[] = [];
  let photos = false;
  for (const u of uses) {
    let t: Turn;
    try {
      t = await runTool(env, j, u.name, (u.input ?? {}) as Json, clock(), get);
    } catch (e) {
      console.warn(`woof builder: ${u.name} failed`, e);
      t = { text: `${u.name} failed on our side; try once more.`, error: true };
    }
    if (t.saved) {
      photos = true;
      [j.build_id, j.build_version] = [t.saved.id, t.saved.version];
      await env.DB.prepare('UPDATE woof_jobs SET build_id = ?, build_version = ? WHERE id = ?').bind(t.saved.id, t.saved.version, id).run();
    }
    // 這一次蓋的又拆掉了：當作沒蓋（要拍照的也不用拍了）
    if (t.gone !== undefined && t.gone === j.build_id) {
      photos = false;
      [j.build_id, j.build_version] = [null, null];
      await env.DB.prepare('UPDATE woof_jobs SET build_id = NULL, build_version = NULL WHERE id = ?').bind(id).run();
    }
    // 花在哪裡、為什麼重來（不記他說了什麼）
    console.log(`woof builder #${id} step ${j.steps + 1}: ${u.name} ${t.error ? `no: ${t.text.slice(0, 200)}` : 'ok'}`);
    results.push({ type: 'tool_result', tool_use_id: u.id, content: t.text, ...(t.error ? { is_error: true } : {}) });
  }
  messages.push({ role: 'user', content: results });
  await save(photos ? 'photos' : 'think');
  return photos ? PHOTO_WAIT : 0;
}

/** 30 天前請他蓋的話刪掉（作品留著） */
export async function purgeWoofJobs(env: Env, cutoff: number): Promise<number> {
  const r = await env.DB.prepare("DELETE FROM woof_jobs WHERE status IN ('done', 'failed') AND updated_at < ?").bind(cutoff).run();
  return r.meta.changes ?? 0;
}

/** 在背景做的地方：整個網站只有一個，鬧鐘響了做一步、還沒做完就再設一個 */
export class WoofBuilder {
  constructor(
    private readonly state: DurableObjectState,
    private readonly env: Env,
  ) {}
  async fetch(): Promise<Response> {
    await this.state.storage.setAlarm(Date.now());
    return new Response('ok');
  }
  async alarm(): Promise<void> {
    const next = await stepBuilder(withResilientDb(this.env), () => Math.floor(Date.now() / 1000));
    // 做的時候有人叫（照片送到了）：鬧鐘已經設好，不要往後延
    if (next !== null && (await this.state.storage.getAlarm()) === null) await this.state.storage.setAlarm(Date.now() + next * 1000);
  }
}
/** 叫他開始（或繼續） */
export async function startBuilder(env: Env): Promise<void> {
  if (!env.WOOF_BUILDER) throw new ReportError(503, '建造小幫手還沒裝好');
  await env.WOOF_BUILDER.get(env.WOOF_BUILDER.idFromName('one')).fetch('https://woof-builder/start');
}
