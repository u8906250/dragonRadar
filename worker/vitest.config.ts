import { defineConfig } from 'vitest/config';

// 用 Miniflare 開真的 D1 的測試在 GitHub 的機器上會慢好幾倍：預設 5 秒會被中斷、部署就停住（2026-12-22）
export default defineConfig({ test: { setupFiles: ['./test/setup.ts'], testTimeout: 30_000, hookTimeout: 30_000 } });
