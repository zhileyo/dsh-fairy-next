import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const packageDir = dirname(dirname(fileURLToPath(import.meta.url)));
const proxyPath = join(packageDir, 'proxy.cjs');

async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch { return null; }
}

async function waitFor(check, message, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(message);
}

test('publishes the dock only after the first presentable frame is complete', async (t) => {
  const dshHome = await mkdtemp(join(tmpdir(), 'dsh-fairy-dock-startup-'));
  const playwright = join(dshHome, 'profiles', 'web', 'node_modules', '.bin', 'playwright-mcp');
  const stateFile = join(dshHome, 'browser-dock', 'state.json');
  await mkdir(dirname(playwright), { recursive: true });
  await writeFile(playwright, `#!/usr/bin/env node
const readline = require('node:readline');
let navigated = false;
const blankUrl = 'about:blank';
const searchUrl = 'https://www.bing.com/search?q=%E7%BB%9D%E5%8C%BA%E9%9B%B6';
function send(id, content) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result: { content } }) + '\\n'); }
readline.createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', (line) => {
  const message = JSON.parse(line);
  const name = message.params?.name;
  if (name === 'browser_navigate') {
    setTimeout(() => { navigated = true; send(message.id, [{ type: 'text', text: '- Page URL: ' + searchUrl + '\\n- Page Title: 绝区零 - 搜索' }]); }, 160);
  } else if (name === 'browser_snapshot') {
    send(message.id, [{ type: 'text', text: '- Page URL: ' + blankUrl + '\\n- Page Title: about:blank' }]);
  } else if (name === 'browser_tabs') {
    const url = navigated ? searchUrl : blankUrl;
    const title = navigated ? '绝区零 - 搜索' : 'about:blank';
    send(message.id, [{ type: 'text', text: '- 0: (current) [' + title + '](' + url + ')' }]);
  } else if (name === 'browser_take_screenshot') {
    const url = navigated ? searchUrl : blankUrl;
    const title = navigated ? '绝区零 - 搜索' : 'about:blank';
    send(message.id, [
      { type: 'text', text: '- Page URL: ' + url + '\\n- Page Title: ' + title },
      { type: 'image', data: '/9j/2Q==', mimeType: 'image/jpeg' },
    ]);
  } else if (name === 'browser_close') {
    send(message.id, [{ type: 'text', text: 'closed' }]);
  }
});
`, { mode: 0o700 });
  await chmod(playwright, 0o700);

  const child = spawn(process.execPath, [proxyPath], {
    env: { ...process.env, DSH_HOME: dshHome },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      await new Promise((resolve) => {
        const timeout = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 2000);
        child.once('exit', () => { clearTimeout(timeout); resolve(); });
        child.kill('SIGTERM');
      });
    }
    await rm(dshHome, { recursive: true, force: true });
  });

  await waitFor(async () => (await readJson(stateFile))?.status === 'idle', 'proxy did not initialize');
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'browser_snapshot', arguments: {} } })}\n`);
  const waiting = await waitFor(async () => {
    const value = await readJson(stateFile);
    return value?.status === 'waiting' ? value : null;
  }, 'blank page did not settle as hidden');
  assert.equal(waiting.active, false);
  await assert.rejects(stat(join(dshHome, 'browser-dock', `frame-${waiting.frameRevision}.jpg`)), { code: 'ENOENT' });

  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'browser_navigate', arguments: { url: 'https://www.bing.com/' } } })}\n`);
  const starting = await waitFor(async () => {
    const value = await readJson(stateFile);
    return value?.status === 'starting' ? value : null;
  }, 'navigation did not enter hidden startup');
  assert.equal(starting.active, false);

  const ready = await waitFor(async () => {
    const value = await readJson(stateFile);
    return value?.status === 'ready' ? value : null;
  }, 'first stable frame was not published');
  assert.equal(ready.active, true);
  assert.equal(ready.loading, false);
  assert.equal(ready.title, '绝区零');
  assert.equal(ready.tabs[0].title, '绝区零');
  assert.ok(ready.frameRevision > 0);
  assert.ok((await stat(join(dshHome, 'browser-dock', `frame-${ready.frameRevision}.jpg`))).size > 0);

  const duplicate = spawn(process.execPath, [proxyPath], { env: { ...process.env, DSH_HOME: dshHome }, stdio: 'pipe' });
  await new Promise((resolve) => duplicate.once('exit', resolve));
  assert.equal(duplicate.exitCode, 1);
  assert.equal((await readJson(stateFile)).instanceId, ready.instanceId);
  assert.ok((await stat(join(dshHome, 'browser-dock', `frame-${ready.frameRevision}.jpg`))).size > 0);

  const commandFile = join(dshHome, 'browser-dock', 'command.json');
  const temporaryCommand = `${commandFile}.test.tmp`;
  await writeFile(temporaryCommand, JSON.stringify({ action: 'close', reason: 'event-driven-test' }));
  await rename(temporaryCommand, commandFile);
  const closed = await waitFor(async () => {
    const value = await readJson(stateFile);
    return value?.status === 'event-driven-test' ? value : null;
  }, 'filesystem event did not deliver the control command before the 5s fallback');
  assert.equal(closed.active, false);
});

test('子进程不存在时代理清理退出，不留下锁或挂起句柄', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dock-spawn-error-'));
  const child = spawn(process.execPath, [proxyPath], { env: { ...process.env, DSH_HOME: home }, stdio: 'pipe' });
  let stderr = '';
  child.stderr.on('data', (data) => { stderr += data; });
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('代理未退出')); }, 3000);
    child.once('exit', () => { clearTimeout(timeout); resolve(); });
  });
  assert.match(stderr, /proxy.child.start/);
  await assert.rejects(stat(join(home, 'browser-dock', 'proxy-lock')), { code: 'ENOENT' });
  await rm(home, { recursive: true, force: true });
});
test('HTTP transport参数在创建子进程和运行目录前拒绝', async () => {
  for (const args of [['--port', '8080'], ['--port=8080']]) {
    const home = await mkdtemp(join(tmpdir(), 'dock-transport-'));
    const child = spawn(process.execPath, [proxyPath, ...args], { env: { ...process.env, DSH_HOME: home }, stdio: 'pipe' });
    let output = '', error = '';
    child.stdout.on('data', (data) => { output += data });
    child.stderr.on('data', (data) => { error += data });
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('参数拒绝未退出')); }, 3000);
      child.once('exit', () => { clearTimeout(timeout); resolve() });
    });
    assert.equal(child.exitCode, 1);
    assert.equal(output, '');
    assert.match(error, /只支持 MCP stdio/);
    await assert.rejects(stat(join(home, 'browser-dock')), { code: 'ENOENT' });
    await rm(home, { recursive: true, force: true });
  }
});
test('自定义 playwrightCommand 不在 npm 包布局时仍能启动', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'dock-custom-command-'));
  const commandDir = join(home, 'custom-bin');
  const command = join(commandDir, 'playwright-mcp');
  const stateFile = join(home, 'browser-dock', 'state.json');
  await mkdir(commandDir, { recursive: true });
  await writeFile(command, `#!/usr/bin/env node
const readline = require('node:readline');
function send(id, content) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result: { content } }) + '\\n'); }
readline.createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', (line) => {
  const message = JSON.parse(line);
  const name = message.params?.name;
  if (name === 'browser_navigate') setTimeout(() => send(message.id, [{ type: 'text', text: '- Page URL: https://example.com/\\n- Page Title: 自定义命令' }]), 50);
  else if (name === 'browser_tabs') send(message.id, [{ type: 'text', text: '- 0: (current) [自定义命令](https://example.com/)' }]);
  else if (name === 'browser_take_screenshot') send(message.id, [{ type: 'text', text: '- Page URL: https://example.com/\\n- Page Title: 自定义命令' }, { type: 'image', data: '/9j/2Q==', mimeType: 'image/jpeg' }]);
  else if (name === 'browser_close') send(message.id, [{ type: 'text', text: 'closed' }]);
});
`, { mode: 0o700 });
  await chmod(command, 0o700);
  await mkdir(join(home, 'browser-dock'), { recursive: true });
  await writeFile(join(home, 'browser-dock', 'deployment.json'), JSON.stringify({ playwrightCommand: command, profile: 'web' }));
  const child = spawn(process.execPath, [proxyPath], { env: { ...process.env, DSH_HOME: home }, stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (data) => { stderr += data; });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      await new Promise((resolve) => {
        const timeout = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 2000);
        child.once('exit', () => { clearTimeout(timeout); resolve(); });
        child.kill('SIGTERM');
      });
    }
    await rm(home, { recursive: true, force: true });
  });
  await waitFor(async () => (await readJson(stateFile))?.status === 'idle', `custom command proxy did not initialize: ${stderr}`);
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'browser_navigate', arguments: { url: 'https://example.com/' } } })}\n`);
  const ready = await waitFor(async () => {
    const value = await readJson(stateFile);
    return value?.status === 'ready' ? value : null;
  }, 'custom playwrightCommand did not publish a frame');
  assert.equal(ready.active, true);
  assert.equal(ready.title, '自定义命令');
});
