import { join } from 'node:path';
import { spawn } from 'node:child_process';

export const pythonPath = (root, platform) => join(root, '.venv', platform === 'win32' ? 'Scripts' : 'bin', platform === 'win32' ? 'python.exe' : 'python');
export const uvTarget = (platform, arch) => `${arch === 'arm64' ? 'aarch64' : 'x86_64'}-${platform === 'win32' ? 'pc-windows-msvc' : platform === 'darwin' ? 'apple-darwin' : 'unknown-linux-gnu'}`;
export const inferenceBackend = () => 'cpu';
// PyTorch 2.2.2 是仍提供 Intel Mac 官方 wheel 的版本。
export const torchVersion = (platform, arch) => platform === 'darwin' && arch === 'x64' ? '2.2.2' : '2.6.0';

export function stopProcessTree(child, platform = process.platform, spawnImpl = spawn) {
  if (!child?.pid || child.exitCode !== null || child.signalCode != null) return Promise.resolve();
  const closed = new Promise((resolve) => child.once('close', resolve));
  if (platform === 'win32') {
    // uv 与模型是父子进程；只杀 uv 会留下模型与显存。
    const killer = spawnImpl('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    killer.once('error', () => child.kill());
    killer.once('close', (code) => { if (code !== 0) child.kill(); });
  } else {
    try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGTERM'); }
  }
  const timer = setTimeout(() => {
    if (child.exitCode !== null || child.signalCode != null) return;
    if (platform === 'win32') child.kill();
    else { try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); } }
  }, 3000);
  timer.unref();
  child.once('close', () => clearTimeout(timer));
  return closed;
}
