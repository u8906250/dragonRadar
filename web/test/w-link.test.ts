import { describe, expect, it } from 'vitest';
import { onRequestGet as rat } from '../functions/rat';
import { onRequestGet } from '../functions/w';

const get = async (path: string, referer?: string): Promise<{ html: string; target: string; res: Response }> => {
  const res = onRequestGet({ request: new Request(`https://current-radar.pages.dev${path}`, { headers: referer ? { referer } : {} }) });
  const html = await res.text();
  return { html, res, target: /location\.replace\("([^"]*)"\)/.exec(html)?.[1] ?? '' };
};

describe('直接進 3D 國館的連結 /w（2026-12-21 改成地球的）', () => {
  it('轉到 /?open=3d，預覽有標題、圖', async () => {
    const { html, target, res } = await get('/w');
    expect(target).toBe('/?open=3d');
    expect(html).toContain('og:image" content="https://current-radar.pages.dev/og-3d.jpg"');
    expect(html).toContain('<title>3D 國館</title>');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
  it('從 taipeiopen.com 或別的網站連過來、連結帶 from：都一樣（待在 3D 的模式 2026-12-29 使用者說先拿掉）', async () => {
    for (const r of ['https://taipeiopen.com/', 'https://www.taipeiopen.com/events/1', 'https://example.com/', 'not a url']) expect((await get('/w', r)).target).toBe('/?open=3d');
    expect((await get('/w?from=taipeiopen')).target).toBe('/?open=3d');
    expect((await get('/w?from=%22%3E%3Cscript%3E')).html).not.toContain('<script>"');
  });
});

describe('直接進滅鼠行動的連結 /rat（2026-12-29）', () => {
  it('轉到 /?open=rat，預覽是遊戲的標題、說明、圖', async () => {
    const res = rat({ request: new Request('https://current.taipeiopen.com/rat?x=%22%3E%3Cscript%3E') });
    const html = await res.text();
    expect(html).toContain('location.replace("/?open=rat")');
    expect(html).toContain('<title>滅鼠行動</title>');
    expect(html).toContain('og:image" content="https://current.taipeiopen.com/og-rat.jpg"');
    expect(html).toContain('og:url" content="https://current.taipeiopen.com/rat"');
    expect(html).not.toContain('國館');
  });
});
