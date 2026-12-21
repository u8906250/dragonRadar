import { describe, expect, it } from 'vitest';
import { inTaipeiCity } from '../src/taipei-outline';

describe('在不在台北市（地球的 3D 按鈕，2026-12-21）', () => {
  it('台北市裡面的', () => {
    for (const [lat, lng] of [[25.0402, 121.5603], [25.0339, 121.5645], [25.1375, 121.5130], [25.0478, 121.5170], [24.9897, 121.5768], [25.0838, 121.5947]]) expect(inTaipeiCity(lat, lng)).toBe(true);
  });
  it('外面的：板橋、三重、永和、淡水、新竹、台中、海上', () => {
    for (const [lat, lng] of [[25.0143, 121.4672], [25.0617, 121.4870], [25.0080, 121.5170], [25.1700, 121.4400], [24.8016, 120.9716], [24.1477, 120.6736], [25.3, 121.6]]) expect(inTaipeiCity(lat, lng)).toBe(false);
  });
});
