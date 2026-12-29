import { describe, expect, it } from 'vitest';
import { editSummary, reportModules, submitLink } from '../src/reports';
import { ISSUE_TYPES, PARTY_SPEC, normalizeParty } from '../src/party';
import { moduleSpec } from '../src/events';
import { ADMIN_ONLY_MODULES, isStoreModule, MODULE_IDS, REVIEW_MODULES } from '../src/modules';
import { isStoreTypeOf, storeTypeName } from '../src/stores';
import { STORE_TYPES } from '../src/taipai';
import { BOOK_TYPES } from '../src/books';
import { FOOD_SHOP_TYPES } from '../src/food';
import { SIGHT_TYPES } from '../src/sights';
import { PET_TYPES } from '../src/pets';
import { setCustomTypes } from '../src/customTypes';

describe('政黨雷達的市政問題（2026-12-06）', () => {
  it('reads each issue with its place and type, without opening hours', () => {
    const r = normalizeParty({
      is_event: true,
      reason: null,
      tags: ['人行道', '坑洞'],
      events: [
        { name: '民生東路三段人行道坑洞', type: 'road', place_text: '民生東路三段', place_query: '台北市 民生東路三段', confidence: 0.9 },
        { name: '青年公園溜滑梯損壞', type: 'GREEN', place_text: null, place_query: null, confidence: 0.8, hours: '每天 08:00–17:00' },
        { name: '', type: 'flood', place_text: null, place_query: null, confidence: 0.9 },
      ],
    });
    expect(r?.events).toHaveLength(2);
    expect(r?.events[0]).toMatchObject({ kind: 'store', title: '民生東路三段人行道坑洞', place_query: '台北市 民生東路三段', start_at: null, spot: false });
    expect(r?.events[0].extra).toMatchObject({ type: 'road', hours: null });
    // 類型大小寫不分；模型多給的營業時間不收
    expect(r?.events[1]).toMatchObject({ title: '青年公園溜滑梯損壞', place_text: null, place_query: null, extra: { type: 'green', hours: null } });
    expect(r?.events[1].extra).not.toHaveProperty('from_profile');
    expect(r?.events[1].extra).not.toHaveProperty('no_place');
    // 地點剛好跟標題一樣的照樣當地點
    expect(normalizeParty({ is_event: true, reason: null, tags: [], events: [{ name: '青年公園', type: 'green', place_text: '青年公園', place_query: null, confidence: 0.9 }] })?.events[0]).toMatchObject({ place_text: '青年公園' });
    expect(r?.tags).toEqual(['人行道', '坑洞']);
  });
  it('keeps the reason when it is not an issue, and only takes issue types', () => {
    expect(normalizeParty({ is_event: false, reason: '沒寫地點', tags: [], events: [{ name: 'x', type: 'road', place_text: 'y', place_query: null, confidence: 0.9 }] })).toMatchObject({ is_event: false, reason: '沒寫地點', events: [] });
    expect(normalizeParty({ is_event: true, reason: null, tags: [], events: [{ name: 'x', type: 'cafe', place_text: 'y', place_query: null, confidence: 0.9 }] })?.events[0].extra).toMatchObject({ type: 'other' });
  });
  it('has its own type keys (other is shared) and is a store radar', () => {
    for (const types of [STORE_TYPES, BOOK_TYPES, FOOD_SHOP_TYPES, SIGHT_TYPES, PET_TYPES]) expect(Object.keys(ISSUE_TYPES).filter((k) => k !== 'other' && k in types)).toEqual([]);
    expect(storeTypeName('flood')).toBe('淹水排水');
    expect(isStoreTypeOf('party', 'traffic')).toBe(true);
    expect(isStoreTypeOf('party', 'cafe')).toBe(false);
    expect(isStoreTypeOf('taipai', 'traffic')).toBe(false);
    expect(MODULE_IDS).toContain('party');
    expect(isStoreModule('party')).toBe(true);
    expect(reportModules('true')).toContain('party');
    expect(moduleSpec('party')).toBe(PARTY_SPEC);
    expect(PARTY_SPEC.system).toContain('不是要政府處理的問題不收');
    expect(PARTY_SPEC.system).toContain('不寫誰提出、不評論、不寫政黨');
    expect(JSON.stringify(PARTY_SPEC.schema)).toContain('"noise"');
    expect(JSON.stringify(PARTY_SPEC.schema)).not.toContain('hours');
  });
  it('writes the edit note without store words', () => {
    const after = [{ title: '台北101西南角遮陽傘', place: '台北101西南角', lat: null, lng: null, startAt: 0, endAt: null, hours: null, storeType: 'other' }];
    const note = editSummary([], after as never, [true], '個', [], false, null, '標題');
    expect(note).toBe('改了標題「台北101西南角遮陽傘」、類型「其他」、地點「台北101西南角」');
    // 其他店家的雷達照舊
    expect(editSummary([], after as never, [true], '家')).toContain('店名「台北101西南角遮陽傘」');
    expect(editSummary([], after as never, [true], '家')).toContain('營業時間（拿掉）');
  });
  // 2026-12-11 使用者說公民雷達的回報開放給所有人，一樣送給管理者審核（confirmLink 送審核另外測，admin-taipai.test.ts）
  it('lets anyone report to the party radar, and sends non-admin reports to review', async () => {
    expect(ADMIN_ONLY_MODULES).not.toContain('party');
    expect(REVIEW_MODULES).toContain('party');
    const env = { REPORTS_ENABLED: 'true' } as never;
    // 一般人、管理者都照常往下走（這裡沒有資料庫，走到讀貼文才失敗，不是 403）
    for (const admin of [false, true]) await expect(submitLink(env, 'https://example.com/x', 'ip', 0, 'dev', 'party', admin)).rejects.not.toMatchObject({ status: 403 });
  });
});

describe('沒寫地點的市政問題放在台北市政府裡面（2026-12-22）', () => {
  it('每個位置都在市政府大樓（地球 3D 的那幾棟）裡面，不同的 key 會錯開', async () => {
    const { cityHallSpot } = await import('../src/party');
    const { decodeQ, inRing, toEN } = await import('../../web/src/woof-land');
    const X = (await import('../../web/public/earth3d/xinyi.json')).default as { q: number; b: string };
    const hall = X.b
      .split(';')
      .filter((s) => /^[^,]*,[^,]*,[HK],/.test(s))
      .map((s) => decodeQ(s.slice(s.indexOf(':') + 1).split('/')[0], X.q));
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const p = cityHallSpot(`post${i}#0`);
      expect(p.displayName).toBe('臺北市政府');
      const en = toEN(p.lat, p.lng);
      expect(hall.some((r) => inRing(en, r)), `${en}`).toBe(true);
      seen.add(`${p.lat},${p.lng}`);
    }
    expect(seen.size).toBeGreaterThan(30);
  });
  it('判讀說明：沒寫地點的也收、不要猜地點', () => {
    expect(PARTY_SPEC.system).toContain('沒寫具體地點的市政問題也收');
    expect(PARTY_SPEC.system).toContain('「不是特定地點」「是整體政策」不是不收的理由');
    expect(PARTY_SPEC.system).not.toContain('只收寫得出具體地點的問題');
  });
});

describe('在台灣某個地點辦的統戰活動也收（2026-12-29）', () => {
  it('有「統戰」類型就分到那一類，沒有就分到其他；只是談論、沒寫地點的不收', () => {
    const t = { key: 'u_test1', label: '統戰', scope: 'party' as const, icon: 'magnet', color: '#c2410c', created_at: 0 };
    try {
      setCustomTypes([t]);
      expect(PARTY_SPEC.system).toContain('二、統戰活動：在台灣某個地點');
      expect(PARTY_SPEC.system).toContain('type 填 u_test1；');
      expect(JSON.stringify(PARTY_SPEC.schema)).toContain('"u_test1"');
      expect(normalizeParty({ is_event: true, reason: null, tags: [], events: [{ name: '某某市場宴會廳辦一國兩制論壇', type: 'u_test1', place_text: '某某市場', place_query: null, confidence: 0.9 }] })?.events[0].extra).toMatchObject({ type: 'u_test1' });
      // 別的雷達的同名類型不算
      setCustomTypes([{ ...t, scope: 'taipai' }]);
      expect(PARTY_SPEC.system).toContain('type 填 other；');
    } finally {
      setCustomTypes([]);
    }
    expect(PARTY_SPEC.system).toContain('type 填 other；');
    expect(PARTY_SPEC.system).toContain('只是談論統戰、統一、中國的評論，沒寫在哪裡辦');
  });
});
