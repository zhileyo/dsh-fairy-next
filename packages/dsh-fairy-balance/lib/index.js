import { chmodSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createFairyDiagnostics } from 'dsh-fairy-contracts/diagnostics';
import { updateDaily } from './daily-store.js';

const BALANCE_URL = 'https://api.deepseek.com/user/balance';
const diagnostics = createFairyDiagnostics('dsh-fairy-balance');
export const PRICING_VERSION = 'deepseek-2026-12-02';
const PRICING_SOURCE_URL = 'https://api-docs.deepseek.com/quick_start/pricing/';
const HOLIDAY_SOURCE_URL = 'https://www.gov.cn/zhengce/content/202511/content_7047090.htm';
const HOLIDAY_RANGES = [
  ['2026-01-01', '2026-01-03'], ['2026-02-15', '2026-02-23'],
  ['2026-04-04', '2026-04-06'], ['2026-05-01', '2026-05-05'],
  ['2026-06-19', '2026-06-21'], ['2026-09-25', '2026-09-27'],
  ['2026-10-01', '2026-10-07'],
];
const RATES = Object.freeze({
  flash: { offPeak: { cacheHit: 0.003, cacheMiss: 0.15, output: 0.6 }, peak: { cacheHit: 0.006, cacheMiss: 0.3, output: 1.2 } },
  pro: { offPeak: { cacheHit: 0.022, cacheMiss: 0.66, output: 1.98 }, peak: { cacheHit: 0.044, cacheMiss: 1.32, output: 3.96 } },
});
const defaults = {
  cacheTtlMs: 60_000, requestTimeoutMs: 10_000, usdToCnyEstimate: 7.2,
  credentialRef: 'DEEPSEEK_API_KEY', deepseekProviders: ['deepseek'],
  holidayYears: [2026], publicHolidayDates: [],
};

/** Standard Schema 不依赖额外运行库，宿主和直接调用共享同一组边界。 */
export const Config = {
  '~standard': {
    version: 1, vendor: 'dsh-fairy-balance',
    validate(input) {
      const value = { ...defaults, ...(input ?? {}) };
      const issues = [];
      if (input != null && (typeof input !== 'object' || Array.isArray(input))) issues.push({ message: '配置必须是对象' });
      for (const [key, min, max] of [['cacheTtlMs', 0, 3_600_000], ['requestTimeoutMs', 100, 120_000], ['usdToCnyEstimate', 0.01, 100]]) {
        if (!Number.isFinite(value[key]) || value[key] < min || value[key] > max) issues.push({ message: `${key} 超出范围`, path: [key] });
      }
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value.credentialRef)) issues.push({ message: 'credentialRef 必须是合法凭据引用' });
      if (!Array.isArray(value.deepseekProviders) || value.deepseekProviders.some((v) => typeof v !== 'string' || !v)) issues.push({ message: 'deepseekProviders 必须是提供方名称数组' });
      if (!Array.isArray(value.holidayYears) || value.holidayYears.some((v) => !Number.isInteger(v) || v < 2026 || v > 2100)) issues.push({ message: 'holidayYears 必须是已核验的年份数组' });
      if (!Array.isArray(value.publicHolidayDates) || value.publicHolidayDates.some((v) => {
        const date = new Date(`${v}T00:00:00Z`);
        return typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== v;
      })) issues.push({ message: 'publicHolidayDates 必须是有效日期数组' });
      return issues.length ? { issues } : { value };
    },
  },
};

function tokenCount(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}
function localDateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function pricingBandForDate(date = new Date(), config = defaults) {
  const value = date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(value.getTime())) return null;
  const chinaDate = new Date(value.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
  if (!(config.holidayYears ?? defaults.holidayYears).includes(Number(chinaDate.slice(0, 4)))) return null;
  const holiday = HOLIDAY_RANGES.some(([start, end]) => chinaDate >= start && chinaDate <= end)
    || (config.publicHolidayDates ?? []).includes(chinaDate);
  const day = value.getUTCDay();
  const hour = value.getUTCHours();
  return !holiday && day >= 1 && day <= 5 && ((hour >= 1 && hour < 4) || (hour >= 6 && hour < 10)) ? 'peak' : 'offPeak';
}
export function estimateUsageUsd(usage, date = new Date(), model = 'deepseek-flash', config = defaults) {
  const family = ['deepseek-flash', 'deepseek-v4-flash', 'deepseek-v4-flash-vision-exp'].includes(model) ? 'flash'
    : model === 'deepseek-v4-pro' ? 'pro' : null;
  const band = pricingBandForDate(date, config);
  if (!family || !band) return null;
  const rate = RATES[family][band];
  return (tokenCount(usage?.cacheReadTokens) * rate.cacheHit
    + (tokenCount(usage?.inputTokens) + tokenCount(usage?.cacheWriteTokens)) * rate.cacheMiss
    + tokenCount(usage?.outputTokens) * rate.output) / 1_000_000;
}

/** 每个激活实例独占缓存和取消信号；密钥摘要只用于内存比较。 */
export function createBalanceRuntime({
  credentials, config: rawConfig, home = process.env.DSH_HOME || join(homedir(), '.dsh'),
  fetchImpl = fetch, now = () => new Date(), readCredential, readAccountBalance,
} = {}) {
  const checked = Config['~standard'].validate(rawConfig);
  if (checked.issues) throw new TypeError(checked.issues.map((v) => v.message).join('；'));
  const config = checked.value;
  const dailyFile = join(home, 'balance-meter-daily.json');
  let alive = true;
  let identity;
  let generation = 0;
  let resolveGeneration = 0;
  let cached;
  let cachedAt = 0;
  let inFlight;
  let controller;
  let day = localDateKey(now());
  let daily = emptyDaily();
  let dailyQueue = Promise.resolve();
  let dailyPersistenceError = null;
  const failures = new Set();
  function emptyDaily() {
    return { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0,
      estimatedCostUsd: 0, estimateComplete: true, unpricedTokens: 0, migratedEstimate: false };
  }
  function report(operation, error) {
    const signature = `${operation}:${error?.code || error?.message || 'unknown'}`;
    if (failures.has(signature)) return;
    failures.add(signature);
    diagnostics.error(`persistence.${operation}`, error, { file: 'balance-meter-daily.json' });
  }
  /** 写失败不能只留在诊断日志里：快照必须说明今日用量可能少记。 */
  function failDaily(error) {
    dailyPersistenceError = error?.code || 'write-failed';
    report('save', error);
  }
  try {
    const stored = JSON.parse(readFileSync(dailyFile, 'utf8'));
    chmodSync(dailyFile, 0o600);
    if (stored.date === day) {
      for (const key of ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'unpricedTokens']) daily[key] = tokenCount(stored[key]);
      daily.estimatedCostUsd = Number.isFinite(stored.estimatedCostUsd) && stored.estimatedCostUsd >= 0 ? stored.estimatedCostUsd : 0;
      // 历史金额保留原值，不能用今天费率重新计算过去的用量。
      daily.migratedEstimate = stored.migratedEstimate === true || stored.pricingVersion !== PRICING_VERSION;
      daily.estimateComplete = stored.estimateComplete !== false && !daily.migratedEstimate;
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') report('load', error);
  }
  function rollDay() {
    const next = localDateKey(now());
    if (day === next) return;
    day = next;
    daily = emptyDaily();
    dailyQueue = dailyQueue.then(() => updateDaily(dailyFile, (stored) => ({
      ...(stored?.date === next ? stored : emptyDaily()), date: next, pricingVersion: PRICING_VERSION,
    }))).then((stored) => { if (day === next) daily = stored; }).catch(failDaily);
  }
  function invalidate(nextIdentity) {
    generation++;
    controller?.abort('identity-changed');
    controller = null;
    inFlight = null;
    identity = nextIdentity;
    cached = undefined;
    cachedAt = 0;
  }
  function unavailable(code) {
    return { requestStatus: code, is_available: false };
  }
  async function resolveKey() {
    if (readCredential) return readCredential();
    // 显式隔离文件仍使用宿主的结构化解析器；不复制 YAML 或 grant 解析逻辑。
    if (process.env.DSH_FAIRY_CREDENTIALS) {
      const { parseCredentialsDocument } = await import('@deepseek-ai/dsh-credentials-local');
      const filename = process.env.DSH_FAIRY_CREDENTIALS;
      return { value: parseCredentialsDocument(readFileSync(filename, 'utf8'), filename).refs.get(config.credentialRef), source: 'isolated-file' };
    }
    return credentials?.resolve(config.credentialRef);
  }
  async function getBalance() {
    const resolving = ++resolveGeneration;
    let resolved;
    try { resolved = await resolveKey(); } catch {
      if (alive && resolving === resolveGeneration) invalidate(undefined);
      return unavailable('credential-error');
    }
    if (!alive || resolving !== resolveGeneration) return unavailable('cancelled');
    const key = typeof resolved?.value === 'string' && resolved.value.length ? resolved.value : undefined;
    const nextIdentity = key ? createHash('sha256').update(key).digest('hex') : undefined;
    if (identity !== nextIdentity) invalidate(nextIdentity);
    if (!key) {
      // 账户授权仅由宿主账户服务使用，不能作为 API 密钥发送。
      if (!readAccountBalance) return unavailable('unconfigured');
      const epoch = generation;
      try {
        const detail = await readAccountBalance();
        if (!alive || epoch !== generation) return unavailable('cancelled');
        if (detail === undefined) return unavailable('unconfigured');
        if (detail === null) return { ...unavailable('signed-out'), source: 'account' };
        if (detail.status !== 'ready' || !Array.isArray(detail.value)) return { ...unavailable('account-unavailable'), source: 'account' };
        const wallets = [...detail.value, ...(detail.bonusWallets || [])];
        if (wallets.some(wallet => !['CNY', 'USD'].includes(wallet?.currency) || !Number.isFinite(Number(wallet.balance)))) return unavailable('invalid-response');
        const balance_infos = [...new Set(wallets.map(wallet => wallet.currency))].map(currency => ({
          currency, total_balance: String(wallets.filter(wallet => wallet.currency === currency).reduce((sum, wallet) => sum + Number(wallet.balance), 0)),
        }));
        return { source: 'account', requestStatus: 'ok', balance_infos, is_available: balance_infos.some(info => Number(info.total_balance) > 0) };
      } catch {
        return { ...unavailable('account-unavailable'), source: 'account' };
      }
    }
    if (cached && now().getTime() - cachedAt < config.cacheTtlMs) return cached;
    if (inFlight) return inFlight;
    const epoch = generation;
    const requestController = new AbortController();
    controller = requestController;
    const startedAt = diagnostics.start();
    const timeout = setTimeout(() => requestController.abort('timeout'), config.requestTimeoutMs);
    const request = (async () => {
      try {
        const response = await fetchImpl(BALANCE_URL, { headers: { Authorization: `Bearer ${key}` }, signal: requestController.signal });
        if (!alive || epoch !== generation) return unavailable('cancelled');
        if (!response.ok) {
          const code = response.status === 401 || response.status === 403 ? 'unauthorized'
            : response.status === 429 ? 'rate-limited' : response.status >= 500 ? 'upstream-error' : 'http-error';
          if (!failures.has(code)) { failures.add(code); diagnostics.warn('balance.fetch', { reason: code, status: response.status }); }
          return unavailable(code);
        }
        const payload = await response.json();
        if (!alive || epoch !== generation) return unavailable('cancelled');
        if (!Array.isArray(payload?.balance_infos) || payload.balance_infos.some((v) => !v || typeof v.currency !== 'string' || !Number.isFinite(Number(v.total_balance)))) return unavailable('invalid-response');
        cached = { ...payload, requestStatus: 'ok' };
        cachedAt = now().getTime();
        return cached;
      } catch {
        return unavailable(requestController.signal.reason === 'timeout' ? 'timeout' : requestController.signal.aborted ? 'cancelled' : 'network-error');
      } finally {
        clearTimeout(timeout);
        diagnostics.metric('balance.fetch', startedAt, { aborted: requestController.signal.aborted });
      }
    })();
    inFlight = request;
    try { return await request; } finally {
      if (controller === requestController) controller = null;
      if (inFlight === request) inFlight = null;
    }
  }
  function recordUsage(session, event) {
    if (!alive || event?.type !== 'assistant/message' || !event.data?.usage) return;
    rollDay();
    const date = new Date(event.time);
    if (!Number.isFinite(date.getTime()) || localDateKey(date) !== day) return;
    const usage = event.data.usage;
    // 查到该消息为止的路由，避免通知延迟时误用之后的新模型。
    const events = session?.snapshotEvents?.(0, event.seq + 1) ?? [];
    const route = [...events].reverse().find((entry) => entry.type === 'request/context')?.data;
    const cost = config.deepseekProviders.includes(route?.provider) ? estimateUsageUsd(usage, date, route?.model, config) : null;
    const eventDay = day;
    const sessionId = session?.id ?? session?.sessionId;
    dailyQueue = dailyQueue.then(() => updateDaily(dailyFile, (stored) => {
      const next = stored?.date === eventDay ? { ...emptyDaily(), ...stored } : emptyDaily();
      next.lastRecorded = { ...(next.lastRecorded ?? {}) };
      if (sessionId && Number.isSafeInteger(event.seq)) {
        if (next.lastRecorded[sessionId] >= event.seq) return { ...next, date: eventDay, pricingVersion: PRICING_VERSION };
        next.lastRecorded[sessionId] = event.seq;
      }
      for (const key of ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens']) next[key] = tokenCount(next[key]) + tokenCount(usage[key]);
      if (cost === null) {
        next.estimateComplete = false;
        next.unpricedTokens += ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'].reduce((sum, key) => sum + tokenCount(usage[key]), 0);
      } else next.estimatedCostUsd += cost;
      return { ...next, date: eventDay, pricingVersion: PRICING_VERSION };
    })).then((stored) => { if (day === eventDay) daily = stored; dailyPersistenceError = null; }).catch(failDaily);
    return dailyQueue;
  }
  async function snapshot() {
    const balance = await getBalance();
    rollDay();
    await dailyQueue;
    try {
      const stored = JSON.parse(readFileSync(dailyFile, 'utf8'));
      if (stored.date === day) daily = { ...daily, ...stored };
    } catch (error) { if (error.code !== 'ENOENT') report('load', error); }
    return {
      balance, date: day, todayTokens: daily.inputTokens + daily.outputTokens + daily.cacheReadTokens + daily.cacheWriteTokens,
      todayCost: daily.estimatedCostUsd * config.usdToCnyEstimate,
      persistenceError: dailyPersistenceError,
      pricing: { model: 'deepseek-flash / deepseek-v4-pro', verifiedDate: '2026-12-02', sourceUrl: PRICING_SOURCE_URL,
        holidaySourceUrl: HOLIDAY_SOURCE_URL, band: pricingBandForDate(now(), config),
        usdToCnyEstimate: config.usdToCnyEstimate, estimateComplete: daily.estimateComplete,
        migratedEstimate: daily.migratedEstimate, unpricedTokens: daily.unpricedTokens,
        tokenScope: '所有提供方', costScope: '已识别的 DeepSeek 官方模型' },
    };
  }
  return {
    getBalance, snapshot, recordUsage,
    // 卸载时把已排队的写入交还给调用方，避免最后一条事件随进程退出丢失。
    dispose() {
      alive = false;
      resolveGeneration++;
      invalidate(undefined);
      return dailyQueue.catch(() => {});
    },
  };
}

const appliedContexts = new WeakSet();
export function apply(ctx, config) {
  return diagnostics.guard('apply', () => {
    if (appliedContexts.has(ctx)) return;
    appliedContexts.add(ctx);
    ctx.effect(() => () => appliedContexts.delete(ctx));
    ctx.inject(['credentials', 'webServer'], (scope) => {
      const runtime = createBalanceRuntime({ credentials: scope.credentials, config,
        readAccountBalance: () => scope.get('deepseekAccount')?.getBalance({
          version: '0.2.2-rc.5', locale: 'zh-CN', timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
        }),
      });
      scope.effect(() => () => runtime.dispose());
      scope.on('session/event', runtime.recordUsage);
      scope.effect(() => scope.webServer.register({
        kind: 'exact', path: '/balance-meter',
        handler: async (_req, res) => {
          const value = await runtime.snapshot();
          if (res.writableEnded || res.destroyed) return;
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(value));
        },
      }));
    });
  }, { surface: 'host' });
}
