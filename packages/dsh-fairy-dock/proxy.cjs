#!/usr/bin/env node
'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { createFairyDiagnostics } = require('dsh-fairy-contracts/client-diagnostics');
const stderr = (value) => process.stderr.write(`${value}\n`);
const diagnostics = createFairyDiagnostics('dsh-fairy-dock', { info: stderr, warn: stderr, error: stderr });

process.on('uncaughtExceptionMonitor', (error, origin) => {
  diagnostics.error('proxy.top-level', error, { origin });
});

const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
const runtimeDir = path.join(dshHome, 'browser-dock');
const suppliedArgs = process.argv.slice(2);
if (suppliedArgs.some((arg) => arg === '--port' || arg.startsWith('--port='))) {
  stderr('Fairy 浏览器代理只支持 MCP stdio；请移除 --port。');
  process.exit(1);
}
const { Config } = require('./deployment-config.cjs');
let rawConfig;
try { rawConfig = JSON.parse(fs.readFileSync(path.join(runtimeDir, 'deployment.json'), 'utf8')); }
catch (error) { if (error.code !== 'ENOENT') { stderr('浏览器部署配置读取失败'); process.exit(1); } }
const checkedConfig = Config['~standard'].validate(rawConfig);
if (checkedConfig.issues) { stderr(checkedConfig.issues.map((issue) => issue.message).join('；')); process.exit(1); }
const deployment = checkedConfig.value;
const stateFile = path.join(runtimeDir, 'state.json');
const executionOwnerFile = path.join(runtimeDir, 'execution-owner.json');
let ownerSessionId = process.env.DSH_SESSION_ID || null;
const legacyFrameFile = path.join(runtimeDir, 'frame.jpg');
const commandFile = path.join(runtimeDir, 'command.json');
const commandFileName = path.basename(commandFile);
const commandDir = path.join(runtimeDir, 'commands');
const lockDir = path.join(runtimeDir, 'proxy-lock');
const instanceId = `${process.pid}-${require('node:crypto').randomUUID()}`;
let ownsRuntime = false;
const commandRescanMs = deployment.commandRescanMs;
const playwrightCommand = deployment.playwrightCommand || path.join(dshHome, 'profiles', deployment.profile, 'node_modules', '.bin', 'playwright-mcp');
function argument(name) {
  const index = suppliedArgs.indexOf(name);
  return index >= 0 ? suppliedArgs[index + 1] : suppliedArgs.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1);
}
const userDataDir = argument('--user-data-dir') || path.join(dshHome, 'playwright-profile');
const serverArgs = argument('--user-data-dir') ? suppliedArgs : [...suppliedArgs, '--user-data-dir', userDataDir];
const shareableProfile = !suppliedArgs.includes('--isolated') && !argument('--cdp-endpoint') &&
  !argument('--extension') && (!argument('--browser') || argument('--browser') === 'chrome');
const captureActions = new Set([
  'browser_navigate', 'browser_navigate_back', 'browser_click', 'browser_type',
  'browser_fill_form', 'browser_press_key', 'browser_select_option', 'browser_drag',
  'browser_drop', 'browser_file_upload', 'browser_handle_dialog', 'browser_resize',
  'browser_tabs', 'browser_wait_for', 'browser_run_code_unsafe', 'browser_evaluate',
  'browser_snapshot', 'browser_take_screenshot', 'browser_hover',
]);
const humanPattern = /(?:captcha|验证码|人机验证|verify (?:that )?you are human|sign[ -]?in|log[ -]?in|登录|two[ -]?factor|2fa|authentication code)/i;

fs.mkdirSync(runtimeDir, { recursive: true, mode: 0o700 });
try { fs.chmodSync(runtimeDir, 0o700); } catch {}
// 单个代理拥有整个运行目录；第二个进程不得清理第一个进程的文件。
try {
  fs.mkdirSync(lockDir, { mode: 0o700 });
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  let owner;
  try { owner = JSON.parse(fs.readFileSync(path.join(lockDir, 'owner.json'), 'utf8')); } catch {}
  let alive = true;
  if (owner?.pid) {
    try { process.kill(owner.pid, 0); } catch (error) { alive = error.code !== 'ESRCH'; }
  }
  if (alive) {
    diagnostics.error('proxy.lock', new Error('已有浏览器代理运行，拒绝重复启动'), {});
    process.exit(1);
  }
  fs.rmSync(lockDir, { recursive: true });
  fs.mkdirSync(lockDir, { mode: 0o700 });
}
fs.writeFileSync(path.join(lockDir, 'owner.json'), JSON.stringify({ pid: process.pid, instanceId }), { mode: 0o600 });
ownsRuntime = true;
fs.mkdirSync(commandDir, { recursive: true, mode: 0o700 });

let revision = 0;
let frameRevision = 0;
let state = inactiveState();
let internalSequence = 0;
let captureRequested = false;
let captureRunning = false;
let captureHint = '';
let closed = false;
let captureGeneration = 0;
let commandChain = Promise.resolve();
let commandSignature = '';
const internalIdPrefix = `dsh-fairy-dock:${process.pid}:`;
const clientCalls = new Map();
const internalCalls = new Map();

function inactiveState(extra = {}) {
  return {
    active: false,
    loading: false,
    status: 'idle',
    url: '',
    title: '',
    tabs: [],
    currentTab: -1,
    frameRevision,
    takeoverAvailable: false,
    takeoverConsumed: false,
    ownerSessionId,
    instanceId,
    error: null,
    updatedAt: Date.now(),
    ...extra,
  };
}

function atomicWrite(file, data, mode = 0o600) {
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, data, { mode });
  fs.renameSync(temporary, file);
  try { fs.chmodSync(file, mode); } catch {}
}

function frameFile(revisionValue) {
  return path.join(runtimeDir, `frame-${revisionValue}.jpg`);
}

function removeFrameFiles(keepNewest = 0) {
  let frames = [];
  try {
    frames = fs.readdirSync(runtimeDir)
      .map((name) => ({ name, revision: Number(name.match(/^frame-(\d+)\.jpg$/)?.[1]) }))
      .filter((entry) => Number.isSafeInteger(entry.revision))
      .sort((left, right) => right.revision - left.revision);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  for (const entry of frames.slice(keepNewest)) {
    try { fs.unlinkSync(path.join(runtimeDir, entry.name)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  try { fs.unlinkSync(legacyFrameFile); } catch (error) { if (error.code !== 'ENOENT') throw error; }
}

function publish(patch = {}) {
  if (closed || !ownsRuntime) return;
  revision += 1;
  state = { ...state, ...patch, revision, updatedAt: Date.now() };
  atomicWrite(stateFile, JSON.stringify(state));
}

function removeRuntimeFiles() {
  if (!ownsRuntime) return;
  removeFrameFiles();
  for (const file of [stateFile, commandFile]) {
    try { fs.unlinkSync(file); } catch (error) { if (error.code !== 'ENOENT') diagnostics.error('proxy.cleanup', error, { file: path.basename(file) }); }
  }
  for (const name of fs.readdirSync(commandDir)) {
    if (name.endsWith('.json')) fs.unlinkSync(path.join(commandDir, name));
  }
}

function releaseRuntime() {
  if (!ownsRuntime) return;
  removeRuntimeFiles();
  const owner = JSON.parse(fs.readFileSync(path.join(lockDir, 'owner.json'), 'utf8'));
  if (owner.instanceId === instanceId) fs.rmSync(lockDir, { recursive: true });
  ownsRuntime = false;
}

function key(id) {
  return `${typeof id}:${JSON.stringify(id)}`;
}

function sendToServer(message) {
  if (!child.stdin.destroyed && child.stdin.writable) {
    try { child.stdin.write(`${JSON.stringify(message)}\n`); }
    catch (error) { diagnostics.warn('proxy.child.write', {}, error); }
  }
}

function internalCall(name, args) {
  return new Promise((resolve, reject) => {
    if (closed || !child.stdin.writable) return reject(new Error('Playwright 不可用'));
    const id = `${internalIdPrefix}${++internalSequence}`;
    const timeout = setTimeout(() => {
      internalCalls.delete(key(id));
      reject(new Error(`${name} timed out`));
    }, deployment.internalTimeoutMs);
    internalCalls.set(key(id), {
      resolve: (message) => {
        clearTimeout(timeout);
        const error = message.error?.message || (message.result?.isError && (textContent(message) || `${name} failed`));
        if (error) reject(new Error(error));
        else resolve(message);
      },
      reject: (error) => { clearTimeout(timeout); reject(error); },
      timeout,
    });
    sendToServer({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
  });
}

function textContent(message) {
  return (message?.result?.content || [])
    .filter((block) => block?.type === 'text')
    .map((block) => block.text || '')
    .join('\n');
}

function parseTabs(message) {
  const text = textContent(message);
  const tabs = [];
  for (const line of text.split('\n')) {
    const match = line.match(/^-\s+(\d+):(?:(\s+\(current\)))?\s+\[(.*)\]\((.*)\)(?:\s+\[crashed\])?$/);
    if (!match) continue;
    tabs.push({ index: Number(match[1]), current: Boolean(match[2]), title: match[3], url: match[4] });
  }
  return tabs;
}

function pageFromText(text) {
  const url = text.match(/^- Page URL:\s*(.+)$/m)?.[1]?.trim();
  const title = text.match(/^- Page Title:\s*(.+)$/m)?.[1]?.trim();
  return { url, title };
}

function cleanText(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function searchText(url) {
  try {
    const parsed = new URL(url);
    for (const key of ['q', 'query', 'wd', 'word', 'search_query']) {
      const value = cleanText(parsed.searchParams.get(key));
      if (value) return value;
    }
  } catch {}
  return '';
}

function displayTitle(url, title) {
  const query = searchText(url);
  if (query) return query;
  const value = cleanText(title);
  return /^(?:about:blank|blank page|new tab|new page|untitled|新标签页|空白页)$/i.test(value) ? '' : value;
}

function isPresentablePage(url, title) {
  const value = cleanText(url).toLowerCase();
  if (!value || value === 'about:blank' || value.startsWith('chrome://newtab') || value.startsWith('edge://newtab')) return false;
  return Boolean(displayTitle(url, title));
}

function requestCapture(hint = '') {
  if (closed) return;
  captureRequested = true;
  captureHint = `${captureHint}\n${hint}`.slice(-16_000);
  if (!captureRunning) void drainCapture();
}

async function drainCapture() {
  captureRunning = true;
  while (captureRequested && !closed) {
    const startedAt = diagnostics.start();
    captureRequested = false;
    const hint = captureHint;
    const generation = captureGeneration;
    const valid = () => !closed && generation === captureGeneration;
    captureHint = '';
    try {
      const tabsMessage = await internalCall('browser_tabs', { action: 'list' });
      if (!valid()) continue;
      const tabs = parseTabs(tabsMessage);
      if (!tabs.length) {
        removeFrameFiles();
        publish(inactiveState());
        continue;
      }
      const current = tabs.find((tab) => tab.current) || tabs[0];
      const screenshot = await internalCall('browser_take_screenshot', { type: 'jpeg', scale: 'css' });
      if (!valid()) continue;
      const image = (screenshot?.result?.content || []).find((block) => block?.type === 'image' && typeof block.data === 'string');
      if (!image) throw new Error('Playwright returned no screenshot image');
      const screenshotPage = pageFromText(textContent(screenshot));
      const url = screenshotPage.url || current.url || '';
      const title = displayTitle(url, screenshotPage.title || current.title || '');
      if (!isPresentablePage(url, title)) {
        removeFrameFiles();
        frameRevision += 1;
        publish(inactiveState({ status: 'waiting', frameRevision }));
        continue;
      }
      frameRevision += 1;
      atomicWrite(frameFile(frameRevision), Buffer.from(image.data, 'base64'));
      removeFrameFiles(4);
      const displayTabs = tabs
        .map((tab) => ({ ...tab, title: displayTitle(tab.url, tab.title) }))
        .filter((tab) => isPresentablePage(tab.url, tab.title));
      const needsHuman = humanPattern.test(`${hint}\n${textContent(tabsMessage)}\n${textContent(screenshot)}`);
      publish({
        active: true,
        loading: false,
        status: 'ready',
        url,
        title,
        tabs: displayTabs,
        currentTab: current.index,
        frameRevision,
        takeoverAvailable: needsHuman && shareableProfile,
        takeoverConsumed: needsHuman ? state.takeoverConsumed : false,
        error: null,
      });
    } catch (error) {
      if (!valid()) continue;
      diagnostics.error('proxy.capture', error, { active: state.active });
      if (state.active && state.frameRevision > 0 && fs.existsSync(frameFile(state.frameRevision))) {
        publish({ loading: false, status: 'error', error: error.message });
      } else {
        publish(inactiveState({ status: 'error', error: error.message, frameRevision }));
      }
    } finally {
      diagnostics.metric('proxy.capture', startedAt, { active: state.active });
    }
  }
  captureRunning = false;
}

async function closeBrowser(reason = 'closed') {
  captureGeneration += 1;
  captureRequested = false;
  try { await internalCall('browser_close', {}); }
  catch (error) {
    publish({ loading: false, status: 'error', error: error.message });
    throw error;
  }
  if (closed) return;
  removeFrameFiles();
  frameRevision += 1;
  publish(inactiveState({ status: reason, frameRevision }));
}

async function externalTakeover(command) {
  if (!state.active || !state.takeoverAvailable || state.takeoverConsumed || command.revision !== state.revision) return;
  if (!shareableProfile) throw new Error('当前启动模式无法共享浏览器登录态');
  const executable = deployment.browserExecutable || process.env.DSH_FAIRY_BROWSER_EXECUTABLE || (
    process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' :
    process.platform === 'win32' ? path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google/Chrome/Application/chrome.exe') :
    '/usr/bin/google-chrome'
  );
  fs.accessSync(executable, fs.constants.X_OK);
  const previous = { ...state };
  const url = state.url || 'about:blank';
  publish({ loading: true, status: 'handoff', takeoverConsumed: true });
  try { await closeBrowser('handoff'); }
  catch (error) {
    publish({ takeoverConsumed: false });
    throw error;
  }
  try {
    const browser = spawn(executable, [`--user-data-dir=${userDataDir}`, '--new-window', url], { detached: true, stdio: 'ignore' });
    await new Promise((resolve, reject) => { browser.once('spawn', resolve); browser.once('error', reject); });
    browser.on('error', (error) => diagnostics.error('proxy.handoff', error, {}));
    browser.unref();
  } catch (error) {
    try {
      await internalCall('browser_navigate', { url });
      publish({ ...previous, status: 'error', loading: false, takeoverConsumed: false, error: error.message });
      requestCapture();
    } catch (restoreError) { publish(inactiveState({ status: 'error', error: restoreError.message })); }
    throw error;
  }
}

async function handleCommand(command) {
  if (!command || typeof command !== 'object') return;
  if (command.instanceId && command.instanceId !== instanceId) return;
  if (state.ownerSessionId && command.ownerSessionId !== state.ownerSessionId && command.action !== 'bind' && command.reason !== 'plugin-unload') return;
  if (command.action === 'bind' && state.active && state.ownerSessionId == null && typeof command.sessionId === 'string') {
    let executionOwner;
    try { executionOwner = JSON.parse(fs.readFileSync(executionOwnerFile, 'utf8')); } catch {}
    if (executionOwner?.instanceId !== instanceId || executionOwner?.sessionId !== command.sessionId) return;
    ownerSessionId = command.sessionId;
    publish({ ownerSessionId: command.sessionId });
    return;
  }
  if (command.action === 'close') {
    if (command.ownerSessionId && state.ownerSessionId && command.ownerSessionId !== state.ownerSessionId) return;
    await closeBrowser(command.reason || 'closed');
    return;
  }
  if (command.action === 'takeover') await externalTakeover(command);
}

function pollLegacyCommand() {
  let stat;
  try { stat = fs.statSync(commandFile); } catch (error) { if (error.code === 'ENOENT') return; throw error; }
  const signature = `${stat.mtimeMs}:${stat.size}`;
  if (signature === commandSignature) return;
  commandSignature = signature;
  try {
    const command = JSON.parse(fs.readFileSync(commandFile, 'utf8'));
    try { fs.unlinkSync(commandFile); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    commandSignature = '';
    enqueueCommand(command);
  }
  catch (error) { diagnostics.warn('proxy.control.parse', {}, error); }
}
function enqueueCommand(command) {
  commandChain = commandChain.then(() => closed ? undefined : handleCommand(command))
    .catch((error) => diagnostics.error('proxy.control.command', error, { action: command.action || 'unknown' }));
}
function pollCommands() {
  if (closed) return;
  for (const name of fs.readdirSync(commandDir).filter((name) => name.endsWith('.json')).sort()) {
    const file = path.join(commandDir, name);
    try {
      const command = JSON.parse(fs.readFileSync(file, 'utf8'));
      fs.unlinkSync(file);
      enqueueCommand(command);
    } catch (error) { diagnostics.warn('proxy.control.parse', {}, error); }
  }
  pollLegacyCommand();
}

removeRuntimeFiles();
publish(inactiveState());

/** 只读文件头两字节，避免为了判断 shebang 把整个可执行文件读进内存。 */
function hasShebang(file) {
  let descriptor;
  try {
    descriptor = fs.openSync(file, 'r');
    const head = Buffer.alloc(2);
    return fs.readSync(descriptor, head, 0, 2, 0) === 2 && head[0] === 0x23 && head[1] === 0x21;
  } catch { return false; } finally {
    if (descriptor !== undefined) try { fs.closeSync(descriptor); } catch {}
  }
}

let launchCommand = playwrightCommand;
let launchArgs = serverArgs;
if (process.platform === 'win32') {
  try {
    const packageDir = path.join(path.dirname(path.dirname(playwrightCommand)), '@playwright', 'mcp');
    const manifest = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8'));
    const entry = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.['playwright-mcp'];
    if (!entry) throw new Error('Playwright 包没有 playwright-mcp 入口');
    launchCommand = process.execPath;
    launchArgs = [path.join(packageDir, entry), ...serverArgs];
  } catch (error) {
    // 配置允许任意可执行文件路径：没有 npm 包布局时不能拒绝启动。
    // 脚本用 node 执行（Windows 不认 shebang），其余保持直接 spawn，由子进程错误决定下一步。
    diagnostics.warn('proxy.child.fallback', {}, error);
    if (hasShebang(playwrightCommand)) {
      launchCommand = process.execPath;
      launchArgs = [playwrightCommand, ...serverArgs];
    }
  }
}
const child = spawn(launchCommand, launchArgs, { stdio: ['pipe', 'pipe', 'pipe'] });
child.on('error', (error) => {
  diagnostics.error('proxy.child.start', error, {});
  shutdown('SIGTERM');
});
child.stderr.pipe(process.stderr);

const clientInput = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
clientInput.on('line', (line) => {
  let message;
  try { message = JSON.parse(line); } catch { child.stdin.write(`${line}\n`); return; }
  if (message?.method === 'tools/call' && message.id !== undefined) {
    const name = message.params?.name;
    let executionOwner;
    try { executionOwner = JSON.parse(fs.readFileSync(executionOwnerFile, 'utf8')); } catch {}
    const caller = executionOwner?.instanceId === instanceId ? executionOwner.sessionId : ownerSessionId;
    if (state.active && state.ownerSessionId && caller !== state.ownerSessionId) {
      process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32000, message: '浏览器属于其他会话' } })}\n`);
      return;
    }
    if (typeof caller === 'string' && caller !== ownerSessionId) {
      captureGeneration += 1;
      ownerSessionId = caller;
      publish({ ownerSessionId });
    }
    clientCalls.set(key(message.id), name);
    if (captureActions.has(name)) {
      if (state.active && state.frameRevision > 0 && fs.existsSync(frameFile(state.frameRevision))) {
        publish({ loading: true, status: 'loading', error: null });
      } else {
        publish(inactiveState({ loading: true, status: 'starting', frameRevision }));
      }
    }
  }
  sendToServer(message);
});

readline.createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', (line) => {
  let message;
  try { message = JSON.parse(line); } catch { stderr(line); return; }
  const internal = message.id === undefined ? null : internalCalls.get(key(message.id));
  if (internal) {
    internalCalls.delete(key(message.id));
    internal.resolve(message);
    return;
  }
  // A timed-out internal call can still receive a late server response. Its
  // private ID must never escape onto the client-facing JSON-RPC stream.
  if (typeof message.id === 'string' && message.id.startsWith(internalIdPrefix)) return;
  process.stdout.write(`${line}\n`);
  if (message.id === undefined) return;
  const callKey = key(message.id);
  const name = clientCalls.get(callKey);
  clientCalls.delete(callKey);
  if (name === 'browser_close' && !message.error && !message.result?.isError) {
    captureGeneration += 1;
    captureRequested = false;
    try { removeFrameFiles(); } catch {}
    frameRevision += 1;
    publish(inactiveState({ status: 'closed', frameRevision }));
  } else if (captureActions.has(name) && !message.error && !message.result?.isError) {
    const hint = textContent(message);
    requestCapture(hint);
  }
});

const checkCommands = () => {
  try { pollCommands(); } catch (error) { diagnostics.error('proxy.control.poll', error, {}); }
};

let commandWatcher = null;
try {
  // Commands are atomically renamed into the stable runtime directory. Use
  // directory events for normal low-latency delivery and keep only a slow
  // reconciliation timer for platforms that can drop filesystem events.
  commandWatcher = fs.watch(runtimeDir, (event, filename) => {
    if ((event === 'change' || event === 'rename') && [commandFileName, 'commands'].includes(String(filename || ''))) checkCommands();
  });
  commandWatcher.on('error', (error) => {
    diagnostics.warn('proxy.control.watch', { fallback_rescan_ms: commandRescanMs }, error);
    commandWatcher?.close();
    commandWatcher = null;
  });
} catch (error) {
  diagnostics.warn('proxy.control.watch', { fallback_rescan_ms: commandRescanMs }, error);
}
const commandTimer = setInterval(checkCommands, commandRescanMs);
commandTimer.unref?.();
const queueWatcher = fs.watch(commandDir, checkCommands);
queueWatcher.on('error', (error) => diagnostics.warn('proxy.control.watch', {}, error));

function shutdown(signal) {
  if (closed) return;
  closed = true;
  captureGeneration += 1;
  queueWatcher.close();
  clearInterval(commandTimer);
  commandWatcher?.close();
  commandWatcher = null;
  for (const call of internalCalls.values()) {
    clearTimeout(call.timeout);
    call.reject(Object.assign(new Error(`Browser Dock shutting down (${signal})`), { code: 'proxy-shutdown' }));
  }
  internalCalls.clear();
  clientCalls.clear();
  releaseRuntime();
  if (!child.killed) child.kill(signal);
  setTimeout(() => process.exit(0), 250);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
clientInput.on('close', () => shutdown('SIGTERM'));
process.on('exit', releaseRuntime);
child.on('exit', (code, signal) => {
  closed = true;
  captureGeneration += 1;
  queueWatcher.close();
  clearInterval(commandTimer);
  commandWatcher?.close();
  commandWatcher = null;
  for (const call of internalCalls.values()) {
    clearTimeout(call.timeout);
    call.reject(Object.assign(new Error('Playwright process exited'), { code: 'proxy-child-exited' }));
  }
  internalCalls.clear();
  clientCalls.clear();
  releaseRuntime();
  process.exit(code ?? (signal ? 1 : 0));
});
