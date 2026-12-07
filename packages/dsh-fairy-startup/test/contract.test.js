import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readModernClient, functionTokens } from '../../../tools/client-source.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundle = fs.readFileSync(path.join(root, 'lib', 'client.js'), 'utf8');
const source = await readModernClient(new URL('../lib/client.js', import.meta.url));
const canonicalClientDiagnostics = fs.readFileSync(path.resolve(root, '..', 'dsh-fairy-contracts', 'client-diagnostics.cjs'), 'utf8');

const normalizeEol = (value) => value.replace(/\r\n/g, '\n');

function embeddedClientDiagnostics(raw) {
  const value = normalizeEol(raw);
  const begin = '// DSH_FAIRY_CLIENT_DIAGNOSTICS_BEGIN\n';
  const end = '// DSH_FAIRY_CLIENT_DIAGNOSTICS_END';
  const start = value.indexOf(begin);
  const finish = value.indexOf(end, start + begin.length);
  assert.ok(start >= 0 && finish > start, 'embedded client diagnostics boundaries should exist');
  return value.slice(start + begin.length, finish);
}

test('bundles the canonical client diagnostics without changing function tokens', () => {
  for (const name of ['sanitize', 'createFairyDiagnostics']) assert.deepEqual(functionTokens(source, name), functionTokens(canonicalClientDiagnostics, name));
});

function fixture() {
  let definition;
  const attributes = new Map();
  const document = { documentElement: {
    hasAttribute: (name) => attributes.has(name),
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: (name) => attributes.delete(name),
  } };
  const timers = new Map();
  let timerId = 0;
  vm.runInNewContext(bundle, { window: { __ModuleLoader__: { load(value) { definition = value; } } }, document,
    setTimeout(callback) { timers.set(++timerId, callback); return timerId; },
    clearTimeout(id) { timers.delete(id); },
    console: { error() {}, info() {} } });
  const plugin = definition.factory();
  const listeners = new Set();
  const store = (value) => ({
    value, getSnapshot() { return this.value; },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  });
  const sessionList = store({ phase: 'loading', ids: ['old'], byId: { old: { id: 'old', blank: false, cwd: '/work' } } });
  const workspaceList = store({ phase: 'loading', items: [{ workspaceId: 'work', sessionIds: ['old'] }] });
  const selection = store({ key: 'old' });
  const connections = [];
  const opened = [];
  let resolve;
  let reject;
  const cleanups = [];
  const ctx = {
    sessions: { list: sessionList, create(options) { connections.push(options); return new Promise((yes, no) => { resolve = yes; reject = no; }); } },
    workspaces: { list: workspaceList },
    uiSession: { adapter: { current: selection } },
    uiWorkspace: {
      connectWorkspace(id) { connections.push(id); return new Promise((yes, no) => { resolve = yes; reject = no; }); },
      openSession(id) { opened.push(id); selection.value = { key: id }; },
    },
    effect(factory) { cleanups.push(factory()); },
  };
  const notify = () => [...listeners].forEach((listener) => listener());
  const ready = () => { sessionList.value.phase = workspaceList.value.phase = 'ready'; notify(); };
  return { plugin, ctx, sessionList, workspaceList, selection, connections, opened, cleanups, attributes, listeners, ready, notify, timers,
    resolve: (id = 'fresh') => resolve(id), reject: () => reject(new Error('连接失败')) };
}
const flush = async () => { for (let index = 0; index < 6; index++) await Promise.resolve(); };
const marker = 'data-dsh-fairy-startup-reset';

test('rc.5 双列表就绪后使用公开导航，重复加载只发一次连接', async () => {
  const f = fixture();
  f.plugin.apply(f.ctx); f.plugin.apply(f.ctx);
  f.workspaceList.value.phase = 'ready'; f.notify();
  await flush();
  assert.equal(f.connections.length, 0);
  f.ready(); await flush();
  assert.deepEqual(f.connections, ['work']);
  assert.equal(f.attributes.get(marker), 'pending');
  f.resolve(); await flush();
  assert.deepEqual(f.opened, ['fresh']);
  assert.equal(f.attributes.get(marker), 'true');
  assert.equal(f.listeners.size, 0);
  f.cleanups.forEach((cleanup) => cleanup());
  f.plugin.apply(f.ctx); await flush();
  assert.equal(f.connections.length, 1);
});

test('rc.5 异步导航等待选择源完成，清理订阅与超时', async () => {
  const f = fixture();
  f.ctx.uiWorkspace.openSession = (id) => f.opened.push(id);
  f.plugin.apply(f.ctx); f.ready(); await flush();
  f.resolve(); await flush();
  assert.deepEqual(f.opened, ['fresh']);
  assert.equal(f.attributes.get(marker), 'pending');
  assert.equal(f.timers.size, 1);
  f.selection.value = { key: 'fresh' }; f.notify();
  assert.equal(f.attributes.get(marker), 'true');
  assert.equal(f.listeners.size, 0);
  assert.equal(f.timers.size, 0);
});

test('异步导航中卸载、用户跳转或超时均释放等待', async () => {
  for (const action of ['dispose', 'navigate', 'timeout']) {
    const f = fixture();
    f.ctx.uiWorkspace.openSession = (id) => f.opened.push(id);
    f.plugin.apply(f.ctx); f.ready(); await flush();
    f.resolve(); await flush();
    if (action === 'dispose') f.cleanups[0]();
    else if (action === 'navigate') { f.selection.value = { key: 'other' }; f.notify(); }
    else [...f.timers.values()][0]();
    assert.equal(f.listeners.size, 0);
    assert.equal(f.timers.size, 0);
    assert.equal(f.attributes.has(marker), action === 'navigate');
  }
});

test('保留原生恢复的空白会话，不与默认工作区初始化竞争', async () => {
  const f = fixture();
  f.selection.value = {};
  f.workspaceList.value.items = [];
  f.plugin.apply(f.ctx); f.ready(); await flush();
  assert.equal(f.connections.length, 0);
  f.sessionList.value.byId.blank = { id: 'blank', blank: true };
  f.selection.value = { key: 'blank' }; f.notify();
  await flush();
  assert.equal(f.connections.length, 0);
  assert.equal(f.attributes.get(marker), 'true');
});

test('在途卸载或用户导航阻止迟到结果覆盖选择', async () => {
  for (const action of ['dispose', 'navigate']) {
    const f = fixture();
    f.plugin.apply(f.ctx); f.ready(); await flush();
    if (action === 'dispose') f.cleanups[0]();
    else f.selection.value = { key: 'other' };
    f.resolve(); await flush();
    assert.deepEqual(f.opened, []);
    assert.equal(f.listeners.size, 0);
    if (action === 'dispose') assert.equal(f.attributes.has(marker), false);
  }
});

test('失败清除标记并允许服务重新加载重试', async () => {
  const f = fixture();
  f.plugin.apply(f.ctx); f.ready(); await flush();
  f.reject(); await flush();
  assert.equal(f.attributes.has(marker), false);
  assert.equal(f.listeners.size, 0);
  f.plugin.apply(f.ctx); await flush();
  assert.equal(f.connections.length, 2);
  f.resolve(); await flush();
  assert.deepEqual(f.opened, ['fresh']);
});

test('无工作区的历史会话沿原目录创建新会话', async () => {
  const f = fixture();
  f.workspaceList.value.items = [];
  f.plugin.apply(f.ctx); f.ready(); await flush();
  assert.equal(f.connections[0].cwd, '/work');
  f.resolve(); await flush();
  assert.deepEqual(f.opened, ['fresh']);
});
