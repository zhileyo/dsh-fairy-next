import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { EventEmitter } from 'node:events';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { watchTtsEngine } from '../lib/server/tts-watchdog.js';

test('Windows Electron 守护使用Node模式、IPC与隐藏窗口，不依赖MLX', async () => {
  const child = Object.assign(new EventEmitter(), { pid: 99999999, exitCode: null, signalCode: null });
  let call, disconnected = 0;
  const guard = await watchTtsEngine(child, {
    platform: 'win32', electron: true, execPath: 'C:\\DSH\\DSH.exe',
    spawnImpl: (...args) => {
      call = args;
      const watchdog = Object.assign(new EventEmitter(), {
        disconnect() { disconnected++; }, unref() {}, channel: { unref() {} },
      });
      queueMicrotask(() => watchdog.emit('message', { ready: true }));
      return watchdog;
    },
  });
  assert.equal(call[0], 'C:\\DSH\\DSH.exe');
  assert.equal(call[2].env.ELECTRON_RUN_AS_NODE, '1');
  assert.equal(call[2].windowsHide, true);
  assert.equal(call[2].stdio[3], 'ipc');
  assert.equal(call[1].at(-1), String(child.pid));
  guard.release();
  guard.release();
  assert.equal(disconnected, 1);
});

test('退出守护建立IPC后可重复释放，停止正常进程不会留下守护', async () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { detached: process.platform !== 'win32', stdio: 'ignore' });
  const closed = once(child, 'close');
  const before = process.listenerCount('exit');
  const guard = await watchTtsEngine(child);
  assert.equal(process.listenerCount('exit'), before + 1);
  guard.release();
  guard.release();
  await closed;
  assert.equal(process.listenerCount('exit'), before);
});

test('真实宿主被强杀后，IPC守护清理引擎与子进程监听端口', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fairy-watchdog-'));
  const entry = join(dir, 'host.mjs');
  const moduleUrl = new URL('../lib/server/tts-watchdog.js', import.meta.url).href;
  // 两个独立监听端口可证明父子服务都结束，不把僵尸 PID 当作仍运行。
  const nested = `require('http').createServer((q,s)=>s.end('child')).listen(0,'127.0.0.1',function(){console.log(this.address().port)});`;
  const engine = `const {spawn}=require('child_process'); const nested=spawn(process.execPath,['-e',${JSON.stringify(nested)}]); nested.stdout.once('data',data=>require('http').createServer((q,s)=>s.end('engine')).listen(0,'127.0.0.1',function(){console.log(JSON.stringify({ports:[Number(String(data)),this.address().port]}))}));`;
  await writeFile(entry, `import {spawn} from 'node:child_process'; import {watchTtsEngine} from ${JSON.stringify(moduleUrl)}; const child=spawn(process.execPath,['-e',${JSON.stringify(engine)}],{detached:process.platform!=='win32',stdio:['ignore','pipe','inherit']}); const guard=await watchTtsEngine(child); child.stdout.once('data',data=>console.log(String(data).trim())); setInterval(()=>{},1000);`);
  const host = spawn(process.execPath, [entry], { stdio: ['ignore', 'pipe', 'pipe'] });
  let ports = [];
  try {
    const [data] = await once(host.stdout, 'data', { signal: AbortSignal.timeout(8000) });
    ports = JSON.parse(String(data)).ports;
    for (const port of ports) assert.equal(await (await fetch(`http://127.0.0.1:${port}`)).text(), port === ports[0] ? 'child' : 'engine');
    const closed = once(host, 'close');
    host.kill('SIGKILL');
    await closed;
    const deadline = Date.now() + 5000;
    let stopped = false;
    while (Date.now() < deadline) {
      const running = await Promise.all(ports.map((port) => fetch(`http://127.0.0.1:${port}`, { signal: AbortSignal.timeout(300) }).then(() => true, () => false)));
      if (running.every((value) => !value)) { stopped = true; break; }
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    assert.equal(stopped, true, '引擎父子端口必须全部释放');
  } finally {
    if (host.exitCode === null && host.signalCode === null) host.kill('SIGKILL');
    await rm(dir, { recursive: true, force: true });
  }
});
