import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/env';
import { claudeDown, claudeDownReason, extractFromPost, modelLabel, noteClaude } from '../src/extract';
import { estimateSeconds, judgeEstimate, judgeOf, JUDGE_DEFAULT_SEC } from '../src/reports';

describe('modelLabel', () => {
  it('writes model names for people', () => {
    expect(modelLabel('claude-haiku-4-5')).toBe('Claude Haiku 4.5');
    expect(modelLabel('claude-sonnet-4-5-20250929')).toBe('Claude Sonnet 4.5');
    expect(modelLabel('claude-opus-5-5')).toBe('Claude Opus 5.5');
    expect(modelLabel('claude-fable-5')).toBe('Claude Fable 5');
    expect(modelLabel('@cf/openai/gpt-oss-120b')).toBe('gpt-oss-120b');
  });
});

describe('estimateSeconds', () => {
  it('needs a few samples, then rounds the median up', () => {
    expect(estimateSeconds([3000, 4000])).toBeNull();
    expect(estimateSeconds([6100, 9000, 7200, 30000, 6500])).toBe(8);
    expect(estimateSeconds([6000, 7000, 8000, 9000, 50000, 5000])).toBe(8);
    expect(estimateSeconds([100, 200, 300, 400, 500])).toBe(1);
    expect(JUDGE_DEFAULT_SEC).toBe(10);
  });
});

describe('judgeOf', () => {
  it('reads the model from the stored extraction and the time it took', () => {
    expect(judgeOf({ extraction: JSON.stringify({ model: 'claude-haiku-4-5', fidelity: 1, response: '{}' }), judge_ms: 7400 })).toEqual({ model: 'Claude Haiku 4.5', seconds: 7 });
    expect(judgeOf({ extraction: JSON.stringify({ model: '@cf/openai/gpt-oss-120b' }), judge_ms: null })).toEqual({ model: 'gpt-oss-120b', seconds: null });
    expect(judgeOf({ extraction: JSON.stringify({ model: 'claude-haiku-4-5' }), judge_ms: 200 })?.seconds).toBe(1);
  });
  it('has nothing for posts without an AI judgement', () => {
    expect(judgeOf({ extraction: null, judge_ms: 5000 })).toBeNull();
    expect(judgeOf({ extraction: 'not json', judge_ms: 5000 })).toBeNull();
    expect(judgeOf({ extraction: 'null', judge_ms: null })).toBeNull();
  });
});

/** 只有 settings 的 claude_down 一列、posts 的判讀時間（照判讀結果開頭的模型分） */
function fakeEnv(times: Record<string, number[]> = {}): { env: Env; row: () => { value: string; updated_at: number } | null; age: (sec: number) => void } {
  let row: { value: string; updated_at: number } | null = null;
  const DB = {
    prepare: (sql: string) => {
      let args: unknown[] = [];
      const st = {
        bind: (...a: unknown[]) => ((args = a), st),
        run: async () => {
          if (sql.startsWith('DELETE FROM settings')) row = null;
          else if (args[1] === 'credit' || row?.value !== 'credit') row = { value: String(args[1]), updated_at: Number(args[2]) };
          return { meta: { changes: 1 } };
        },
        first: async () => row,
        all: async () => ({ results: Object.entries(times).flatMap(([model, ms]) => (JSON.stringify({ model, fidelity: 1 }).slice(0, Number(args[0])) === args[1] ? ms.map((judge_ms) => ({ judge_ms })) : [])) }),
      };
      return st;
    },
  };
  const AI = { run: async () => ({ response: '{"is_event":false,"tags":[],"events":[]}' }) };
  const env = { DB, AI, AI_MODEL: 'claude-haiku-4-5', AI_MODEL_FALLBACK: '@cf/openai/gpt-oss-120b', ANTHROPIC_API_KEY: 'test' } as unknown as Env;
  return { env, row: () => row, age: (sec) => row && (row.updated_at -= sec) };
}
const NOW = (): number => Math.floor(Date.now() / 1000);
const claudeSays = (status: number, body: unknown): void => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-should-retry': 'false' } })));
};
const NO_CREDIT = { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.' } };
const ANSWER = { id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-4-5', stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: '{"is_event":false,"tags":[],"events":[]}' }] };

describe('Claude 額度用完時，判讀中和結果都寫備用模型（2026-12-20）', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('分得出額度用完、連不上、只是這一則的問題', () => {
    const err = (status: number | undefined, m: string): Error => Object.assign(new Error(m), { status });
    expect(claudeDownReason(err(400, `400 ${JSON.stringify(NO_CREDIT)}`))).toBe('credit');
    expect(claudeDownReason(err(402, '402 billing_error'))).toBe('credit');
    expect(claudeDownReason(err(529, '529 overloaded_error'))).toBe('error');
    expect(claudeDownReason(err(429, '429 rate_limit_error'))).toBe('error');
    expect(claudeDownReason(new Error('Connection error.'))).toBe('error');
    expect(claudeDownReason(err(400, '400 prompt is too long'))).toBeNull();
    expect(claudeDownReason(new Error('refusal'))).toBeNull();
  });

  it('額度用完：結果記下原因，下一則判讀中就寫備用模型和它的秒數；儲值後問成功就換回來', async () => {
    const f = fakeEnv({ 'claude-haiku-4-5': [2000, 2100, 2200, 2300, 2400], '@cf/openai/gpt-oss-120b': [30_000, 31_000, 32_000, 33_000, 34_000] });
    expect(await judgeEstimate(f.env, 'current', NOW())).toEqual({ model: 'Claude Haiku 4.5', seconds: 3 });
    claudeSays(400, NO_CREDIT);
    const r = await extractFromPost(f.env, '今晚發貼紙', NOW(), NOW());
    expect(r.model).toBe('@cf/openai/gpt-oss-120b');
    expect(judgeOf({ extraction: r.raw, judge_ms: 32_000 })).toEqual({ model: 'gpt-oss-120b', seconds: 32, backup: 'credit' });
    expect(await judgeEstimate(f.env, 'current', NOW() + 86_400)).toEqual({ model: 'gpt-oss-120b', seconds: 32, backup: 'credit' });
    claudeSays(200, ANSWER);
    const ok = await extractFromPost(f.env, '今晚發貼紙', NOW(), NOW());
    expect(judgeOf({ extraction: ok.raw, judge_ms: 2000 })).toEqual({ model: 'Claude Haiku 4.5', seconds: 2 });
    expect(f.row()).toBeNull();
    expect((await judgeEstimate(f.env, 'current', NOW())).backup).toBeUndefined();
  });

  it('連不上的過十分鐘當成好了，也不會蓋掉額度用完', async () => {
    const f = fakeEnv();
    await noteClaude(f.env, 'error');
    expect(await claudeDown(f.env, NOW())).toBe('error');
    expect((await judgeEstimate(f.env, 'current', NOW())).seconds).toBe(35);
    f.age(700);
    expect(await claudeDown(f.env, NOW())).toBeNull();
    await noteClaude(f.env, 'credit');
    await noteClaude(f.env, 'error');
    expect(await claudeDown(f.env, NOW())).toBe('credit');
  });
});
