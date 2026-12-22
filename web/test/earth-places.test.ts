import { describe, expect, it } from 'vitest';
import X from '../public/earth3d/xinyi.json';
import { EARTH_PLACES, layoutMap, placeAt } from '../src/earth-places';
import { badness, poseOn, TaxiRoads, type TaxiRoad } from '../src/taxi-road';
import { decodeQ, Grid, inRing, type Box, type Pt } from '../src/woof-land';

/** 大地圖的地標、路名、常去的地方（2026-12-22 使用者說「叫車 選目的地 地圖沒有地標顯示 例如101 很難選地點」） */
const roads: TaxiRoad[] = X.r.split(';').map((s) => {
  const i = s.indexOf(':');
  const [cls, w, , two] = s.slice(0, i).split(',');
  return { cls, w: Number(w), two: two === '1', pts: decodeQ(s.slice(i + 1), X.q) };
});
const R = new TaxiRoads(roads);
const houses = new Grid<Pt[]>(20);
for (const b of X.b.split(';')) {
  const i = b.indexOf(':');
  if (Number(b.slice(0, i).split(',')[1]) >= 2.2) continue;
  const r = decodeQ(b.slice(i + 1).split('/')[0], X.q);
  houses.add([Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))], r);
}
const [x0, y0, x1, y1] = X.walk;
const ok = (p: Pt): boolean => p[0] >= x0 && p[1] >= y0 && p[0] <= x1 && p[1] <= y1 && !houses.at(p).some((r) => inRing(p, r));
const hit = (a: Box, b: Box): boolean => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

describe('地標', () => {
  it('門口都站得住；從各處叫車都開得到，停在門口附近', () => {
    const starts = ([[-190, -300], [280, -60], [420, -420], [100, -190], [150, -700]] as Pt[]).flatMap((p) => {
      for (let r = 0; r < 60; r += 4)
        for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
          const q: Pt = [p[0] + dx, p[1] + dy];
          const h = R.canHail(q) && R.hail(q);
          if (h) return [poseOn(h, h.len)];
        }
      return [];
    });
    expect(starts.length).toBeGreaterThan(3);
    for (const p of EARTH_PLACES) {
      expect(ok(p.go), p.name).toBe(true);
      if (p.stand) expect(ok(p.stand), p.name).toBe(true);
      for (const q of starts) {
        const r = R.route(q, p.go, ok, (z) => badness(z, (a) => R.off(a), (a) => !ok(a)) < 0.5);
        expect(r, p.name).not.toBeNull();
        if (!r || r === 'here') continue;
        const end = poseOn(r, r.len).at;
        expect(Math.hypot(end[0] - p.go[0], end[1] - p.go[1]), p.name).toBeLessThan(42);
      }
    }
  });

  it('地下的捷運站不是房子：忠孝東路上沒有東西擋著', () => {
    for (const p of [[560, 181], [610, 192], [-168, 205]] as Pt[]) expect(ok(p)).toBe(true);
  });

  it('打開就看得到整個範圍：電腦、手機都寫得下常去的地方，字不重疊、不超出去', () => {
    for (const css of [546, 358]) {
      const mpp = ((y1 - y0) * 1.08) / css;
      const l = layoutMap([(x0 + x1) / 2, (y0 + y1) / 2], mpp, css, css);
      const names = l.places.map((m) => m.place.name);
      for (const p of EARTH_PLACES) if (p.chip) expect(names, `${css} ${p.name}`).toContain(p.name);
      const boxes = [...l.places.map((m) => m.hit), ...l.roads.map((r) => r.chars.map((c): Box => [c.x - 4, c.y - 4, c.x + 4, c.y + 4]))];
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => expect(a.some((p) => b.some((q) => hit(p, q)))).toBe(false)));
      for (const b of l.places.map((m) => m.hit[1])) expect(b[0] >= 0 && b[1] >= 0 && b[2] <= css && b[3] <= css).toBe(true);
      expect(l.roads.length).toBeGreaterThan(8);
      // 點圖示、點名字都是那個地方；點旁邊不是
      const m = l.places.find((q) => q.place.name === '台北101')!;
      expect(placeAt(l.places, m.x, m.y)?.name).toBe('台北101');
      expect(placeAt(l.places, m.tx + 15, m.ty)?.name).toBe('台北101');
      expect(placeAt(l.places, m.x, m.y + 70)?.name).not.toBe('台北101');
    }
  });

  it('拉近多寫一點；小地圖只寫最大的；避開已經有的圖示', () => {
    const far = layoutMap([450, -350], 2.5, 546, 546).places.filter((m) => m.place.rank > 1).length;
    expect(far).toBe(0);
    expect(layoutMap([450, -350], 1.2, 546, 546).places.filter((m) => m.place.rank > 1).length).toBeGreaterThan(3);
    const mini = layoutMap([500, -560], 2.3, 132, 132, true);
    expect(mini.roads).toEqual([]);
    expect(mini.places.map((m) => [m.place.name, m.named])).toEqual([['台北101', true]]);
    // 站在市政府前面：名字避開中間的箭頭，寫短的
    expect(layoutMap([416, -208], 2.27, 132, 132, true, [[57, 57, 75, 75]]).places.map((m) => [m.text, m.named])).toEqual([['市政府', true]]);
    // 小地圖是圓的：走一圈，圖示和字都在圓裡面
    for (let a = 0; a < 360; a += 10) {
      const c: Pt = [491 + 110 * Math.cos((a * Math.PI) / 180), -208 + 110 * Math.sin((a * Math.PI) / 180)];
      for (const q of layoutMap(c, 2.27, 132, 132, true).places) {
        for (const b of q.hit) for (const x of [b[0], b[2]]) for (const y of [b[1], b[3]]) expect(Math.hypot(x - 66, y - 66)).toBeLessThan(66);
      }
    }
    const m = layoutMap([525, -634], 1.8, 300, 300).places.find((q) => q.place.name === '台北101')!;
    const moved = layoutMap([525, -634], 1.8, 300, 300, false, [[m.tx - 11, m.ty - 11, m.tx + 11, m.ty + 11]]).places.find((q) => q.place.name === '台北101')!;
    expect([moved.tx, moved.ty]).not.toEqual([m.tx, m.ty]);
  });
});
