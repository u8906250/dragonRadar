import { describe, expect, it } from 'vitest';
import { haversineKm } from '../src/geo';
import { cellSpot, findMapLink, isMapUrl, isShortLink, readCoords, readMapUrl } from '../src/map-link';

/** 找地點的框貼 Google 地圖的連結、座標（2026-12-24） */
describe('座標', () => {
  it('Google 地圖長按出現的兩種寫法', () => {
    expect(readCoords('18.794668, 98.981903')).toEqual({ lat: 18.794668, lng: 98.981903 });
    expect(readCoords('18.794668,98.981903')).toEqual({ lat: 18.794668, lng: 98.981903 });
    expect(readCoords('(-33.8567, 151.2152)')).toEqual({ lat: -33.8567, lng: 151.2152 });
    const d = readCoords(`18°47'40.8"N 98°58'54.9"E`)!;
    expect(d.lat).toBeCloseTo(18.79467, 4);
    expect(d.lng).toBeCloseTo(98.98192, 4);
  });
  it('門牌、日期、超過範圍的不是座標', () => {
    for (const t of ['12, 34', '1/3', '3.5 折', '18.79', '95.1234, 98.98', '信義路 5 段 7 號']) expect(readCoords(t)).toBeNull();
  });
});

describe('Google 地圖的連結', () => {
  it('手機分享的前面帶店名', () => {
    const l = findMapLink('Baannalin Hometel https://maps.app.goo.gl/AbCd123')!;
    expect(l.name).toBe('Baannalin Hometel');
    expect(isShortLink(l.url)).toBe(true);
  });
  it('只認 Google 地圖：像的網址不算', () => {
    for (const t of ['https://www.google.com/maps/place/A/@18.1,98.1,17z', 'https://maps.google.com/?q=18.1,98.1', 'https://www.google.co.th/maps/place/A', 'https://www.google.com.tw/maps/place/A']) expect(isMapUrl(new URL(t)), t).toBe(true);
    for (const t of ['https://www.google.com/search?q=maps', 'https://google.com.evil.io/maps/place/A', 'https://evilgoogle.com/maps/', 'https://maps.app.goo.gl.evil.io/x', 'http://maps.app.goo.gl/x', 'https://goo.gl/abc']) expect(findMapLink(t), t).toBeNull();
  });
  it('地點的座標比畫面中間準', () => {
    const u = new URL('https://www.google.com/maps/place/Baannalin+Hometel/@18.7900,98.9700,15z/data=!3m1!4b1!4m9!3m8!1s0x30da3a0000000000:0x1!5m2!4m1!1i2!8m2!3d18.794668!4d98.981903!16s');
    expect(readMapUrl(u)).toEqual({ name: 'Baannalin Hometel', place: '', at: { lat: 18.794668, lng: 98.981903 }, rough: false });
  });
  it('名稱後面是地址；丟大頭針的沒有名稱', () => {
    const a = readMapUrl(new URL('https://www.google.com/maps/place/SP+Chicken,+9%2F1+Sam+Larn+Rd+Soi+1,+Chiang+Mai,+%E6%B3%B0%E5%9C%8B/@18.7876,98.9811,17z'))!;
    expect(a).toMatchObject({ name: 'SP Chicken', place: '9/1 Sam Larn Rd Soi 1, Chiang Mai, 泰國', rough: true });
    expect(readMapUrl(new URL('https://www.google.com/maps/search/18.794668,+98.981903?entry=tts'))).toEqual({ name: '', place: '', at: { lat: 18.794668, lng: 98.981903 }, rough: false });
    expect(readMapUrl(new URL('https://maps.google.com/?q=18.794668,98.981903'))).toMatchObject({ name: '', rough: false });
  });
  it('只有地點代碼的：算得出大概位置', () => {
    const u = new URL('https://www.google.com/maps?q=Taipei+101,+Xinyi+Road&ftid=0x3442abb6da9c9e1f:0x1206bcf082fd10a6&entry=gps');
    const s = readMapUrl(u)!;
    expect(s).toMatchObject({ name: 'Taipei 101', rough: true });
    expect(haversineKm(s.at!, { lat: 25.033964, lng: 121.564472 })).toBeLessThan(0.1);
    // 各大洲都對（六個面的方向不一樣）
    for (const [hex, lat, lng, km] of [['89c25090129c363d', 40.6892, -74.0445, 1], ['6b12ae665e892fdd', -33.8568, 151.2153, 0.2], ['132f61b6532013ad', 41.8902, 12.4922, 0.2], ['60188bbd9009ec09', 35.6586, 139.7454, 0.1]] as const)
      expect(haversineKm(cellSpot(hex)!, { lat, lng }), hex).toBeLessThan(km);
    expect(cellSpot('zz')).toBeNull();
    expect(cellSpot('ffffffffffffffff')).toBeNull();
  });
  it('路線、沒有地點的讀不出來', () => {
    expect(readMapUrl(new URL('https://www.google.com/maps/dir/A/B/@18.79,98.98,15z'))).toBeNull();
    expect(readMapUrl(new URL('https://www.google.com/maps'))).toBeNull();
    expect(readMapUrl(new URL('https://www.google.com/maps/place/Huen+Phen'))).toEqual({ name: 'Huen Phen', place: '', at: null, rough: true });
  });
});

it('名稱前面多了門牌號碼（「11, Ponganes Coffee Roasters, 2 …」）：店名是後面那個；店名本來就是數字的不動', () => {
  const read = (q: string): string[] => {
    const s = readMapUrl(new URL(`https://maps.google.com/?q=${encodeURIComponent(q)}&ftid=0x30da3a9884c7a33b:0xe367b0db06d51965`))!;
    return [s.name, s.place];
  };
  expect(read('11, Ponganes Coffee Roasters, 2 Changphuak Soi 1, Chiang Mai')).toEqual(['Ponganes Coffee Roasters', '2 Changphuak Soi 1, Chiang Mai']);
  expect(read('7-11, Chiang Mai, Thailand')[0]).toBe('7-11');
  expect(read('1881, 台北市')[0]).toBe('1881');
});
