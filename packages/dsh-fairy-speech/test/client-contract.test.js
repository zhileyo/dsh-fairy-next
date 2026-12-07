import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readModernClient, functionTokens, extractFunction } from '../../../tools/client-source.mjs';

const clientPath = new URL('../lib/client.js', import.meta.url);
const rawSource = await readModernClient(clientPath);
// 仅归一化构建器生成的平台命名空间别名；运行时测试仍执行完整实际产物。
const source = rawSource.replaceAll('jsx__namespace', 'jsx').replaceAll('dshClientUiPrimitives.', '').replaceAll('clientDomExports.', '');
const bundle = await readFile(clientPath, 'utf8');
const serverSource = await readFile(new URL('../lib/index.js', import.meta.url), 'utf8');
const canonicalClientDiagnostics = normalizeEol(await readFile(new URL('../../dsh-fairy-contracts/client-diagnostics.cjs', import.meta.url), 'utf8'));
const canonicalClientDom = normalizeEol(await readFile(new URL('../../dsh-fairy-contracts/client-dom.cjs', import.meta.url), 'utf8'));

// Git may check these files out with CRLF on Windows; the byte-for-byte
// contract is about content, not the line ending of the local checkout.
function normalizeEol(value) {
  return value.replace(/\r\n/g, '\n');
}

function embeddedClientDiagnostics(value) {
  const text = normalizeEol(value);
  const begin = '// DSH_FAIRY_CLIENT_DIAGNOSTICS_BEGIN\n';
  const end = '// DSH_FAIRY_CLIENT_DIAGNOSTICS_END';
  const start = text.indexOf(begin);
  const finish = text.indexOf(end, start + begin.length);
  assert.ok(start >= 0 && finish > start, 'embedded client diagnostics boundaries should exist');
  return text.slice(start + begin.length, finish);
}

function embeddedClientDom(value) {
  const text = normalizeEol(value);
  const begin = '// DSH_FAIRY_CLIENT_DOM_BEGIN\n';
  const end = '// DSH_FAIRY_CLIENT_DOM_END';
  const start = text.indexOf(begin);
  const finish = text.indexOf(end, start + begin.length);
  assert.ok(start >= 0 && finish > start, 'embedded client DOM contracts boundaries should exist');
  return text.slice(start + begin.length, finish);
}

test('bundles the canonical client diagnostics without changing function tokens', () => {
  for (const name of ['sanitize', 'createFairyDiagnostics']) assert.deepEqual(functionTokens(source, name), functionTokens(canonicalClientDiagnostics, name));
});

test('request scopes own abort, timeout cleanup, and idempotent cancellation', () => {
  assert.equal(source.includes('function createVoiceRequestScope()'), true);
  assert.equal(source.includes("prepareScope.current?.cancel('client-aborted')"), true);
  assert.equal(source.includes("requestScope.cancel('request-complete')"), true);
  assert.equal(serverSource.includes('function createVoiceRequestScope()'), true);
  assert.equal(serverSource.includes("scope.timeout(() => scope.cancel('timeout'), ttsTimeoutMs)"), true);
  assert.equal(serverSource.includes("scope.cancel('request-complete')"), true);
});

test('slot registration has one replacement owner and an explicit disposer', () => {
  assert.match(source, /function\s+injectVoiceSlot\(ctx,\s+name,\s+definition,\s+component\)/);
  assert.equal(source.includes('const releaseRegistration = () =>'), true);
  assert.match(source, /const\s+dispose\s+=\s+disposeRegistration;/);
  assert.match(source, /return\s+releaseRegistration;/);
  assert.match(source, /const\s+slotDisposers\s+=\s+\[/);
  assert.match(source, /dsh-fairy-voice\s+slot\s+registrations/);
});

test('playback commands and state updates are session-scoped', () => {
  assert.match(source, /if\s+\(detail\.sessionKey\s+!==\s+sessionKey\)\s+return;/);
  assert.match(source, /detail:\s+\{\s+messageId:\s+final\.id,\s+markdown:\s+final\.markdown,\s+sessionKey,\s+auto:\s+true\s+\}/);
  assert.match(source, /detail:\s+\{\s+sessionKey,\s+messageId:\s+message\.id,\s+markdown:\s+message\.markdown\s+\}/);
  assert.match(source, /dispatchVoiceState\(\{\s+status:\s+'error',\s+messageId,\s+error:\s+error\?\.message\s+\|\|\s+'Speech\s+preparation\s+failed\.',\s+sessionKey\s+\}\)/);
});

test('cancellation invalidates both preparation and active playback', () => {
  assert.match(source, /const\s+cancelPlayback\s+=\s+React\.useCallback\(\(\)\s+=>\s+\{[\s\S]*?lifecycleEpoch\.current\s+\+=\s+1;[\s\S]*?prepareController\.current\?\.abort\(\);[\s\S]*?stop\(\);/s);
  assert.match(source, /const\s+isCurrentIntent\s+=\s+\(\)\s+=>\s+\{[\s\S]*?currentSelection\.key\s+===\s+sessionKey\s+&&\s+currentSelection\.epoch\s+===\s+selectionEpoch;/);
  assert.match(source, /isCurrentIntent\(\)\s+&&\s+!controller\.signal\.aborted/);
  assert.match(source, /if\s+\(!isCurrentRequest\(\)\)\s+return;/);
  assert.match(source, /window\.addEventListener\('pagehide',\s+pagehide\)/);
  assert.match(source, /document\.addEventListener\('visibilitychange',\s+cancelWhenHidden\)/);
});

test('active DSH session selection synchronously invalidates every stale voice generation', () => {
  assert.match(source, /function\s+createActiveSessionStore\(sessions,\s+uiSession\)/);
  assert.match(source, /let\s+activeSessionStore\s+=\s+null/);
  assert.match(source, /const\s+activeSessions\s+=\s+activeSessionStore\s+\|\|\s+emptyActiveSessionStore/);
  assert.match(source, /uiSession\?\.adapter\?\.current\?\.getSnapshot\?\.\(\)\.key/);
  assert.match(source, /snapshot\s+=\s+\{\s+key,\s+epoch:\s+snapshot\.epoch\s+\+\s+1\s+\}/);
  assert.match(source, /React\.useSyncExternalStore\(activeSessions\.subscribe,\s+activeSessions\.getSnapshot,\s+activeSessions\.getSnapshot\)/);
  assert.match(source, /return\s+activeSessions\.subscribe\(\(\)\s+=>\s+\{\s*if\s+\(activeSessions\.getSnapshot\(\)\.key\s+!==\s+sessionKey\)\s+cancelPlayback\(\);/s);
  assert.match(source, /if\s+\(detail\.sessionKey\s+!==\s+sessionKey\s+\|\|\s+selection\.key\s+!==\s+sessionKey\)\s+return;/);
  assert.match(source, /selection\.key\s+!==\s+sessionKey\s+\|\|\s+selection\.epoch\s+!==\s+activeSelection\.epoch/);
  assert.match(source, /autoRead:\s+autoRead\s+&&\s+sessionActive/);
  assert.match(source, /exports\.inject\s+=\s+inject/);
  assert.doesNotMatch(source, /VoiceControllerSlot/);
});

test('message buttons replay authoritative per-session playback state after remounting', () => {
  assert.match(source, /const\s+voiceStateBySession\s+=\s+new\s+Map\(\)/);
  assert.match(source, /voiceStateBySession\.set\(scoped\.sessionKey,\s+scoped\)/);
  assert.match(source, /const\s+MAX_TRACKED_SESSION_STATES\s+=\s+32/);
  assert.match(source, /function\s+pruneOldSessions\(\)/);
  assert.match(source, /state\.lastAccess\s+=\s+Date\.now\(\)/);
  assert.match(source, /entries\.sort\(\(a,\s+b\)\s+=>/);
  assert.match(source, /state\?\.dispose\?\.\(\)/);
  assert.match(source, /activeSessionStore\?\.getSnapshot\?\.\(\)\.key/);
  assert.match(source, /clearVoiceSessionStates\(\)/);
  assert.match(source, /const\s+\[state,\s+setState\]\s+=\s+React\.useState\(\(\)\s+=>\s+readVoiceState\(sessionKey\)\)/);
  assert.match(source, /React\.useLayoutEffect\(\(\)\s+=>\s+\{\s*setState\(readVoiceState\(sessionKey\)\);/s);
  assert.equal((source.match(/new\s+CustomEvent\(EVENT_STATE/g) || []).length, 1);
});

test('LRU keeps at most 32 session states, protects the active session, and disposes evictions', async () => {
  const vm = await import('node:vm');
  const start = source.indexOf('    function idleVoiceState(sessionKey) {');
  const end = source.indexOf('    function createActiveSessionStore(sessions, uiSession) {', start);
  assert.ok(start >= 0 && end > start, 'voice-state LRU source should be available');
  const disposed = [];
  let now = 0;
  const sandbox = {
    Date: { now: () => now },
    CustomEvent: class CustomEvent { constructor(type, options) { this.type = type; this.detail = options.detail; } },
    EVENT_STATE: 'voice-state',
    MAX_TRACKED_SESSION_STATES: 32,
    activeSessionStore: { getSnapshot: () => ({ key: 'session-0' }) },
    disposed,
    window: { dispatchEvent() {} },
  };
  vm.runInNewContext(`
    const voiceStateBySession = new Map();
    function reportAudioLifecycleFailure() {}
    ${source.slice(start, end)}
    globalThis.voiceLru = {
      dispatchVoiceState,
      readVoiceState,
      size: () => voiceStateBySession.size,
      has: (key) => voiceStateBySession.has(key),
    };
  `, sandbox);

  for (let index = 0; index < 40; index += 1) {
    now += 1;
    sandbox.voiceLru.dispatchVoiceState({
      sessionKey: `session-${index}`,
      status: index === 0 ? 'playing' : 'idle',
      dispose: () => disposed.push(`session-${index}`),
    });
  }
  assert.equal(sandbox.voiceLru.size(), 32);
  assert.equal(sandbox.voiceLru.has('session-0'), true);
  assert.deepEqual(disposed, Array.from({ length: 8 }, (_, index) => `session-${index + 1}`));

  now += 1;
  sandbox.voiceLru.readVoiceState('session-9');
  now += 1;
  sandbox.voiceLru.dispatchVoiceState({ sessionKey: 'session-40', status: 'idle', dispose: () => disposed.push('session-40') });
  assert.equal(sandbox.voiceLru.has('session-9'), true);
  assert.equal(sandbox.voiceLru.has('session-10'), false);
  assert.equal(sandbox.voiceLru.size(), 32);

  // One state publication per minute models eight hours of continuous use;
  // retained state remains bounded instead of growing with session count.
  for (let minute = 0; minute < 8 * 60; minute += 1) {
    now += 60_000;
    sandbox.voiceLru.dispatchVoiceState({ sessionKey: `long-run-${minute}`, status: 'idle' });
    assert.ok(sandbox.voiceLru.size() <= 32);
  }
  assert.equal(sandbox.voiceLru.has('session-0'), true);
  assert.equal(sandbox.voiceLru.size(), 32);
});

test('automatic playback retains retry ownership after preempting prior audio', () => {
  assert.match(source, /cancelPlayback\(\);\s*const\s+id\s+=\s+String\(messageId\s+\|\|\s+''\);\s*if\s+\(automatic\s+&&\s+id\)\s+\{[\s\S]*?autoMessageIds\.current\.add\(id\);\s*activeAutoMessageId\.current\s+=\s+id;/s);
  assert.match(source, /const\s+autoReadRef\s+=\s+React\.useRef\(autoRead\);\s*autoReadRef\.current\s+=\s+autoRead;/s);
  assert.match(source, /!autoReadRef\.current\s+\|\|\s+!isCurrentIntent\(\)/);
});

test('idle Web Audio rendering is suspended after final playback', () => {
  assert.match(source, /current\.context\.suspend\(\)\.catch\(\(error\)\s+=>\s+reportAudioLifecycleFailure\('suspend',\s+error\)\)/);
  assert.match(source, /const\s+primeAudio\s+=\s+React\.useCallback\(async[\s\S]*?suspendWhenIdle\(context\)/);
  assert.match(source, /primeAudio\(volumeRef\.current\)\.then\(\(\)\s+=>\s+\{/);
  assert.match(source, /await\s+primeAudio\(volumeRef\.current\)/);
  assert.match(source, /const\s+play\s+=\s+React\.useCallback\(async[\s\S]*?await\s+unlockAudio\(volume\)/);
  assert.match(source, /const\s+requestedWork\s+=\s+work\.current;[\s\S]*?await\s+unlockAudio\(volume\);[\s\S]*?if\s+\(work\.current\s+!==\s+requestedWork\s+\|\|\s+requestedWork\.stopped\)\s+return\s+false;/);
});

test('classifies audio cleanup failures without silent catches', () => {
  assert.match(source, /function\s+reportAudioLifecycleFailure\(operation,\s+error\)/);
  assert.match(source, /InvalidStateError/);
  assert.doesNotMatch(source, /catch\s+\{\}/);
  assert.doesNotMatch(source, /\.catch\(\(\)\s+=>\s+\{\}\)/);
});

test('voice controller renders without unresolved hook-scope references', async () => {
  const vm = await import('node:vm');
  let moduleDefinition;
  const effects = [];
  const slots = new Map();
  const React = {
    useState(initial) {
      return [typeof initial === 'function' ? initial() : initial, () => {}];
    },
    useRef(initial) { return { current: initial }; },
    useCallback(callback) { return callback; },
    useEffect(callback) { effects.push(callback); },
    useLayoutEffect(callback) { effects.push(callback); },
    useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot(); },
  };
  const jsxRuntime = {
    jsx(type, props) { return { type, props: props || {} }; },
    jsxs(type, props) { return { type, props: props || {} }; },
  };
  const context = vm.createContext({
    AbortController,
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    Map,
    Promise,
    Set,
    URL,
    clearTimeout,
    console,
    document: {
      documentElement: { hasAttribute: (name) => name === 'data-dsh-fairy-visual' },
      getElementById: () => ({}), addEventListener() {}, removeEventListener() {}, visibilityState: 'visible'
    },
    fetch: async () => ({ ok: true, json: async () => ({ available: true }), body: null }),
    localStorage: { getItem: () => null, setItem() {} },
    setTimeout,
    window: {
      __ModuleLoader__: { load(definition) { moduleDefinition = definition; } },
      addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    },
  });
  vm.runInContext(bundle, context, { filename: 'dsh-fairy-voice/client.js' });
  const plugin = moduleDefinition.factory((id) => {
    if (id === 'react') return React;
    if (id === 'react/jsx-runtime') return jsxRuntime;
    if (id === '@deepseek-ai/dsh-client-ui-primitives') {
      return { Tooltip: 'Tooltip', IconPauseOutline16: 'Pause', IconPlayOutline16: 'Play', IconStopFill16: 'Stop' };
    }
    throw new Error(`unexpected module: ${id}`);
  });
  const sessionSnapshot = { current: 'empty-chat' };
  plugin.apply({
    get() { return this.fairySpeechTransport; },
    plugin(provider) { provider.apply(this); },
    provide(name, value) { this[name] = value; },
    inject(_keys, callback) { callback(this); },
    effect() {},
    sessions: { list: { getSnapshot: () => sessionSnapshot, subscribe: () => () => {} } },
    slots: {
      inject(_name, register) { register(); },
      register(definition, component) { slots.set(definition.id, component); },
    },
  });
  const wrapper = slots.get('fairy-voice-controller');
  let chatSubscriptions = 0;
  const element = wrapper({
    sessionId: 'empty-chat',
    useSession() { throw new Error('rc.5 的生命周期快照不包含聊天数据'); },
    useChat(selector) {
      chatSubscriptions++;
      const finalNode = { messageId: 'greeting', seq: 4, blocks: [{ kind: 'text', text: '我在，铃。' }] };
      const value = selector({
        order: ['answer'],
        nodes: new Map([['answer', { kind: 'assistant-step', data: { status: 'settled', finalNode } }]]),
        legacy: { nodes: [{ kind: 'user', seq: 2 }] },
        timeline: { turnOrder: [1], turns: new Map([[1, { status: 'closed', start: { seq: 1 }, end: { seq: 5 }, data: new Map([['turn-tail', { closing: { finalNode } }]]) }]]) },
      });
      assert.equal(value.userSeq, 2);
      assert.equal(value.currentTurnFinals[0].id, 'greeting');
      assert.equal(value.messagesById.get('greeting').markdown, '我在，铃。');
      assert.equal(value.sessionKey, 'empty-chat');
      return value;
    },
  });
  assert.doesNotThrow(() => element.type(element.props));
  assert.equal(chatSubscriptions, 1);
});

test('keeps the composer voice controls in the official left input slot', () => {
  assert.match(source, /injectVoiceSlot\(ctx,\s+'conversation\.input\.left'/);
  assert.match(source, /name:\s+'conversation\.input\.left',\s+id:\s+'fairy-voice-controller',\s+order:\s+40/);
  assert.doesNotMatch(source, /ctx\.slots\.inject\('conversation\.input\.right'/);
});

test('only mounts the composer voice controller while HDD visual mode is active', () => {
  assert.match(source, /function\s+useHddVisualMode\(\)/);
  assert.match(source, /document\.documentElement\?\.hasAttribute\('data-dsh-fairy-visual'\)\s+===\s+true/);
  assert.match(source, /new\s+MutationObserver\(notify\)/);
  assert.match(source, /attributeFilter:\s+\['data-dsh-fairy-visual'\]/);
  assert.match(source, /return\s+\(\)\s+=>\s+observer\.disconnect\(\)/);
  const scopedController = source.slice(source.indexOf('function SessionScopedVoiceController'), source.indexOf('function MessageAction'));
  assert.match(scopedController, /const\s+hddVisualMode\s+=\s+useHddVisualMode\(\);/);
  assert.match(scopedController, /if\s+\(!hddVisualMode\)\s+return\s+null;/);
  assert.doesNotMatch(scopedController, /display:\s*none/);
});

test('server retains cancellation through the complete upstream PCM stream', async () => {
  const [server, localTtsProxy] = await Promise.all([
    readFile(new URL('../lib/index.js', import.meta.url), 'utf8'),
    readFile(new URL('../lib/server/local-tts-proxy.js', import.meta.url), 'utf8'),
  ]);
  assert.match(localTtsProxy, /function\s+openLocalStream\(/);
  assert.match(localTtsProxy, /signal:\s+controller\.signal/);
  assert.match(localTtsProxy, /const\s+release\s+=\s+\(\)\s+=>\s+\{[\s\S]*?parentSignal\?\.removeEventListener\('abort',\s+onAbort\)/);
  assert.match(server, /activeTtsController\?\.abort\('superseded'\)/);
  assert.match(server, /releaseUpstream\?\.\(\)/);
  assert.match(server, /dispose:\s+\(\)\s+=>\s+\{[\s\S]*?controller\.abort\('disposed'\)/);
});

test('streaming playback reserves enough CPU-inference headroom', () => {
  assert.match(source, /PLAYBACK_PREBUFFER_SECONDS\s+=\s+0\.65/);
  assert.match(source, /PLAYBACK_MAX_SCHEDULED_SECONDS\s+=\s+4\.8/);
  assert.match(source, /PLAYBACK_MIN_BUFFER_SECONDS\s+=\s+0\.08/);
  assert.match(source, /context\.currentTime\s+\+\s+PLAYBACK_PREBUFFER_SECONDS/);
  assert.match(source, /await\s+waitForQueueCapacity\(\);/);
  assert.match(source, /if\s+\(!final\s+&&\s+playableLength\s+<\s+sampleRate\s+\*\s+PCM_BYTES_PER_SAMPLE\s+\*\s+PLAYBACK_MIN_BUFFER_SECONDS\)/);
  assert.doesNotMatch(source, /if\s+\(final\s+&&\s+playableLength\s+<\s+PLAYBACK_MIN_BUFFER_BYTES\)\s+return;/);
  assert.match(source, /PLAYBACK_SCHEDULE_LEAD_SECONDS/);
});

test('empty PCM responses cannot be reported as successful playback', () => {
  assert.match(source, /let\s+receivedSamples\s+=\s+0/);
  assert.match(source, /receivedSamples\s+\+=\s+buffer\.length/);
  assert.match(source, /Fairy\s+returned\s+empty\s+audio/);
});

test('automatic playback only begins after a fresh user turn and cannot lose a final answer while state settles', () => {
  assert.match(source, /SESSION_BASELINE_SETTLE_MS\s+=\s+1250/);
  assert.match(source, /FINAL_PLAYBACK_SETTLE_MS\s+=\s+900/);
  assert.match(source, /for\s+\(const\s+message\s+of\s+snapshot\.found\)\s+seen\.current\.add\(message\.id\);/);
  assert.match(source, /if\s+\(snapshot\.userSeq\s+>\s+current\.lastUserSeq\)\s+\{\s*current\.lastUserSeq\s+=\s+snapshot\.userSeq;\s*current\.armedUserSeq\s+=\s+snapshot\.userSeq;\s*cancelPlayback\(\);/s);
  assert.match(source, /if\s+\(current\.armedUserSeq\s+!==\s+snapshot\.userSeq\)\s+return;/);
  assert.match(source, /const\s+autoRetryTimers\s+=\s+React\.useRef\(new\s+Map\(\)\)/);
  assert.match(source, /const\s+autoRetryCounts\s+=\s+React\.useRef\(new\s+Map\(\)\)/);
  assert.match(source, /autoMessageIds\.current\.has\(id\)/);
  assert.match(source, /retry:\s+count\s+\+\s+1/);
  assert.match(source, /const\s+candidate\s+=\s+\[\.\.\.snapshot\.currentTurnFinals\]\.reverse\(\)\.find\(\(message\)\s+=>\s+!seen\.current\.has\(message\.id\)\s+&&\s+!autoMessageIds\.current\.has\(message\.id\)\);/);
  assert.match(source, /current\.pendingFinal\s+=\s+\{\s+\.\.\.candidate,\s+userSeq:\s+snapshot\.userSeq\s+\}/);
  assert.match(source, /turnLocation\?\.status\s+!==\s+'closed'/);
  assert.match(source, /turnLocation\.data\?\.get\?\.\('turn-tail'\)\?\.closing/);
  assert.doesNotMatch(source, /latest\.activity\?\.running\s+&&\s+current\.finalWaits/);
  assert.doesNotMatch(source, /seen\.current\.add\(final\.id\);\s*autoMessageIds\.current\.add\(final\.id\);/s);
  assert.match(source, /seen\.current\.add\(id\);\s*autoMessageIds\.current\.add\(id\);/s);
  assert.match(source, /const\s+stillAuthoritative\s+=\s+latest\.currentTurnFinals\.some\(\(message\)\s+=>\s+message\.id\s+===\s+final\.id\)/);
});

test('final auto-read is owned by the official closed-turn tail, not settled assistant steps', () => {
  assert.match(source, /const\s+currentTurnFinals\s+=\s+\[\];/);
  assert.match(source, /const\s+timeline\s+=\s+chat\?\.timeline;/);
  assert.match(source, /for\s+\(const\s+turnNumber\s+of\s+timeline\?\.turnOrder\s+\|\|\s+\[\]\)/);
  assert.match(source, /if\s+\(turnLocation\?\.status\s+!==\s+'closed'\)\s+continue;/);
  assert.match(source, /const\s+closing\s+=\s+turnLocation\.data\?\.get\?\.\('turn-tail'\)\?\.closing;/);
  assert.match(source, /currentTurnFinals\.push\(\{/);
  assert.doesNotMatch(source, /const\s+candidate\s+=\s+\[\.\.\.snapshot\.found\]\.reverse\(\)/);
  assert.doesNotMatch(source, /FINAL_PLAYBACK_MAX_WAITS/);
});

test('message actions use the DSH-provided session id', () => {
  assert.match(source, /function\s+MessageAction\(\{\s+messageId,\s+sessionId\s+\}\)/);
  assert.match(source, /const\s+sessionKey\s+=\s+String\(sessionId\s+\?\?\s+activeSessionStore\?\.getSnapshot\(\)\.key\s+\?\?\s+'empty-chat'\);/);
});

test('message actions reuse one indexed timeline projection per session', () => {
  assert.match(source, /const\s+voiceTimelineStore\s+=\s+createVoiceTimelineStore\(\)/);
  assert.match(source, /messagesById:\s+new\s+Map\(found\.map/);
  assert.match(source, /voiceTimelineStore\.set\(snapshot\)/);
  assert.match(source, /conversation\.messagesById\.get\(String\(messageId\)\)/);
  const actionSource = extractFunction(source, 'MessageAction');
  assert.doesNotMatch(actionSource, /useSession\(readVoiceTimeline\)|\.found\.find\(/);
});

test('shares one bounded availability request across the controller and all message actions', () => {
  assert.match(source, /const\s+AVAILABILITY_TTL_MS\s+=\s+30_000/);
  assert.match(source, /const\s+availabilityStore\s+=\s+\{/);
  assert.match(source, /if\s+\(availabilityRequest\)\s+return\s+availabilityRequest/);
  assert.match(source, /if\s+\(availabilityRequest\s+===\s+request\)\s+availabilityRequest\s+=\s+null/);
  assert.match(source, /const\s+availability\s+=\s+React\.useSyncExternalStore\(availabilityStore\.subscribe/);
  const actionSource = extractFunction(source, 'MessageAction');
  assert.doesNotMatch(actionSource, /getAvailability\(|EVENT_AVAILABILITY/);
  assert.match(source, /disposeAvailability\(\)/);
});

test('releases one-time gesture listeners and plugin-owned styles', () => {
  assert.match(source, /if\s+\(audioReady\)\s+return\s+undefined/);
  assert.match(source, /\[audioReady,\s+primeAudio\]/);
  assert.match(source, /style\.setAttribute\('data-plugin',\s+'dsh-fairy-speech'\)/);
  assert.match(source, /document\.getElementById\(VOICE_STYLE_ID\)\?\.remove\(\)/);
});

test('voice controls use a compact icon toggle and custom volume slider', () => {
  assert.match(source, /const\s+FAIRY_VOICE_CONTROL_ATTRIBUTE\s+=\s+'data-dsh-fairy-voice-control'/);
  assert.match(source, /function\s+ensureVoiceControlStyles\(\)/);
  assert.match(source, /className:\s+'dsh-fairy-voice-controls'/);
  assert.match(source, /\[FAIRY_VOICE_CONTROL_ATTRIBUTE\]:\s+'true'/);
  assert.match(source, /className:\s+'dsh-fairy-voice-auto'/);
  assert.match(source, /className:\s+'dsh-fairy-voice-volume'/);
  assert.match(source, /IconPlayOutline16/);
  assert.doesNotMatch(source, /children:\s+'本地\s+Fairy'/);
});

test('voice controls use restrained semantic contrast in both themes', () => {
  assert.match(source, /dsh-fairy-voice-volume::-webkit-slider-runnable-track\{[^}]*var\(--dsw-alias-label-secondary\)/);
  assert.match(source, /dsh-fairy-voice-volume::-webkit-slider-thumb\{[^}]*background:var\(--dsw-alias-label-secondary\)/);
  assert.match(source, /dsh-fairy-voice-auto\[data-on="true"\]\{background:color-mix\(in\s+srgb,var\(--dsw-alias-label-secondary\)\s+12%,transparent\);color:var\(--dsw-alias-label-secondary\)/);
  assert.doesNotMatch(source, /body\.dsh-hdd-on\s+\.dsh-fairy-voice-(?:auto|volume)/);
});

test('voice brain only derives reports from actual DSH activity metadata', () => {
  assert.match(source, /function\s+readVoiceTimeline\(snapshot\)/);
  assert.match(source, /function\s+collectRunningTools\(block,\s+activeTools/);
  assert.doesNotMatch(source, /node\?\.kind\s+===\s+'tool-call'\s+&&\s+node\.data\?\.root/);
  assert.match(source, /snapshot\?\.chat\?\.legacy\?\.runningCalls/);
  assert.match(source, /function\s+isSearchTool\(name\)/);
  assert.match(source, /activeTools\.some\(\(tool\)\s+=>\s+isSearchTool\(tool\.name\)\)/);
  assert.doesNotMatch(source, /reasoning.*searching|searching.*reasoning/i);
});

test('queues the newest status report until the current report finishes', () => {
  assert.match(source, /const\s+pendingStatus\s+=\s+React\.useRef\(null\)/);
  assert.match(source, /pendingStatus\.current\s+=\s+\{\s+\.\.\.detail,\s+sessionKey\s+\}/);
  assert.match(source, /if\s+\(kind\s+===\s+'final'\)\s+\{\s*pendingStatus\.current\s+=\s+null/s);
  assert.match(source, /if\s+\(\['idle',\s+'error'\]\.includes\(detail\.status\)\)\s+drainPendingStatus\(\);/);
  assert.match(source, /window\.dispatchEvent\(new\s+CustomEvent\(EVENT_PLAY,\s+\{\s+detail:\s+queued\s+\}\)\)/);
});

test('voice brain keeps long-turn status reports sparse, continuous, and cancellable', () => {
  assert.match(source, /VOICE_REPORT_DELAY_MS\s+=\s+4500/);
  assert.match(source, /VOICE_REPORT_COOLDOWN_MS\s+=\s+15000/);
  assert.doesNotMatch(source, /VOICE_REPORT_MAX_PER_TURN/);
  assert.match(source, /if\s+\(policy\.timer\)\s+return;/);
  assert.match(source, /if\s+\(live\.phase\s+===\s+phase\s+&&\s+live\.silencedTurn\s+!==\s+reportUserSeq\)\s+\{/);
  assert.doesNotMatch(source, /seenPhases\.has\(phase\)/);
  assert.match(source, /schedule\(VOICE_REPORT_COOLDOWN_MS\)/);
  assert.match(source, /kind:\s+'status',\s+priority:\s+10,\s+sessionKey/);
  assert.match(source, /window\.addEventListener\('pagehide',\s+onPageHide\)/);
  assert.match(source, /detail\.stop\s+&&\s+detail\.kind\s+===\s+'status'/);
});

test('final answers preempt status synthesis and playback', () => {
  assert.match(source, /const\s+kind\s+=\s+detail\.kind\s+===\s+'status'\s+\?\s+'status'\s+:\s+'final';/);
  assert.match(source, /if\s+\(kind\s+===\s+'status'\)\s+\{[\s\S]*?if\s+\(activeIntent\.current\?\.priority\s+>=\s+priority\s+\|\|\s+prepareController\.current\)\s+\{[\s\S]*?pendingStatus\.current/s);
  assert.match(source, /if\s+\(kind\s+===\s+'final'\)\s+\{\s*[\s\S]*?cancelPlayback\(\);/);
  assert.match(source, /activeIntent\.current\s+=\s+null;\s*prepareController\.current\?\.abort\(\);/s);
});

test('现代前端直接朗读原文，不调用云端简报或挂载密钥面板', () => {
  assert.doesNotMatch(source, /VOICE_BRIEF_THRESHOLD|voiceBrainConfigured|createVoiceBrief|VoiceBrainSection/);
  assert.doesNotMatch(source, /\/brain\/(?:brief|status|config)/);
  assert.match(source, /const sentences = originalSentences/);
  assert.doesNotMatch(source, /settings\.section/);
  assert.doesNotMatch(source, /data-dsh-fairy-hub-voice|hub mount/);
});

test('smooths PCM fragment edges and fades scheduled sources before stopping', () => {
  assert.match(source, /const\s+PCM_EDGE_RAMP_SAMPLES\s+=\s+Math\.round\(PCM_SAMPLE_RATE\s+\*\s+0\.005\)/);
  assert.match(source, /function\s+applyPcmEdgeRamp\(samples\)/);
  assert.match(source, /samples\[index\]\s+\*=\s+ratio/);
  assert.match(source, /samples\[samples\.length\s+-\s+1\s+-\s+index\]\s+\*=\s+ratio/);
  assert.match(source, /linearRampToValueAtTime\(0,\s+now\s+\+\s+STOP_FADE_SECONDS\)/);
  assert.match(source, /source\.stop\(now\s+===\s+null\s+\?\s+undefined\s+:\s+now\s+\+\s+STOP_FADE_SECONDS\)/);
  assert.match(source, /if\s+\(played\s+!==\s+true\)\s+retryAutomatic\(\);/);
});

test('voice client boundaries remain separated and scheduler is used by playback', () => {
  assert.match(source, /function\s+createSessionTimelineStore\(/);
  assert.match(source, /function\s+createVoiceTimelineStore\(/);
  assert.match(source, /function\s+createLocalTtsTransport\(/);
  assert.match(source, /function\s+createPcmStreamHandler\(/);
  assert.match(source, /function\s+createWebAudioScheduler\(/);
  assert.match(source, /const\s+scheduler\s+=\s+createWebAudioScheduler\(/);
  assert.match(source, /const\s+\{\s+waitForPlayback,\s+waitForQueueCapacity\s+\}\s+=\s+scheduler/);
  assert.match(source, /function\s+createAutoReadPolicy\(/);
  assert.match(source, /const\s+samples\s+=\s+buffer\.getChannelData\(0\);\s*pcmStreamHandler\.decodeInto\(bytes,\s+samples\);\s*applyPcmEdgeRamp\(samples\);/s);
  assert.doesNotMatch(source, /new\s+Float32Array\(bytes\.length/);
  assert.doesNotMatch(source, /function\s+legacy(?:Prepare|GetAvailability|GetVoiceBrainStatus|CreateVoiceBrief|RequestVoiceBrainConfig)/);
});
