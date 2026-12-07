const PACKAGE = 'dsh-fairy-next';
const STORAGE_KEY = 'dsh-fairy:bundle-update';
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const errors = {
  'incompatible-version': '新版本与当前 DSH 不兼容',
  'not-updatable': '本地安装的插件需重新安装新版安装包。通过 npm 安装的插件可在线更新。',
  'operation-error': '更新服务或 npm 网络请求失败',
  'bundle-in-use': '插件正在使用中，请结束任务后重试',
  'stop-profile': '需先停止当前宿主，再通过插件管理器更新',
  'stale-approval': '宿主操作授权已过期，请重试',
  'not-bundle': '目标版本不是 DSH 插件包',
  'invalid-spec': '目标版本不可用',
  'unsupported-platform': '目标版本不支持当前系统',
  'gateway/cancelled': '查询更新超时或已取消，请稍后重试',
  'gateway/internal': '宿主更新服务暂时不可用，请稍后重试',
};

function unwrap(answer) {
  if (!answer || answer.ok === false) {
    const code = answer?.error?.code;
    throw new Error(errors[code] || '宿主插件管理器请求失败');
  }
  return answer.value;
}

export function updateResultMessage(value) {
  const result = value?.result || value;
  if (result?.application === 'applied') return { phase: 'done', message: '更新已安装并生效' };
  if (result?.application === 'restart-required') return { phase: 'done', message: '更新已安装，请重启 DSH 使其生效' };
  const message = result?.application === 'cancelled' ? '更新已取消'
    : result?.application === 'overridden' ? '更新被现有配置覆盖，请检查插件管理器'
    : errors[result?.error?.code] || '更新未完成，请重试';
  const restore = value?.restore;
  const suffix = restore ? ['applied', 'restart-required'].includes(restore.application) ? '；已恢复旧版本' : '；旧版本恢复失败，请通过插件管理器重新安装' : '';
  return { phase: 'error', message: message + suffix };
}

/** 一个锚包负责更新，安装结果保存在浏览器中以跨越宿主热重载。 */
export function createPluginUpdates({ storage, fetchImpl = globalThis.fetch, now = Date.now }: { storage?: Storage; fetchImpl?: typeof fetch; now?: () => number } = {}) {
  if (!storage) { try { storage = globalThis.localStorage; } catch {} }
  let state = { phase: 'unavailable', installed: '', version: '', registry: '', notes: [] as string[], busy: false, message: '当前宿主未提供插件更新服务', step: '' };
  const listeners = new Set<() => void>();
  let manager: any = null;
  let generation = 0;
  let disposed = false;
  let checking: Promise<void> | null = null;
  let request: AbortController | null = null;
  let offProgress: (() => void) | undefined;
  const emit = (patch) => {
    if (disposed) return;
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  };
  const persist = (record) => { try { storage?.setItem(STORAGE_KEY, JSON.stringify(record)); } catch {} };
  const read = () => {
    try {
      const record = JSON.parse(storage?.getItem(STORAGE_KEY) || 'null');
      return record?.package === PACKAGE && VERSION.test(record.to) && typeof record.requestId === 'string'
        && Number.isFinite(record.at) && now() - record.at >= 0 && now() - record.at < 30 * 60_000 ? record : null;
    } catch { return null; }
  };
  const finish = (record, value) => {
    const outcome = updateResultMessage(value);
    persist({ ...record, ...outcome, at: now() });
    emit({ ...outcome, busy: false, step: '', version: record.to });
  };
  const check = async () => {
    if (!manager || disposed || state.busy) return;
    if (checking) return checking;
    const mine = generation;
    const service = manager;
    request?.abort();
    request = new AbortController();
    const controller = request;
    emit({ phase: 'checking', busy: true, message: '正在检查更新…', notes: [] });
    let task: Promise<void>;
    task = (async () => {
      try {
        const value = unwrap(await service.listVersions(PACKAGE, {}, AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])));
        if (disposed || mine !== generation) return;
        if (value?.status !== 'listed') {
          emit({ phase: 'idle', busy: false, version: '', message: errors[value?.problem] || (value?.problem === 'network' ? '无法连接 npm，请重试' : '暂时无法查询更新') });
          return;
        }
        // 宿主返回的版本按新到旧排列；稳定安装不自动切换到预发布或弃用版本。
        const target = value.versions?.find((item) => item.bundle && !item.incompatible && !item.deprecated && !item.prerelease && VERSION.test(item.version));
        emit({ phase: target ? 'available' : 'idle', busy: false, installed: value.installed, version: target?.version || '', registry: value.registry || '',
          message: target ? `可更新到 ${target.version}` : '当前已是最新兼容稳定版本' });
        if (!target || !fetchImpl) return;
        try {
          const base = new URL(value.registry || 'https://registry.npmjs.org/');
          if (!['https:', 'http:'].includes(base.protocol)) return;
          base.pathname = `${base.pathname.replace(/\/$/, '')}/${PACKAGE}/${encodeURIComponent(target.version)}`;
          base.search = '';
          const response = await fetchImpl(base.href, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]), headers: { accept: 'application/json' } });
          if (!response.ok) return;
          const manifest = await response.json();
          const notes = Array.isArray(manifest.updateNotes) ? manifest.updateNotes.filter((item) => typeof item === 'string').slice(0, 4).map((item) => item.slice(0, 160)) : [];
          if (!disposed && mine === generation && state.version === target.version) emit({ notes });
        } catch { /* 更新说明不是安装前置条件。 */ }
      } catch (error) {
        if (!disposed && mine === generation) emit({ phase: 'error', busy: false, message: String(error.message || error), version: '' });
      }
    })();
    checking = task;
    try { await task; } finally { if (checking === task) checking = null; }
  };
  const install = async () => {
    if (!manager || disposed || state.busy || state.phase !== 'available' || !VERSION.test(state.version)) return;
    const service = manager;
    const requestId = globalThis.crypto?.randomUUID?.() || `fairy-${now()}-${Math.random().toString(36).slice(2)}`;
    const record = { package: PACKAGE, from: state.installed, to: state.version, requestId, phase: 'running', at: now() };
    persist(record);
    emit({ phase: 'running', busy: true, message: '正在安装更新…', step: '' });
    try {
      const options = { requestId, ...(state.registry ? { registry: state.registry } : {}) };
      const value = unwrap(await service.updateBundle(PACKAGE, record.to, options));
      // 即使旧组件已经卸载，结果仍须落盘供新版读取。
      finish(record, value);
    } catch (error) {
      const message = String(error.message || error);
      persist({ ...record, phase: 'error', message, at: now() });
      emit({ phase: 'error', busy: false, message, step: '' });
    }
  };
  const attach = async (service, remote?) => {
    const mine = ++generation;
    manager = service;
    offProgress?.();
    offProgress = remote?.$on?.('plugin-manager/update-state', (progress) => {
      const record = read();
      if (record?.phase === 'running' && progress.requestId === record.requestId) emit({ step: ({ check: '检查版本', remove: '移除旧版', install: '安装新版', restore: '恢复旧版' })[progress.step] || '正在更新' });
    });
    const record = read();
    if (!record) { await check(); return; }
    if (record.phase !== 'running') {
      emit({ phase: record.phase, message: record.message || '请检查更新结果', version: record.to, busy: false });
      return;
    }
    emit({ phase: 'running', busy: true, version: record.to, message: '正在恢复更新结果…' });
    try {
      const result = service.waitForInstall ? unwrap(await service.waitForInstall(record.requestId)) : null;
      if (disposed || mine !== generation) return;
      // 另一代插件可能已经收到完整的更新（含回滚）结果，优先使用它。
      const latest = read();
      if (latest?.phase !== 'running') emit({ phase: latest?.phase || 'error', busy: false, message: latest?.message || '更新结果不可用，请重新检查' });
      else if (result) finish(record, result);
      else emit({ phase: 'error', busy: false, message: '无法恢复更新结果，请重新检查已安装版本' });
    } catch {
      if (!disposed && mine === generation) emit({ phase: 'error', busy: false, message: '读取更新结果失败，请重新检查' });
    }
  };
  return {
    getSnapshot: () => state,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    check, install, attach,
    detach() {
      generation += 1;
      manager = null;
      request?.abort();
      offProgress?.();
      offProgress = undefined;
      checking = null;
      emit({ phase: 'unavailable', busy: false, step: '', message: '当前宿主未提供插件更新服务' });
    },
    dispose() { disposed = true; generation += 1; request?.abort(); offProgress?.(); listeners.clear(); manager = null; },
  };
}
