import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const raw = await readFile(new URL('../src/client/index.tsx', import.meta.url), 'utf8');
const source = ts.transpileModule(raw, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText;
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
function harness() {
  const values = [], refs = [], deps = [], cleanups = [];
  const timers = new Map(), requests = [], eventSources = [];
  let index = 0, effects = [], timerId = 0, responseOK = false;
  const selection = { key: 'session-A', getSnapshot() { return { key: this.key }; }, subscribe() { return () => {}; } };
  const React = {
    useState(initial) { const i = index++; if (!(i in values)) values[i] = initial; return [values[i], (next) => { values[i] = typeof next === 'function' ? next(values[i]) : next; }]; },
    useRef(initial) { const i = index++; if (!(i in refs)) refs[i] = { current: initial }; return refs[i]; },
    useSyncExternalStore(_subscribe, snapshot) { return snapshot(); },
    useEffect(fn, nextDeps) {
      const i = index++;
      if (!deps[i] || nextDeps.some((value, position) => value !== deps[i][position])) {
        cleanups[i]?.();
        effects.push(() => { cleanups[i] = fn(); });
      }
      deps[i] = nextDeps;
    },
  };
  const schedule = (fn) => { const id = ++timerId; timers.set(id, fn); return id; };
  const sandbox = {
    exports: {}, document: { visibilityState: 'hidden', addEventListener() {}, removeEventListener() {}, baseURI: 'http://localhost/' },
    window: { setTimeout: schedule, addEventListener() {}, removeEventListener() {} }, URL, AbortController,
    setTimeout: schedule, clearTimeout: (id) => timers.delete(id),
    EventSource: class {
      constructor() { eventSources.push(this); }
      addEventListener() {}
      close() {}
    },
    fetch: async (url, options) => {
      requests.push({ url, body: options?.body ? JSON.parse(options.body) : null });
      return { ok: responseOK, status: responseOK ? 202 : 503, json: async () => ({ active: false, revision: 1, status: 'idle' }) };
    },
    require(name) {
      if (name === 'react') return React;
      if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
      if (name.includes('diagnostics')) return { createFairyDiagnostics: () => ({ start: () => 0, metric() {}, error() {}, warn() {} }) };
      throw new Error(name);
    },
  };
  vm.runInNewContext(`${source}\nglobalThis.api = {BrowserDock, useBrowserState};`, sandbox);
  const render = (state) => {
    if (state) values[0] = state;
    index = 0; effects = [];
    const tree = sandbox.api.BrowserDock({ selection });
    effects.forEach((effect) => effect());
    return tree;
  };
  const walk = (node, predicate) => {
    if (!node || typeof node !== 'object') return null;
    if (predicate(node)) return node;
    for (const child of [].concat(node.props?.children || [])) {
      const found = walk(child, predicate); if (found) return found;
    }
    return null;
  };
  return { render, walk, requests, timers, selection, sandbox, eventSources, cleanups,
    accept: () => { responseOK = true; },
    tick: () => { const callbacks = [...timers.values()]; timers.clear(); callbacks.forEach((callback) => callback()); },
    dispose: () => cleanups.forEach((cleanup) => cleanup?.()),
  };
}
const state = { active: true, title: 'Page', frameRevision: 1, revision: 1, ownerSessionId: 'session-A', token: 'token' };

test('固定最小化后新帧仍保留可见的展开按钮', () => {
  const h = harness();
  let tree = h.render(state);
  h.walk(tree, (node) => node.type === 'img').props.onLoad({ currentTarget: { src: 'http://localhost/browser-dock/frame?revision=1', naturalWidth: 1600, naturalHeight: 900 } });
  tree = h.render(state);
  h.walk(tree, (node) => node.props['aria-label'] === '固定浏览器 Dock').props.onClick();
  tree = h.render(state);
  h.walk(tree, (node) => node.props['aria-label'] === '最小化浏览器 Dock').props.onClick();
  tree = h.render({ ...state, revision: 2, frameRevision: 2 });
  assert.equal(tree.props['data-frame-ready'], 'true');
  assert.ok(h.walk(tree, (node) => node.props['aria-label'] === '展开浏览器 Dock'));
  h.dispose();
});

test('图片失败保留控制栏并可显式重试', () => {
  const h = harness();
  let tree = h.render(state);
  h.walk(tree, (node) => node.type === 'img').props.onError();
  tree = h.render(state);
  assert.equal(tree.props['data-frame-ready'], 'true');
  assert.ok(h.walk(tree, (node) => node.props['aria-label'] === '关闭浏览器 Dock 和浏览器'));
  h.walk(tree, (node) => node.props.children === '画面加载失败，点击重试').props.onClick();
  tree = h.render(state);
  assert.match(h.walk(tree, (node) => node.type === 'img').props.src, /retry=1/);
  h.dispose();
});

test('其他会话不能看到或操作已归属的浏览器', () => {
  const h = harness();
  assert.equal(h.render({ ...state, ownerSessionId: 'session-B' }), null);
  assert.equal(h.requests.length, 0);
  h.dispose();
});

test('bind失败有界重试，成功后会话切换携带原归属关闭', async () => {
  const h = harness();
  const unbound = { ...state, ownerSessionId: null };
  h.render(unbound); await settle();
  assert.equal(h.requests.length, 1);
  h.tick(); await settle();
  assert.equal(h.requests.length, 2);
  h.accept(); h.tick(); await settle();
  assert.equal(h.requests.length, 3);
  h.selection.key = 'session-B';
  h.render({ ...state, revision: 2 }); await settle();
  const close = h.requests.find((request) => request.body?.action === 'close');
  assert.equal(close.body.ownerSessionId, 'session-A');
  h.dispose();
  assert.equal(h.timers.size, 0);
});

test('SSE正常但状态请求失败仍安排重试，卸载清理计时器', async () => {
  const h = harness();
  h.sandbox.document.visibilityState = 'visible';
  h.render(); await settle();
  assert.equal(h.eventSources.length, 1);
  assert.equal(h.requests.length, 1);
  assert.equal(h.timers.size, 1);
  h.accept(); h.tick(); await settle();
  assert.equal(h.requests.length, 2);
  assert.equal(h.timers.size, 0);
  h.dispose();
});
