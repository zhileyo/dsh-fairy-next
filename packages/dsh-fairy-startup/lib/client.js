window.__ModuleLoader__.load({
	id: "dsh-fairy-startup",
	factory: (require) => {
		let legacy = false;
		try { const selection = JSON.parse(globalThis.localStorage?.getItem('dsh.fairy.frontend') || '{}'); legacy = (selection["dsh-fairy-startup"] || selection.default) === 'legacy'; } catch {}
		if (legacy) return (() => {
    const STARTUP_RESET_ATTR = 'data-dsh-fairy-startup-reset';
    const createFairyDiagnostics = (() => {
      const module = { exports: {} };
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
      return module.exports.createFairyDiagnostics;
    })();
    const diagnostics = createFairyDiagnostics('dsh-fairy-startup');

    function createWorkspaceStarter(workspaces) {
      let unsubscribe = null;
      let started = false;
      const startWhenReady = () => {
        const snapshot = workspaces.list.getSnapshot();
        if (started || !snapshot.baselinesReady) return false;
        // rc.2+ keeps an empty workspace selection as a valid state. Calling
        // startSession() without a target re-enters the official session
        // projection synchronously, so leave the native new-session view alone.
        if (snapshot.recentWorkspaceId !== undefined) {
          try {
            workspaces.startSession();
          } catch (error) {
            diagnostics.error('session.start-fresh', error, {});
            return false;
          }
        }
        started = true;
        unsubscribe?.();
        unsubscribe = null;
        return true;
      };
      return {
        startOrSubscribe() {
          if (!startWhenReady()) unsubscribe = workspaces.list.subscribe(startWhenReady);
        },
        dispose() {
          unsubscribe?.();
        },
      };
    }

    function resetStartupSelection(sessions, workspaces) {
      const root = document.documentElement;
      if (root.hasAttribute(STARTUP_RESET_ATTR)) return null;
      root.setAttribute(STARTUP_RESET_ATTR, 'true');

      // Clear restored selection synchronously so a previous conversation never
      // flashes, then use the official workspace API once its baselines exist.
      // ported: 0.2.1 dropped `sessions.clear()`; the fresh-session entry point
      // is `workspaces.startSession()` below, so this optimistic reset is now
      // best-effort instead of fatal (a throw here would fail the whole boot).
      const clear = typeof sessions?.clear === 'function' ? sessions.clear : null;
      if (clear) {
        try {
          clear.call(sessions);
        } catch (error) {
          diagnostics.error('session.clear-restored', error, {});
        }
      }
      const starter = createWorkspaceStarter(workspaces);
      starter.startOrSubscribe();
      return () => starter.dispose();
    }

    function apply(ctx) {
      return diagnostics.guard('apply', () => {
        const disposeReset = resetStartupSelection(ctx.sessions, ctx.workspaces);
        if (disposeReset) ctx.effect(() => disposeReset, 'dsh-fairy-startup reset selection');
      }, { surface: 'client' });
    }

    return { apply, inject: ['sessions', 'workspaces'], name: 'dsh-fairy-startup' };
  })(require);
// DSH_FAIRY_MODERN_BEGIN
		var module = { exports: {} };
		var exports = module.exports;
'use strict';

Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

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

const STARTUP_RESET_ATTR = 'data-dsh-fairy-startup-reset';
const diagnostics = clientDiagnosticsExports.createFairyDiagnostics('dsh-fairy-startup');
function resetStartupSelection(ctx) {
    const root = document.documentElement;
    if (root.hasAttribute(STARTUP_RESET_ATTR))
        return null;
    root.setAttribute(STARTUP_RESET_ATTR, 'pending');
    let disposed = false;
    let connecting = false;
    let completed = false;
    let navigationTarget;
    let navigationOrigin;
    let navigationTimer;
    const unsubscribers = [];
    const unsubscribe = () => {
        if (navigationTimer !== undefined)
            clearTimeout(navigationTimer);
        navigationTimer = undefined;
        unsubscribers.splice(0).forEach((stop) => stop());
    };
    const complete = () => {
        completed = true;
        root.setAttribute(STARTUP_RESET_ATTR, 'true');
        unsubscribe();
    };
    const fail = (error) => {
        if (disposed)
            return;
        diagnostics.error('session.start-fresh', error, {});
        disposed = true;
        unsubscribe();
        root.removeAttribute(STARTUP_RESET_ATTR);
    };
    const reconcile = () => {
        if (disposed || completed)
            return;
        if (navigationTarget !== undefined) {
            const selected = ctx.uiSession.adapter.current.getSnapshot().key;
            // rc.5 的 openSession 不返回导航 Promise，以公开选择源确认完成。
            if (selected === navigationTarget || (selected && selected !== navigationOrigin))
                complete();
            return;
        }
        if (connecting)
            return;
        const workspaces = ctx.workspaces.list.getSnapshot();
        const sessions = ctx.sessions.list.getSnapshot();
        if (workspaces.phase !== 'ready' || sessions.phase !== 'ready')
            return;
        const key = ctx.uiSession.adapter.current.getSnapshot().key;
        // 原生导航还在恢复或初始化默认工作区时，不抢先创建第二个会话。
        if (!key)
            return;
        const summary = sessions.byId?.[key];
        if (!summary)
            return;
        if (summary.blank) {
            complete();
            return;
        }
        connecting = true;
        const workspace = workspaces.items?.find((item) => item.sessionIds.includes(key));
        const connect = workspace
            ? () => ctx.uiWorkspace.connectWorkspace(workspace.workspaceId)
            : () => ctx.sessions.create({ cwd: summary.cwd });
        Promise.resolve().then(connect).then((sessionId) => {
            if (disposed)
                return;
            // 用户在连接期间主动导航时，迟到的启动任务不能覆盖其选择。
            if (ctx.uiSession.adapter.current.getSnapshot().key !== key) {
                complete();
                return;
            }
            navigationTarget = sessionId;
            navigationOrigin = key;
            navigationTimer = setTimeout(() => fail(new Error('新会话导航超时')), 15000);
            ctx.uiWorkspace.openSession(sessionId);
            reconcile();
        }).catch(fail);
    };
    for (const store of [ctx.workspaces.list, ctx.sessions.list, ctx.uiSession.adapter.current]) {
        unsubscribers.push(store.subscribe(reconcile));
    }
    reconcile();
    return () => {
        disposed = true;
        unsubscribe();
        // 只有成功状态跨实例保留，等待或失败不能阻止服务重连后再次初始化。
        if (!completed)
            root.removeAttribute(STARTUP_RESET_ATTR);
    };
}
function apply(ctx) {
    return diagnostics.guard('apply', () => {
        const disposeReset = resetStartupSelection(ctx);
        if (disposeReset)
            ctx.effect(() => disposeReset, 'dsh-fairy-startup reset selection');
    }, { surface: 'client' });
}
const inject = ['sessions', 'workspaces', 'uiSession', 'uiWorkspace'];
const name = 'dsh-fairy-startup';

exports.apply = apply;
exports.inject = inject;
exports.name = name;

		return module.exports;
// DSH_FAIRY_MODERN_END
	}
});
