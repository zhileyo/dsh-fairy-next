import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';

const require = createRequire(new URL('../proxy.cjs', import.meta.url));
const source = fs.readFileSync(new URL('../proxy.cjs', import.meta.url), 'utf8');
const settle = async () => { for (let index = 0; index < 16; index++) await Promise.resolve(); };

function harness(t, args = []) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dock-runtime-'));
  const input = [];
  const stdout = [];
  const stderr = [];
  const spawned = [];
  const timers = new Set();
  const processDouble = new EventEmitter();
  Object.assign(processDouble, {
    pid: process.pid, platform: process.platform, execPath: process.execPath,
    env: { DSH_HOME: home, DSH_SESSION_ID: 'session-A' },
    argv: ['node', 'proxy.cjs', ...args],
    stdin: {}, stdout: { write: (data) => stdout.push(data) },
    stderr: { write: (data) => stderr.push(data) }, exit() {}, kill() {},
  });
  const child = new EventEmitter();
  child.stdin = { writable: true, destroyed: false, write: (data) => child.onWrite?.(JSON.parse(data)) };
  child.stdout = {};
  child.stderr = { pipe() {} };
  child.kill = () => { child.killed = true; };
  const sandbox = {
    process: processDouble, Buffer, URL, performance,
    setTimeout(callback) { const timer = { callback }; timers.add(timer); return timer; },
    clearTimeout(timer) { timers.delete(timer); },
    setInterval() { return { unref() {} }; }, clearInterval() {},
    require(name) {
      if (name === 'node:child_process') return { spawn(...args) {
        spawned.push(args);
        if (spawned.length > 1) {
          if (sandbox.launchError) throw new Error('launcher failed');
          const browser = new EventEmitter();
          browser.unref = () => {};
          queueMicrotask(() => browser.emit('spawn'));
          return browser;
        }
        return child;
      } };
      if (name === 'node:readline') return { createInterface() { const emitter = new EventEmitter(); input.push(emitter); return emitter; } };
      return require(name);
    },
  };
  vm.runInNewContext(`${source}\nglobalThis.api = { requestCapture, closeBrowser, shutdown, handleCommand, pollCommands, get state() { return state; } };`, sandbox);
  t.after(() => { sandbox.api.shutdown('SIGTERM'); fs.rmSync(home, { recursive: true, force: true }); });
  const reply = (request, result, error) => input[1].emit('line', JSON.stringify({ jsonrpc: '2.0', id: request.id, ...(error ? { error } : { result }) }));
  const normal = (request) => {
    const name = request.params.name;
    reply(request, { content: name === 'browser_tabs'
      ? [{ type: 'text', text: '- 0: (current) [Login](https://example.com/login)' }]
      : name === 'browser_take_screenshot'
        ? [{ type: 'image', data: '/9j/2Q==' }, { type: 'text', text: '- Page URL: https://example.com/login\n- Page Title: Login' }]
        : [{ type: 'text', text: 'done' }] });
  };
  child.onWrite = normal;
  return { ...sandbox, sandbox, api: sandbox.api, home, input, stdout, stderr, spawned, child, reply, normal };
}

test('截图诊断只写stderr，非JSON子进程日志不进入MCP stdout', async (t) => {
  const h = harness(t);
  h.api.requestCapture(); await settle();
  assert.equal(h.api.state.active, true);
  assert.equal(h.stdout.length, 0);
  assert.ok(h.stderr.some((line) => line.includes('proxy.capture')));
  h.input[1].emit('line', 'child debug log');
  assert.equal(h.stdout.length, 0);
  h.input[1].emit('line', '{"jsonrpc":"2.0","id":1,"result":{}}');
  assert.equal(JSON.parse(h.stdout[0]).jsonrpc, '2.0');
});

test('接管预检失败保留浏览器，启动失败恢复原页面', async (t) => {
  for (const failure of ['preflight', 'launch', 'none']) {
    const h = harness(t);
    h.process.env.DSH_FAIRY_BROWSER_EXECUTABLE = failure === 'preflight' ? '/missing/browser' : process.execPath;
    h.sandbox.launchError = failure === 'launch';
    h.api.requestCapture('login'); await settle();
    const command = { action: 'takeover', ownerSessionId: 'session-A', revision: h.api.state.revision };
    if (failure !== 'none') {
      await assert.rejects(h.api.handleCommand(command));
      await settle();
      assert.equal(h.api.state.active, true);
      assert.equal(h.api.state.takeoverConsumed, false);
    } else {
      await h.api.handleCommand(command);
      assert.ok(h.spawned[1][1].includes(`--user-data-dir=${path.join(h.home, 'playwright-profile')}`));
      assert.equal(h.api.state.active, false);
    }
  }
});

test('关闭与卸载使在途截图失效，晚到结果不会复活状态文件', async (t) => {
  for (const shutdown of [false, true]) {
    const h = harness(t);
    let pending;
    h.child.onWrite = (request) => {
      if (request.params.name === 'browser_take_screenshot') pending = request;
      else h.normal(request);
    };
    h.api.requestCapture(); await settle();
    assert.ok(pending);
    if (shutdown) h.api.shutdown('SIGTERM');
    else await h.api.closeBrowser('user-close');
    h.normal(pending); await settle();
    assert.equal(h.api.state.active, false);
    if (shutdown) assert.equal(fs.existsSync(path.join(h.home, 'browser-dock/state.json')), false);
  }
});

test('协议错误和工具错误均拒绝关闭，保留实际活动画面', async (t) => {
  for (const toolError of [false, true]) {
    const h = harness(t);
    h.api.requestCapture(); await settle();
    h.child.onWrite = (request) => h.reply(request,
      { isError: true, content: [{ type: 'text', text: 'close failed' }] },
      toolError ? undefined : { code: -32000, message: 'close failed' });
    await assert.rejects(h.api.closeBrowser(), /close failed/);
    assert.equal(h.api.state.active, true);
    assert.equal(h.api.state.status, 'error');
  }
});

test('两条控制命令串行消费，其他会话的关闭无效', async (t) => {
  const h = harness(t);
  h.api.requestCapture(); await settle();
  await h.api.handleCommand({ action: 'close', ownerSessionId: 'session-B' });
  assert.equal(h.api.state.active, true);
  const dir = path.join(h.home, 'browser-dock/commands');
  fs.writeFileSync(path.join(dir, '1.json'), JSON.stringify({ action: 'close', ownerSessionId: 'session-B' }));
  fs.writeFileSync(path.join(dir, '2.json'), JSON.stringify({ action: 'close', ownerSessionId: 'session-A' }));
  h.api.pollCommands(); await settle();
  assert.equal(h.api.state.active, false);
  assert.equal(fs.readdirSync(dir).length, 0);
});

test('默认和等号形式profile同时用于自动化，隔离模式禁止接管', async (t) => {
  for (const args of [[], ['--user-data-dir=/custom-profile'], ['--isolated']]) {
    const h = harness(t, args);
    h.api.requestCapture(); await settle();
    const actual = h.spawned[0][1];
    if (!args.length) assert.ok(actual.includes(path.join(h.home, 'playwright-profile')));
    else assert.ok(actual.includes(args[0]));
    if (args.includes('--isolated')) assert.equal(h.api.state.takeoverAvailable, false);
  }
});
