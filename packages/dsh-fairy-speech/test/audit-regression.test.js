import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, writeFile, stat, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { readModernClient, extractFunction } from '../../../tools/client-source.mjs';
import { readTtsConfig, readTtsConfigSync, envDefaults, writeTtsConfig, describeTtsConfig, saveReferenceAudio, assertLocalReferenceAudio, referenceAudioPath } from '../lib/server/tts-config.js';
import { createLocalTtsTransport } from '../lib/server/local-tts-proxy.js';
import { createVoiceBriefFallback } from '../lib/server/voice-brief-fallback.js';
import { Config, markdownToSpeechText, normalizeSpeechText, createFairyVoiceHandlers } from '../lib/index.js';
import { createServer } from 'node:http';

test('部署路由分别派发部署、启动和停止，非法动作拒绝', async () => {
  const actions = [];
  const deployment = Object.fromEntries(['deploy', 'start', 'stop'].map(action => [action, async (engine) => {
    actions.push([action, engine]); return { phase: action };
  }]));
  deployment.dispose = () => {};
  const handlers = createFairyVoiceHandlers({ deployment });
  const server = createServer(handlers.deployment);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    for (const action of ['deploy', 'start', 'stop', 'constructor']) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}`, { method: 'POST', body: JSON.stringify({ action, engine: 'gpt-sovits' }) });
      assert.equal(response.status, action === 'constructor' ? 400 : 200);
    }
    assert.deepEqual(actions, ['deploy', 'start', 'stop'].map(action => [action, 'gpt-sovits']));
  } finally { await new Promise(resolve => server.close(resolve)); handlers.dispose(); }
});

test('本机参考音频缺失在发送合成请求前返回400，上传后可直接恢复；远端与云端不按本机路径拦截', async () => {
  const home = await mkdtemp(join(tmpdir(), 'fairy-reference-missing-'));
  const previous = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  let server, handlers;
  try {
    await writeTtsConfig({ ttsUrl: 'http://127.0.0.1:9880/tts' });
    const config = readTtsConfigSync();
    assert.throws(() => assertLocalReferenceAudio(config), { code: 'reference-audio-unavailable' });
    assert.doesNotThrow(() => assertLocalReferenceAudio({ ...config, ttsUrl: 'http://engine.example/tts' }));
    assert.doesNotThrow(() => assertLocalReferenceAudio({ ...config, protocol: 'openai' }));
    let calls = 0;
    handlers = createFairyVoiceHandlers({
      deployment: { dispose() {} },
      fetchImpl: async () => { calls++; return new Response(Buffer.alloc(320)); },
    });
    server = createServer(handlers.tts);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const request = () => fetch(`http://127.0.0.1:${server.address().port}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '试听测试。' }),
    });
    const missing = await request();
    assert.equal(missing.status, 400);
    assert.equal((await missing.json()).error.code, 'reference-audio-unavailable');
    assert.equal(calls, 0, '缺失素材不能发给引擎触发流式500');
    const saved = await saveReferenceAudio({ filename: 'ref.wav', promptText: '参考正文。', audioBase64: wav().toString('base64') });
    assert.doesNotThrow(() => assertLocalReferenceAudio(saved.config));
    const ready = await request();
    assert.equal(ready.status, 200);
    assert.equal((await ready.arrayBuffer()).byteLength, 320);
    assert.equal(calls, 1);
    await writeFile(referenceAudioPath(saved.config), '');
    assert.throws(() => assertLocalReferenceAudio(saved.config), { code: 'reference-audio-unavailable' });
  } finally {
    handlers?.dispose();
    server?.closeIdleConnections();
    if (server) await new Promise(resolve => server.close(resolve));
    if (previous === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = previous;
    await rm(home, { recursive: true, force: true });
  }
});

test('配置并发读改写保留全部字段、私有权限、短密钥掩码和坏文件保护', async () => {
  assert.equal(Config['~standard'].validate({ ttsTimeoutMs: 1500 }).value.ttsTimeoutMs, 1500);
  assert.ok(Config['~standard'].validate({ statusTimeoutMs: -1 }).issues);
  const home = await mkdtemp(join(tmpdir(), 'fairy-tts-'));
  const previous = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  try {
    await Promise.all([writeTtsConfig({ promptText: '参考正文' }), writeTtsConfig({ rawSampleRate: 24000 }), writeTtsConfig({ referenceAudio: 'ref.wav', apiKey: 'abc' })]);
    const value = await readTtsConfig();
    assert.equal(value.promptText, '参考正文');
    assert.equal(value.rawSampleRate, 24000);
    assert.equal(value.referenceAudio, 'ref.wav');
    assert.equal((await describeTtsConfig()).apiKeyMask.includes('abc'), false);
    const file = join(home, 'fairy-voice', 'tts-config.json');
    // Windows 没有 POSIX 权限位：chmod 是空操作，只能校验文件与目录确实落盘。
    if (process.platform !== 'win32') {
      assert.equal((await stat(file)).mode & 0o777, 0o600);
      assert.equal((await stat(join(home, 'fairy-voice'))).mode & 0o777, 0o700);
    }
    assert.equal((await readdir(join(home, 'fairy-voice'))).some((name) => name.endsWith('.tmp')), false);
    for (const patch of [{ protocol: 'wrong' }, { ttsUrl: 'file:///tmp/file' }, { rawSampleRate: -1 }, { apiKey: 'a\nb' }]) await assert.rejects(writeTtsConfig(patch), /tts-config-invalid/);
    await writeFile(file, '{broken');
    await assert.rejects(readTtsConfig(), /tts-config-invalid/);
    await assert.rejects(writeTtsConfig({ promptText: '覆盖' }), /tts-config-invalid/);
    assert.equal(await readFile(file, 'utf8'), '{broken');
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = previous;
    await rm(home, { recursive: true, force: true });
  }
});

test('旧引擎配置迁移保留参考素材、重置连接与鉴权，新写入拒绝已移除协议', async () => {
  const home = await mkdtemp(join(tmpdir(), 'fairy-tts-migrate-'));
  const previous = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  try {
    await writeTtsConfig({});
    const file = join(home, 'fairy-voice', 'tts-config.json');
    const legacy = { protocol: 'yovoice', ttsUrl: 'http://localhost:9000/v1/generate', docsUrl: 'http://localhost:9000/v1/status', apiKey: 'old-engine-key', modelId: 'old-model', voiceId: 'old-voice', referenceAudio: 'ref.wav', promptText: '原参考正文', rawSampleRate: 48000 };
    await writeFile(file, JSON.stringify(legacy));
    for (const value of [await readTtsConfig(), readTtsConfigSync()]) {
      assert.equal(value.protocol, 'gpt-sovits');
      assert.equal(value.ttsUrl, envDefaults().ttsUrl);
      assert.equal(value.docsUrl, envDefaults().docsUrl);
      assert.equal(value.apiKey, '');
      assert.equal(value.rawSampleRate, envDefaults().rawSampleRate);
      assert.equal(value.referenceAudio, 'ref.wav');
      assert.equal(value.promptText, '原参考正文');
      assert.equal('modelId' in value || 'voiceId' in value, false);
    }
    await assert.rejects(writeTtsConfig({ protocol: 'yovoice' }), /tts-config-invalid/);
    await writeTtsConfig({ promptText: '新的参考正文' });
    const saved = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(saved.protocol, 'gpt-sovits');
    assert.equal(saved.apiKey, '');
    assert.equal('modelId' in saved || 'voiceId' in saved, false);
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = previous;
    await rm(home, { recursive: true, force: true });
  }
});

function wav() {
  const buffer = Buffer.alloc(44 + 320);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(32000, 24); buffer.writeUInt32LE(64000, 28); buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34); buffer.write('data', 36); buffer.writeUInt32LE(320, 40);
  return buffer;
}
test('已保存参考音频可读取，忽略请求路径参数，文件丢失返回明确错误', async () => {
  const home = await mkdtemp(join(tmpdir(), 'fairy-reference-read-'));
  const previous = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  const handlers = createFairyVoiceHandlers({ deployment: { dispose() {} } });
  const server = createServer(handlers.ttsReference);
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}/?path=/etc/passwd`;
    assert.equal((await fetch(url)).status, 404);
    const saved = await saveReferenceAudio({ filename: 'custom.wav', audioBase64: wav().toString('base64') });
    const response = await fetch(url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'audio/wav');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), wav());
    const head = await fetch(url, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal((await head.arrayBuffer()).byteLength, 0);
    await rm(saved.file);
    const missing = await fetch(url);
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error.code, 'reference-audio-unavailable');
  } finally {
    handlers.dispose();
    server.closeIdleConnections();
    await new Promise(resolve => server.close(resolve));
    if (previous === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = previous;
    await rm(home, { recursive: true, force: true });
  }
});
test('上传先验音频结构，无效内容不能替换当前参考文件', async () => {
  const home = await mkdtemp(join(tmpdir(), 'fairy-reference-'));
  const previous = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  try {
    const saved = await saveReferenceAudio({ filename: 'ref.wav', audioBase64: wav().toString('base64') });
    await assert.rejects(saveReferenceAudio({ filename: 'ref.wav', audioBase64: Buffer.from('not an audio clip').toString('base64') }), /invalid reference audio/);
    assert.deepEqual(await readFile(saved.file), wav());
    // Windows 没有 POSIX 权限位：chmod 是空操作。
    if (process.platform !== 'win32') assert.equal((await stat(saved.file)).mode & 0o777, 0o600);
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = previous;
    await rm(home, { recursive: true, force: true });
  }
});
test('GPT-SoVITS探活请求受超时和父取消保护，合成携带参考文本及PCM参数', async () => {
  for (const cancel of [false, true]) {
    const parent = new AbortController();
    let signal;
    const transport = createLocalTtsTransport({
      resolveConfig: () => ({ docsUrl: 'http://localhost/docs' }),
      statusTimeoutMs: 30,
      fetchImpl: async (_url, options) => {
        signal = options.signal;
        return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('request aborted')), { once: true }));
      },
    });
    const pending = transport.status(parent.signal);
    if (cancel) setImmediate(() => parent.abort('page-hidden'));
    await assert.rejects(pending);
    assert.equal(signal.aborted, true);
  }
  let body;
  const transport = createLocalTtsTransport({
    resolveConfig: () => ({ ttsUrl: 'http://localhost/tts', referenceAudioPath: '/reference.wav', referencePrompt: '已保存的文本', rawSampleRate: 24000 }),
    ttsTimeoutMs: 1000,
    fetchImpl: async (_url, options) => { body = JSON.parse(options.body); return { ok: true }; },
  });
  const response = await transport.stream('正文');
  response.release();
  assert.equal(body.prompt_text, '已保存的文本');
  assert.equal(body.ref_audio_path, '/reference.wav');
  assert.equal(body.text, '正文');
  assert.equal(body.media_type, 'raw');
  assert.equal(body.streaming_mode, 1);
  assert.equal('modelId' in body || 'voiceId' in body || 'referenceText' in body, false);
  assert.equal(response.audioFormat, 'pcm');
  assert.equal(response.sampleRate, 24000);
});
test('引用及列表围栏不朗读，纯代码不跨云简报边界，英文单词不作罗马数字', async () => {
  assert.equal(markdownToSpeechText('> ```js\n> secret()\n> ```\n正文'), '正文；');
  assert.equal(markdownToSpeechText('- ```js\n  secret()\n  ```\n正文'), '正文；');
  for (const word of ['mix', 'civil', 'div', 'mid', 'IVF']) assert.equal(normalizeSpeechText(word), word);
  assert.equal(normalizeSpeechText('第IV章，Chapter IX'), '第四章，Chapter 九');
  const brief = createVoiceBriefFallback({ markdownToSpeechText, maxInputLength: 1000, maxOutputLength: 200, timeoutMs: 100, model: 'unused', endpoint: 'unused' });
  assert.equal(await brief('```js\nsecret()\n```', 'key', () => { throw new Error('must not call cloud'); }), '');
});

const client = await readModernClient(new URL('../lib/client.js', import.meta.url));
function constDeclaration(name) {
  const file = ts.createSourceFile('client.js', client, ts.ScriptTarget.Latest, true);
  let found;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === name) found = `const ${node.getText(file)};`;
    if (!found) ts.forEachChild(node, visit);
  }
  visit(file);
  assert.ok(found, name);
  return found;
}
test('自动重试在request-complete取消后仍触发，停止和会话切换禁止重试', () => {
  const timers = new Map(), events = [];
  const controller = new AbortController();
  const sandbox = {
    automatic: true, kind: 'final', autoReadRef: { current: true }, controller,
    activeSessions: { getSnapshot: () => ({ key: 'a', epoch: 3 }) },
    lifecycleEpoch: { current: 2 }, requestEpoch: 2, selectionEpoch: 3, sessionKey: 'a',
    pagePaused: { current: false }, document: { visibilityState: 'visible' },
    messageId: 'm', markdown: '正文', autoRetryCounts: { current: new Map() },
    autoRetryTimers: { current: new Map() }, autoMessageIds: { current: new Set(['m']) },
    activeAutoMessageId: { current: null }, seen: { current: new Set(['m']) },
    setTimeout(fn) { timers.set(timers.size + 1, fn); return timers.size; },
    EVENT_PLAY: 'play', CustomEvent: class { constructor(type, { detail }) { this.type = type; this.detail = detail; } },
    window: { dispatchEvent: (event) => events.push(event) },
  };
  vm.runInNewContext(`${constDeclaration('isCurrentIntent')}\n${constDeclaration('isCurrentRequest')}\n${constDeclaration('retryAutomatic')}\nglobalThis.retry = retryAutomatic`, sandbox);
  sandbox.retry();
  controller.abort('request-complete');
  timers.get(1)();
  assert.equal(events.length, 1);
  assert.equal(events[0].detail.retry, 1);
  sandbox.lifecycleEpoch.current++;
  sandbox.retry();
  assert.equal(timers.size, 1);
});

function playerHarness(response) {
  const events = [], sources = [], rates = [], decoded = [];
  const timers = new Map();
  const gain = { gain: { value: 1, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {} }, connect() {} };
  const context = {
    state: 'running', currentTime: 0, destination: {},
    async resume() { this.state = 'running'; }, async suspend() { this.state = 'suspended'; }, async close() { this.state = 'closed'; },
    createGain: () => gain,
    createBuffer(channels, length, rate) { rates.push(rate); return { length, duration: length / rate, getChannelData: () => new Float32Array(length) }; },
    async decodeAudioData(bytes) { decoded.push(bytes.byteLength); return { length: 160, duration: 0.005 }; },
    createBufferSource() { const source = { connect() {}, disconnect() {}, stop() { this.stopped = true; }, start(at) { context.currentTime = at + this.buffer.duration; this.onended?.(); } }; sources.push(source); return source; },
  };
  const React = {
    useRef: (value) => ({ current: value }), useState: (value) => [value, () => {}],
    useCallback: (fn) => fn, useEffect() {},
  };
  const sandbox = {
    React, AbortController, Uint8Array, Float32Array,
    window: { AudioContext: function () { return context; }, speechSynthesis: { cancel() {} } },
    URL, setTimeout(fn) { timers.set(timers.size + 1, fn); return timers.size; }, clearTimeout: (id) => timers.delete(id),
    dispatchVoiceState: (value) => { events.push(value); return value; },
    localTtsTransport: { stream: async () => response }, reportAudioLifecycleFailure() {}, reportAudioResources() {},
    PCM_SAMPLE_RATE: 32000, PCM_BYTES_PER_SAMPLE: 2, PCM_EDGE_RAMP_SAMPLES: 160,
    STOP_FADE_SECONDS: 0.02, PLAYBACK_PREBUFFER_SECONDS: 0.65, PLAYBACK_SCHEDULE_LEAD_SECONDS: 0.06,
    PLAYBACK_MIN_BUFFER_SECONDS: 0.08, PLAYBACK_GROUP_SIZE: 3, PLAYBACK_MAX_SCHEDULED_SECONDS: 4.8,
  };
  const script = ['createPcmStreamHandler', 'applyPcmEdgeRamp', 'createWebAudioScheduler', 'usePlayer'].map((name) => extractFunction(client, name)).join('\n');
  vm.runInNewContext(`${script}\nconst pcmStreamHandler = createPcmStreamHandler(); globalThis.player = usePlayer('a')`, sandbox);
  return { ...sandbox, events, sources, rates, decoded, context, timers };
}
test('WAV头跨HTTP分片时完整decode，raw按响应采样率播放', async () => {
  const audio = wav();
  const response = new Response(new ReadableStream({ start(controller) { controller.enqueue(audio.subarray(0, 5)); controller.enqueue(audio.subarray(5)); controller.close(); } }), { headers: { 'content-type': 'application/octet-stream' } });
  const wavPlayer = playerHarness(response);
  assert.equal(await wavPlayer.player.play('m', ['正文'], 1), true);
  assert.deepEqual(wavPlayer.decoded, [audio.length]);
  assert.equal(wavPlayer.rates.length, 0);
  const rawPlayer = playerHarness(new Response(new Uint8Array(320), { headers: { 'x-fairy-sample-rate': '24000' } }));
  assert.equal(await rawPlayer.player.play('m', ['正文'], 1), true);
  assert.deepEqual(rawPlayer.rates, [24000]);
});
test('流失败停止已排队sources并挂起AudioContext，保留error终态', async () => {
  let reads = 0;
  const response = { ok: true, headers: new Headers(), body: { getReader: () => ({
    async read() { if (reads++ === 0) return { done: false, value: new Uint8Array(6400) }; throw new Error('broken audio'); },
    releaseLock() {}, async cancel() {},
  }) } };
  const h = playerHarness(response);
  // 保留已排队source来模拟中途失败，不即时触发onended。
  h.context.createBufferSource = () => { const source = { connect() {}, disconnect() {}, start() {}, stop() { this.stopped = true; } }; h.sources.push(source); return source; };
  assert.equal(await h.player.play('m', ['正文'], 1), false);
  assert.equal(h.sources[0].stopped, true);
  assert.equal(h.events.at(-1).status, 'error');
  for (const timer of h.timers.values()) timer();
  assert.equal(h.context.state, 'suspended');
});
test('延迟排队的状态汇报在隐藏、停止或切会话后不再发声', () => {
  const timers = [], events = [];
  const sandbox = {
    React: { useCallback: (fn) => fn }, pendingStatus: { current: { kind: 'status' } }, pendingStatusTimer: { current: null },
    lifecycleEpoch: { current: 1 }, pagePaused: { current: false }, document: { visibilityState: 'visible' },
    activeSessions: { getSnapshot: () => ({ key: 'a' }) }, sessionKey: 'a',
    activeIntent: { current: null }, prepareController: { current: null },
    setTimeout: (fn) => { timers.push(fn); return timers.length; }, clearTimeout() {},
    window: { dispatchEvent: (event) => events.push(event) },
    EVENT_PLAY: 'play', CustomEvent: class { constructor(type, { detail }) { this.type = type; this.detail = detail; } },
  };
  vm.runInNewContext(`${constDeclaration('drainPendingStatus')} globalThis.drain = drainPendingStatus`, sandbox);
  sandbox.drain();
  sandbox.document.visibilityState = 'hidden';
  timers[0]();
  assert.equal(events.length, 0);
  sandbox.document.visibilityState = 'visible';
  sandbox.pendingStatus.current = { kind: 'status' };
  sandbox.drain();
  sandbox.lifecycleEpoch.current++;
  timers[1]();
  assert.equal(events.length, 0);
});
test('音量更新不重建播放事件订阅，正在准备的请求保持同一生命周期', () => {
  const controller = extractFunction(client, 'VoiceController');
  const file = ts.createSourceFile('controller.js', controller, ts.ScriptTarget.Latest, true);
  let found;
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(file) === 'React.useEffect' && node.arguments[0]?.getText(file).includes('window.addEventListener(EVENT_PLAY, onPlay)')) found = node;
    ts.forEachChild(node, visit);
  }
  visit(file);
  assert.ok(found);
  assert.equal(found.arguments[1].elements.some((node) => node.getText(file) === 'volume'), false);
  assert.match(found.arguments[0].getText(file), /play\(messageId,\s*sentences,\s*volumeRef\.current\)/);
  assert.match(found.arguments[0].getText(file), /return\s*\(\)\s*=>\s*\{\s*cancelPlayback\(\)/);
});
