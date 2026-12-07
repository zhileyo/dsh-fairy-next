import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { writeFileSync } from 'node:fs';
import { createGptSovitsDeployment, GPT_REVISION } from '../lib/server/gpt-sovits-deploy.js';
import { createTtsDeployment } from '../lib/server/tts-deploy.js';
import { pythonPath, uvTarget, inferenceBackend, stopProcessTree, torchVersion } from '../lib/server/tts-platform.js';
import { normalizeTtsConfig } from '../lib/server/tts-config.js';
import { createLocalTtsTransport } from '../lib/server/local-tts-proxy.js';

async function fixture(connect = async () => {}) {
  const home = await mkdtemp(join(tmpdir(), 'fairy-deploy-test-'));
  const root = join(home, 'fairy-voice/runtime/gpt-sovits', GPT_REVISION);
  await mkdir(root, { recursive: true });
  await writeFile(join(root, 'installed.json'), '{}');
  const children = [];
  const spawnImpl = (_command, args, options) => {
    const port = args[args.indexOf('-p') + 1];
    const script = args.includes('--version') ? '' : `require('http').createServer((q,s)=>{s.setHeader('content-type','application/json');s.end(JSON.stringify({paths:{'/tts':{post:{}}}}))}).listen(${Number(port)},'127.0.0.1')`;
    const child = spawn(process.execPath, ['-e', script], options);
    children.push(child);
    return child;
  };
  const options = { home, platform: 'darwin', arch: 'arm64', spawnImpl, connect };
  const deployment = createGptSovitsDeployment(options);
  return {
    home, root, children, options, deployment,
    async close() { await deployment.stop(); await rm(home, { recursive: true, force: true }); },
  };
}
async function settle(deployment) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const state = await deployment.snapshot();
    if (!state.busy) return state;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error('部署未结束');
}

test('已安装引擎启动后才保存端点，重复点击复用进程，停止清理并保留模型', async () => {
  const saved = [];
  const f = await fixture(async (patch) => saved.push(patch));
  try {
    await f.deployment.start();
    await f.deployment.start();
    const ready = await settle(f.deployment);
    assert.equal(ready.phase, 'ready', ready.message);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].rawSampleRate, 32000);
    assert.equal(saved[0].clearApiKey, true);
    assert.match(saved[0].ttsUrl, /^http:\/\/127\.0\.0\.1:\d+\/tts$/);
    await f.deployment.start();
    assert.equal(f.children.length, 2);
    const other = createGptSovitsDeployment(f.options);
    await other.start();
    assert.match((await settle(other)).message, /另一宿主/);
    other.dispose();
    const stopped = await f.deployment.stop();
    assert.equal(stopped.phase, 'stopped');
    assert.equal(stopped.installed, true);
    assert.ok(f.children.at(-1).exitCode !== null || f.children.at(-1).signalCode !== null);
    assert.equal(JSON.parse(await readFile(join(f.home, 'fairy-voice/runtime/gpt-sovits/managed.json'))).enabled, false);
  } finally { await f.close(); }
});

test('取消启动不保存端点、不残留推理进程', async () => {
  const saved = [];
  const f = await fixture(async (patch) => saved.push(patch));
  try {
    await f.deployment.start();
    const status = await f.deployment.stop();
    assert.equal(status.phase, 'stopped');
    assert.equal(saved.length, 0);
    assert.ok(f.children.every((child) => child.exitCode !== null || child.signalCode !== null));
  } finally { await f.close(); }
});

test('部署独立结束，未部署不能启动，停止过程中拒绝重入并在停止后复用模型', async () => {
  const saved = [];
  const f = await fixture(async (patch) => saved.push(patch));
  try {
    await unlink(join(f.root, 'installed.json'));
    await f.deployment.start();
    const missing = await settle(f.deployment);
    assert.equal(missing.phase, 'error');
    assert.match(missing.message, /先完成一键部署/);
    assert.equal(f.children.length, 0);
    await writeFile(join(f.root, 'installed.json'), '{}');
    await f.deployment.deploy();
    assert.equal((await settle(f.deployment)).phase, 'installed');
    assert.equal(f.children.length, 0);
    assert.equal(saved.length, 0);
    await f.deployment.start();
    assert.equal((await settle(f.deployment)).phase, 'ready');
    const count = f.children.length;
    const stopping = f.deployment.stop();
    assert.equal((await f.deployment.start()).phase, 'stopping');
    await stopping;
    assert.equal(f.children.length, count);
    await f.deployment.start();
    assert.equal((await settle(f.deployment)).phase, 'ready');
    assert.equal(saved.length, 2);
  } finally { await f.close(); }
});

test('保存配置失败会关闭已启动引擎，且可重试', async () => {
  let fail = true;
  const f = await fixture(async () => { if (fail) throw new Error('配置文件损坏'); });
  try {
    await f.deployment.start();
    const error = await settle(f.deployment);
    assert.equal(error.phase, 'error');
    assert.match(error.message, /配置文件损坏/);
    assert.ok(f.children.at(-1).exitCode !== null || f.children.at(-1).signalCode !== null);
    fail = false;
    await f.deployment.start();
    assert.equal((await settle(f.deployment)).phase, 'ready');
  } finally { await f.close(); }
});

test('用户改为远程端点后重启不会覆盖配置；不支持的平台明确报错', async () => {
  const f = await fixture();
  try {
    await writeFile(join(f.home, 'fairy-voice/runtime/gpt-sovits/managed.json'), JSON.stringify({ enabled: true, port: 9880 }));
    await writeFile(join(f.home, 'fairy-voice/tts-config.json'), JSON.stringify({ ttsUrl: 'https://example.com/tts' }));
    await f.deployment.resume();
    assert.equal(f.children.length, 0);
    const windows = createGptSovitsDeployment({ ...f.options, platform: 'win32' });
    assert.equal((await windows.snapshot()).supported, false);
    await assert.rejects(windows.start(), /macOS\/Linux/);
  } finally { await f.close(); }
});

test('正常卸载保留启用状态，宿主恢复时重新启动并更新端口', async () => {
  let f;
  f = await fixture(async (patch) => {
    await writeFile(join(f.home, 'fairy-voice/tts-config.json'), JSON.stringify(patch));
  });
  let resumed;
  try {
    await f.deployment.start();
    const before = await settle(f.deployment);
    assert.equal(before.phase, 'ready');
    await f.deployment.dispose();
    resumed = createGptSovitsDeployment(f.options);
    await resumed.resume();
    const after = await settle(resumed);
    assert.equal(after.phase, 'ready', after.message);
    const saved = JSON.parse(await readFile(join(f.home, 'fairy-voice/tts-config.json')));
    assert.equal(saved.ttsUrl, `http://127.0.0.1:${after.port}/tts`);
  } finally {
    await resumed?.stop();
    await f.close();
  }
});

test('首次下载可取消并释放锁，下载失败不写连接配置', async () => {
  const saved = [];
  const f = await fixture(async (patch) => saved.push(patch));
  await unlink(join(f.root, 'installed.json'));
  let entered;
  const downloading = new Promise((resolve) => { entered = resolve; });
  const pending = createGptSovitsDeployment({
    ...f.options,
    fetchImpl: async (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('下载取消')), { once: true });
      entered();
    }),
  });
  let failed;
  try {
    await pending.deploy();
    await downloading;
    assert.equal((await pending.stop()).phase, 'stopped');
    assert.equal(saved.length, 0);
    failed = createGptSovitsDeployment({ ...f.options, fetchImpl: async () => new Response('服务不可用', { status: 503 }) });
    await failed.deploy();
    const status = await settle(failed);
    assert.equal(status.phase, 'error');
    assert.match(status.message, /HTTP 503/);
    assert.equal(status.installed, false);
    assert.equal(saved.length, 0);
  } finally {
    await pending.stop();
    await failed?.stop();
    await f.close();
  }
});

test('仅部署 GPT，拒绝已移除引擎，旧 Qwen 配置不会自动启动 GPT', async () => {
  const patches = [];
  const f = await fixture(async (patch) => patches.push(patch));
  const manager = createTtsDeployment(f.options);
  try {
    await manager.start('gpt-sovits');
    assert.equal((await settle(manager)).phase, 'ready');
    assert.equal(patches.at(-1).protocol, 'gpt-sovits');
    assert.equal(patches.at(-1).rawSampleRate, 32000);
    assert.deepEqual((await manager.snapshot()).engines.map((state) => state.engine), ['gpt-sovits']);
    await assert.rejects(manager.start('qwen3-tts'), /引擎无效/);
    assert.throws(() => createGptSovitsDeployment({ ...f.options, engineId: 'qwen3-tts' }), /引擎无效/);
    await assert.rejects(manager.start('invalid'), /引擎无效/);
    await manager.stop();
    await writeFile(join(f.home, 'fairy-voice/tts-config.json'), JSON.stringify({ protocol: 'qwen3-tts', ttsUrl: 'https://example.com/tts' }));
    const count = f.children.length;
    await manager.resume();
    assert.equal(f.children.length, count);
    assert.equal((await manager.snapshot()).engine, 'gpt-sovits');
  } finally { await manager.dispose(); await f.close(); }
});

test('Windows 使用 Scripts/python.exe 与 zip 发行，停止等待进程树关闭', async () => {
  assert.match(pythonPath('/engine with spaces', 'win32'), /Scripts[/\\]python\.exe$/);
  assert.match(pythonPath('/engine', 'darwin'), /bin[/\\]python$/);
  assert.equal(uvTarget('win32', 'x64'), 'x86_64-pc-windows-msvc');
  assert.equal(inferenceBackend(), 'cpu');
  assert.equal(torchVersion('darwin', 'x64'), '2.2.2');
  const child = Object.assign(new EventEmitter(), { pid: 12345, exitCode: null, signalCode: null, kill: () => assert.fail('正常 taskkill 无需兜底') });
  let argsSeen;
  const done = stopProcessTree(child, 'win32', (command, args, options) => {
    assert.equal(command, 'taskkill');
    assert.equal(options.windowsHide, true);
    argsSeen = args;
    const killer = new EventEmitter();
    queueMicrotask(() => { killer.emit('close', 0); child.exitCode = 0; child.emit('close', 0); });
    return killer;
  });
  await done;
  assert.deepEqual(argsSeen, ['/PID', '12345', '/T', '/F']);
  const f = await fixture();
  try {
    assert.equal((await createGptSovitsDeployment({ ...f.options, platform: 'win32', arch: 'x64' }).snapshot()).supported, true);
  } finally { await f.close(); }
});

test('旧 Qwen 配置迁移清除端点密钥与采样率，保留参考素材', async () => {
  const raw = { protocol: 'qwen3-tts', rawSampleRate: 24000, ttsUrl: 'http://127.0.0.1:9999/tts', docsUrl: 'http://127.0.0.1:9999/docs', apiKey: 'old-secret', referenceAudio: 'reference.wav', promptText: '这是准确原文。' };
  assert.throws(() => normalizeTtsConfig(raw), /protocol/);
  const config = normalizeTtsConfig(raw, { migrateStored: true });
  assert.equal(config.protocol, 'gpt-sovits');
  assert.notEqual(config.ttsUrl, raw.ttsUrl);
  assert.notEqual(config.docsUrl, raw.docsUrl);
  assert.equal(config.apiKey, '');
  assert.equal(config.rawSampleRate, 32000);
  assert.equal(config.referenceAudio, raw.referenceAudio);
  assert.equal(config.promptText, raw.promptText);
  const transport = createLocalTtsTransport({
    resolveConfig: () => ({ ...config, referenceAudioPath: 'C:\\Fairy\\reference\\voice.wav', referencePrompt: '这是准确原文。' }),
    ttsTimeoutMs: 1000,
    fetchImpl: async (_url, options) => {
      const body = JSON.parse(options.body);
      assert.equal(body.ref_audio_path, 'C:\\Fairy\\reference\\voice.wav');
      assert.equal(body.prompt_text, '这是准确原文。');
      assert.equal(body.text, '新的文字');
      return new Response(new Uint8Array([1, 2]));
    },
  });
  const result = await transport.stream('新的文字', new AbortController().signal);
  try {
    assert.equal(result.sampleRate, 32000);
    assert.equal(result.audioFormat, 'pcm');
    assert.equal((await result.response.arrayBuffer()).byteLength, 2);
  } finally { result.release(); }
});

test('Windows GPT 首次部署走uv zip、CUDA wheel与Scripts路径，取消使用taskkill', async () => {
  const engineId = 'gpt-sovits';
  const home = await mkdtemp(join(tmpdir(), 'fairy windows deploy '));
  const commands = [];
  const downloads = [];
  const processes = new Map();
  const patches = [];
  const manager = createGptSovitsDeployment({
    home, platform: 'win32', arch: 'x64', engineId,
    connect: async (patch) => patches.push(patch),
    fetchImpl: async (url, options) => {
      if (url.includes('/openapi.json')) return fetch(url, options);
      downloads.push(url);
      return new Response(new Uint8Array([1, 2, 3]));
    },
    spawnImpl: (command, args, options) => {
      commands.push({ command, args, options });
      if (command === 'tar') {
        writeFileSync(join(args[args.indexOf('-C') + 1], 'requirements.txt'), 'numpy<2\nfastapi\ntorch\ntorchaudio\nfunasr\n');
      }
      if (command === 'powershell.exe') writeFileSync(join(options.env.FAIRY_UV_BIN, 'uv.exe'), '');
      if (command === 'taskkill') {
        processes.get(Number(args[1])).kill('SIGTERM');
        const killer = new EventEmitter();
        queueMicrotask(() => killer.emit('close', 0));
        return killer;
      }
      const port = args[args.indexOf('-p') + 1];
      const script = args.includes('-p')
        ? `require('http').createServer((q,s)=>s.end(JSON.stringify({paths:{'/tts':{post:{}}}}))).listen(${Number(port)},'127.0.0.1')`
        : args.includes('--version') && command === 'uv' ? 'process.exit(1)' : command === 'nvidia-smi' ? 'console.log("NVIDIA Test GPU")' : '';
      const child = spawn(process.execPath, ['-e', script], options);
      processes.set(child.pid, child);
      return child;
    },
  });
  try {
    await manager.deploy();
    const state = await settle(manager);
    assert.equal(state.phase, 'installed', state.message);
    assert.equal(patches.length, 0, '部署不保存端点');
    assert.ok(!commands.some(({ args }) => args.includes('-p')), '部署不启动引擎');
    assert.equal(state.device, 'cuda');
    assert.equal(downloads[0], 'https://github.com/astral-sh/uv/releases/download/0.9.17/uv-x86_64-pc-windows-msvc.zip');
    const extract = commands.find(({ command }) => command === 'powershell.exe');
    assert.match(extract.args.at(-1), /LiteralPath \$env:FAIRY_UV_ARCHIVE/);
    assert.ok(extract.options.env.FAIRY_UV_ARCHIVE.includes('fairy windows deploy '));
    const torch = commands.find(({ args }) => args.includes('torch==2.6.0+cu126') || args.includes('fairy-requirements.txt'));
    assert.ok(torch.args.includes('https://download.pytorch.org/whl/cu126'));
    const python = torch.args[torch.args.indexOf('--python') + 1];
    assert.match(python, /Scripts[/\\]python\.exe$/);
    const downloadCount = downloads.length;
    await manager.start();
    assert.equal((await settle(manager)).phase, 'ready');
    assert.equal(downloads.length, downloadCount, '启动复用已下载模型');
    assert.equal(patches[0].protocol, engineId);
    if (engineId === 'gpt-sovits') {
      const requirements = await readFile(join(state.directory, 'fairy-requirements.txt'), 'utf8');
      assert.match(requirements, /torch==2\.6\.0\+cu126/);
      assert.doesNotMatch(requirements, /funasr/);
      assert.ok(commands.some(({ command }) => command === 'tar'));
    }
    await manager.stop();
    assert.ok(commands.some(({ command, args }) => command === 'taskkill' && args.includes('/T')));
    assert.ok([...processes.values()].every((child) => child.exitCode !== null || child.signalCode !== null));
  } finally { await manager.dispose(); await rm(home, { recursive: true, force: true }); }
});

test('Windows 原生 taskkill 确实结束父子进程', { skip: process.platform !== 'win32' }, async () => {
  const script = `const {spawn}=require('node:child_process'); const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'}); console.log(child.pid); setInterval(()=>{},1000);`;
  const parent = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  try {
    const pid = await new Promise((resolve, reject) => {
      parent.once('error', reject);
      parent.stdout.once('data', (chunk) => resolve(Number(String(chunk).trim())));
    });
    assert.ok(Number.isInteger(pid) && pid > 0);
    await stopProcessTree(parent);
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  } finally { await stopProcessTree(parent); }
});
