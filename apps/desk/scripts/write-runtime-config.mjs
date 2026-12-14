import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

/**
 * 规范化环境变量中配置的只读观测台 API 根地址，自动补齐协议前缀并移除末尾 `/api` 或斜杠。
 */
export function normalizeDeskApiBaseUrl(raw) {
  let val = String(raw || '').trim();
  if (!val) return '';
  if (!/^https?:\/\//i.test(val)) {
    const isLocalOrIp = /^(localhost|127\.0\.0\.1|\d{1,3}(?:\.\d{1,3}){3})(:\d+)?(\/|$)/i.test(val);
    val = `${isLocalOrIp ? 'http' : 'https'}://${val}`;
  }
  val = val.replace(/\/+$/, '');
  if (/\/api$/i.test(val)) {
    val = val.replace(/\/api$/i, '');
  }
  return val;
}

const rawEnvUrl =
  process.env.ARB_DESK_API_ORIGIN ||
  process.env.VITE_DESK_API_ORIGIN ||
  process.env.ARB_DESK_API_URL ||
  process.env.VITE_ARB_DESK_API_URL ||
  process.env.NEXT_PUBLIC_ARB_DESK_API_URL ||
  '';
const deskApiOrigin = normalizeDeskApiBaseUrl(rawEnvUrl);

fs.mkdirSync(DIST, { recursive: true });
const runtimeConfigJs = `window.__ARB_DESK_RUNTIME_CONFIG__ = ${JSON.stringify({
  deskApiOrigin,
  service: 'desk-web',
  readOnly: true,
})};\n`;
fs.writeFileSync(path.join(DIST, 'runtime-config.js'), runtimeConfigJs, 'utf8');
console.log(
  `[write-runtime-config] Generated dist/runtime-config.js (deskApiOrigin=${deskApiOrigin || '(unset, runtime dynamic)'})`
);
