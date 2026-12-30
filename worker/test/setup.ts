/**
 * Miniflare 每次同步呼叫（DB.prepare…）用 Atomics.wait 等背景執行緒做完，但上一次的「好了」通知晚到時會提早醒來、
 * 拿不到這一次的結果（AssertionError: message?.id === id），GitHub 上偶爾因此失敗、部署就停住（2026-12-30）。
 * 醒來時值還沒變的就繼續等。
 */
const wait = Atomics.wait;
Atomics.wait = ((a: Int32Array, i: number, v: number, ms?: number) => {
  let r = wait(a, i, v, ms);
  while (ms === undefined && r === 'ok' && Atomics.load(a, i) === v) r = wait(a, i, v);
  return r;
}) as typeof Atomics.wait;
