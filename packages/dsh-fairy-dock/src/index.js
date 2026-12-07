import { randomBytes, randomUUID } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, watch, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createFairyDiagnostics } from 'dsh-fairy-contracts/diagnostics';
import deployment from '../deployment-config.cjs';

const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh');
const RUNTIME_DIR = join(DSH_HOME, 'browser-dock');
const STATE_FILE = join(RUNTIME_DIR, 'state.json');
const COMMAND_FILE = join(RUNTIME_DIR, 'command.json');
const COMMAND_DIR = join(RUNTIME_DIR, 'commands');
let commandSequence = 0;
const CONTROL_TOKEN_FILE = join(RUNTIME_DIR, 'control-token');
const EXECUTION_OWNER_FILE = join(RUNTIME_DIR, 'execution-owner.json');
const MAX_CONTROL_BYTES = 2048;
const appliedContexts = new WeakSet();
const diagnostics = createFairyDiagnostics('dsh-fairy-dock');

function json(res, status, value) {
  if (res.writableEnded || res.destroyed) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(value));
}

function readState() {
  try {
    const value = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
    return value && typeof value === 'object' ? value : { active: false, status: 'idle', revision: 0 };
  } catch (error) {
    if (error?.code !== 'ENOENT') diagnostics.warn('state.read', { file: 'state.json' }, error);
    return { active: false, status: 'idle', revision: 0 };
  }
}

function frameFile(revision) {
  return join(RUNTIME_DIR, `frame-${revision}.jpg`);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let length = 0;
    req.on('data', (chunk) => {
      length += chunk.length;
      if (length > MAX_CONTROL_BYTES) {
        reject(new Error('control body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { reject(new Error('invalid JSON')); }
    });
    req.on('error', reject);
    req.on('timeout', () => { reject(new Error('control body timeout')); req.destroy(); });
    req.on('aborted', () => reject(new Error('control body aborted')));
  });
}

function writeCommand(command) {
  mkdirSync(COMMAND_DIR, { recursive: true, mode: 0o700 });
  const nonce = `${String(Date.now()).padStart(16, '0')}-${String(++commandSequence).padStart(8, '0')}-${randomUUID()}`;
  const file = join(COMMAND_DIR, `${nonce}.json`);
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, JSON.stringify({ ...command, instanceId: readState().instanceId, nonce }), { mode: 0o600 });
  renameSync(temporary, file);
}

function writeControlToken() {
  const token = randomBytes(32).toString('hex');
  const temporary = `${CONTROL_TOKEN_FILE}.${process.pid}.tmp`;
  mkdirSync(RUNTIME_DIR, { recursive: true, mode: 0o700 });
  try {
    writeFileSync(temporary, token, { encoding: 'utf8', mode: 0o600 });
    renameSync(temporary, CONTROL_TOKEN_FILE);
    return token;
  } catch (error) {
    if (existsSync(temporary)) unlinkSync(temporary);
    throw error;
  }
}

export const name = 'dsh-fairy-dock';

export const Config = deployment.Config;
export function apply(ctx, input) {
  const checked = Config['~standard'].validate(input);
  if (checked.issues) throw new TypeError(checked.issues[0].message);
  return diagnostics.guard('apply', () => {
  if (appliedContexts.has(ctx)) return;
  const controlToken = writeControlToken();
  const configFile = join(RUNTIME_DIR, 'deployment.json');
  const configTemporary = `${configFile}.${randomUUID()}.tmp`;
  writeFileSync(configTemporary, JSON.stringify(checked.value), { mode: 0o600 });
  renameSync(configTemporary, configFile);
  appliedContexts.add(ctx);
  const stateClients = new Set();
  const lifetime = new AbortController();
  let browserExecution = Promise.resolve();
  // rc.2 的 MCP wire 不携带会话身份；从公开工具管道的 Agent.id 在调用前落盘。
  // 不能用当前可见页面推断调用者，否则切换会话会认领他人的浏览器。
  ctx.on?.('tools/execute', async (execution, next) => {
    if (!/^mcp__.*__browser_/.test(execution.name) || typeof execution.agent?.id !== 'string') return next();
    const previous = browserExecution;
    let release;
    browserExecution = new Promise((resolve) => { release = resolve; });
    await previous;
    try {
      lifetime.signal.throwIfAborted();
      execution.signal?.throwIfAborted();
      const state = readState();
      if (!state.instanceId) return await next();
      const browserBusy = state.active || ['starting', 'loading', 'waiting', 'handoff'].includes(state.status);
      if (browserBusy && state.ownerSessionId && state.ownerSessionId !== execution.agent.id) {
        throw new Error('浏览器属于其他会话，请先在所属会话关闭浏览器');
      }
      const temporary = `${EXECUTION_OWNER_FILE}.${randomUUID()}.tmp`;
      writeFileSync(temporary, JSON.stringify({ sessionId: execution.agent.id, instanceId: state.instanceId }), { mode: 0o600 });
      renameSync(temporary, EXECUTION_OWNER_FILE);
      return await next();
    } finally { release(); }
  });
  let stateWatcher = null;
  let watcherAvailable = false;
  let watcherErrorReported = false;
  const closeStateClients = () => {
    stateClients.forEach((res) => {
      if (!res.writableEnded && !res.destroyed) res.end();
    });
    stateClients.clear();
  };
  const disableWatcher = (error) => {
    watcherAvailable = false;
    stateWatcher?.close();
    stateWatcher = null;
    closeStateClients();
    if (error && !watcherErrorReported) {
      watcherErrorReported = true;
      diagnostics.warn('state.watch', { fallback_poll_ms: 800 }, error);
    }
  };
  const notifyClients = () => {
    stateClients.forEach((res) => {
      if (res.writableEnded || res.destroyed) stateClients.delete(res);
      else res.write('event: state\ndata: changed\n\n');
    });
  };

  ctx.effect(() => {
    try {
      // The proxy publishes with atomic rename, so watch the stable directory
      // instead of the replaceable state.json inode.
      stateWatcher = watch(RUNTIME_DIR, (event, filename) => {
        if ((event === 'change' || event === 'rename') && String(filename || '') === 'state.json') notifyClients();
      });
      watcherAvailable = true;
      diagnostics.metric('state.watch.start', diagnostics.start(), { implementation: 'fs.watch' });
      stateWatcher.on('error', disableWatcher);
    } catch (error) {
      disableWatcher(error);
    }
    return () => disableWatcher();
  }, 'dsh-fairy-dock state watcher');

  ctx.effect(() => () => {
    lifetime.abort();
    try {
      if (existsSync(STATE_FILE)) writeCommand({ action: 'close', reason: 'plugin-unload' });
      else if (existsSync(COMMAND_FILE)) unlinkSync(COMMAND_FILE);
    } catch (error) {
      diagnostics.warn('lifecycle.cleanup', {}, error);
    } finally {
      try {
        if (existsSync(CONTROL_TOKEN_FILE) && readFileSync(CONTROL_TOKEN_FILE, 'utf8') === controlToken) unlinkSync(CONTROL_TOKEN_FILE);
      } catch (error) {
        diagnostics.warn('lifecycle.token_cleanup', {}, error);
      }
    }
    appliedContexts.delete(ctx);
  }, 'dsh-fairy-dock lifecycle');

  ctx.inject(['webServer', 'connection'], (scope) => {
    const register = (route) => scope.webServer.register({
      ...route,
      handler: async (req, res) => {
        const rejected = typeof scope.connection?.requestRejection === 'function' ? scope.connection.requestRejection(req) : 503;
        if (rejected !== undefined) return json(res, rejected, { error: 'browser authentication required' });
        return route.handler(req, res);
      },
    });
    scope.effect(() => register({
      kind: 'exact',
      path: '/browser-dock/state',
      handler: async (_req, res) => json(res, 200, { ...readState(), token: controlToken, pollIntervalMs: checked.value.pollIntervalMs }),
    }));

    scope.effect(() => register({
      kind: 'exact',
      path: '/browser-dock/events',
      handler: async (req, res) => {
        if (req.method && req.method !== 'GET') return json(res, 405, { error: 'method not allowed' });
        if (!watcherAvailable) return json(res, 503, { error: 'state watch unavailable', fallbackPollMs: 800 });
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Connection', 'keep-alive');
        res.write(': connected\n\n');
        stateClients.add(res);
        const release = () => stateClients.delete(res);
        req.on('close', release);
        res.on?.('close', release);
      },
    }));

    scope.effect(() => register({
      kind: 'exact',
      path: '/browser-dock/frame',
      handler: async (req, res) => {
        const revision = Number(new URL(req.url, 'http://localhost').searchParams.get('revision'));
        if (!Number.isSafeInteger(revision) || revision < 1) return json(res, 400, { error: 'invalid frame revision' });
        const file = frameFile(revision);
        if (!existsSync(file)) return json(res, 404, { error: 'frame unavailable' });
        const stat = statSync(file);
        if (res.writableEnded || res.destroyed) return;
        res.statusCode = 200;
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Content-Length', stat.size);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const stream = createReadStream(file);
        const release = () => stream.destroy();
        res.on?.('close', release);
        stream.on('error', (error) => {
          diagnostics.warn('frame.read', { revision }, error);
          if (!res.headersSent) json(res, error?.code === 'ENOENT' ? 404 : 500, { error: 'frame unavailable' });
          else res.destroy?.(error);
        });
        stream.pipe(res);
      },
    }));

    scope.effect(() => register({
      kind: 'exact',
      path: '/browser-dock/control',
      handler: async (req, res) => {
        if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
        try {
          const startedAt = diagnostics.start();
          req.setTimeout?.(checked.value.controlTimeoutMs);
          const command = await readBody(req);
          if (command.token !== controlToken) return json(res, 403, { error: 'forbidden' });
          if (!['bind', 'close', 'takeover'].includes(command.action)) return json(res, 400, { error: 'unsupported action' });
          const state = readState();
          const requestedOwner = command.action === 'bind' ? command.sessionId : command.ownerSessionId;
          if (typeof requestedOwner !== 'string' || !requestedOwner) return json(res, 400, { error: 'session identity required' });
          if (state.ownerSessionId && state.ownerSessionId !== requestedOwner) return json(res, 403, { error: 'browser belongs to another session' });
          if (command.action === 'bind' && !state.ownerSessionId) {
            let owner;
            try { owner = JSON.parse(readFileSync(EXECUTION_OWNER_FILE, 'utf8')); } catch {}
            if (owner?.instanceId !== state.instanceId || owner?.sessionId !== requestedOwner) {
              return json(res, 409, { error: 'browser has no matching tool execution owner' });
            }
          }
          if (command.action === 'takeover') {
            if (!state.active || !state.takeoverAvailable || state.takeoverConsumed || command.revision !== state.revision) {
              return json(res, 409, { error: 'takeover is no longer available' });
            }
          }
          const { token: _token, ...controlCommand } = command;
          writeCommand(controlCommand);
          diagnostics.metric('control.write', startedAt, { action: command.action });
          return json(res, 202, { accepted: true });
        } catch (error) {
          diagnostics.warn('control.write', { status: 400 }, error);
          return json(res, 400, { error: error.message });
        }
      },
    }));
  });
  }, { surface: 'host' });
}
