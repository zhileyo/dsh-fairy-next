window.__ModuleLoader__.load({
	id: "dsh-fairy-balance",
	factory: (require) => {
		let legacy = false;
		try { const selection = JSON.parse(globalThis.localStorage?.getItem('dsh.fairy.frontend') || '{}'); legacy = (selection["dsh-fairy-balance"] || selection.default) === 'legacy'; } catch {}
		if (legacy) return ((require) => {
    const module = { exports: {} };
    const exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });
    const React = require('react');
    const jsxRuntime = require('react/jsx-runtime');
    const inject = ['slots', 'connection', 'sessions'];
    const BALANCE_UNAVAILABLE_TEXT = 'unavailable';
    const POLL_ACTIVE_MS = 30_000;
    const POLL_IDLE_MS = 120_000;

    const createFairyDiagnostics = (() => {
      const diagnosticsModule = { exports: {} };
      const module = diagnosticsModule;
// DSH_FAIRY_CLIENT_DIAGNOSTICS_BEGIN
const FAIRY_LOG_PREFIX = 'DSH_FAIRY_LOG';
const SENSITIVE_KEY = /authorization|credential|password|secret|token|api[_-]?key|cookie/i;

function sanitize(value, key = '', depth = 0) {
  if (SENSITIVE_KEY.test(key)) return '[redacted]';
  if (value == null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') return value.length > 320 ? `${value.slice(0, 320)}…` : value;
  if (depth >= 2) return '[truncated]';
  if (Array.isArray(value)) return value.slice(0, 12).map((item) => sanitize(item, '', depth + 1));
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value).slice(0, 24).map(([name, item]) => [name, sanitize(item, name, depth + 1)]));
  return String(value);
}

function createFairyDiagnostics(moduleName, sink = console) {
  const recentErrors = new Map();
  const clock = () => typeof performance === 'object' && performance?.now ? performance.now() : Date.now();
  const emit = (level, operation, event, context = {}, error, durationMs) => {
    const normalizedError = error ? { name: String(error.name || 'Error'), code: error.code == null ? undefined : String(error.code), message: String(error.message || error).slice(0, 320) } : undefined;
    if (normalizedError) {
      const signature = `${operation}:${normalizedError.code || normalizedError.message}`;
      const now = Date.now();
      if (now - (recentErrors.get(signature) || 0) < 60_000) return null;
      recentErrors.set(signature, now);
    }
    const record = { schema: 1, timestamp: new Date().toISOString(), level, module: moduleName, operation, event, context: sanitize(context), ...(normalizedError ? { error: normalizedError } : {}), ...(Number.isFinite(durationMs) ? { duration_ms: Number(durationMs.toFixed(3)) } : {}) };
    const writer = level === 'error' ? sink.error : level === 'warn' ? sink.warn : sink.info || sink.log;
    writer.call(sink, `${FAIRY_LOG_PREFIX} ${JSON.stringify(record)}`);
    return record;
  };
  const start = () => clock();
  const metric = (operation, startedAt, context = {}, options = {}) => {
    const duration = clock() - startedAt;
    return duration < (options.thresholdMs || 0) ? null : emit('info', operation, 'metric', context, undefined, duration);
  };
  const guard = (operation, callback, context = {}) => {
    const startedAt = start();
    try {
      const result = callback();
      metric(operation, startedAt, { ...context, outcome: 'success' });
      return result;
    } catch (error) {
      emit('error', operation, 'failure', context, error);
      metric(operation, startedAt, { ...context, outcome: 'failure' });
      throw error;
    }
  };
  return { start, metric, guard, info: (operation, context) => emit('info', operation, 'event', context), warn: (operation, context, error) => emit('warn', operation, 'failure', context, error), error: (operation, error, context) => emit('error', operation, 'failure', context, error) };
}

module.exports = { FAIRY_LOG_PREFIX, createFairyDiagnostics };
// DSH_FAIRY_CLIENT_DIAGNOSTICS_END
      return diagnosticsModule.exports.createFairyDiagnostics;
    })();
    const diagnostics = createFairyDiagnostics('dsh-fairy-balance');

    function formatTokens(value) {
      if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
      if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
      return String(value);
    }

    function formatCny(value) {
      if (value === 0) return '¥0.00';
      if (value < 0.01) return `¥${value.toFixed(4)}`;
      return `¥${value.toFixed(2)}`;
    }

    const readHddMode = () => document.documentElement.getAttribute('data-dsh-fairy-mode') === 'hdd';

    function createBalancePoller(setData, sessions) {
      const meterDiagnostics = typeof diagnostics === 'undefined'
        ? { start: () => Date.now(), metric() {}, warn() {} }
        : diagnostics;
      let alive = true;
      let timer = 0;
      let controller = null;
      let session = null;
      let sessionOff = null;
      let listOff = null;
      let sessionActive = false;
      const clearTimer = () => {
        if (timer) clearTimeout(timer);
        timer = 0;
      };
      const abort = () => {
        controller?.abort('cancelled');
        controller = null;
      };
      const schedule = () => {
        clearTimer();
        if (alive && document.visibilityState !== 'hidden') {
          timer = window.setTimeout(load, sessionActive ? POLL_ACTIVE_MS : POLL_IDLE_MS);
        }
      };
      const suspend = () => {
        clearTimer();
        abort();
      };
      const load = async () => {
        clearTimer();
        if (!alive || document.visibilityState === 'hidden') return;
        abort();
        const request = new AbortController();
        const startedAt = meterDiagnostics.start();
        controller = request;
        try {
          const response = await fetch('/balance-meter', { signal: request.signal });
          if (!response.ok) throw new Error(`balance-meter-http-${response.status}`);
          const value = await response.json();
          if (alive && controller === request) setData(value);
        } catch (error) {
          if (alive && controller === request) {
            if (error?.name !== 'AbortError') meterDiagnostics.warn('balance.request', {}, error);
            // Preserve the locally served usage counters while making only
            // the remote balance failure explicit to the user.
            setData((current) => current?.balance?.is_available === false
              ? current
              : { ...(current || {}), balance: { is_available: false } });
          }
        } finally {
          meterDiagnostics.metric('balance.request', startedAt, { active_session: sessionActive }, { thresholdMs: 100 });
          if (controller === request) controller = null;
          schedule();
        }
      };
      const resume = () => {
        if (alive && document.visibilityState !== 'hidden' && !controller && !timer) load();
      };
      const onVisibility = () => {
        if (document.visibilityState === 'hidden') suspend();
        else resume();
      };
      const syncSessionActivity = () => {
        const next = session?.getSnapshot?.().running === true;
        if (next === sessionActive) return;
        sessionActive = next;
        if (timer) schedule();
      };
      const bindSession = () => {
        const sessionId = sessions?.list?.getSnapshot?.().current;
        const nextSession = sessionId == null ? null : sessions?.binding?.(sessionId)?.session || null;
        if (nextSession === session) return syncSessionActivity();
        sessionOff?.();
        session = nextSession;
        sessionOff = session?.subscribe?.(syncSessionActivity) || null;
        syncSessionActivity();
      };
      return {
        start() {
          bindSession();
          listOff = sessions?.list?.subscribe?.(bindSession) || null;
          document.addEventListener('visibilitychange', onVisibility);
          window.addEventListener('pagehide', suspend);
          window.addEventListener('pageshow', resume);
          load();
        },
        dispose() {
          alive = false;
          clearTimer();
          abort();
          sessionOff?.();
          listOff?.();
          sessionOff = null;
          listOff = null;
          session = null;
          document.removeEventListener('visibilitychange', onVisibility);
          window.removeEventListener('pagehide', suspend);
          window.removeEventListener('pageshow', resume);
        },
      };
    }

    function BalanceMeter({ sessions }) {
      const [data, setData] = React.useState(null);
      const [compact, setCompact] = React.useState(false);
      const [visual, setVisual] = React.useState(() => document.documentElement.hasAttribute('data-dsh-fairy-visual'));
      const rootRef = React.useRef(null);

      React.useEffect(() => {
        // The visual plugin dispatches `dsh-fairy-settings` on <html> whenever it
        // adopts a settings snapshot (load or write). Hiding with the visual
        // keeps the sidebar clean when HDD is off, matching the reference.
        const sync = (event) => {
          if (event?.detail?.namespace && event.detail.namespace !== 'fairy-visual') return;
          setVisual(Boolean(event?.detail?.value ? event.detail.value.enabled : document.documentElement.hasAttribute('data-dsh-fairy-visual')));
        };
        document.documentElement.addEventListener('dsh-fairy-settings', sync);
        sync();
        return () => document.documentElement.removeEventListener('dsh-fairy-settings', sync);
      }, []);

      React.useEffect(() => {
        const poller = createBalancePoller(setData, sessions);
        poller.start();
        return () => poller.dispose();
      }, [sessions]);

      React.useEffect(() => {
        if (typeof MutationObserver === 'undefined') return undefined;
        // Fallback for reloads where the visual plugin loads after this meter:
        // the attribute flip still syncs the hidden state.
        const syncMode = () => setVisual(document.documentElement.hasAttribute('data-dsh-fairy-visual'));
        const observer = new MutationObserver(syncMode);
        observer.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['data-dsh-fairy-visual', 'data-dsh-fairy-mode'],
        });
        syncMode();
        return () => observer.disconnect();
      }, []);

      React.useEffect(() => {
        const root = rootRef.current;
        if (!root) return undefined;
        // The slot outlet is display:contents (0×0), so the measured element
        // must be the native column itself. The reference collapses to a 56px
        // grid track / 46px rail; observing only the 280px expanded content
        // leaves the full three-row card mounted after collapse.
        const rail = root.closest('[class*="sidebarCol"]')
          || root.closest('[data-slot="sidebar"]')?.parentElement;
        const frame = root.closest('[class*="frame"]');
        if (!rail && !frame) return undefined;
        const update = () => setCompact(
          frame?.getAttribute('data-sidebar-collapsed') === 'true'
          || (rail?.getBoundingClientRect().width || 280) <= 80,
        );
        update();
        const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
        if (rail) observer?.observe(rail);
        // The native frame publishes the semantic state immediately; width
        // transitions can lag behind it, so do not depend on pixels alone.
        const mutation = typeof MutationObserver === 'function' ? new MutationObserver(update) : null;
        if (frame) mutation.observe(frame, { attributes: true, attributeFilter: ['data-sidebar-collapsed'] });
        window.addEventListener('resize', update);
        return () => {
          observer?.disconnect();
          mutation?.disconnect();
          window.removeEventListener('resize', update);
        };
        // `BalanceMeter` renders null while the visual settings are being
        // adopted (and whenever HDD is off). Depend on `visual` so the effect
        // re-runs once rootRef is connected again; with `[]` the first passive
        // run happens while the subtree is missing and never repeats.
      }, [visual]);

      const balanceInfo = data?.balance?.is_available === false ? null : data?.balance?.balance_infos?.[0];
      const cny = balanceInfo ? balanceInfo.total_balance : null;
      const today = typeof data?.todayTokens === 'number' ? data.todayTokens : null;
      const cost = typeof data?.todayCost === 'number' ? data.todayCost : null;
      const pricing = data?.pricing;
      const balanceText = cny != null ? `¥${cny}` : BALANCE_UNAVAILABLE_TEXT;
      const todayText = today != null ? formatTokens(today) : '…';
      const costText = cost != null ? formatCny(cost) : '…';
      const pricingDate = typeof pricing?.verifiedDate === 'string' ? pricing.verifiedDate : '待核验';
      const bandText = pricing?.band === 'peak' ? '峰时' : pricing?.band === 'offPeak' ? '谷时' : '未知时段';
      if (!visual) return null;
      const dailyLabel = document.documentElement.getAttribute('data-dsh-fairy-mode') === 'hdd' ? '今日电量' : '今日token';
      const dailySummaryLabel = dailyLabel === '今日电量' ? '今日电量' : '今日 token';
      const summary = `DeepSeek 余额 ${balanceText}，${dailySummaryLabel} ${todayText}，今日估算 ${costText}；计价源 DeepSeek V4 Flash 官方价 ${pricingDate}，当前${bandText}，汇率按 1 USD = ¥${pricing?.usdToCnyEstimate ?? '…'}`;
      const box = {
        margin: compact ? '0' : '8px', padding: compact ? '0' : '7px 10px',
        width: compact ? '36px' : undefined, height: compact ? '36px' : undefined,
        borderRadius: '8px', border: '1px solid var(--dsw-alias-border-l2, rgba(130,130,130,0.28))',
        background: 'var(--dsw-alias-bg-layer-2, rgba(130,130,130,0.09))',
        fontSize: compact ? '16px' : '11px', lineHeight: compact ? '34px' : '15px',
        color: 'var(--dsw-alias-label-primary, rgba(225,225,225,0.95))', display: 'flex',
        flexDirection: compact ? 'row' : 'column', alignItems: compact ? 'center' : undefined,
        justifyContent: compact ? 'center' : undefined, gap: '3px', fontVariantNumeric: 'tabular-nums',
        boxSizing: 'border-box',
      };
      const row = { display: 'flex', justifyContent: 'space-between', gap: '10px' };
      const label = { color: 'var(--dsw-alias-label-secondary, rgba(180,180,180,0.85))' };
      const value = { marginLeft: 'auto', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 600, color: 'var(--dsw-alias-label-primary, rgba(225,225,225,0.95))' };

      return jsxRuntime.jsx('div', {
        ref: rootRef, style: box, title: summary, 'aria-label': summary,
        children: compact
          ? jsxRuntime.jsx('span', { 'aria-hidden': 'true', children: '¥' })
          : [
            jsxRuntime.jsxs('div', { style: row, children: [jsxRuntime.jsx('span', { style: label, children: '余额' }), jsxRuntime.jsx('span', { style: value, children: balanceText })] }, 'balance'),
            jsxRuntime.jsxs('div', { style: row, children: [jsxRuntime.jsx('span', { style: label, children: dailyLabel }), jsxRuntime.jsx('span', { style: value, children: todayText })] }, 'daily'),
            jsxRuntime.jsxs('div', { style: row, children: [jsxRuntime.jsx('span', { style: label, children: '今日估算' }), jsxRuntime.jsx('span', { style: value, children: costText })] }, 'cost'),
          ],
      });
    }

    function apply(ctx) {
      return diagnostics.guard('apply', () => {
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action', id: 'balance-meter', order: 0,
        }, () => jsxRuntime.jsx(BalanceMeter, { sessions: ctx.sessions })));
      }, { surface: 'client' });
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  })(require);
// DSH_FAIRY_MODERN_BEGIN
		var module = { exports: {} };
		var exports = module.exports;
'use strict';

Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

const React = require('react');
const jsxRuntime = require('react/jsx-runtime');

function _interopNamespaceDefault(e) {
  const n = Object.create(null, { [Symbol.toStringTag]: { value: 'Module' } });
  if (e) {
    for (const k in e) {
      if (k !== 'default') {
        const d = Object.getOwnPropertyDescriptor(e, k);
        Object.defineProperty(n, k, d.get ? d : {
          enumerable: true,
          get: () => e[k]
        });
      }
    }
  }
  n.default = e;
  return n;
}

const jsxRuntime__namespace = /*#__PURE__*/_interopNamespaceDefault(jsxRuntime);

var clientDiagnostics;
var hasRequiredClientDiagnostics;

function requireClientDiagnostics () {
	if (hasRequiredClientDiagnostics) return clientDiagnostics;
	hasRequiredClientDiagnostics = 1;
	const FAIRY_LOG_PREFIX = 'DSH_FAIRY_LOG';
	const SENSITIVE_KEY = /authorization|credential|password|secret|token|api[_-]?key|cookie/i;

	function sanitize(value, key = '', depth = 0) {
	  if (SENSITIVE_KEY.test(key)) return '[redacted]';
	  if (value == null || typeof value === 'boolean' || typeof value === 'number') return value;
	  if (typeof value === 'string') return value.length > 320 ? `${value.slice(0, 320)}…` : value;
	  if (depth >= 2) return '[truncated]';
	  if (Array.isArray(value)) return value.slice(0, 12).map((item) => sanitize(item, '', depth + 1));
	  if (typeof value === 'object') return Object.fromEntries(Object.entries(value).slice(0, 24).map(([name, item]) => [name, sanitize(item, name, depth + 1)]));
	  return String(value);
	}

	function createFairyDiagnostics(moduleName, sink = console) {
	  const recentErrors = new Map();
	  const clock = () => typeof performance === 'object' && performance?.now ? performance.now() : Date.now();
	  const emit = (level, operation, event, context = {}, error, durationMs) => {
	    const normalizedError = error ? { name: String(error.name || 'Error'), code: error.code == null ? undefined : String(error.code), message: String(error.message || error).slice(0, 320) } : undefined;
	    if (normalizedError) {
	      const signature = `${operation}:${normalizedError.code || normalizedError.message}`;
	      const now = Date.now();
	      for (const [key, time] of recentErrors) if (now - time >= 60_000) recentErrors.delete(key);
	      if (now - (recentErrors.get(signature) || 0) < 60_000) return null;
	      if (recentErrors.size >= 256) recentErrors.delete(recentErrors.keys().next().value);
	      recentErrors.set(signature, now);
	    }
	    const record = { schema: 1, timestamp: new Date().toISOString(), level, module: moduleName, operation, event, context: sanitize(context), ...(normalizedError ? { error: normalizedError } : {}), ...(Number.isFinite(durationMs) ? { duration_ms: Number(durationMs.toFixed(3)) } : {}) };
	    const writer = level === 'error' ? sink.error : level === 'warn' ? sink.warn : sink.info || sink.log;
	    writer.call(sink, `${FAIRY_LOG_PREFIX} ${JSON.stringify(record)}`);
	    return record;
	  };
	  const start = () => clock();
	  const metric = (operation, startedAt, context = {}, options = {}) => {
	    const duration = clock() - startedAt;
	    return duration < (options.thresholdMs || 0) ? null : emit('info', operation, 'metric', context, undefined, duration);
	  };
	  const guard = (operation, callback, context = {}) => {
	    const startedAt = start();
	    try {
	      const result = callback();
	      metric(operation, startedAt, { ...context, outcome: 'success' });
	      return result;
	    } catch (error) {
	      emit('error', operation, 'failure', context, error);
	      metric(operation, startedAt, { ...context, outcome: 'failure' });
	      throw error;
	    }
	  };
	  return { start, metric, guard, info: (operation, context) => emit('info', operation, 'event', context), warn: (operation, context, error) => emit('warn', operation, 'failure', context, error), error: (operation, error, context) => emit('error', operation, 'failure', context, error) };
	}

	clientDiagnostics = { FAIRY_LOG_PREFIX, createFairyDiagnostics };
	return clientDiagnostics;
}

var clientDiagnosticsExports = requireClientDiagnostics();

const inject = ['slots', 'connection', 'sessions', 'uiSession'];
const BALANCE_UNAVAILABLE_TEXT = '读取中';
const POLL_ACTIVE_MS = 30_000;
const POLL_IDLE_MS = 120_000;
const diagnostics = clientDiagnosticsExports.createFairyDiagnostics('dsh-fairy-balance');
function formatTokens(value) {
    if (value >= 1_000_000)
        return `${(value / 1_000_000).toFixed(2)}M`;
    if (value >= 1_000)
        return `${(value / 1_000).toFixed(1)}k`;
    return String(value);
}
function formatCny(value) {
    return `¥${value.toFixed(2)}`;
}
function costPresentation(data) {
    const cost = data?.todayCost;
    if (typeof cost !== 'number')
        return '…';
    if (data?.pricing?.estimateComplete === false)
        return cost === 0 ? '未计价' : `${formatCny(cost)}（部分）`;
    return formatCny(cost);
}
const readHddMode = () => document.documentElement.getAttribute('data-dsh-fairy-mode') === 'hdd';
function createBalancePoller(setData, sessions, uiSession) {
    const meterDiagnostics = typeof diagnostics === 'undefined'
        ? { start: () => Date.now(), metric() { }, warn() { } }
        : diagnostics;
    let alive = true;
    let pagePaused = false;
    let timer = 0;
    let controller = null;
    let session = null;
    let sessionOff = null;
    let listOff = null;
    let sessionActive = false;
    const clearTimer = () => {
        if (timer)
            clearTimeout(timer);
        timer = 0;
    };
    const abort = () => {
        controller?.abort('cancelled');
        controller = null;
    };
    const schedule = () => {
        clearTimer();
        if (alive && !pagePaused && document.visibilityState !== 'hidden') {
            timer = window.setTimeout(load, sessionActive ? POLL_ACTIVE_MS : POLL_IDLE_MS);
        }
    };
    const suspend = () => {
        pagePaused = true;
        clearTimer();
        abort();
    };
    const load = async () => {
        clearTimer();
        if (!alive || pagePaused || document.visibilityState === 'hidden')
            return;
        abort();
        const request = new AbortController();
        const startedAt = meterDiagnostics.start();
        const timeout = window.setTimeout(() => request.abort('timeout'), 15_000);
        controller = request;
        setData((current) => ({ ...(current || {}), refreshing: true }));
        try {
            const response = await fetch('/balance-meter', { signal: request.signal });
            if (!response.ok)
                throw new Error(`balance-meter-http-${response.status}`);
            const value = await response.json();
            if (alive && controller === request && !request.signal.aborted)
                setData({ ...value, lastSuccessfulAt: Date.now(), stale: false, refreshing: false });
        }
        catch (error) {
            if (alive && controller === request) {
                if (error?.name !== 'AbortError')
                    meterDiagnostics.warn('balance.request', {}, error);
                // Preserve the locally served usage counters while making only
                // the remote balance failure explicit to the user.
                setData((current) => ({ ...(current || {}), stale: true, refreshing: false, balance: { requestStatus: 'network-error', is_available: false } }));
            }
        }
        finally {
            clearTimeout(timeout);
            meterDiagnostics.metric('balance.request', startedAt, { active_session: sessionActive }, { thresholdMs: 100 });
            if (controller === request) {
                controller = null;
                schedule();
            }
        }
    };
    const resume = () => {
        pagePaused = false;
        if (alive && document.visibilityState !== 'hidden' && !controller && !timer)
            load();
    };
    const onVisibility = () => {
        if (document.visibilityState === 'hidden') {
            clearTimer();
            abort();
        }
        else if (!pagePaused)
            resume();
    };
    const syncSessionActivity = () => {
        const next = session?.getSnapshot?.().running === true;
        if (next === sessionActive)
            return;
        sessionActive = next;
        if (timer)
            schedule();
    };
    const bindSession = () => {
        const sessionId = uiSession?.adapter?.current?.getSnapshot?.().key;
        const nextSession = sessionId == null ? null : sessions?.binding?.(sessionId)?.session || null;
        if (nextSession === session)
            return syncSessionActivity();
        sessionOff?.();
        session = nextSession;
        sessionOff = session?.subscribe?.(syncSessionActivity) || null;
        syncSessionActivity();
    };
    return {
        refresh: load,
        start() {
            bindSession();
            listOff = uiSession?.adapter?.current?.subscribe?.(bindSession) || null;
            document.addEventListener('visibilitychange', onVisibility);
            window.addEventListener('pagehide', suspend);
            window.addEventListener('pageshow', resume);
            load();
        },
        dispose() {
            alive = false;
            clearTimer();
            abort();
            sessionOff?.();
            listOff?.();
            sessionOff = null;
            listOff = null;
            session = null;
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener('pagehide', suspend);
            window.removeEventListener('pageshow', resume);
        },
    };
}
function balancePresentation(data) {
    const infos = data?.balance?.balance_infos;
    const info = Array.isArray(infos) ? infos.find((value) => value?.currency === 'CNY') || infos[0] : null;
    const amount = info?.total_balance;
    const currency = info?.currency;
    const symbol = currency === 'CNY' ? '¥' : currency === 'USD' ? '$' : `${currency || ''} `;
    const reasons = { unconfigured: '未配置 API 密钥', 'credential-error': '凭据读取失败', unauthorized: 'API 密钥无效',
        'account-unavailable': '账户余额读取失败', 'signed-out': '未登录账户',
        'rate-limited': '请求限流，稍后重试', 'upstream-error': '余额服务暂不可用', 'network-error': '余额网络请求失败',
        timeout: '余额请求超时', 'invalid-response': '余额响应无效', 'http-error': '余额请求失败' };
    const reason = reasons[data?.balance?.requestStatus] || (info && data?.balance?.is_available === false ? '余额不足' : '');
    const text = amount != null && Number.isFinite(Number(amount))
        ? `${symbol}${Number(amount).toFixed(2)}` : reason || BALANCE_UNAVAILABLE_TEXT;
    const incomplete = data?.pricing?.estimateComplete === false;
    const migration = data?.pricing?.migratedEstimate ? '含历史迁移估算' : '';
    return { text, reason, incomplete, migration, source: data?.balance?.source === 'account' ? '账户余额' : 'API 余额' };
}
function BalanceMeter({ sessions, uiSession }) {
    const [data, setData] = React.useState(null);
    const [compact, setCompact] = React.useState(false);
    const [visual, setVisual] = React.useState(() => document.documentElement.hasAttribute('data-dsh-fairy-visual'));
    const [hddMode, setHddMode] = React.useState(readHddMode);
    const rootRef = React.useRef(null);
    const detailsId = React.useId();
    const pollerRef = React.useRef(null);
    React.useEffect(() => {
        // The visual plugin dispatches `dsh-fairy-settings` on <html> whenever it
        // adopts a settings snapshot (load or write). Hiding with the visual
        // keeps the sidebar clean when HDD is off, matching the reference.
        const sync = (event) => {
            if (event?.detail?.namespace && event.detail.namespace !== 'fairy-visual')
                return;
            setVisual(Boolean(event?.detail?.value ? event.detail.value.enabled : document.documentElement.hasAttribute('data-dsh-fairy-visual')));
            setHddMode(readHddMode());
        };
        document.documentElement.addEventListener('dsh-fairy-settings', sync);
        sync();
        return () => document.documentElement.removeEventListener('dsh-fairy-settings', sync);
    }, []);
    React.useEffect(() => {
        const poller = createBalancePoller(setData, sessions, uiSession);
        pollerRef.current = poller;
        poller.start();
        return () => { poller.dispose(); pollerRef.current = null; };
    }, [sessions, uiSession]);
    React.useEffect(() => {
        if (typeof MutationObserver === 'undefined')
            return undefined;
        // Fallback for reloads where the visual plugin loads after this meter:
        // the attribute flip still syncs the hidden state.
        const syncMode = () => { setVisual(document.documentElement.hasAttribute('data-dsh-fairy-visual')); setHddMode(readHddMode()); };
        const observer = new MutationObserver(syncMode);
        observer.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['data-dsh-fairy-visual', 'data-dsh-fairy-mode'],
        });
        syncMode();
        return () => observer.disconnect();
    }, []);
    React.useEffect(() => {
        const root = rootRef.current;
        if (!root)
            return undefined;
        // The slot outlet is display:contents (0×0), so the measured element
        // must be the native column itself. The reference collapses to a 56px
        // grid track / 46px rail; observing only the 280px expanded content
        // leaves the full three-row card mounted after collapse.
        const rail = root.closest('[class*="sidebarCol"]')
            || root.closest('[data-slot="sidebar"]')?.parentElement;
        const frame = root.closest('[class*="frame"]');
        if (!rail && !frame)
            return undefined;
        const update = () => setCompact(frame?.getAttribute('data-sidebar-collapsed') === 'true'
            || (rail?.getBoundingClientRect().width || 280) <= 80);
        update();
        const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
        if (rail)
            observer?.observe(rail);
        // The native frame publishes the semantic state immediately; width
        // transitions can lag behind it, so do not depend on pixels alone.
        const mutation = typeof MutationObserver === 'function' ? new MutationObserver(update) : null;
        if (frame)
            mutation.observe(frame, { attributes: true, attributeFilter: ['data-sidebar-collapsed'] });
        window.addEventListener('resize', update);
        return () => {
            observer?.disconnect();
            mutation?.disconnect();
            window.removeEventListener('resize', update);
        };
        // `BalanceMeter` renders null while the visual settings are being
        // adopted (and whenever HDD is off). Depend on `visual` so the effect
        // re-runs once rootRef is connected again; with `[]` the first passive
        // run happens while the subtree is missing and never repeats.
    }, [visual]);
    const presentation = balancePresentation(data);
    const today = typeof data?.todayTokens === 'number' ? data.todayTokens : null;
    const pricing = data?.pricing;
    const balanceText = presentation.text;
    const todayText = today != null ? formatTokens(today) : '…';
    const costText = costPresentation(data);
    const freshness = data?.lastSuccessfulAt ? `${data.stale ? '上次成功数据' : '更新时间'}：${new Date(data.lastSuccessfulAt).toLocaleString('zh-CN')}` : data?.stale ? '尚无成功数据，请重试' : '正在读取数据…';
    const pricingDate = typeof pricing?.verifiedDate === 'string' ? pricing.verifiedDate : '待核验';
    const bandText = pricing?.band === 'peak' ? '峰时' : pricing?.band === 'offPeak' ? '谷时' : '未知时段';
    if (!visual)
        return null;
    const dailyLabel = data?.stale ? '上次统计' : hddMode ? '今日电量' : '今日token';
    const dailySummaryLabel = dailyLabel === '今日电量' ? '今日电量' : '今日 token';
    const summary = `DeepSeek 余额 ${balanceText}${presentation.reason ? `，${presentation.reason}` : ''}，${dailySummaryLabel} ${todayText}（所有提供方），今日估算 ${costText}（已识别的 DeepSeek 官方模型）${presentation.incomplete ? `，估算不完整，${pricing?.unpricedTokens ?? 0} token 未计价` : ''}${presentation.migration ? `，${presentation.migration}` : ''}；计价源 DeepSeek Flash / Pro 官方价 ${pricingDate}，当前${bandText}，汇率按 1 USD = ¥${pricing?.usdToCnyEstimate ?? '…'}，统计日期 ${data?.date ?? '…'}`;
    const box = {
        margin: compact ? '0' : '8px', padding: compact ? '0' : '7px 10px',
        width: compact ? '36px' : undefined, height: compact ? '36px' : undefined,
        borderRadius: '8px', border: '1px solid var(--dsw-alias-border-l2, rgba(130,130,130,0.28))',
        background: 'var(--dsw-alias-bg-layer-2, rgba(130,130,130,0.09))',
        fontSize: compact ? '16px' : '11px', lineHeight: compact ? '34px' : '15px',
        color: 'var(--dsw-alias-label-primary, rgba(225,225,225,0.95))', display: 'flex',
        flexDirection: compact ? 'row' : 'column', alignItems: compact ? 'center' : undefined,
        justifyContent: compact ? 'center' : undefined, gap: '3px', fontVariantNumeric: 'tabular-nums',
        boxSizing: 'border-box',
    };
    const row = { display: 'flex', justifyContent: 'space-between', gap: '10px' };
    const label = { color: 'var(--dsw-alias-label-secondary, rgba(180,180,180,0.85))' };
    const value = { marginLeft: 'auto', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 600, color: 'var(--dsw-alias-label-primary, rgba(225,225,225,0.95))' };
    const detail = jsxRuntime__namespace.jsxs(React.Fragment, {
        children: [
            jsxRuntime__namespace.jsx('button', { type: 'button', popoverTarget: detailsId, 'aria-label': '余额与用量详情', title: '余额与用量详情', style: { cursor: 'pointer', minHeight: '24px', width: compact ? '32px' : '24px', padding: 0, border: 0, color: 'inherit', background: 'transparent', font: 'inherit' }, children: compact ? '¥' : jsxRuntime__namespace.jsx('svg', { width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, 'aria-hidden': true, children: jsxRuntime__namespace.jsx('path', { d: 'M12 8h.01M12 11v6M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0' }) }) }),
            jsxRuntime__namespace.jsxs('div', { id: detailsId, popover: 'auto', className: 'dsh-fairy-balance-detail', role: 'region', 'aria-label': '余额统计口径', style: { position: 'fixed', top: 'auto', bottom: '100px', left: '16px', right: 'auto', margin: 0, width: 'min(280px,calc(100vw - 32px))', padding: '12px', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: '8px', background: 'var(--dsw-alias-bg-layer-2,Canvas)', color: 'var(--dsw-alias-label-primary,CanvasText)', fontSize: '12px', lineHeight: '18px', fontWeight: 400, boxSizing: 'border-box', whiteSpace: 'normal', overflowWrap: 'anywhere', boxShadow: '0 4px 16px rgba(0,0,0,.2)' }, children: [
                    jsxRuntime__namespace.jsx('p', { role: 'status', children: freshness }),
                    jsxRuntime__namespace.jsx('button', { type: 'button', autoFocus: true, disabled: data?.refreshing, onClick: () => void pollerRef.current?.refresh(), children: data?.refreshing ? '刷新中…' : '立即刷新' }),
                    jsxRuntime__namespace.jsx('p', { children: `${dailySummaryLabel} ${todayText}：全部提供方 token。` }),
                    jsxRuntime__namespace.jsx('p', { children: `今日估算 ${costText}：只计已识别的 DeepSeek 官方模型；未计价 ${pricing?.unpricedTokens ?? 0} token。` }),
                    jsxRuntime__namespace.jsx('p', { children: `计价核验 ${pricingDate}，${bandText}；1 USD ≈ ¥${pricing?.usdToCnyEstimate ?? '…'}；统计日期 ${data?.date ?? '…'}。` }),
                    presentation.reason || presentation.migration ? jsxRuntime__namespace.jsx('p', { children: [presentation.reason, presentation.migration].filter(Boolean).join('；') }) : null,
                ] }),
        ],
    });
    return jsxRuntime__namespace.jsx('div', {
        ref: rootRef, style: box, title: summary, 'aria-label': summary,
        children: compact
            ? detail
            : [
                jsxRuntime__namespace.jsxs('div', { style: row, children: [jsxRuntime__namespace.jsx('span', { style: label, children: presentation.source }), jsxRuntime__namespace.jsxs('div', { style: { ...value, display: 'inline-flex', alignItems: 'center' }, children: [balanceText, detail] })] }, 'balance'),
                jsxRuntime__namespace.jsxs('div', { style: row, children: [jsxRuntime__namespace.jsx('span', { style: label, children: dailyLabel }), jsxRuntime__namespace.jsx('span', { style: value, children: todayText })] }, 'daily'),
                jsxRuntime__namespace.jsxs('div', { style: row, children: [jsxRuntime__namespace.jsx('span', { style: label, children: data?.stale ? '上次估算' : presentation.incomplete ? '估算不完整' : '今日估算' }), jsxRuntime__namespace.jsx('span', { style: value, children: costText })] }, 'cost'),
            ],
    });
}
function apply(ctx) {
    return diagnostics.guard('apply', () => {
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
            name: 'sidebar.footer.action', id: 'balance-meter', order: 0,
        }, () => jsxRuntime__namespace.jsx(BalanceMeter, { sessions: ctx.sessions, uiSession: ctx.uiSession })));
    }, { surface: 'client' });
}

exports.apply = apply;
exports.inject = inject;

		return module.exports;
// DSH_FAIRY_MODERN_END
	}
});
