import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webCoreSrc = path.resolve(__dirname, '../../packages/web-core/src');

/**
 * `@arb/admin` Vite 构建与 Vitest 单元测试配置：
 * 解析共享基础包 `@arb/web-core`，并对全量管理页面与重型模态框启用异步懒加载代码分包。
 */
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      {
        find: '@arb/web-core/apple-hig.css',
        replacement: path.join(webCoreSrc, 'styles/apple-hig.css'),
      },
      {
        find: '@arb/web-core',
        replacement: path.join(webCoreSrc, 'index.ts'),
      },
    ],
  },
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://127.0.0.1:8080',
        ws: true,
      },
    },
  },
  preview: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://127.0.0.1:8080',
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom'],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['test/**/*.test.{ts,tsx}'],
  },
});
