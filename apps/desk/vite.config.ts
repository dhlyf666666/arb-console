import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webCoreSrc = path.resolve(__dirname, '../../packages/web-core/src');

/**
 * `@arb/desk` Vite 构建与 Vitest 物理隔离审计配置：
 * 仅链接零管理代码的 `@arb/web-core`，确保构建产物 100% 物理隔离控制面写接口。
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
    port: 3001,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8081',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://127.0.0.1:8081',
        ws: true,
      },
    },
  },
  preview: {
    port: 3001,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8081',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://127.0.0.1:8081',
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
