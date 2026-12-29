/**
 * 規劃匯出 PDF（2026-12-24 使用者說的）：在瀏覽器裡把每一頁畫在畫布上，存成圖放進 PDF，按了直接下載。
 * 用圖是因為中文字型太大（好幾 MB）不能塞進檔案；所以 PDF 裡的字不能選取，連結（Google 地圖、照片來源）可以點。
 * 不經過伺服器。按了才載入（plan-sheet.ts）
 */
export interface PdfStop {
  mark: string;
  time: string;
  name: string;
  what: string;
  /** 停留多久 */
  stay: string;
  note: string;
  photos: string[];
  /** Google 地圖連結 */
  map: string;
  /** 到下一站怎麼去；沒有下一站是空的 */
  leg: string;
}
export interface PdfDay {
  head: string;
  color: string;
  note: string;
  stops: PdfStop[];
}
export interface PdfPlan {
  title: string;
  sub: string;
  note: string;
  todos: Array<{ text: string; due: string; done: boolean }>;
  /** 伴手禮：due 是去哪買、備註 */
  gifts: Array<{ text: string; due: string; done: boolean }>;
  days: PdfDay[];
  /** 照片來源 */
  credits: Array<{ text: string; url: string }>;
  /** 有寫路上多久的要寫資料出處 */
  roads: boolean;
}

// ---- PDF 檔 ----

export interface PdfPage {
  jpeg: Uint8Array;
  w: number;
  h: number;
  /** 可以點的地方（點，左上角算起） */
  links: Array<{ x: number; y: number; w: number; h: number; url: string }>;
}
/** A4，單位是點 */
export const PAGE_W = 595.28;
export const PAGE_H = 841.89;

const hex16 = (s: string): string => `<FEFF${[...s].flatMap((c) => c.split('')).map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('')}>`;
/** 每一頁一張圖的 PDF */
export function pdfBytes(title: string, pages: PdfPage[]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  let size = 0;
  const put = (x: string | Uint8Array): void => {
    const b = typeof x === 'string' ? enc.encode(x) : x;
    parts.push(b);
    size += b.length;
  };
  const at: number[] = [];
  const obj = (n: number, ...body: Array<string | Uint8Array>): void => {
    at[n] = size;
    put(`${n} 0 obj\n`);
    body.forEach(put);
    put('\nendobj\n');
  };
  const n2 = (n: number): string => n.toFixed(2);
  put('%PDF-1.4\n');
  // 有二進位內容的記號
  put(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  obj(1, '<< /Type /Catalog /Pages 2 0 R /Lang (zh-TW) >>');
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`);
  obj(3, `<< /Title ${hex16(title)} >>`);
  pages.forEach((p, i) => {
    const id = 4 + i * 3;
    const links = p.links
      // 網址裡只留 ASCII，括號、反斜線要跳脫
      .map((l) => `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${n2(l.x)} ${n2(PAGE_H - l.y - l.h)} ${n2(l.x + l.w)} ${n2(PAGE_H - l.y)}] /A << /S /URI /URI (${new URL(l.url).href.replace(/[\\()]/g, '\\$&')}) >> >>`)
      .join(' ');
    obj(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /XObject << /P ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R /Annots [${links}] >>`);
    const draw = `q ${PAGE_W} 0 0 ${PAGE_H} 0 0 cm /P Do Q`;
    obj(id + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    obj(id + 2, `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, '\nendstream');
  });
  const xref = size;
  put(`xref\n0 ${at.length}\n0000000000 65535 f \n${at.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  put(`trailer\n<< /Size ${at.length} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(size);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

// ---- 排版 ----

/** 一行放不下就換行：英文字、數字不從中間斷，標點不放在一行的開頭 */
export function wrap(text: string, width: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const tok of para.match(/[A-Za-z0-9\u00c0-\u024f'’&.:%/-]+|\s+|./gu) ?? []) {
      if (measure(line + tok) <= width || (!line && tok.length === 1) || /^[，。、；：！？）」』】〉》・,.;:!?)]$/.test(tok)) {
        line += line || tok.trim() ? tok : '';
        continue;
      }
      if (line) out.push(line.trimEnd());
      line = '';
      // 比一行還長的英文（網址）：一個字一個字斷
      for (const c of tok.trim()) {
        if (line && measure(line + c) > width) {
          out.push(line);
          line = '';
        }
        line += c;
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}
/** 分頁：一塊不拆開；keep 的跟下一塊放在同一頁（標題不留在頁尾） */
export function paginate(blocks: Array<{ h: number; keep?: boolean }>, room: number): number[][] {
  const pages: number[][] = [[]];
  let used = 0;
  for (let i = 0; i < blocks.length; ) {
    let j = i;
    while (blocks[j].keep && j + 1 < blocks.length) j++;
    const group = Array.from({ length: j - i + 1 }, (_, k) => i + k);
    const h = group.reduce((a, k) => a + blocks[k].h, 0);
    if (used + h > room && used > 0) {
      pages.push([]);
      used = 0;
    }
    pages[pages.length - 1].push(...group);
    used += h;
    i = j + 1;
  }
  return pages;
}

interface Block {
  h: number;
  keep?: boolean;
  draw: (y: number, links: PdfPage['links']) => void;
}
const [LEFT, TOP, BOTTOM] = [40, 40, 46];
const WIDTH = PAGE_W - LEFT * 2;
/** 每一站的字從編號右邊開始 */
const IN = 30;
const [PIC_W, PIC_H, PIC_GAP] = [112, 84, 8];
const FONT = '"Noto Sans TC","PingFang TC","Microsoft JhengHei","Noto Sans CJK TC",system-ui,sans-serif';
const [INK, SOFT, PALE, LINK] = ['#1c1c1c', '#666666', '#f1f1ee', '#1a5fb4'];
/** 每一站右邊的「Google 地圖」 */
const MAP_W = 62;
/** 200 dpi */
const SCALE = 200 / 72;

/** 排好、畫好，存成 PDF。load 拿一張照片，拿不到是 null（那張不放） */
export async function planPdf(p: PdfPlan, load: (id: string) => Promise<ImageBitmap | null>): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(PAGE_W * SCALE);
  canvas.height = Math.round(PAGE_H * SCALE);
  const g = canvas.getContext('2d')!;
  const font = (size: number, bold = false): void => {
    g.font = `${bold ? 700 : 400} ${size}px ${FONT}`;
  };
  g.textBaseline = 'alphabetic';

  // 同一張（每天都回的飯店）只放第一次
  const used = new Set<string>();
  const picks = new Map(p.days.flatMap((d) => d.stops).map((s) => [s, s.photos.filter((x) => !used.has(x) && !!used.add(x))]));
  const ids = [...used];
  const pics = new Map<string, ImageBitmap>();
  let next = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (next < ids.length) {
        const id = ids[next++];
        const b = await load(id).catch(() => null);
        if (b) pics.set(id, b);
      }
    }),
  );

  const blocks: Block[] = [];
  /** 一段字：回傳高度和畫法，合在一塊裡用 */
  type Ink = { h: number; draw: (x: number, y: number) => void };
  const para = (text: string, size: number, width: number, o: { bold?: boolean; color?: string; lead?: number } = {}): Ink => {
    if (!text) return { h: 0, draw: () => {} };
    font(size, o.bold);
    const lines = wrap(text, width, (s) => g.measureText(s).width);
    const lead = size * (o.lead ?? 1.5);
    return {
      h: lines.length * lead,
      draw: (x, y) => {
        font(size, o.bold);
        g.fillStyle = o.color ?? INK;
        lines.forEach((l, i) => g.fillText(l, x, y + lead * i + size + (lead - size) / 2 - size * 0.12));
      },
    };
  };
  const stack = (list: Ink[], x: number, y: number): void => {
    let at = y;
    for (const k of list) {
      k.draw(x, at);
      at += k.h;
    }
  };
  const high = (list: Ink[]): number => list.reduce((a, k) => a + k.h, 0);
  const box = (x: number, y: number, w: number, h: number, r: number, color: string): void => {
    g.fillStyle = color;
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fill();
  };
  /** 備註：淡底、左邊一條線 */
  const noteBlock = (text: string, color: string): Block => {
    const t = para(text, 10, WIDTH - 24);
    return {
      h: t.h + 24,
      draw: (y) => {
        box(LEFT, y, WIDTH, t.h + 14, 4, PALE);
        box(LEFT, y, 3.5, t.h + 14, 1.5, color);
        t.draw(LEFT + 14, y + 7);
      },
    };
  };

  const main = p.days[0]?.color ?? INK;
  const title = para(p.title, 22, WIDTH, { bold: true, lead: 1.35 });
  const sub = para(p.sub, 11, WIDTH, { color: SOFT });
  blocks.push({ h: title.h + sub.h + 12, draw: (y) => stack([title, sub], LEFT, y) });
  if (p.note) blocks.push(noteBlock(p.note, main));
  for (const [name, list] of [['待辦清單', p.todos], ['伴手禮清單', p.gifts]] as const) {
    if (list.length === 0) continue;
    const t = para(name, 13, WIDTH, { bold: true });
    blocks.push({ h: t.h + 2, keep: true, draw: (y) => t.draw(LEFT, y) });
    list.forEach((x, i) => {
      const k = para(x.text + (x.due ? `　${x.due}` : ''), 10.5, WIDTH - 20, { color: x.done ? SOFT : INK });
      blocks.push({
        h: k.h + (i === list.length - 1 ? 14 : 2),
        draw: (y) => {
          g.strokeStyle = SOFT;
          g.lineWidth = 0.9;
          g.strokeRect(LEFT + 1, y + 3.4, 9, 9);
          if (x.done) {
            g.beginPath();
            g.moveTo(LEFT + 3, y + 8);
            g.lineTo(LEFT + 5, y + 10.4);
            g.lineTo(LEFT + 9, y + 5);
            g.stroke();
          }
          k.draw(LEFT + 20, y);
        },
      });
    });
  }
  for (const d of p.days) {
    const head = para(d.head, 13, WIDTH - 24, { bold: true, color: '#ffffff' });
    blocks.push({
      h: head.h + 16,
      keep: true,
      draw: (y) => {
        box(LEFT, y, WIDTH, head.h + 6, 5, d.color);
        head.draw(LEFT + 12, y + 3);
      },
    });
    if (d.note) blocks.push({ ...noteBlock(d.note, d.color), keep: true });
    if (d.stops.length === 0) {
      const none = para('這天還沒排', 10.5, WIDTH, { color: SOFT });
      blocks.push({ h: none.h + 14, draw: (y) => none.draw(LEFT, y) });
    }
    d.stops.forEach((s, i) => {
      const w = WIDTH - IN;
      const ink = [para([s.time, s.name].filter(Boolean).join('　'), 12.5, w - MAP_W - 8, { bold: true }), para(s.what, 10.5, w), para(s.stay, 10, w, { color: SOFT }), para(s.note, 10, w, { color: SOFT })];
      const shots = (picks.get(s) ?? []).flatMap((id) => pics.get(id) ?? []);
      const text = high(ink);
      const map = para('Google 地圖', 9.5, MAP_W, { color: LINK });
      const more = para(s.leg ? `↓ ${s.leg}` : '', 9.5, w, { color: SOFT });
      const pad = i === d.stops.length - 1 ? 18 : 8;
      blocks.push({
        h: text + (shots.length > 0 ? PIC_H + 8 : 0) + (more.h > 0 ? more.h + 4 : 0) + pad,
        draw: (y, links) => {
          map.draw(PAGE_W - LEFT - MAP_W + 6, y + 2.5);
          links.push({ x: PAGE_W - LEFT - MAP_W, y, w: MAP_W, h: 20, url: s.map });
          g.fillStyle = d.color;
          g.beginPath();
          g.arc(LEFT + 10, y + 9.5, 10, 0, Math.PI * 2);
          g.fill();
          font(s.mark.length > 2 ? 8 : 10.5, true);
          g.fillStyle = '#ffffff';
          g.textAlign = 'center';
          g.fillText(s.mark, LEFT + 10, y + 13.1);
          g.textAlign = 'left';
          stack(ink, LEFT + IN, y);
          shots.forEach((b, k) => {
            const x = LEFT + IN + k * (PIC_W + PIC_GAP);
            const top = y + text + 5;
            // 裁成一樣大，不變形
            const f = Math.min(b.width / PIC_W, b.height / PIC_H);
            g.save();
            g.beginPath();
            g.roundRect(x, top, PIC_W, PIC_H, 5);
            g.clip();
            g.drawImage(b, (b.width - PIC_W * f) / 2, (b.height - PIC_H * f) / 2, PIC_W * f, PIC_H * f, x, top, PIC_W, PIC_H);
            g.restore();
          });
          more.draw(LEFT + IN, y + text + (shots.length > 0 ? PIC_H + 8 : 0) + 4);
        },
      });
    });
  }
  /** 最後的小字：幾欄並排，有網址的可以點 */
  const small = (list: Array<{ text: string; url?: string }>, size: number, cols: number): void => {
    const w = WIDTH / cols;
    for (let i = 0; i < list.length; i += cols) {
      const row = list.slice(i, i + cols).map((x) => ({ ...x, ink: para(x.text, size, w - (cols > 1 ? 8 : 0), { color: SOFT }) }));
      blocks.push({
        h: Math.max(...row.map((x) => x.ink.h)) + 1,
        draw: (y, links) =>
          row.forEach((x, k) => {
            x.ink.draw(LEFT + k * w, y);
            if (x.url) links.push({ x: LEFT + k * w, y, w: w - 4, h: x.ink.h, url: x.url });
          }),
      });
    }
  };
  if (p.roads) small([{ text: '時間和路線照 OpenStreetMap 的路算；搭車沒有算塞車和等車，尖峰時間要多抓一點。', url: 'https://www.openstreetmap.org/copyright' }], 8, 1);
  if (p.credits.length > 0) small([{ text: '照片來源（前面是第幾天-第幾站；點了看原圖和授權）：' }], 8, 1);
  small(p.credits, 7, 3);

  const plan = paginate(blocks, PAGE_H - TOP - BOTTOM);
  const pages: PdfPage[] = [];
  for (const [n, list] of plan.entries()) {
    g.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, PAGE_W + 1, PAGE_H + 1);
    const links: PdfPage['links'] = [];
    let y = TOP;
    for (const i of list) {
      blocks[i].draw(y, links);
      y += blocks[i].h;
    }
    font(8.5);
    g.fillStyle = SOFT;
    g.textAlign = 'right';
    g.fillText(`${n + 1}／${plan.length}`, PAGE_W - LEFT, PAGE_H - 24);
    g.textAlign = 'left';
    if (n > 0) g.fillText(p.title, LEFT, PAGE_H - 24);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
    if (!blob) throw new Error('canvas toBlob failed');
    pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), w: canvas.width, h: canvas.height, links });
  }
  for (const b of pics.values()) b.close();
  return new Blob([pdfBytes(p.title, pages)], { type: 'application/pdf' });
}
