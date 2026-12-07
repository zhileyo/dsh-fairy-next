import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import { readFile } from 'node:fs/promises';

async function create(options = {}) {
  const source = await readFile(new URL('../src/client/plugin-updates.ts', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, URL, AbortController, AbortSignal, setTimeout, clearTimeout, console });
  const values = new Map();
  const storage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) };
  return { controller: exports.createPluginUpdates({ storage, fetchImpl: async () => ({ ok: true, json: async () => ({ updateNotes: ['修改说明'] }) }), ...options }), exports, storage };
}
const listed = { ok: true, value: { status: 'listed', installed: '0.1.5', registry: null, versions: [
  { version: '0.3.0', bundle: true, incompatible: {} },
  { version: '0.2.0-rc.1', bundle: true, prerelease: true },
  { version: '0.1.6', bundle: true, prerelease: false },
] } };

test('仅锚包更新，跳过不兼容和预发布版本，空registry不传入安装', async () => {
  const { controller, storage } = await create();
  let installed;
  await controller.attach({
    listVersions: async (name) => { assert.equal(name, 'dsh-fairy-next'); return listed; },
    updateBundle: async (...args) => { installed = args; return { ok: true, value: { result: { application: 'restart-required' } } }; },
  });
  assert.equal(controller.getSnapshot().version, '0.1.6');
  assert.equal(controller.getSnapshot().notes[0], '修改说明');
  await controller.install();
  assert.equal(installed[0], 'dsh-fairy-next');
  assert.equal(Object.hasOwn(installed[2], 'registry'), false);
  assert.match(controller.getSnapshot().message, /重启/);
  assert.equal(JSON.parse(storage.getItem('dsh-fairy:bundle-update')).phase, 'done');
  controller.dispose();
});

test('热重载后用宿主waitForInstall恢复结果；旧组件卸载仍保存最终结果', async () => {
  const f = await create();
  let resolve;
  const manager = { listVersions: async () => listed, updateBundle: () => new Promise((done) => { resolve = done; }) };
  await f.controller.attach(manager);
  const pending = f.controller.install();
  f.controller.dispose();
  resolve({ ok: true, value: { result: { application: 'applied' } } });
  await pending;
  const newer = await create({ storage: f.storage });
  await newer.controller.attach(manager);
  assert.equal(newer.controller.getSnapshot().phase, 'done');
  assert.match(newer.controller.getSnapshot().message, /生效/);
  const record = JSON.parse(f.storage.getItem('dsh-fairy:bundle-update'));
  f.storage.setItem('dsh-fairy:bundle-update', JSON.stringify({ ...record, phase: 'running' }));
  const reload = await create({ storage: f.storage });
  await reload.controller.attach({ ...manager, waitForInstall: async (id) => {
    assert.equal(id, record.requestId);
    return { ok: true, value: { application: 'restart-required' } };
  } });
  assert.match(reload.controller.getSnapshot().message, /重启/);
  reload.controller.dispose();
  newer.controller.dispose();
});

test('本地安装拒绝、网络失败和回滚失败均显示明确状态，晚到查询不广播', async () => {
  const f = await create();
  await f.controller.attach({ listVersions: async () => ({ ok: true, value: { status: 'refused', problem: 'not-updatable' } }) });
  assert.match(f.controller.getSnapshot().message, /本地安装/);
  await f.controller.attach({ listVersions: () => { throw new Error('断网'); } });
  assert.equal(f.controller.getSnapshot().phase, 'error');
  const outcome = f.exports.updateResultMessage({ result: { application: 'failed', error: { code: 'operation-error' } }, restore: { application: 'failed' } });
  assert.match(outcome.message, /恢复失败/);
  let resolve, broadcasts = 0;
  f.controller.subscribe(() => broadcasts++);
  const checking = f.controller.attach({ listVersions: () => new Promise((done) => { resolve = done; }) });
  f.controller.dispose();
  const before = broadcasts;
  resolve(listed);
  await checking;
  assert.equal(broadcasts, before);
});

test('服务撤回会禁用更新；恢复时优先保留旧代际写入的回滚结果', async () => {
  const f = await create();
  await f.controller.attach({ listVersions: async () => listed });
  f.controller.detach();
  assert.equal(f.controller.getSnapshot().phase, 'unavailable');
  await f.controller.attach({ listVersions: async () => listed });
  let resolve;
  f.storage.setItem('dsh-fairy:bundle-update', JSON.stringify({
    package: 'dsh-fairy-next', from: '0.1.5', to: '0.1.6', requestId: 'restore', at: Date.now(), phase: 'running',
  }));
  const newer = await create({ storage: f.storage });
  const recovery = newer.controller.attach({ waitForInstall: () => new Promise(done => { resolve = done; }) });
  f.storage.setItem('dsh-fairy:bundle-update', JSON.stringify({
    package: 'dsh-fairy-next', from: '0.1.5', to: '0.1.6', requestId: 'restore', at: Date.now(),
    phase: 'error', message: '更新未完成；已恢复旧版本',
  }));
  resolve({ ok: true, value: { application: 'failed' } });
  await recovery;
  assert.match(newer.controller.getSnapshot().message, /已恢复旧版本/);
  newer.controller.dispose();
  f.controller.dispose();
});
