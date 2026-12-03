import { afterEach, describe, expect, it } from 'vitest';
import { ALL_STORE_TYPES, BOOK_TYPES, CUSTOM_ICONS, FOOD_SHOP_TYPES, glyphSvg, NOTICE_TYPES, PET_TYPES, registerCustomTypes, SIGHT_TYPES, STORE_GLYPH_MIN_SCALE, STORE_TYPES, storeColor, storeIconScale, topicChipSvg, topicGlyph, TOPIC_TYPES, typeColor } from '../src/topic-icons';

describe('店家圖示（v1.776）', () => {
  it('gives every store type a colour and activities none', () => {
    for (const t of [...ALL_STORE_TYPES, { key: 'other', label: '其他' }]) expect(storeColor(t.key)).toMatch(/^#[0-9a-f]{6}$/);
    for (const t of TOPIC_TYPES) expect(storeColor(t.key)).toBeNull();
    expect(storeColor(null)).toBeNull();
    // 台派雷達的店家類型顏色都不一樣
    const taipai = ['eat', 'cafe', 'drink', 'bar', 'book', 'shop', 'beauty', 'stay', 'clinic', 'other'].map(storeColor);
    expect(new Set(taipai).size).toBe(taipai.length);
    // 類型按鈕照同樣的顏色（圖例）
    expect(topicChipSvg('cafe')).toContain(`fill="${storeColor('cafe')}"`);
    // 活動類型也照類型上色（v1.849），每一類都不一樣；沒有類型顏色的（羽球）照主題的顏色
    expect(topicChipSvg('talk')).toContain(`fill="${typeColor('talk')}"`);
    const acts = TOPIC_TYPES.map((t) => typeColor(t.key));
    expect(acts.every((c) => /^#[0-9a-f]{6}$/.test(c ?? ''))).toBe(true);
    expect(new Set(acts).size).toBe(acts.length);
    expect(topicChipSvg('shuttle')).toContain('fill="var(--blip-activity)"');
  });
  it('shrinks store icons as the radar zooms out', () => {
    expect(storeIconScale(2)).toBe(1);
    expect(storeIconScale(8)).toBe(1);
    expect(storeIconScale(16)).toBeCloseTo(0.8);
    // 預設 50 km：一半，只畫有顏色的圓點
    expect(storeIconScale(50)).toBe(0.5);
    expect(storeIconScale(50)).toBeLessThan(STORE_GLYPH_MIN_SCALE);
    expect(storeIconScale(20)).toBeGreaterThan(STORE_GLYPH_MIN_SCALE);
    expect(storeIconScale(5000)).toBe(0.5);
    expect(storeIconScale(Infinity)).toBe(0.5);
  });
});

describe('管理者新增的類型（2026-11-30）', () => {
  const pet = { key: 'u_pet01', label: '寵物', scope: 'taipai' as const, icon: 'paw', color: '#4f46e5' };
  const hike = { key: 'u_hik01', label: '健行', scope: 'activity' as const, icon: 'leaf', color: '#0f766e' };
  afterEach(() => registerCustomTypes([]));
  it('adds store and activity types with their icon and color', () => {
    expect(registerCustomTypes([pet, hike])).toBe(true);
    expect(registerCustomTypes([pet, hike])).toBe(false);
    expect(STORE_TYPES.map((t) => t.key).slice(-2)).toEqual(['u_pet01', 'other']);
    expect(TOPIC_TYPES.at(-1)).toEqual({ key: 'u_hik01', label: '健行' });
    expect(topicGlyph('u_pet01')).toBe('u_pet01');
    expect(typeColor('u_pet01')).toBe('#4f46e5');
    expect(glyphSvg('u_pet01', '#fff')).toBe(glyphSvg('paw', '#fff'));
    // 活動的主題：名稱一樣的、主題裡有那個名稱的（內建的分不出來才看）
    expect(topicGlyph('健行')).toBe('u_hik01');
    expect(topicGlyph('親子健行')).toBe('u_hik01');
    expect(topicGlyph('市集')).toBe('market');
    expect(typeColor('u_hik01')).toBe('#0f766e');
  });
  it('removes deleted types', () => {
    registerCustomTypes([pet, hike]);
    expect(registerCustomTypes([hike])).toBe(true);
    expect(STORE_TYPES.some((t) => t.key === 'u_pet01')).toBe(false);
    expect(topicGlyph('u_pet01')).toBeNull();
    expect(STORE_TYPES.at(-1)!.key).toBe('other');
  });
  it('draws every icon you can pick', () => {
    for (const ic of CUSTOM_ICONS) expect(glyphSvg(ic.key, '#fff')).not.toBe('');
  });
});

describe('美食品味手動新增的店家類型（2026-11-30）', () => {
  afterEach(() => registerCustomTypes([]));
  it('每個類型都有圖示、顏色，飲料、酒吧跟台派共用', () => {
    for (const t of FOOD_SHOP_TYPES) {
      expect(topicGlyph(t.key)).toBe(t.key);
      expect(glyphSvg(t.key, '#fff')).not.toBe('');
      expect(storeColor(t.key)).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(ALL_STORE_TYPES.filter((t) => t.key === 'drink')).toHaveLength(1);
    expect(ALL_STORE_TYPES.find((t) => t.key === 'dessert')?.label).toBe('甜點');
    // 同一個雷達的顏色不重複
    const colors = FOOD_SHOP_TYPES.map((t) => storeColor(t.key));
    expect(new Set(colors).size).toBe(colors.length);
  });
  it('管理者新增的美食類型排在「其他」前面', () => {
    registerCustomTypes([{ key: 'u_hotpo', label: '火鍋', scope: 'food', icon: 'sun', color: '#4f46e5' }]);
    expect(FOOD_SHOP_TYPES.map((t) => t.key).slice(-2)).toEqual(['u_hotpo', 'other']);
    expect(STORE_TYPES.some((t) => t.key === 'u_hotpo')).toBe(false);
    expect(storeColor('u_hotpo')).toBe('#4f46e5');
    registerCustomTypes([]);
    expect(FOOD_SHOP_TYPES.some((t) => t.key === 'u_hotpo')).toBe(false);
  });
});

describe('寵物友善的店家類型、走失協尋（2026-12-03）', () => {
  afterEach(() => registerCustomTypes([]));
  it('每個店家類型都有圖示、顏色，餐廳、咖啡、住宿跟台派共用', () => {
    for (const t of PET_TYPES) {
      expect(topicGlyph(t.key)).toBe(t.key);
      expect(glyphSvg(t.key, '#fff')).not.toBe('');
      expect(storeColor(t.key)).toMatch(/^#[0-9a-f]{6}$/);
    }
    const colors = PET_TYPES.map((t) => storeColor(t.key));
    expect(new Set(colors).size).toBe(colors.length);
    for (const k of ['eat', 'cafe', 'stay']) expect(PET_TYPES.find((t) => t.key === k)?.label).toBe(STORE_TYPES.find((t) => t.key === k)?.label);
    expect(ALL_STORE_TYPES.filter((t) => t.key === 'eat')).toHaveLength(1);
    expect(ALL_STORE_TYPES.find((t) => t.key === 'vet')?.label).toBe('寵物醫院');
  });
  it('新的 key 不跟別的雷達、活動類型、新增類型的圖示重複', () => {
    const shared = new Set(['eat', 'cafe', 'stay', 'other']);
    const others = new Set([...STORE_TYPES, ...BOOK_TYPES, ...FOOD_SHOP_TYPES, ...SIGHT_TYPES, ...TOPIC_TYPES, ...CUSTOM_ICONS].map((t) => t.key));
    for (const t of [...PET_TYPES.filter((x) => !shared.has(x.key)), ...NOTICE_TYPES]) expect(others.has(t.key)).toBe(false);
  });
  it('走失、撿到、送養有自己的圖示和顏色，不算店家', () => {
    for (const t of NOTICE_TYPES) {
      expect(topicGlyph(t.key)).toBe(t.key);
      expect(glyphSvg(t.key, '#fff')).not.toBe('');
      expect(storeColor(t.key)).toBeNull();
      expect(typeColor(t.key)).toMatch(/^#[0-9a-f]{6}$/);
      expect(topicChipSvg(t.key)).toContain(`fill="${typeColor(t.key)}"`);
    }
    const colors = NOTICE_TYPES.map((t) => typeColor(t.key));
    expect(new Set(colors).size).toBe(colors.length);
  });
  it('寵物活動：義診、送養會算志工這一類', () => {
    expect(topicGlyph('義診')).toBe('care');
    expect(topicGlyph('送養會')).toBe('care');
    expect(topicGlyph('寵物市集')).toBe('market');
  });
  it('管理者新增的寵物友善類型排在「其他」前面', () => {
    registerCustomTypes([{ key: 'u_petpk', label: '狗公園', scope: 'dog', icon: 'paw', color: '#4f46e5' }]);
    expect(PET_TYPES.map((t) => t.key).slice(-2)).toEqual(['u_petpk', 'other']);
    expect(STORE_TYPES.some((t) => t.key === 'u_petpk')).toBe(false);
    expect(storeColor('u_petpk')).toBe('#4f46e5');
    expect(glyphSvg('u_petpk', '#fff')).toBe(glyphSvg('paw', '#fff'));
    registerCustomTypes([]);
    expect(PET_TYPES.some((t) => t.key === 'u_petpk')).toBe(false);
    expect(PET_TYPES.at(-1)!.key).toBe('other');
  });
});
