import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** 仅为明确配置了签名应用标识的站点生成通行密钥关联文件。 */
export function writeAssociation(dist, appID) {
  if (appID === undefined) return;
  if (!/^[A-Z0-9]{10}\.[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(appID)) {
    throw new Error('请填写签名中的完整 application-identifier，包含 App ID Prefix 和 Bundle Identifier。');
  }
  const target = join(dist, '.well-known');
  mkdirSync(target, { recursive: true });
  const data = { webcredentials: { apps: [appID] } };
  writeFileSync(join(target, 'apple-app-site-association'), JSON.stringify(data) + '\n');
}
