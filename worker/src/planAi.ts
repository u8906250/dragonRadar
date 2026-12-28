/** 規劃「問 AI」兩種問法（planAsk.ts 改行程、planDraft.ts 從零排）共用的：輸出格式、讀欄位、地點的規則 */
import { STOP_NAME_MAX } from './plans';
import { sightTypes } from './sights';

export const str = { type: 'string' };
export const int = { type: 'integer' };
export const obj = (props: Record<string, unknown>) => ({ type: 'object', properties: props, required: Object.keys(props), additionalProperties: false });
export const list = (items: unknown) => ({ type: 'array', items });

export const cut = (v: unknown, n: number): string => (typeof v === 'string' ? [...v.replace(/[^\S\n]+/g, ' ').trim()].slice(0, n).join('') : '');
export const timeOf = (v: unknown): string | undefined => (typeof v === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : undefined);
export const stayOf = (v: unknown): number | undefined => (Number.isInteger(v) && Number(v) > 0 && Number(v) <= 1440 ? Number(v) : undefined);

const WEEK = '日一二三四五六';
export const dateText = (t: number): string => {
  const d = new Date(t);
  return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}（週${WEEK[d.getUTCDay()]}）`;
};
export const todayText = (now: number, local: string | null): string => `今天是 ${dateText((now + 8 * 3600) * 1000)}${local ? `，使用者那邊現在是 ${local}` : ''}。`;

/** 要在地圖上找的地方：名稱、種類；讀不出名稱是 null */
export function placeOf(e: Record<string, unknown>): { name: string; type: string; find: string[] } | null {
  const name = cut(e.name, STOP_NAME_MAX).replace(/\n/g, ' ');
  const type = cut(e.type, 20);
  const find = (Array.isArray(e.find) ? e.find : []).map((f) => cut(f, 80)).filter(Boolean).slice(0, 3);
  return name ? { name, type: sightTypes()[type] ? type : 'other', find } : null;
}
/** 名稱、種類、沒上網這幾條 */
export const placeRules = (): string => `- name 用台灣人看得懂的寫法（${STOP_NAME_MAX} 字以內）；find 是拿去地圖上找的名稱 1～3 個，英文和當地文字的正式名稱。
- type 只能是：${Object.entries(sightTypes()).map(([k, v]) => `${k}（${v}）`).join('、')}。
- 你沒有上網：營業時間、價格、評價、天氣可能變了，不要說成確定的，需要的話在 note 寫「先確認營業時間」。問到天氣、即時狀況，說要自己查。`;
