import { spawn, spawnSync } from 'node:child_process';

const guards = new Set();
function onExit() {
  for (const guard of guards) guard.reap();
}

// IPC 会在宿主被强杀时断开，清理不依赖宿主继续运行。
export const WATCHDOG_SOURCE = `
const { spawnSync } = require('node:child_process');
const pid = Number(process.argv[1]);
let done = false;
function reap() {
  if (done) return;
  done = true;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else {
      try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch {} }
    }
  } catch {}
  process.exit(0);
}
process.on('disconnect', reap);
process.on('SIGTERM', reap);
process.on('SIGINT', reap);
if (!Number.isInteger(pid) || pid <= 0 || !process.connected) process.exit(1);
process.send({ ready: true });
const timer = setInterval(() => {
  try { process.kill(pid, 0); } catch { reap(); }
}, 2000);
`;

/** 每次启动独立绑定目标 PID，旧代际只能释放自己拥有的进程树。 */
export async function watchTtsEngine(child, { spawnImpl = spawn, platform = process.platform, execPath = process.execPath, electron = !!process.versions.electron } = {}) {
  if (!Number.isInteger(child?.pid) || child.pid <= 0) throw new Error('本地引擎未启动，无法建立退出守护');
  const env = { ...process.env };
  if (electron) env.ELECTRON_RUN_AS_NODE = '1';
  const watchdog = spawnImpl(execPath, ['-e', WATCHDOG_SOURCE, String(child.pid)], {
    detached: true, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], env,
  });
  const reap = () => {
    try {
      if (platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      else { try { process.kill(-child.pid, 'SIGKILL'); } catch { process.kill(child.pid, 'SIGKILL'); } }
    } catch {}
  };
  let released = false;
  const guard = {
    reap,
    release() {
      if (released) return;
      released = true;
      guards.delete(guard);
      if (!guards.size) process.removeListener('exit', onExit);
      // 引擎父进程退出也可能留下子进程，让守护完成同一棵树的清理。
      try { watchdog.disconnect(); } catch { try { watchdog.kill(); } catch {} }
    },
  };
  guards.add(guard);
  if (guards.size === 1) process.on('exit', onExit);
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error('本地引擎退出守护启动超时')), 3000);
      const ready = (message) => { if (message?.ready) finish(); };
      const failed = () => finish(new Error('本地引擎退出守护已退出'));
      const finish = (error) => {
        clearTimeout(timer);
        watchdog.removeListener('message', ready);
        watchdog.removeListener('error', finish);
        watchdog.removeListener('exit', failed);
        child.removeListener('close', failed);
        error ? reject(error) : resolve(undefined);
      };
      watchdog.on('message', ready);
      watchdog.once('error', finish);
      watchdog.once('exit', failed);
      child.once('close', failed);
      if (child.exitCode !== null || child.signalCode != null) failed();
    });
    watchdog.on('error', () => { reap(); guard.release(); });
    watchdog.once('exit', () => { if (!released) { reap(); guard.release(); } });
    watchdog.unref();
    watchdog.channel?.unref();
    return guard;
  } catch (error) {
    reap();
    guard.release();
    throw error;
  }
}
