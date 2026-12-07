import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readModernClient, extractFunction, functionTokens } from '../../../tools/client-source.mjs';
import test from 'node:test';
import vm from 'node:vm';
const client = await readModernClient(new URL('../lib/client.js', import.meta.url));
const canonical = await readFile(new URL('../../dsh-fairy-contracts/client-diagnostics.cjs', import.meta.url), 'utf8');

test('客户端保留共享诊断、原生侧栏和折叠外观，密钥只在服务端使用', () => {
  for (const name of ['sanitize', 'createFairyDiagnostics']) assert.deepEqual(functionTokens(client, name), functionTokens(canonical, name));
  assert.doesNotMatch(client, /DEEPSEEK_API_KEY|Authorization|readApiKey/);
  assert.match(client, /sidebar\.footer\.action/);
  assert.match(client, /今日电量/);
  assert.match(client, /今日token/);
  assert.match(client, /data-sidebar-collapsed/);
  assert.match(client, /width:\s+compact\s+\?\s+'36px'/);
});

test('币种、零余额、失败分类与不完整估算分开表达', () => {
  const sandbox = { BALANCE_UNAVAILABLE_TEXT: 'unavailable' };
  vm.runInNewContext(`${extractFunction(client, 'balancePresentation')}; globalThis.present = balancePresentation`, sandbox);
  const present = sandbox.present;
  assert.equal(present({ balance: { is_available: false, requestStatus: 'ok', balance_infos: [{ currency: 'USD', total_balance: '0.00' }] } }).text, '$0.00');
  assert.equal(present({ balance: { is_available: false, balance_infos: [{ currency: 'CNY', total_balance: '0' }] } }).reason, '余额不足');
  assert.equal(present({ balance: { balance_infos: [{ currency: 'USD', total_balance: '3' }, { currency: 'CNY', total_balance: '4' }] } }).text, '¥4.00');
  assert.equal(present({ balance: { source: 'account', balance_infos: [{ currency: 'CNY', total_balance: '98.34458602' }] } }).text, '¥98.34');
  assert.equal(present({ balance: { balance_infos: [{ currency: 'USD', total_balance: '1.239' }] } }).text, '$1.24');
  assert.equal(present({ balance: { requestStatus: 'unauthorized' } }).reason, 'API 密钥无效');
  assert.equal(present({ balance: { requestStatus: 'account-unavailable', source: 'account' } }).text, '账户余额读取失败');
  assert.equal(present({ balance: { source: 'account', balance_infos: [{ currency: 'CNY', total_balance: '4' }] } }).source, '账户余额');
  assert.equal(present({ pricing: { estimateComplete: false, migratedEstimate: true } }).migration, '含历史迁移估算');
});
test('未计价、部分计价与实际零费用分别展示', () => {
  const sandbox = {};
  vm.runInNewContext(`${extractFunction(client, 'formatCny')}; ${extractFunction(client, 'costPresentation')}; globalThis.present = costPresentation`, sandbox);
  assert.equal(sandbox.present({ todayCost: 0, pricing: { estimateComplete: false } }), '未计价');
  assert.equal(sandbox.present({ todayCost: 1.25, pricing: { estimateComplete: false } }), '¥1.25（部分）');
  assert.equal(sandbox.present({ todayCost: 0, pricing: { estimateComplete: true } }), '¥0.00');
  assert.equal(sandbox.present({ todayCost: 0.004, pricing: { estimateComplete: true } }), '¥0.00');
});

function pollerHarness() {
  const documentListeners = new Map(), windowListeners = new Map(), timers = new Map(), requests = [], published = [];
  let timerId = 0, key = 'a', selectedListener, runningListener, running = false;
  const document = {
    visibilityState: 'visible',
    addEventListener: (k, fn) => documentListeners.set(k, fn), removeEventListener: (k) => documentListeners.delete(k),
  };
  const window = {
    addEventListener: (k, fn) => windowListeners.set(k, fn), removeEventListener: (k) => windowListeners.delete(k),
    setTimeout(fn, delay) { timers.set(++timerId, { fn, delay }); return timerId; },
  };
  const selection = { getSnapshot: () => ({ key }), subscribe(fn) { selectedListener = fn; return () => { selectedListener = undefined; }; } };
  const session = { getSnapshot: () => ({ running }), subscribe(fn) { runningListener = fn; return () => { runningListener = undefined; }; } };
  const sessions = { list: { getSnapshot: () => ({ phase: 'ready' }) }, binding: (id) => id === 'a' ? { session } : null };
  const fetch = (_url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true });
    requests.push({ signal, reject, resolve: (value) => resolve({ ok: true, json: async () => value }) });
  });
  const sandbox = { document, window, clearTimeout: (id) => timers.delete(id), fetch, AbortController, POLL_ACTIVE_MS: 30_000, POLL_IDLE_MS: 120_000 };
  vm.runInNewContext(`${extractFunction(client, 'createBalancePoller')}; globalThis.create = createBalancePoller`, sandbox);
  return {
    poller: sandbox.create((value) => published.push(typeof value === 'function' ? value(published.at(-1)) : value), sessions, { adapter: { current: selection } }),
    document, documentListeners, windowListeners, timers, requests, published,
    running(value) { running = value; runningListener?.(); },
    select(value) { key = value; selectedListener?.(); },
  };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));
test('刷新失败保留旧统计与日期，恢复后更新成功时间并清除旧数据标记', async () => {
  const h = pollerHarness();
  h.poller.start();
  h.requests[0].resolve({ date: '2026-12-04', todayTokens: 42 });
  await flush();
  const lastSuccess = h.published.at(-1).lastSuccessfulAt;
  h.poller.refresh();
  assert.equal(h.published.at(-1).refreshing, true);
  h.requests[1].reject(new Error('offline'));
  await flush();
  assert.equal(h.published.at(-1).date, '2026-12-04');
  assert.equal(h.published.at(-1).todayTokens, 42);
  assert.equal(h.published.at(-1).lastSuccessfulAt, lastSuccess);
  assert.equal(h.published.at(-1).stale, true);
  h.poller.refresh();
  h.requests[2].resolve({ date: '2026-12-05', todayTokens: 1 });
  await flush();
  assert.equal(h.published.at(-1).date, '2026-12-05');
  assert.equal(h.published.at(-1).stale, false);
  assert.equal(h.published.at(-1).refreshing, false);
  h.poller.dispose();
});
test('真实rc.2选择快照驱动活跃轮询，切换解绑', async () => {
  const h = pollerHarness();
  h.poller.start();
  h.requests[0].resolve({ balance: {} });
  await flush();
  assert.equal([...h.timers.values()].at(-1).delay, 120_000);
  h.running(true);
  assert.equal([...h.timers.values()].at(-1).delay, 30_000);
  h.select('b');
  assert.equal([...h.timers.values()].at(-1).delay, 120_000);
  h.poller.dispose();
  assert.equal(h.timers.size, 0);
});
test('pagehide后AbortSignal拒绝和迟到finally均不能复活轮询', async () => {
  const h = pollerHarness();
  h.poller.start();
  h.windowListeners.get('pagehide')();
  await flush();
  assert.equal(h.requests[0].signal.aborted, true);
  assert.equal(h.timers.size, 0);
  h.documentListeners.get('visibilitychange')();
  assert.equal(h.requests.length, 1);
  h.windowListeners.get('pageshow')();
  assert.equal(h.requests.length, 2);
  h.poller.dispose();
  await flush();
  assert.equal(h.timers.size, 0);
  assert.equal(h.documentListeners.size + h.windowListeners.size, 0);
});
test('旧请求晚返回不能覆盖新请求或安排新timer', async () => {
  const h = pollerHarness();
  h.poller.start();
  h.document.visibilityState = 'hidden';
  h.documentListeners.get('visibilitychange')();
  h.document.visibilityState = 'visible';
  h.documentListeners.get('visibilitychange')();
  h.requests[0].resolve({ old: true });
  h.requests[1].resolve({ current: true });
  await flush();
  assert.equal(h.published.filter(value => value.current).length, 1);
  assert.equal(h.published.some(value => value.old), false);
  assert.equal(h.published.at(-1).current, true);
  assert.equal(h.timers.size, 1);
  h.poller.dispose();
});
test('悬挂请求15秒后取消并恢复下一轮轮询，卸载删除超时', async () => {
  const h = pollerHarness();
  h.poller.start();
  const entry = [...h.timers].find(([, timer]) => timer.delay === 15_000);
  h.timers.delete(entry[0]); entry[1].fn();
  await flush();
  assert.equal(h.requests[0].signal.reason, 'timeout');
  const retry = [...h.timers].find(([, timer]) => timer.delay === 120_000);
  assert.ok(retry);
  h.timers.delete(retry[0]); retry[1].fn();
  assert.equal(h.requests.length, 2);
  h.poller.dispose();
  await flush();
  assert.equal(h.timers.size, 0);
});
