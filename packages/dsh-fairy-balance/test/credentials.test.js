import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBalanceRuntime } from '../lib/index.js';
let host;
try { host = await import('@deepseek-ai/dsh-credentials-local'); } catch (error) {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
}
test('隔离凭据文件经目标宿主解析器处理注释、引号refs和grant边界', { skip: !host && '此项需安装目标宿主凭据包；其余定点测试不依赖宿主' }, async () => {
  const home = mkdtempSync(join(tmpdir(), 'fairy-credential-'));
  const file = join(home, 'credentials.yaml');
  const before = process.env.DSH_FAIRY_CREDENTIALS;
  process.env.DSH_FAIRY_CREDENTIALS = file;
  const requested = [];
  const runtime = createBalanceRuntime({ home, fetchImpl: async (_url, options) => {
    requested.push(options.headers.Authorization);
    return { ok: true, json: async () => ({ is_available: true, balance_infos: [{ currency: 'CNY', total_balance: '1' }] }) };
  } });
  try {
    writeFileSync(file, '# DEEPSEEK_API_KEY: old-key\nversion: 1\nrefs:\n  "DEEPSEEK_API_KEY": "right-key"\n');
    assert.equal((await runtime.getBalance()).requestStatus, 'ok');
    assert.deepEqual(requested, ['Bearer right-key']);
    writeFileSync(file, 'version: 1\nrefs: {}\nrecords: {}\n');
    assert.equal((await runtime.getBalance()).requestStatus, 'unconfigured');
    writeFileSync(file, 'version: 1\nrefs:\n  DEEPSEEK_API_KEY: [invalid]\n');
    assert.equal((await runtime.getBalance()).requestStatus, 'credential-error');
    writeFileSync(file, 'DEEPSEEK_API_KEY: legacy-flat\n');
    assert.equal((await runtime.getBalance()).requestStatus, 'credential-error');
    assert.equal(requested.length, 1);
  } finally {
    runtime.dispose();
    if (before === undefined) delete process.env.DSH_FAIRY_CREDENTIALS;
    else process.env.DSH_FAIRY_CREDENTIALS = before;
    rmSync(home, { recursive: true, force: true });
  }
});
