import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile, writeFile, appendFile, open, unlink, access, rename } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { createServer } from 'node:net';
import { writeTtsConfig } from './tts-config.js';
import { pythonPath, uvTarget, inferenceBackend, stopProcessTree, torchVersion } from './tts-platform.js';
import { watchTtsEngine } from './tts-watchdog.js';

export const GPT_REVISION = '6d51ffceafbf240145619af4c92408a6e54b7924';
const helper = fileURLToPath(new URL('./gpt-sovits-prepare.py', import.meta.url));
const exists = async (path) => { try { await access(path); return true; } catch { return false; } };
const portAvailable = () => new Promise((resolve, reject) => {
  const server = createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const port = server.address().port;
    server.close((error) => error ? reject(error) : resolve(port));
  });
});

export function createGptSovitsDeployment({
  home = process.env.DSH_HOME || join(homedir(), '.dsh'),
  fetchImpl = fetch,
  spawnImpl = spawn,
  connect = writeTtsConfig,
  platform = process.platform,
  arch = process.arch,
  engineId = 'gpt-sovits',
  watchEngine = watchTtsEngine,
} = {}) {
  if (engineId !== 'gpt-sovits') throw new Error('语音引擎无效');
  const name = 'GPT-SoVITS';
  const sampleRate = 32000;
  const base = join(home, 'fairy-voice', 'runtime', engineId);
  const root = join(base, GPT_REVISION);
  const python = pythonPath(root, platform);
  const torch = torchVersion(platform, arch);
  const torchPackages = [`torch==${torch}`, `torchaudio==${torch}`, ...(torch === '2.2.2' ? ['numpy<2'] : [])];
  const stopChild = (child) => stopProcessTree(child, platform, spawnImpl);
  let device = inferenceBackend(platform, arch, engineId);
  const marker = join(root, 'installed.json');
  const managedPath = join(base, 'managed.json');
  const lockPath = join(base, 'deploy.lock');
  const logPath = join(base, 'deploy.log');
  const env = { ...process.env, PATH: [join(base, 'bin'), join(homedir(), '.local', 'bin'), process.env.PATH || ''].join(platform === 'win32' ? ';' : delimiter), PYTHONUNBUFFERED: '1', HF_HUB_DISABLE_PROGRESS_BARS: '1', HF_HUB_DISABLE_XET: '1', FAIRY_REFERENCE_DIR: join(home, 'fairy-voice', 'runtime', 'reference') };
  let state = { phase: 'idle', message: '首次部署将下载 Python、依赖和模型，需数 GB 空间。', log: '', installed: false, busy: false, port: null };
  let task = null;
  let stopping = null;
  let controller = null;
  let engine = null;
  let engineGuard = null;
  let disposed = false;
  let releaseLock = null;
  let logEnabled = false;
  let logQueue = Promise.resolve();
  const supported = ['darwin', 'linux', 'win32'].includes(platform) && ['arm64', 'x64'].includes(arch) && (platform !== 'win32' || arch === 'x64');
  const update = (phase, message) => {
    state = { ...state, phase, message };
    append(`\n[${phase}] ${message}\n`);
  };
  const append = (chunk) => {
    const text = String(chunk);
    state.log = (state.log + text).slice(-12_000);
    if (logEnabled) logQueue = logQueue.then(() => appendFile(logPath, text, { mode: 0o600 })).catch((error) => {
      state.log = (state.log + `\n日志写入失败：${error.message}`).slice(-12_000);
    });
  };
  const snapshot = async () => ({
    ...state, installed: await exists(marker), supported, directory: root,
    logPath, engine: engineId, version: 'v2', device, sampleRate,
  });
  const run = (command, args, { cwd = root, signal = controller?.signal, timeout = 1_200_000 } = {}) => new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('部署已取消'));
    const child = spawnImpl(command, args, { cwd, env, detached: platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let tail = '';
    const output = (chunk) => { append(chunk); tail = (tail + chunk).slice(-2000); };
    child.stdout?.on('data', output);
    child.stderr?.on('data', output);
    const abort = () => stopChild(child);
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => stopChild(child), timeout);
    const finish = (error) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      error ? reject(error) : resolve(tail);
    };
    child.once('error', finish);
    child.once('close', (code) => finish(code === 0 && !signal?.aborted ? null : new Error(`${command} 退出（${code}）\n${tail}`)));
  });
  const download = async (url, path) => {
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(600_000)]);
    const response = await fetchImpl(url, { signal });
    if (!response.ok || !response.body) throw new Error(`下载失败 HTTP ${response.status}：${url}`);
    const temporary = `${path}.part`;
    try {
      await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary, { mode: 0o600 }), { signal });
      await rename(temporary, path);
    } finally { await unlink(temporary).catch(() => {}); }
  };
  const uvCommand = async () => {
    try { await run('uv', ['--version'], { cwd: base, timeout: 10_000 }); return 'uv'; } catch (error) {
      if (controller.signal.aborted) throw error;
    }
    const target = uvTarget(platform, arch);
    const bin = join(base, 'bin');
    await mkdir(bin, { recursive: true, mode: 0o700 });
    const executable = join(bin, platform === 'win32' ? 'uv.exe' : 'uv');
    if (await exists(executable)) {
      await run(executable, ['--version'], { cwd: base, timeout: 10_000 });
      return executable;
    }
    const extension = platform === 'win32' ? 'zip' : 'tar.gz';
    const archive = join(base, `uv.${extension}`);
    await download(`https://github.com/astral-sh/uv/releases/download/0.9.17/uv-${target}.${extension}`, archive);
    // Windows 发行 zip 的可执行文件位于根层；用环境变量避免路径进入 PowerShell 代码。
    if (platform === 'win32') {
      env.FAIRY_UV_ARCHIVE = archive;
      env.FAIRY_UV_BIN = bin;
      await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Expand-Archive -LiteralPath $env:FAIRY_UV_ARCHIVE -DestinationPath $env:FAIRY_UV_BIN -Force'], { cwd: base });
    } else await run('tar', ['-xzf', archive, '--strip-components=1', '-C', bin], { cwd: base });
    return executable;
  };
  const acquire = async () => {
    try { return await open(lockPath, 'wx', 0o600); } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const pid = Number(await readFile(lockPath, 'utf8'));
      if (!Number.isInteger(pid) || pid <= 0) throw new Error('部署锁损坏，请检查 deploy.lock');
      try { process.kill(pid, 0); } catch (error) {
        if (error.code !== 'ESRCH') throw error;
        await unlink(lockPath);
        return open(lockPath, 'wx', 0o600);
      }
      throw new Error('另一宿主正在管理此引擎，请在原宿主中停止后重试');
    }
  };
  const perform = async (action) => {
    let lock;
    try {
      await mkdir(base, { recursive: true, mode: 0o700 });
      lock = await acquire();
      await lock.writeFile(String(process.pid));
      const handle = lock;
      let released = false;
      releaseLock = async () => {
        if (released) return;
        released = true;
        await handle.close();
        await unlink(lockPath).catch(() => {});
      };
      await logQueue;
      await writeFile(logPath, '', { mode: 0o600 });
      logEnabled = true;
      await mkdir(root, { recursive: true, mode: 0o700 });
      if (action === 'start' && !await exists(marker)) throw new Error('请先完成一键部署，再启动服务');
      if (action === 'deploy' && await exists(marker)) {
        update('installed', '环境与模型已部署，点击启动服务后自动对接。');
        return;
      }
      update('environment', '准备 uv 与独立 Python 3.11 环境…');
      const uv = await uvCommand();
      if (!await exists(marker)) {
        if (platform === 'win32' || platform === 'linux') {
          try {
            const gpu = await run('nvidia-smi', ['--query-gpu=name', '--format=csv,noheader'], { timeout: 10_000 });
            if (gpu.trim()) device = 'cuda';
          } catch (error) { if (controller.signal.aborted) throw error; }
        }
        env.FAIRY_TTS_DEVICE = device;
        update('source', '下载固定版本 GPT-SoVITS…');
        const archive = join(base, 'source.tar.gz');
        await download(`https://codeload.github.com/RVC-Boss/GPT-SoVITS/tar.gz/${GPT_REVISION}`, archive);
        await run('tar', ['-xzf', archive, '--strip-components=1', '-C', root], { cwd: base });
        update('environment', '安装 Python 3.11…');
        await run(uv, ['venv', '--python', '3.11', '--allow-existing', join(root, '.venv')]);
        update('dependencies', '安装推理依赖，首次运行可能需要较长时间…');
        // 使用官方依赖范围；CPU 部署不下载 NVIDIA 运行时或 ASR 训练包。
        const requirements = (await readFile(join(root, 'requirements.txt'), 'utf8'))
          .split(/\r?\n/).filter((line) => !/^(--no-binary|onnxruntime|funasr|modelscope|gradio|ctranslate2|torch)/.test(line)).join('\n');
        const pinnedTorch = torchPackages.map((pkg) => device === 'cuda' && pkg.startsWith('torch') ? `${pkg}+cu126` : pkg);
        await writeFile(join(root, 'fairy-requirements.txt'), `${requirements}\n${pinnedTorch.join('\n')}\nonnxruntime\nimageio-ffmpeg\nhuggingface-hub<1\nsetuptools<81\nmatplotlib\nresampy\n`, { mode: 0o600 });
        await run(uv, ['pip', 'install', '--python', python, '--index-url', 'https://pypi.org/simple', '--extra-index-url', `https://download.pytorch.org/whl/${device === 'cuda' ? 'cu126' : 'cpu'}`, '--index-strategy', 'unsafe-best-match', '-r', 'fairy-requirements.txt']);
        update('models', '下载 v2 权重、中文模型和 G2PW 资源…');
        await run(uv, ['run', '--no-project', '--python', python, helper]);
        await writeFile(marker, JSON.stringify({ revision: GPT_REVISION, version: 'v2', device }), { mode: 0o600 });
      }
      const installed = JSON.parse(await readFile(marker, 'utf8'));
      device = installed.device || device;
      env.FAIRY_TTS_DEVICE = device;
      if (controller.signal.aborted) throw new Error('部署已取消');
      if (action === 'deploy') {
        update('installed', '环境与模型已部署，点击启动服务后自动对接。');
        return;
      }
      update('starting', '加载模型并启动本地服务…');
      const port = await portAvailable();
      const entry = ['api_v2.py', '-a', '127.0.0.1', '-p', String(port), '-c', 'fairy-infer.yaml'];
      const child = engine = spawnImpl(uv, ['run', '--no-project', '--python', python, ...entry], { cwd: root, env, detached: platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout?.on('data', append);
      child.stderr?.on('data', append);
      let exited = false;
      child.once('error', (error) => { exited = true; append(error.message); });
      child.once('close', () => {
        exited = true;
        if (engine === child) {
          engine = null;
          engineGuard?.release();
          engineGuard = null;
        }
        if (!state.busy) void releaseLock?.();
        if (state.phase === 'ready') {
          update('error', `${name} 已退出，请查看日志并重新启动`);
        }
      });
      const guard = await watchEngine(child);
      if (engine !== child || controller.signal.aborted || exited) {
        guard.release();
        throw new Error('服务已停止');
      }
      engineGuard = guard;
      const deadline = Date.now() + 300_000;
      let ready = false;
      while (!controller.signal.aborted && !exited && Date.now() < deadline) {
        try {
          const response = await fetchImpl(`http://127.0.0.1:${port}/openapi.json`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(2000)]) });
          const body = response.ok ? await response.json() : null;
          if (body?.paths?.['/tts']?.post) { ready = true; break; }
        } catch {}
        await new Promise((resolve) => {
          const signal = controller.signal;
          const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); };
          const timer = setTimeout(done, 1000);
          signal.addEventListener('abort', done, { once: true });
          if (signal.aborted) done();
        });
      }
      if (!ready || exited || controller.signal.aborted) throw new Error(controller.signal.aborted ? '部署已取消' : `服务启动失败或超时\n${state.log.slice(-2000)}`);
      await connect({ protocol: engineId, ttsUrl: `http://127.0.0.1:${port}/tts`, docsUrl: `http://127.0.0.1:${port}/docs`, rawSampleRate: sampleRate, clearApiKey: true });
      if (controller.signal.aborted || exited) throw new Error('服务已停止');
      await writeFile(managedPath, JSON.stringify({ enabled: true, port }), { mode: 0o600 });
      if (controller.signal.aborted || exited) throw new Error('服务已停止');
      state.port = port;
      update('ready', `${name} 已启动并自动对接（${device}）。上传参考音频及准确文字后即可试听。`);
    } catch (error) {
      await stopChild(engine);
      engineGuard?.release();
      engineGuard = null;
      engine = null;
      const message = String(error.message || error);
      update(stopping ? 'stopping' : controller?.signal.aborted ? 'stopped' : 'error', /ENOSPC|No space left on device/.test(message) ? `磁盘空间不足，请释放空间后重试。已下载资源会保留。\n${message}` : message);
    } finally {
      if (lock && state.phase !== 'ready') await releaseLock?.();
      state.busy = Boolean(stopping);
      await logQueue;
    }
  };
  const begin = async (action) => {
    if (disposed) throw new Error('插件已卸载');
    if (!supported) throw new Error('一键部署支持 macOS/Linux arm64 与 x64、Windows x64，其他平台请手动连接服务');
    if (task || engine || stopping) return snapshot();
    controller = new AbortController();
    state = { ...state, phase: action === 'deploy' ? 'queued' : 'starting', message: action === 'deploy' ? '开始部署…' : '正在启动服务…', log: '', busy: true, port: null };
    task = perform(action).finally(() => { task = null; });
    return snapshot();
  };
  const start = () => begin('start');
  const deploy = () => begin('deploy');
  const stop = () => {
    if (stopping) return stopping;
    state.busy = true;
    update('stopping', '正在停止，请稍候…');
    controller?.abort();
    stopping = (async () => {
      await stopChild(engine);
      engineGuard?.release();
      engineGuard = null;
      engine = null;
      await task;
      await releaseLock?.();
      if (await exists(base)) await writeFile(managedPath, JSON.stringify({ enabled: false }), { mode: 0o600 });
      update('stopped', '已停止；已下载的环境与模型保留，下次启动会复用。');
      await logQueue;
      state.port = null;
      state.busy = false;
      return snapshot();
    })().catch((error) => {
      update('error', `停止服务失败：${error.message || error}`);
      throw error;
    }).finally(() => { stopping = null; state.busy = false; });
    return stopping;
  };
  return {
    snapshot, deploy, start, stop,
    resume: async () => {
      if (!await exists(marker) || disposed) return;
      try {
        const managed = JSON.parse(await readFile(managedPath, 'utf8'));
        // 用户后来切到远程服务时，不以旧安装状态覆盖他的选择。
        const saved = JSON.parse(await readFile(join(home, 'fairy-voice', 'tts-config.json'), 'utf8'));
        if (managed.enabled && saved.ttsUrl === `http://127.0.0.1:${managed.port}/tts`) await start();
      } catch (error) { if (error.code !== 'ENOENT') update('error', `读取托管状态失败：${error.message}`); }
    },
    dispose: () => {
      disposed = true;
      controller?.abort();
      const child = engine;
      engine = null;
      const guard = engineGuard;
      engineGuard = null;
      return stopChild(child).finally(() => guard?.release()).then(() => task).then(() => releaseLock?.());
    },
  };
}
