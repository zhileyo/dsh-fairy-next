export function deploymentView(state, pending: string = '') {
  const phase = pending === 'stop' ? 'stopping' : pending === 'start' ? 'starting' : pending === 'deploy' ? 'queued' : state?.phase;
  const installed = Boolean(state?.installed);
  const deploying = ['queued', 'source', 'dependencies', 'models', 'environment'].includes(phase) && !(installed && phase === 'environment');
  const starting = phase === 'starting' || (phase === 'environment' && installed);
  const stopping = phase === 'stopping';
  const running = phase === 'ready';
  const failed = phase === 'error';
  return {
    tag: stopping ? '停止中' : starting ? '启动中' : deploying ? '部署中' : running ? '运行中' : failed ? installed ? '启动失败' : '部署失败' : phase === 'stopped' ? '已停止' : installed ? '已部署' : state ? '未部署' : '读取中',
    label: stopping ? '正在停止' : starting ? '正在启动' : deploying ? '正在部署' : running ? '停止服务' : failed ? installed ? '重试启动' : '重试部署' : installed ? '启动服务' : '一键部署',
    action: running ? 'stop' : installed ? 'start' : 'deploy',
    disabled: Boolean(pending || state?.busy || !state?.supported || starting || stopping || deploying),
    cancel: Boolean(deploying && !pending),
    progress: deploying,
    running,
  };
}
