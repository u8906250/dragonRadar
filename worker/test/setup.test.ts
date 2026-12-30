// @ts-expect-error worker 的型別沒有 node 的模組，測試在 node 跑
import { Worker } from 'node:worker_threads';
import { expect, it } from 'vitest';

it('上一次的通知晚到（值還沒變就被叫醒）：繼續等到真的好了（setup.ts）', async () => {
  const h = new Int32Array(new SharedArrayBuffer(4));
  const code = `const { workerData: h } = require('node:worker_threads');
    const nap = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 80);
    nap(); Atomics.notify(h, 0); nap(); Atomics.store(h, 0, 1); Atomics.notify(h, 0);`;
  const w = new Worker(code, { eval: true, workerData: h });
  Atomics.wait(h, 0, 0);
  expect(Atomics.load(h, 0)).toBe(1);
  // 有寫等多久的照舊：時間到就醒
  expect(Atomics.wait(h, 0, 1, 5)).toBe('timed-out');
  await w.terminate();
});
