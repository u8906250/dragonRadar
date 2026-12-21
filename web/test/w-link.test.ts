import { describe, expect, it } from 'vitest';
import { onRequestGet } from '../functions/w';

const get = async (path: string, referer?: string): Promise<{ html: string; target: string; res: Response }> => {
  const res = onRequestGet({ request: new Request(`https://current-radar.pages.dev${path}`, { headers: referer ? { referer } : {} }) });
  const html = await res.text();
  return { html, res, target: /var t = "([^"]*)"/.exec(html)?.[1] ?? '' };
};

describe('直接進 3D 國館的連結 /w（2026-12-21 改成地球的）', () => {
  it('轉到 /?open=3d，預覽有標題、圖', async () => {
    const { html, target, res } = await get('/w');
    expect(target).toBe('/?open=3d');
    expect(html).toContain('og:image" content="https://current-radar.pages.dev/og-3d.jpg"');
    expect(html).toContain('<title>3D 國館</title>');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
  it('從 taipeiopen.com（含子網域）連過來、或連結帶 from=taipeiopen：帶上 from（待在 3D）', async () => {
    expect((await get('/w', 'https://taipeiopen.com/')).target).toBe('/?open=3d&from=taipeiopen');
    expect((await get('/w', 'https://www.taipeiopen.com/events/1')).target).toBe('/?open=3d&from=taipeiopen');
    expect((await get('/w?from=taipeiopen')).target).toBe('/?open=3d&from=taipeiopen');
  });
  it('別的網站、長得像的網址、亂帶的 from 不算', async () => {
    for (const r of ['https://example.com/', 'https://taipeiopen.com.evil.example/', 'https://nottaipeiopen.com/', 'not a url']) expect((await get('/w', r)).target).toBe('/?open=3d');
    expect((await get('/w?from=toString')).target).toBe('/?open=3d');
    expect((await get('/w?from=%22%3E%3Cscript%3E')).html).not.toContain('<script>"');
  });
});
