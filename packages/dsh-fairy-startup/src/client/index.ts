import { createFairyDiagnostics } from '../../../dsh-fairy-contracts/client-diagnostics.cjs';
import type { FairyClientContext } from '../../../dsh-fairy-contracts/client-services';

const STARTUP_RESET_ATTR = 'data-dsh-fairy-startup-reset';
const diagnostics = createFairyDiagnostics('dsh-fairy-startup');

function resetStartupSelection(ctx: FairyClientContext) {
  const root = document.documentElement;
  if (root.hasAttribute(STARTUP_RESET_ATTR)) return null;
  root.setAttribute(STARTUP_RESET_ATTR, 'pending');
  let disposed = false;
  let connecting = false;
  let completed = false;
  let navigationTarget: string | undefined;
  let navigationOrigin: string | undefined;
  let navigationTimer: ReturnType<typeof setTimeout> | undefined;
  const unsubscribers: (() => void)[] = [];
  const unsubscribe = () => {
    if (navigationTimer !== undefined) clearTimeout(navigationTimer);
    navigationTimer = undefined;
    unsubscribers.splice(0).forEach((stop) => stop());
  };
  const complete = () => {
    completed = true;
    root.setAttribute(STARTUP_RESET_ATTR, 'true');
    unsubscribe();
  };
  const fail = (error: unknown) => {
    if (disposed) return;
    diagnostics.error('session.start-fresh', error, {});
    disposed = true;
    unsubscribe();
    root.removeAttribute(STARTUP_RESET_ATTR);
  };
  const reconcile = () => {
    if (disposed || completed) return;
    if (navigationTarget !== undefined) {
      const selected = ctx.uiSession.adapter.current.getSnapshot().key;
      // rc.5 的 openSession 不返回导航 Promise，以公开选择源确认完成。
      if (selected === navigationTarget || (selected && selected !== navigationOrigin)) complete();
      return;
    }
    if (connecting) return;
    const workspaces = ctx.workspaces.list.getSnapshot();
    const sessions = ctx.sessions.list.getSnapshot();
    if (workspaces.phase !== 'ready' || sessions.phase !== 'ready') return;
    const key = ctx.uiSession.adapter.current.getSnapshot().key;
    // 原生导航还在恢复或初始化默认工作区时，不抢先创建第二个会话。
    if (!key) return;
    const summary = sessions.byId?.[key];
    if (!summary) return;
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
      if (disposed) return;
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
    if (!completed) root.removeAttribute(STARTUP_RESET_ATTR);
  };
}

function apply(ctx: FairyClientContext) {
  return diagnostics.guard('apply', () => {
    const disposeReset = resetStartupSelection(ctx);
    if (disposeReset) ctx.effect(() => disposeReset, 'dsh-fairy-startup reset selection');
  }, { surface: 'client' });
}

export { apply };
export const inject = ['sessions', 'workspaces', 'uiSession', 'uiWorkspace'];
export const name = 'dsh-fairy-startup';
