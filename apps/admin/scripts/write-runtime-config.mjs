import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

/**
 * 规范化环境变量中配置的管控面 API 服务根地址，自动补齐协议前缀并剥离末尾斜杠或 `/api`。
 */
export function normalizeApiBaseUrl(raw) {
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
  process.env.ARB_CONTROL_PLANE_ORIGIN ||
  process.env.VITE_CONTROL_PLANE_ORIGIN ||
  process.env.ARB_ADMIN_API_URL ||
  process.env.VITE_ARB_ADMIN_API_URL ||
  process.env.NEXT_PUBLIC_ARB_ADMIN_API_URL ||
  '';
const controlPlaneOrigin = normalizeApiBaseUrl(rawEnvUrl);

fs.mkdirSync(DIST, { recursive: true });
const runtimeConfigJs = `window.__ARB_RUNTIME_CONFIG__ = ${JSON.stringify({
  controlPlaneOrigin,
  service: 'admin-web',
})};\n`;
fs.writeFileSync(path.join(DIST, 'runtime-config.js'), runtimeConfigJs, 'utf8');
console.log(
  `[write-runtime-config] Generated dist/runtime-config.js (controlPlaneOrigin=${controlPlaneOrigin || '(unset, runtime dynamic)'})`
);
