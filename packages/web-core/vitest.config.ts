import { defineConfig } from 'vitest/config';

/**
 * `@arb/web-core` 共享底座 Vitest 靶向单元测试配置。
 */
export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['test/**/*.test.{ts,tsx}'],
  },
});
