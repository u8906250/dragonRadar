import { afterEach, describe, expect, it } from 'vitest';
import { bookTypes, BOOKS_SPEC } from '../src/books';
import { addCustomType, CUSTOM_PALETTE, customTypes, deleteCustomType, loadCustomTypes, updateCustomType, setCustomTypes, type CustomType } from '../src/customTypes';
import { ACTIVITY_SPEC } from '../src/extract';
import { feedbackTopics } from '../src/feedback';
import { storeTypeName, storeTypesOf } from '../src/stores';
import { isStoreType, storeExtra, taipaiSpec } from '../src/taipai';
import { SEED_TAIPAI_WORDS } from '../src/taipaiWords';
import type { Env } from '../src/env';

/** 只有 settings 一列和 events 的 UPDATE 的假資料庫 */
function envWith(initial: CustomType[] = []): { env: Env; writes: Array<{ q: string; b: unknown[] }>; stored: () => CustomType[] } {
  let value = JSON.stringify(initial);
  const writes: Array<{ q: string; b: unknown[] }> = [];
  const env = {
    DB: {
      prepare: (q: string) => ({
        bind: (...b: unknown[]) => ({
          first: async () => (/FROM settings/.test(q) ? { value } : null),
          run: async () => {
            writes.push({ q, b });
            if (/INTO settings/.test(q)) value = b[1] as string;
            return { meta: { changes: /UPDATE events/.test(q) ? 3 : 1 } };
          },
        }),
      }),
    },
  } as unknown as Env;
  return { env, writes, stored: () => JSON.parse(value) as CustomType[] };
}

afterEach(() => setCustomTypes([]));

describe('管理者新增的類型', () => {
  it('adds a store type with an icon and an unused color, and every check sees it', async () => {
    const { env, stored } = envWith();
    const t = await addCustomType(env, { scope: 'taipai', label: '寵物 用品', icon: 'paw' }, ['餐廳小吃', '其他'], 1000);
    expect(t).toMatchObject({ label: '寵物用品', scope: 'taipai', icon: 'paw', color: CUSTOM_PALETTE[0] });
    expect(t.key).toMatch(/^u_[0-9a-z]{5}$/);
    expect(stored()).toHaveLength(1);
    // 判讀、回報檢查、名稱都看得到；「其他」還是最後一個
    expect(isStoreType(t.key)).toBe(true);
    expect(Object.keys(storeTypesOf('taipai')).at(-1)).toBe('other');
    expect(storeTypesOf('taipai')[t.key]).toBe('寵物用品');
    expect(storeTypesOf('books')[t.key]).toBeUndefined();
    expect(storeTypeName(t.key)).toBe('寵物用品');
    expect(storeExtra(t.key, null).type).toBe(t.key);
    const spec = taipaiSpec(SEED_TAIPAI_WORDS);
    expect(spec.system).toContain(`${t.key}（寵物用品）、other（其他）`);
    expect(JSON.stringify(spec.schema)).toContain(t.key);
    // 第二個同一個雷達的換下一個顏色
    const t2 = await addCustomType(env, { scope: 'taipai', label: '花店', icon: 'flower' }, [], 1001);
    expect(t2.color).toBe(CUSTOM_PALETTE[1]);
  });
  it('adds book and activity types to their own judging', async () => {
    const { env } = envWith();
    const b = await addCustomType(env, { scope: 'books', label: '外文書', icon: 'star' }, [], 1000);
    expect(bookTypes()[b.key]).toBe('外文書');
    expect(BOOKS_SPEC.system).toContain(`${b.key}（外文書）`);
    expect(JSON.stringify(BOOKS_SPEC.schema)).toContain(b.key);
    expect(ACTIVITY_SPEC.system).not.toContain('管理者新增的類型');
    await addCustomType(env, { scope: 'activity', label: '健行', icon: 'leaf' }, ['發放'], 1000);
    expect(feedbackTopics()).toContain('健行');
    expect(ACTIVITY_SPEC.system).toContain('管理者新增的類型：「健行」');
  });
  it('refuses bad names, duplicates and unknown icons', async () => {
    const { env } = envWith();
    const bad = (body: unknown, builtin: string[] = []) => addCustomType(env, body, builtin, 1000).then(() => 'ok', (e: Error) => e.message);
    expect(await bad({ scope: 'taipai', label: '', icon: 'paw' })).toMatch(/1～6/);
    expect(await bad({ scope: 'taipai', label: '一二三四五六七', icon: 'paw' })).toMatch(/1～6/);
    expect(await bad({ scope: 'taipai', label: '寵物', icon: 'rocket' })).toMatch(/圖示/);
    expect(await bad({ scope: 'shop', label: '寵物', icon: 'paw' })).toMatch(/scope/);
    expect(await bad({ scope: 'taipai', label: '健身', icon: 'paw' }, ['健身'])).toMatch(/已經有/);
    expect(await bad({ scope: 'activity', label: '健行活動', icon: 'leaf' })).toMatch(/活動/);
    expect(await bad({ scope: 'taipai', label: '寵物', icon: 'paw' })).toBe('ok');
    expect(await bad({ scope: 'taipai', label: '寵物', icon: 'star' })).toMatch(/已經有/);
    // 不同雷達可以同名
    expect(await bad({ scope: 'books', label: '寵物', icon: 'paw' })).toBe('ok');
  });
  it('deletes a store type and moves its stores back to 其他', async () => {
    const t: CustomType = { key: 'u_abcde', label: '寵物', scope: 'taipai', icon: 'paw', color: '#4f46e5', created_at: 1 };
    const { env, writes, stored } = envWith([t]);
    await loadCustomTypes(env, true);
    expect(customTypes('taipai')).toHaveLength(1);
    expect(await deleteCustomType(env, 'u_abcde', 2000)).toEqual({ removed: true, reverted: 3 });
    expect(writes.some((w) => /UPDATE events SET extra = json_set\(extra, '\$\.type', 'other'\)/.test(w.q) && w.b[1] === 'u_abcde')).toBe(true);
    expect(stored()).toEqual([]);
    expect(isStoreType('u_abcde')).toBe(false);
    expect(await deleteCustomType(env, 'u_zzzzz', 2000)).toEqual({ removed: false, reverted: 0 });
  });
});

describe('新增的類型改名（2026-12-01）', () => {
  const base: CustomType[] = [
    { key: 'u_s0b8r', label: '工作室', scope: 'taipai', icon: 'house', color: '#be185d', created_at: 1 },
    { key: 'u_hik01', label: '健行', scope: 'activity', icon: 'leaf', color: '#0f766e', created_at: 1 },
    { key: 'u_ak3k2', label: '占星占卜', scope: 'taipai', icon: 'moon', color: '#0f766e', created_at: 1 },
  ];
  /** envWith 加上 batch（活動改名要一起改活動的主題） */
  const withBatch = () => {
    const w = envWith(base);
    const batched: string[] = [];
    (w.env.DB as unknown as { batch: (s: unknown[]) => Promise<unknown[]> }).batch = async (s) => {
      batched.push(...s.map(String));
      return [];
    };
    return { ...w, batched };
  };
  it('renames a store type: same key, icon and color, stores keep the type', async () => {
    const { env, stored, writes } = withBatch();
    const t = await updateCustomType(env, 'u_s0b8r', { label: '工作 空間' }, ['餐廳小吃', '其他'], 2000);
    expect(t).toEqual({ ...base[0], label: '工作空間' });
    expect(stored().map((x) => x.label)).toEqual(['工作空間', '健行', '占星占卜']);
    expect(writes.some((x) => /UPDATE events/.test(x.q))).toBe(false);
    expect(customTypes('taipai').map((x) => x.label)).toContain('工作空間');
  });
  it('renames an activity type and its events’ topics', async () => {
    const { env } = withBatch();
    const prepared: Array<{ q: string; b: unknown[] }> = [];
    const prepare = env.DB.prepare.bind(env.DB);
    (env.DB as unknown as { prepare: (q: string) => unknown }).prepare = (q: string) => {
      const st = prepare(q) as { bind: (...b: unknown[]) => unknown };
      return { ...st, bind: (...b: unknown[]) => (prepared.push({ q, b }), st.bind(...b)) };
    };
    await updateCustomType(env, 'u_hik01', { label: '登山' }, [], 2000);
    expect(prepared.find((x) => /UPDATE events/.test(x.q))?.b).toEqual(['登山', 2000, '健行']);
    expect(prepared.find((x) => /UPDATE manual_fixes/.test(x.q))?.b).toEqual(['登山', '健行']);
  });
  it('changes the icon (keeps the name, key and color)', async () => {
    const { env, stored } = withBatch();
    const t = await updateCustomType(env, 'u_s0b8r', { icon: 'people' }, [], 2000);
    expect(t).toEqual({ ...base[0], icon: 'people' });
    expect(stored()[0].icon).toBe('people');
    const bad = (body: unknown) => updateCustomType(env, 'u_s0b8r', body, [], 2000).then(() => 'ok', (e: Error) => e.message);
    expect(await bad({ icon: 'rocket' })).toMatch(/圖示/);
    expect(await bad({})).toMatch(/名稱或圖示/);
    expect(await bad({ label: '共融空間', icon: 'bread' })).toBe('ok');
    expect(stored()[0]).toMatchObject({ label: '共融空間', icon: 'bread' });
  });
  it('checks the name like adding one', async () => {
    const { env } = withBatch();
    const bad = (key: string, label: string, builtin: string[] = []) => updateCustomType(env, key, { label }, builtin, 2000).then(() => 'ok', (e: Error) => e.message);
    expect(await bad('u_s0b8r', '占星占卜')).toMatch(/已經有/);
    expect(await bad('u_s0b8r', '咖啡甜點', ['咖啡甜點'])).toMatch(/已經有/);
    expect(await bad('u_s0b8r', '')).toMatch(/1～6/);
    expect(await bad('u_s0b8r', '一二三四五六七')).toMatch(/1～6/);
    expect(await bad('u_hik01', '登山活動')).toMatch(/活動/);
    expect(await bad('u_nope1', '工作空間')).toMatch(/沒有這個類型/);
    // 同一個雷達以外的同名沒關係
    expect(await bad('u_hik01', '工作室')).toBe('ok');
  });
});
