import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Config, createBalanceRuntime, estimateUsageUsd, pricingBandForDate, PRICING_VERSION } from '../lib/index.js';

const usage = { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 0 };
const success = (amount = '1') => ({ ok: true, json: async () => ({ is_available: true, balance_infos: [{ currency: 'CNY', total_balance: amount }] }) });
function harness(options = {}) {
  const home = mkdtempSync(join(tmpdir(), 'fairy-balance-'));
  const runtime = createBalanceRuntime({ home, now: () => new Date('2026-12-02T02:00:00Z'),
    credentials: { resolve: async () => ({ value: 'test-key', source: 'file' }) }, fetchImpl: async () => success(), ...options });
  return { home, runtime, close() { runtime.dispose(); rmSync(home, { recursive: true, force: true }); } };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));
test('无API密钥通过宿主查询账户钱包，按币种合计赠金且不发送API请求', async () => {
  const h = harness({ readCredential: async () => undefined, fetchImpl: () => { throw new Error('不能发API请求'); },
    readAccountBalance: async () => ({ status: 'ready', value: [{ currency: 'CNY', balance: '4.5' }, { currency: 'USD', balance: '2' }],
      bonusWallets: [{ currency: 'CNY', balance: '1.5' }] }),
  });
  try {
    const result = await h.runtime.getBalance();
    assert.equal(result.source, 'account');
    assert.deepEqual(result.balance_infos, [{ currency: 'CNY', total_balance: '6' }, { currency: 'USD', total_balance: '2' }]);
  } finally { h.close(); }
});
test('账户未登录、查询失败和卸载迟到响应不伪造零余额', async () => {
  for (const [detail, expected] of [[null, 'signed-out'], [{ status: 'failed' }, 'account-unavailable']]) {
    const h = harness({ readCredential: async () => undefined, readAccountBalance: async () => detail });
    try { assert.equal((await h.runtime.getBalance()).requestStatus, expected); } finally { h.close(); }
  }
  let finish;
  const h = harness({ readCredential: async () => undefined, readAccountBalance: () => new Promise(resolve => { finish = resolve; }) });
  try {
    const request = h.runtime.getBalance();
    await flush();
    h.runtime.dispose();
    finish({ status: 'ready', value: [{ currency: 'CNY', balance: '100' }] });
    assert.equal((await request).requestStatus, 'cancelled');
  } finally { h.close(); }
});
test('核验最新Flash/Pro价格、假期和UTC峰时边界', () => {
  assert.equal(estimateUsageUsd(usage, '2026-12-02T02:00:00Z'), 0.006 + 0.3 + 1.2);
  assert.equal(estimateUsageUsd(usage, '2026-12-02T05:00:00Z'), 0.003 + 0.15 + 0.6);
  assert.equal(estimateUsageUsd(usage, '2026-12-02T02:00:00Z', 'deepseek-v4-pro'), 0.044 + 1.32 + 3.96);
  for (const date of ['2026-01-01', '2026-02-16', '2026-04-06', '2026-05-01', '2026-06-19', '2026-09-25', '2026-10-01']) assert.equal(pricingBandForDate(`${date}T02:00:00Z`), 'offPeak');
  assert.equal(pricingBandForDate('2026-12-02T00:59:59Z'), 'offPeak');
  assert.equal(pricingBandForDate('2026-12-02T01:00:00Z'), 'peak');
  assert.equal(pricingBandForDate('2026-12-02T04:00:00Z'), 'offPeak');
  assert.equal(pricingBandForDate('2026-12-02T06:00:00Z'), 'peak');
  assert.equal(pricingBandForDate('2026-12-02T10:00:00Z'), 'offPeak');
  assert.equal(pricingBandForDate('2027-01-04T02:00:00Z'), null);
  assert.equal(estimateUsageUsd(usage, '2026-12-02T02:00:00Z', 'other'), null);
});
test('多个真实进程并发写入不丢日用量，同会话重复事件只记一次', async () => {
  const h = harness();
  try {
    const worker = fileURLToPath(new URL('./daily-worker.mjs', import.meta.url));
    const runs = Array.from({ length: 4 }, (_, index) => new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [worker, h.home, `session-${index}`, '20'], { stdio: ['ignore', 'pipe', 'pipe'] });
      let log = '';
      child.stdout.on('data', (value) => { log += value }); child.stderr.on('data', (value) => { log += value });
      child.on('error', reject);
      child.on('exit', (code) => code === 0 ? resolve(log) : reject(new Error(log)));
    }));
    await Promise.all(runs);
    assert.equal((await h.runtime.snapshot()).todayTokens, 80);
    const time = Date.parse('2026-12-02T02:00:00Z');
    const session = { id: 'duplicate', snapshotEvents: () => [] };
    const event = { type: 'assistant/message', seq: 1, time, data: { usage: { inputTokens: 5 } } };
    const other = createBalanceRuntime({ home: h.home, now: () => new Date(time) });
    await Promise.all([h.runtime.recordUsage(session, event), other.recordUsage(session, event)]);
    assert.equal((await h.runtime.snapshot()).todayTokens, 85);
    other.dispose();
  } finally { h.close(); }
});
test('一个实例卸载只取消自己的请求，其他实例仍能正常发布余额', async () => {
  const pending = [];
  const h = harness({ fetchImpl: (_url, { signal }) => new Promise((resolve) => pending.push({ signal, resolve })) });
  const other = createBalanceRuntime({ home: h.home, credentials: { resolve: async () => ({ value: 'other' }) },
    fetchImpl: (_url, { signal }) => new Promise((resolve) => pending.push({ signal, resolve })) });
  try {
    const first = h.runtime.getBalance(), second = other.getBalance();
    await flush();
    h.runtime.dispose();
    assert.equal(pending[0].signal.aborted, true);
    assert.equal(pending[1].signal.aborted, false);
    pending[0].resolve(success('1')); pending[1].resolve(success('2'));
    assert.equal((await first).requestStatus, 'cancelled');
    assert.equal((await second).balance_infos[0].total_balance, '2');
  } finally { other.dispose(); h.close(); }
});
test('配置可调且Standard Schema拒绝无效值', () => {
  assert.equal(Config['~standard'].validate({ requestTimeoutMs: 1500 }).value.requestTimeoutMs, 1500);
  for (const config of [{ requestTimeoutMs: -1 }, { cacheTtlMs: Infinity }, { credentialRef: 'bad-key' }, { publicHolidayDates: ['2026-13-33'] }]) assert.ok(Config['~standard'].validate(config).issues);
});
test('每次查询重新经官方服务resolve，删除和轮换立即使缓存失效', async () => {
  let key = '1', calls = 0, resolves = 0;
  const h = harness({ credentials: { async resolve(ref) { resolves++; assert.equal(ref, 'DEEPSEEK_API_KEY'); return key ? { value: key } : undefined; } },
    fetchImpl: async (_url, { headers }) => { calls++; return success(headers.Authorization.slice(7)); } });
  try {
    assert.equal((await h.runtime.getBalance()).balance_infos[0].total_balance, '1');
    await h.runtime.getBalance();
    assert.equal(calls, 1);
    key = '2';
    assert.equal((await h.runtime.getBalance()).balance_infos[0].total_balance, '2');
    key = undefined;
    assert.equal((await h.runtime.getBalance()).requestStatus, 'unconfigured');
    assert.equal(resolves, 4);
  } finally { h.close(); }
});
test('账户切换中迟到请求不得写入新账户缓存，卸载阻止迟到发布', async () => {
  let key = 'a';
  const responses = [];
  const h = harness({ credentials: { resolve: async () => ({ value: key }) },
    fetchImpl: (_url, { signal }) => new Promise((resolve) => responses.push({ resolve, signal })) });
  try {
    const first = h.runtime.getBalance();
    await flush();
    key = 'b';
    const second = h.runtime.getBalance();
    await flush();
    assert.equal(responses[0].signal.aborted, true);
    responses[1].resolve(success('2'));
    assert.equal((await second).balance_infos[0].total_balance, '2');
    responses[0].resolve(success('1'));
    assert.equal((await first).requestStatus, 'cancelled');
    assert.equal((await h.runtime.getBalance()).balance_infos[0].total_balance, '2');
    h.runtime.dispose();
    assert.equal((await h.runtime.getBalance()).requestStatus, 'cancelled');
  } finally { h.close(); }
});
test('远端401/429/5xx、网络失败、零余额都有独立结果', async () => {
  for (const [status, code] of [[401, 'unauthorized'], [429, 'rate-limited'], [503, 'upstream-error']]) {
    const h = harness({ fetchImpl: async () => ({ ok: false, status }) });
    try { assert.equal((await h.runtime.getBalance()).requestStatus, code); } finally { h.close(); }
  }
  const h = harness({ fetchImpl: async () => ({ ok: true, json: async () => ({ is_available: false, balance_infos: [{ currency: 'USD', total_balance: '0' }] }) }) });
  try { assert.equal((await h.runtime.getBalance()).requestStatus, 'ok'); } finally { h.close(); }
});
test('configured timeout取消远端请求，缓存TTL可关闭', async () => {
  const h = harness({ config: { requestTimeoutMs: 100 }, fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))) });
  try { assert.equal((await h.runtime.getBalance()).requestStatus, 'timeout'); } finally { h.close(); }
  let calls = 0;
  const fresh = harness({ config: { cacheTtlMs: 0 }, fetchImpl: async () => { calls++; return success(); } });
  try { await fresh.runtime.getBalance(); await fresh.runtime.getBalance(); assert.equal(calls, 2); } finally { fresh.close(); }
});
test('模型从该消息之前的request/context读取，未知提供方不套Flash价', async () => {
  const h = harness();
  try {
    const time = Date.parse('2026-12-02T02:00:00Z');
    const session = { snapshotEvents(_from, to) { assert.equal(to, 3); return [{ type: 'request/context', data: { provider: 'deepseek', model: 'deepseek-v4-pro' } }]; } };
    h.runtime.recordUsage(session, { type: 'assistant/message', seq: 2, time, data: { usage } });
    h.runtime.recordUsage({ snapshotEvents: () => [{ type: 'request/context', data: { provider: 'other', model: 'deepseek-flash' } }] }, { type: 'assistant/message', seq: 2, time, data: { usage } });
    const snapshot = await h.runtime.snapshot();
    assert.equal(snapshot.todayTokens, 6_000_000);
    assert.ok(Math.abs(snapshot.todayCost - (0.044 + 1.32 + 3.96) * 7.2) < 1e-12);
    assert.equal(snapshot.pricing.estimateComplete, false);
    assert.equal(snapshot.pricing.unpricedTokens, 3_000_000);
  } finally { h.close(); }
});
test('保留历史已估金额和迁移标记；跨午夜响应切到新日', async () => {
  const home = mkdtempSync(join(tmpdir(), 'fairy-balance-history-'));
  let clock = new Date('2026-12-02T12:00:00Z'), complete;
  writeFileSync(join(home, 'balance-meter-daily.json'), JSON.stringify({ date: `${clock.getFullYear()}-${String(clock.getMonth() + 1).padStart(2, '0')}-${String(clock.getDate()).padStart(2, '0')}`, inputTokens: 10, estimatedCostUsd: 2, pricingVersion: 'old' }));
  const runtime = createBalanceRuntime({ home, now: () => clock, credentials: { resolve: async () => ({ value: 'x' }) }, fetchImpl: () => new Promise((resolve) => { complete = resolve; }) });
  try {
    const first = runtime.snapshot();
    await flush(); complete(success()); const value = await first;
    assert.equal(value.todayCost, 14.4);
    assert.equal(value.pricing.migratedEstimate, true);
    assert.equal(value.pricing.estimateComplete, false);
    clock = new Date(clock.getTime() + 24 * 3_600_000 - 1);
    const second = runtime.snapshot();
    await flush();
    clock = new Date(clock.getTime() + 24 * 3_600_000);
    complete(success());
    const next = await second;
    assert.equal(next.todayTokens, 0);
    assert.equal(next.pricing.migratedEstimate, false);
    assert.equal(JSON.parse(readFileSync(join(home, 'balance-meter-daily.json'))).pricingVersion, PRICING_VERSION);
  } finally { runtime.dispose(); rmSync(home, { recursive: true, force: true }); }
});
test('日统计写入失败在快照中暴露，而不是静默少记', async () => {
  const blocked = mkdtempSync(join(tmpdir(), 'fairy-balance-blocked-'));
  const home = join(blocked, 'not-a-directory');
  writeFileSync(home, 'x');
  const time = Date.parse('2026-12-02T02:00:00Z');
  const runtime = createBalanceRuntime({ home, now: () => new Date(time) });
  const session = { id: 'blocked', snapshotEvents: () => [{ type: 'request/context', data: { provider: 'deepseek', model: 'deepseek-flash' } }] };
  try {
    await runtime.recordUsage(session, { type: 'assistant/message', seq: 1, time, data: { usage: { inputTokens: 3 } } });
    const value = await runtime.snapshot();
    assert.equal(value.todayTokens, 0);
    // Windows 对「父路径是文件」返回 ENOENT，POSIX 返回 ENOTDIR，两者都算写入失败。
    assert.ok(['ENOENT', 'ENOTDIR'].includes(value.persistenceError), value.persistenceError);
  } finally {
    await runtime.dispose();
    rmSync(blocked, { recursive: true, force: true });
  }
});
