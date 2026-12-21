import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeAssociation } from '../write-association.mjs';

test('只有指定签名应用的站点才生成关联文件，拒绝通配和非法标识', () => {
  const dist = mkdtempSync(join(tmpdir(), 'arb-site-'));
  const file = join(dist, '.well-known/apple-app-site-association');
  try {
    writeAssociation(dist, undefined);
    for (const invalid of ['', '*', 'EXAMPLE123.*', 'com.example', 'EXAMPLE123.com.example/']) {
      assert.throws(() => writeAssociation(dist, invalid));
    }
    assert.equal(existsSync(file), false);
    const app = 'EXAMPLE123.com.example.console';
    writeAssociation(dist, app);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { webcredentials: { apps: [app] } });
  } finally {
    rmSync(dist, { recursive: true });
  }
});
